# Abre o X-Plane só até carregar a navdata e diz se ele aceitou o que está em "Custom Data".
# Fecha o aviso (que encerra o X-Plane) ou o próprio X-Plane ao final.
$xp = 'C:\X-Plane 11'
$tela = 'tela.ps1'
if (Get-Process X-Plane -ErrorAction SilentlyContinue) { throw 'X-Plane aberto' }
Start-Process "$xp\X-Plane.exe" -WorkingDirectory $xp
$ini = Get-Date
do { Start-Sleep -Seconds 3; $txt = Get-Content "$xp\Log.txt" -Raw -ErrorAction SilentlyContinue } until ($txt -match 'state_InitialLoading to|MACIBM_alert: (?!Loading)' -or ((Get-Date) - $ini).TotalSeconds -gt 110)
Start-Sleep -Seconds 2
$txt = Get-Content "$xp\Log.txt" -Raw
$msg = ([regex]::Matches($txt, 'MACIBM_alert: ([^\r\n]+)') | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -and $_ -notmatch '^Loading navigational|^Please note|jenkins' }) -join ' / '
if ($msg) { "RECUSOU: $msg"; & $tela -X 818 -Y 347 -Escala 0.5 | Out-Null }
else { "ACEITOU (menu carregado)"; node 'C:\X-Plane-tools\ferramentas\xpudp.cjs' cmd sim/operation/quit | Out-Null }
$t = 0; while ((Get-Process X-Plane -ErrorAction SilentlyContinue) -and $t -lt 90) { Start-Sleep -Seconds 3; $t += 3 }
if (Get-Process X-Plane -ErrorAction SilentlyContinue) { 'X-Plane ainda aberto' }
