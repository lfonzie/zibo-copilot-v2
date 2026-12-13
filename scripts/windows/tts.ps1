# Speaks each line received on stdin (used by src/voice.cjs) and writes "done" after each one, so the server can keep
# its own priority queue. -Voice auto prefers the Windows OneCore voice Microsoft Mark (more natural) through WinRT and
# falls back to System.Speech (Microsoft David). Any other -Voice is a voice name ("Microsoft Zira", ...).
# Nothing is downloaded: these voices come with Windows.
# -Test synthesizes one phrase without playing it and prints the voice used and the audio size.
param([string]$Voice = 'auto', [double]$Rate = 1.1, [switch]$Test)
$ErrorActionPreference = 'Stop'
$auto = (-not $Voice) -or ($Voice -eq 'auto')
$winrt = $null
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
  $s = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
  $all = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Language -like 'en-*' }
  # "Microsoft David Desktop" (System.Speech name) also matches the OneCore "Microsoft David"
  if ($auto) { $v = $all | Where-Object { $_.DisplayName -match 'Mark' } | Select-Object -First 1 }
  else { $v = $all | Where-Object { $_.DisplayName -eq $Voice -or $Voice -like "$($_.DisplayName)*" } | Select-Object -First 1 }
  if ($v) {
    $s.Voice = $v
    try { $s.Options.SpeakingRate = $Rate } catch { }
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $winrt = @{ synth = $s; task = $asTask.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]); name = $v.DisplayName }
  }
} catch { $winrt = $null }
$sapi = $null
if (-not $winrt) {
  Add-Type -AssemblyName System.Speech
  $sapi = New-Object System.Speech.Synthesis.SpeechSynthesizer
  try { $sapi.SelectVoice($(if ($auto) { 'Microsoft David Desktop' } else { $Voice })) } catch { }
  $sapi.Rate = 1
}
function Get-Wav([string]$text) {
  $t = $winrt.task.Invoke($null, @($winrt.synth.SynthesizeTextToStreamAsync($text))); $t.Wait() | Out-Null
  $in = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($t.Result)
  $ms = New-Object System.IO.MemoryStream; $in.CopyTo($ms); $ms.Position = 0; $ms
}
function Say-Line([string]$text) {
  if ($winrt) { $ms = Get-Wav $text; (New-Object System.Media.SoundPlayer $ms).PlaySync(); $ms.Dispose() }
  else { $sapi.Speak($text) }
}
if ($Test) {
  if ($winrt) { $ms = Get-Wav 'Flaps five'; "voice: $($winrt.name), audio bytes: $($ms.Length)" } else { "voice: $($sapi.Voice.Name) (System.Speech)" }
  return
}
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim()) { try { Say-Line $line } catch { } }
  [Console]::Out.WriteLine('done'); [Console]::Out.Flush()
}
