# Updates the US part of the X-Plane 11 nav data from the free FAA CIFP (every 28 days).
# Downloads the current CIFP, converts it with Laminar convert424toxplane11, merges with the 1802 world base,
# validates procedure references and installs into <X-Plane 11>\Custom Data (X-Plane must be closed).
# Usage: powershell -ExecutionPolicy Bypass -File atualizar-airac-faa.ps1 [-Data 2026-12-24]
param([datetime]$Data = (Get-Date), [string]$XPlane = 'C:\X-Plane 11', [string]$Work = (Join-Path $env:LOCALAPPDATA 'zibo-copilot\navdata'))
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$raiz = $Work; $xp = $XPlane; New-Item -ItemType Directory -Force $raiz | Out-Null
if (Get-Process X-Plane -ErrorAction SilentlyContinue) { throw 'Close X-Plane first.' }
# FAA 28-day cycles anchored on 2026-11-26 (cycle 2612).
$ancora = [datetime]'2026-11-26'
$n = [math]::Floor(($Data - $ancora).TotalDays / 28)
$efetiva = $ancora.AddDays(28 * $n)
$tag = $efetiva.ToString('yyMMdd')
$pasta = Join-Path $raiz "faa-cifp-$tag"; New-Item -ItemType Directory -Force $pasta | Out-Null
$zip = Join-Path $pasta "CIFP_$tag.zip"
if (-not (Test-Path $zip)) { Invoke-WebRequest "https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_$tag.zip" -OutFile $zip -UseBasicParsing -UserAgent 'Mozilla/5.0' }
Expand-Archive $zip -DestinationPath (Join-Path $pasta 'extraido') -Force
$readme = Get-ChildItem (Join-Path $pasta 'extraido') -Filter 'CIFP Readme*.pdf' | Select-Object -First 1
$ciclo = if ($readme -and $readme.Name -match '(\d{4})') { $Matches[1] } else { throw 'Cycle number not found in the FAA package.' }
"FAA CIFP $tag = cycle $ciclo"
$conv = Join-Path $pasta 'convertido'; New-Item -ItemType Directory -Force $conv | Out-Null
Push-Location $conv
& "$raiz\convert424toxplane\windows\convert424toxplane11.exe" (Join-Path $pasta 'extraido\FAACIFP18') 'Data: public-domain US government CIFP; converted with Laminar convert424toxplane11' "$xp\Custom Scenery\Global Airports\Earth nav data\apt.dat" | Out-Null
Pop-Location
$saida = Join-Path $raiz "navdata-eua$ciclo-rotulo1802"
if (Test-Path $saida) { Remove-Item $saida -Recurse -Force }; New-Item -ItemType Directory -Force $saida | Out-Null
node "$raiz\ferramentas\fundir-navdata-faa.cjs" "$xp\Resources\default data" $conv $saida 1802 $ciclo
$v = node "$raiz\ferramentas\verificar-navdata.cjs" $saida; $v
if ($v -match '[1-9]\d* sem fixo') { throw 'Validation found broken references; nothing installed.' }
$cd = "$xp\Custom Data"
Get-ChildItem $cd | Where-Object Name -ne 'Readme.txt' | Remove-Item -Recurse -Force
Copy-Item "$saida\*.dat" $cd -Force; Copy-Item "$saida\CIFP" $cd -Recurse -Force
"Installed: USA cycle $ciclo (world 1802). Start X-Plane and check for alerts."
