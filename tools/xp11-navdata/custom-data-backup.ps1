# Backup and restore of X-Plane "Custom Data" for the AIRAC updater. Dot-source it:
#   . .\custom-data-backup.ps1
#   $b = Backup-CustomData -CustomData 'C:\X-Plane 11\Custom Data' -Backups (Join-Path $env:LOCALAPPDATA 'zibo-copilot\navdata\custom-data-backups')
#   Restore-CustomData -CustomData ... -Backups ... [-Name 20261128-101500]   # newest when -Name is left out
# Readme.txt stays in place and is never copied. The newest $Keep backups are kept; older ones are removed.

function Get-CustomDataBackups([string]$Backups) {
  if (-not (Test-Path $Backups)) { return @() }
  @(Get-ChildItem $Backups -Directory | Where-Object Name -match '^\d{8}-\d{6}$' | Sort-Object Name -Descending)
}

function Backup-CustomData([string]$CustomData, [string]$Backups, [int]$Keep = 3) {
  if (-not (Test-Path $CustomData)) { return $null }
  $itens = @(Get-ChildItem $CustomData -Force | Where-Object Name -ne 'Readme.txt')
  if (-not $itens.Count) { return $null }   # nothing installed yet: nothing to save
  New-Item -ItemType Directory -Force $Backups | Out-Null
  $nome = (Get-Date).ToString('yyyyMMdd-HHmmss'); $dest = Join-Path $Backups $nome
  while (Test-Path $dest) { Start-Sleep -Milliseconds 1100; $nome = (Get-Date).ToString('yyyyMMdd-HHmmss'); $dest = Join-Path $Backups $nome }
  New-Item -ItemType Directory $dest | Out-Null
  foreach ($i in $itens) { Copy-Item $i.FullName $dest -Recurse -Force }
  # the copy must match file count and bytes before anything is deleted from Custom Data
  $a = Get-ChildItem $CustomData -Recurse -File -Force | Where-Object { $_.FullName -ne (Join-Path $CustomData 'Readme.txt') }
  $b = Get-ChildItem $dest -Recurse -File -Force
  $sa = ($a | Measure-Object Length -Sum).Sum; $sb = ($b | Measure-Object Length -Sum).Sum
  if (@($a).Count -ne @($b).Count -or $sa -ne $sb) { Remove-Item $dest -Recurse -Force; throw "Backup of Custom Data incomplete ($(@($b).Count)/$(@($a).Count) files); nothing changed." }
  Get-CustomDataBackups $Backups | Select-Object -Skip $Keep | ForEach-Object { Remove-Item $_.FullName -Recurse -Force }
  $nome
}

function Restore-CustomData([string]$CustomData, [string]$Backups, [string]$Name) {
  $lista = Get-CustomDataBackups $Backups
  $b = if ($Name) { $lista | Where-Object Name -eq $Name } else { $lista | Select-Object -First 1 }
  if (-not $b) { throw "No Custom Data backup $Name in $Backups." }
  Get-ChildItem $CustomData -Force | Where-Object Name -ne 'Readme.txt' | Remove-Item -Recurse -Force
  Get-ChildItem $b.FullName -Force | ForEach-Object { Copy-Item $_.FullName $CustomData -Recurse -Force }
  $b.Name
}
