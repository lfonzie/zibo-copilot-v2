# Speaks each line received on stdin with a Windows voice (used by src/voice.cjs for callouts).
param([string]$Voice = 'Microsoft David Desktop')
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
if ($Voice) { try { $s.SelectVoice($Voice) } catch { } }
$s.Rate = 1
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim()) { $s.Speak($line) }
}
