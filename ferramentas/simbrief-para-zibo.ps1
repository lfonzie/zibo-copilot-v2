# Baixa o último plano gerado no SimBrief e deixa pronto para o FMC do Zibo (X-Plane 11).
# O Zibo 4.00 para XP11 lê Output\FMS plans\ORIGDEST.fms (rota) e ORIGDEST.xml (ventos e QNH do
# OFP, página FORECAST/uplink) com o mesmo nome. No CDU: RTE, CO ROUTE = ORIGDEST (ex.: KMCOKMIA).
# Uso: powershell -ExecutionPolicy Bypass -File simbrief-para-zibo.ps1 [-Usuario nome_no_simbrief]
# O nome de usuário do SimBrief não é senha; fica guardado em simbrief-usuario.txt ao lado deste script.
param([string]$Usuario, [string]$XPlane = 'C:\X-Plane 11')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$arqUsuario = Join-Path $PSScriptRoot 'simbrief-usuario.txt'
if (-not $Usuario -and (Test-Path $arqUsuario)) { $Usuario = (Get-Content $arqUsuario -Raw).Trim() }
if (-not $Usuario) { $Usuario = Read-Host 'Seu nome de usuário (ou Pilot ID) no SimBrief' }
if (-not $Usuario) { throw 'sem usuário do SimBrief' }
Set-Content -Path $arqUsuario -Value $Usuario -Encoding ASCII

$campo = if ($Usuario -match '^\d+$') { 'userid' } else { 'username' }
$url = "https://www.simbrief.com/api/xml.fetcher.php?$campo=$([uri]::EscapeDataString($Usuario))"
try { $resp = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 60 }
catch {
  $corpo = ''
  if ($_.Exception.Response) { $corpo = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() }
  if ($corpo -match '<status>([^<]+)</status>') { throw "SimBrief respondeu: $($Matches[1])" }
  throw "SimBrief não respondeu: $($_.Exception.Message)"
}
[xml]$ofp = $resp.Content
if ($ofp.OFP.fetch.status -ne 'Success') { throw "SimBrief respondeu: $($ofp.OFP.fetch.status)" }

$orig = $ofp.OFP.origin.icao_code; $dest = $ofp.OFP.destination.icao_code
$nome = "$orig$dest"
$pasta = Join-Path $XPlane 'Output\FMS plans'
if (-not (Test-Path $pasta)) { throw "pasta não encontrada: $pasta" }

# Rota no formato do X-Plane 11 (código xpe nos downloads do SimBrief).
$dir = $ofp.OFP.fms_downloads.directory
$xpe = $ofp.OFP.fms_downloads.xpe.link
if (-not $xpe) { throw 'o OFP não trouxe o arquivo de rota do X-Plane 11 (xpe)' }
Invoke-WebRequest ($dir + $xpe) -OutFile (Join-Path $pasta "$nome.fms") -UseBasicParsing -TimeoutSec 60
# OFP completo em XML, com o mesmo nome, para o uplink de ventos e QNH do Zibo.
[System.IO.File]::WriteAllText((Join-Path $pasta "$nome.xml"), $resp.Content, (New-Object System.Text.UTF8Encoding $false))

"Plano {0} pronto (gerado em {1:dd/MM HH:mm} UTC, AIRAC {2})." -f $nome, ([DateTimeOffset]::FromUnixTimeSeconds([int64]$ofp.OFP.params.time_generated).UtcDateTime), $ofp.OFP.params.airac
"No CDU do Zibo: RTE > CO ROUTE = $nome. Para os ventos: PERF/FORECAST ou DES FORECAST > uplink."
"Combustível do OFP: rampa {0} {1}, ZFW {2}." -f $ofp.OFP.fuel.plan_ramp, $ofp.OFP.params.units, $ofp.OFP.weights.est_zfw
