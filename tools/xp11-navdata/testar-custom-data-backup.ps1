# Tests custom-data-backup.ps1 in temporary folders (never touches C:\X-Plane 11).
# Usage: powershell -ExecutionPolicy Bypass -File testar-custom-data-backup.ps1   (exit 0 = all passed)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'custom-data-backup.ps1')
$base = Join-Path ([IO.Path]::GetTempPath()) "cd-backup-test-$PID"
$cd = Join-Path $base 'Custom Data'; $bk = Join-Path $base 'backups'
$falhas = 0
function Confere($cond, $nome) { if ($cond) { "ok    $nome" } else { "FALHA $nome"; $script:falhas++ } }
try {
  New-Item -ItemType Directory -Force "$cd\CIFP" | Out-Null
  'readme' | Set-Content "$cd\Readme.txt"; 'cycle 2612' | Set-Content "$cd\earth_fix.dat"; 'KJFK' | Set-Content "$cd\CIFP\KJFK.dat"

  New-Item -ItemType Directory -Force "$base\so-readme" | Out-Null; 'r' | Set-Content "$base\so-readme\Readme.txt"
  Confere ($null -eq (Backup-CustomData "$base\so-readme" $bk)) 'so com Readme nao gera backup'
  Confere ($null -eq (Backup-CustomData "$base\nao-existe" $bk)) 'pasta inexistente nao gera backup'
  $b1 = Backup-CustomData $cd $bk
  Confere ((Get-Content "$bk\$b1\earth_fix.dat") -eq 'cycle 2612' -and (Test-Path "$bk\$b1\CIFP\KJFK.dat")) 'backup copia .dat e CIFP'
  Confere (-not (Test-Path "$bk\$b1\Readme.txt")) 'Readme.txt fica fora do backup'

  # simulate a bad install, then restore the newest backup
  Get-ChildItem $cd | Where-Object Name -ne 'Readme.txt' | Remove-Item -Recurse -Force
  'cycle 2701 broken' | Set-Content "$cd\earth_fix.dat"
  $r = Restore-CustomData $cd $bk
  Confere ($r -eq $b1 -and (Get-Content "$cd\earth_fix.dat") -eq 'cycle 2612' -and (Test-Path "$cd\CIFP\KJFK.dat")) 'restaura o ultimo backup'
  Confere ((Get-Content "$cd\Readme.txt") -eq 'readme') 'Readme.txt preservado'

  # only the newest 3 are kept
  1..3 | ForEach-Object { Start-Sleep -Milliseconds 1100; Backup-CustomData $cd $bk | Out-Null }
  Confere ((Get-CustomDataBackups $bk).Count -eq 3) 'guarda so os 3 mais novos'
  Confere (-not (Test-Path "$bk\$b1")) 'o mais antigo saiu'

  # restore by name, and an unknown name fails without touching Custom Data
  $nome = (Get-CustomDataBackups $bk)[2].Name
  Confere ((Restore-CustomData $cd $bk $nome) -eq $nome) 'restaura por nome'
  $erro = $null; try { Restore-CustomData $cd $bk '19990101-000000' } catch { $erro = $_ }
  Confere ($erro -and (Test-Path "$cd\earth_fix.dat")) 'nome inexistente falha sem apagar nada'
} finally { Remove-Item $base -Recurse -Force -ErrorAction SilentlyContinue }
"$falhas falha(s)"; exit $falhas
