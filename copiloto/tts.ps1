# Speaks each line received on stdin with an English Windows voice (used by server.cjs for callouts).
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $s.SelectVoice('Microsoft David Desktop') } catch { }
$s.Rate = 1
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim()) { $s.Speak($line) }
}
