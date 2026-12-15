# First part of Start-Windows.cmd: makes sure Node.js 18 or newer is available and adds a desktop shortcut once.
# Node.js, in order: runtime\node\node.exe (downloaded earlier), node on the PATH, or the current Node.js LTS
# downloaded from nodejs.org into runtime\node (checked against the official SHA-256 list). Nothing is installed in
# Windows itself: deleting the copilot folder removes everything.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$runtime = Join-Path $root 'runtime'
$dest = Join-Path $runtime 'node'

function NodeMajor($exe) {
  try { $v = & $exe --version 2>$null; if ("$v" -match '^v(\d+)\.') { return [int]$Matches[1] } } catch {}
  return 0
}

function Get-Node {
  if ((NodeMajor (Join-Path $dest 'node.exe')) -ge 18) { return }
  $sys = Get-Command node -ErrorAction SilentlyContinue
  if ($sys -and (NodeMajor $sys.Source) -ge 18) { return }
  Write-Host 'Node.js 18 or newer not found: downloading the current Node.js LTS into the copilot folder (about 35 MB)...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
  $index = Invoke-RestMethod 'https://nodejs.org/dist/index.json' -UseBasicParsing
  $rel = $index | Where-Object { $_.lts -and ($_.files -contains "win-$arch-zip") } | Select-Object -First 1
  if (-not $rel) { throw 'no Node.js LTS found on nodejs.org' }
  $name = "node-$($rel.version)-win-$arch"
  $base = "https://nodejs.org/dist/$($rel.version)"
  # unpacked inside the copilot folder: Windows PowerShell 5.1 cannot move a folder to another drive (copilot on D:)
  $tmp = Join-Path $runtime 'download'
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $zip = Join-Path $tmp "$name.zip"
  $sums = Join-Path $tmp 'SHASUMS256.txt'
  Invoke-WebRequest "$base/$name.zip" -OutFile $zip -UseBasicParsing
  Invoke-WebRequest "$base/SHASUMS256.txt" -OutFile $sums -UseBasicParsing
  $line = Get-Content $sums | Where-Object { $_ -match ('^[0-9a-f]{64}\s+' + [regex]::Escape("$name.zip") + '$') } | Select-Object -First 1
  if (-not $line) { throw "$name.zip is not in the official checksum list" }
  $expected = ($line -split '\s+')[0]
  $actual = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $expected) { throw 'the download is damaged (checksum does not match): try again' }
  Expand-Archive $zip -DestinationPath $tmp -Force
  New-Item -ItemType Directory -Force $runtime | Out-Null
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Move-Item (Join-Path $tmp $name) $dest
  Remove-Item $tmp -Recurse -Force
  Write-Host "Node.js $($rel.version) ready."
}

# Desktop shortcut "Zibo Copilot", made once (if the pilot deletes it, it is not made again)
function Add-Shortcut {
  $mark = Join-Path $runtime 'shortcut-made'
  if (Test-Path $mark) { return }
  try {
    $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Zibo Copilot.lnk'
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
    $s.TargetPath = Join-Path $root 'Start-Windows.cmd'
    $s.WorkingDirectory = $root
    $s.WindowStyle = 1
    $s.Description = 'Start the Zibo Copilot'
    $s.Save()
    New-Item -ItemType Directory -Force $runtime | Out-Null
    Set-Content $mark $lnk
    Write-Host 'Desktop shortcut "Zibo Copilot" added.'
  } catch { Write-Host "Could not add the desktop shortcut: $($_.Exception.Message)" }
}

# Already running (started twice, for example from the shortcut)? Then only open the app: exit code 2
try { if ((Invoke-WebRequest 'http://127.0.0.1:8790/api/health' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { exit 2 } } catch {}

try { Get-Node } catch {
  Write-Host ''
  Write-Host "Could not get Node.js: $($_.Exception.Message)"
  Write-Host 'Check the internet connection and try again, or install Node.js LTS from https://nodejs.org and start the copilot again.'
  exit 1
}
Add-Shortcut
exit 0
