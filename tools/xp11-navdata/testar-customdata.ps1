# Abre o X-Plane só até carregar a navdata e diz se ele aceitou o que está em "Custom Data".
# Ao final fecha o X-Plane: pelo comando de sair (se aceitou) ou encerrando o processo (se recusou;
# o aviso de recusa só fecha o simulador, então não é preciso clicar nele).
# Uso: powershell -ExecutionPolicy Bypass -File testar-customdata.ps1 [-XPlane 'C:\X-Plane 11'] [-Espera 110]
param([string]$XPlane = 'C:\X-Plane 11', [int]$Espera = 110)
$ErrorActionPreference = 'Stop'
if (Get-Process X-Plane -ErrorAction SilentlyContinue) { throw 'Feche o X-Plane antes do teste.' }
$log = Join-Path $XPlane 'Log.txt'
$ini = Get-Date
Start-Process (Join-Path $XPlane 'X-Plane.exe') -WorkingDirectory $XPlane
# Espera o Log.txt desta execução (não o da anterior) chegar ao menu ou a um aviso.
do {
  Start-Sleep -Seconds 3
  $txt = ''
  if ((Test-Path $log) -and (Get-Item $log).LastWriteTime -gt $ini) { $txt = Get-Content $log -Raw -ErrorAction SilentlyContinue }
  $fim = $txt -match 'state_InitialLoading to|MACIBM_alert: (?!Loading)'
} until ($fim -or ((Get-Date) - $ini).TotalSeconds -gt $Espera -or -not (Get-Process X-Plane -ErrorAction SilentlyContinue))
Start-Sleep -Seconds 2
$txt = if (Test-Path $log) { Get-Content $log -Raw } else { '' }
$msg = ([regex]::Matches($txt, 'MACIBM_alert: ([^\r\n]+)') | ForEach-Object { $_.Groups[1].Value } |
  Where-Object { $_ -and $_ -notmatch '^Loading navigational|^Please note|jenkins' }) -join ' / '
if ($msg) { "RECUSOU: $msg"; Stop-Process -Name X-Plane -Force -ErrorAction SilentlyContinue }
elseif ($txt -match 'state_InitialLoading to') {
  "ACEITOU (menu carregado)"
  node (Join-Path $PSScriptRoot 'xpudp.cjs') cmd sim/operation/quit | Out-Null
}
else { "INCONCLUSIVO: o X-Plane não chegou ao menu em $Espera s. Veja $log" }
# Fecha o X-Plane: espera a saída normal por até 30 s, depois encerra o processo.
$t = 0; while ((Get-Process X-Plane -ErrorAction SilentlyContinue) -and $t -lt 30) { Start-Sleep -Seconds 3; $t += 3 }
if (Get-Process X-Plane -ErrorAction SilentlyContinue) { Stop-Process -Name X-Plane -Force; 'X-Plane encerrado pelo script.' }
