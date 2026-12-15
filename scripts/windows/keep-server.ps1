# Keeps the copilot server running: if node exits (crash, error), it starts again after 3 s.
# Output goes to flights\server.log in the copilot folder (kept under about 2 MB: the old part moves to server.log.1).
# Started by start.cmd (from Start-Windows.cmd). To stop the copilot, close this window (or end node and this script).
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$dir = Join-Path $root 'flights'
$log = Join-Path $dir 'server.log'
New-Item -ItemType Directory -Force $dir | Out-Null
# Node.js downloaded by setup.ps1 (runtime\node), else the one installed in Windows
$node = Join-Path $root 'runtime\node\node.exe'
if (-not (Test-Path $node)) { $node = 'node' }
# tells the server it is restarted when it exits, so the app's Settings can apply a change by restarting
$env:ZC_SUPERVISED = '1'
while ($true) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 2MB) { Move-Item $log "$log.1" -Force }
  Add-Content $log ("{0:yyyy-MM-dd HH:mm:ss} starting server" -f (Get-Date))
  $p = Start-Process $node -ArgumentList "`"$root\src\server.cjs`"" -WorkingDirectory $root -NoNewWindow -PassThru -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
  $p.WaitForExit()
  foreach ($f in "$log.out", "$log.err") { if (Test-Path $f) { Get-Content $f | Add-Content $log; Remove-Item $f -Force } }
  Add-Content $log ("{0:yyyy-MM-dd HH:mm:ss} server exited with code {1}; restarting in 3 s" -f (Get-Date), $p.ExitCode)
  Start-Sleep -Seconds 3
}
