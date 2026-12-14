# Copilot PC voice: offline Windows speech recognition (en-US) with a closed 737 phraseology grammar.
# Works with X-Plane in full screen: hold RIGHT CTRL to talk, or start the phrase with "copilot".
# Each recognised phrase goes to the copilot server (http://localhost:8790/api/cmd), which acts and reads back.
# -PttKey: virtual key code of the PC push-to-talk key (default 0xA3 = RIGHT CTRL). A joystick button bound in X-Plane to
# "copilot/push_to_talk" (xlua helper) works too. Critical commands heard with low confidence are read back as
# "Confirm, ...?" by the server: answer "confirm" or "negative".
param([double]$MinConfidence = 0.55, [string]$Server = 'http://localhost:8790', [int]$PttKey = 0xA3)
Add-Type -AssemblyName System.Speech
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Tecla { [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk); }
'@
function Ch([string[]]$items) { New-Object System.Speech.Recognition.Choices -ArgumentList (, $items) }
function GB() { New-Object System.Speech.Recognition.GrammarBuilder }
function Seq($a, $b, $c) { $g = GB; foreach ($x in @($a, $b, $c)) { if ($null -ne $x) { if ($x -is [string]) { $g.Append($x) } else { $g.Append($x) } } }; $g }

function Digits([int]$min, [int]$max) { $g = GB; $g.Append((Ch @('zero','one','two','three','four','five','six','seven','eight','nine','niner')), $min, $max); $g }

$fixed = @(
  'gear up','gear down','gear off',
  'flaps up','flaps one','flaps two','flaps five','flaps ten','flaps fifteen','flaps twenty five','flaps thirty','flaps forty',
  'L NAV','V NAV','level change','heading select','command A','autopilot engage',
  'landing lights on','landing lights off','taxi light on','taxi light off','strobes on','strobes off','position lights steady','position lights off',
  'beacon on','beacon off','logo light on','logo light off','wing lights on','wing lights off','runway turnoff lights on','runway turnoff lights off',
  'speedbrake arm','arm speedbrake','speedbrake down',
  'autobrake RTO','autobrake off','autobrake one','autobrake two','autobrake three','autobrake max',
  'transponder standby','transponder TA only','transponder TA RA','transponder T A R A','TCAS TA RA',
  'seatbelts on','seatbelts off','seatbelts auto','altimeter standard','set standard','start APU',
  'parking brake set','parking brake release',
  'cancel','stop','disregard',
  # answers to the checklist challenges
  'checked','check','set','completed','complete','closed and locked','locked','clear','confirmed','on','off',
  'repeat','say again','skip','resume checklist','resume','continue checklist',
  # answer to "Confirm, gear up?"
  'confirm','affirmative','negative'
)
foreach ($n in 'before start','before taxi','before takeoff','after takeoff','descent','approach','landing','shutdown','secure') { $fixed += "$n checklist" }
foreach ($n in 'before start','before taxi','before takeoff','after takeoff','approach','landing','after landing','shutdown','secure') { $fixed += "$n flow" }
# overhead
$fixed += 'probe heat on','probe heat off','bleeds on','bleeds off','window heat on','window heat off','engine anti ice on','engine anti ice off',
  'wing anti ice on','wing anti ice off','fuel pumps on','fuel pumps off','electric hydraulic pumps on','electric hydraulic pumps off',
  'isolation valve auto','isolation valve open','isolation valve closed','packs auto','packs high','packs off',
  'engine start switches continuous','engine start switches off','engine start switches flight','IRS nav','IRS align','IRS off'

# SRGS XML grammar (stable with System.Speech): digits rule, numeric commands and fixed phrases.
function X([string]$s) { [System.Security.SecurityElement]::Escape($s) }
$frases = ($fixed | ForEach-Object { "<item>$(X $_)</item>" }) -join ''
$srgs = @"
<grammar version="1.0" xml:lang="en-US" root="ROOT" mode="voice" xmlns="http://www.w3.org/2001/06/grammar">
 <rule id="D"><one-of><item>zero</item><item>one</item><item>two</item><item>three</item><item>four</item><item>five</item><item>six</item><item>seven</item><item>eight</item><item>nine</item><item>niner</item></one-of></rule>
 <rule id="P"><one-of><item>alpha</item><item>bravo</item><item>charlie</item><item>delta</item><item>echo</item><item>foxtrot</item><item>golf</item><item>hotel</item><item>india</item><item>juliet</item><item>kilo</item><item>lima</item><item>mike</item><item>november</item><item>oscar</item><item>papa</item><item>quebec</item><item>romeo</item><item>sierra</item><item>tango</item><item>uniform</item><item>victor</item><item>whiskey</item><item>x-ray</item><item>yankee</item><item>zulu</item></one-of></rule>
 <rule id="RWY"><item repeat="2"><ruleref uri="#D"/></item><item repeat="0-1"><one-of><item>left</item><item>right</item><item>center</item></one-of></item></rule>
 <rule id="CMD"><one-of>
  $frases
  <item>speed <item repeat="3"><ruleref uri="#D"/></item></item>
  <item>heading <item repeat="3"><ruleref uri="#D"/></item></item>
  <item>flight level <item repeat="2-3"><ruleref uri="#D"/></item></item>
  <item>altitude <item repeat="1-2"><ruleref uri="#D"/></item> thousand <item repeat="0-1"><ruleref uri="#D"/> hundred</item></item>
  <item>squawk <item repeat="4"><ruleref uri="#D"/></item></item>
  <item>QNH <item repeat="4"><ruleref uri="#D"/></item></item>
  <item>altimeter <item repeat="4"><ruleref uri="#D"/></item></item>
  <item>minimums <item repeat="3-4"><ruleref uri="#D"/></item></item>
  <item>taxi via <item repeat="1-8"><one-of><item><ruleref uri="#P"/></item><item><ruleref uri="#D"/></item></one-of></item> <item repeat="0-1">hold short <item repeat="0-1">runway</item> <ruleref uri="#RWY"/></item></item>
  <item>taxi to runway <ruleref uri="#RWY"/> via <item repeat="1-8"><one-of><item><ruleref uri="#P"/></item><item><ruleref uri="#D"/></item></one-of></item></item>
  <item>clear taxi route</item>
 </one-of></rule>
 <rule id="WAKE" scope="public"><item>copilot</item><ruleref uri="#CMD"/></rule>
 <rule id="PTT" scope="public"><ruleref uri="#CMD"/></rule>
 <rule id="ROOT" scope="public"><ruleref uri="#WAKE"/></rule>
</grammar>
"@
function Gram([string]$rule) {
  $doc = New-Object System.Speech.Recognition.SrgsGrammar.SrgsDocument ([System.Xml.XmlReader]::Create((New-Object System.IO.StringReader $srgs)))
  $doc.Root = $doc.Rules[$rule]
  New-Object System.Speech.Recognition.Grammar -ArgumentList $doc
}
# Grammar 1: "copilot <command>" always listening. Grammar 2: "<command>" only while RIGHT CTRL is held.
$gramWake = Gram 'WAKE'; $gramWake.Name = 'wake'
$gramPtt = Gram 'PTT'; $gramPtt.Name = 'ptt'; $gramPtt.Enabled = $false
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine (New-Object System.Globalization.CultureInfo 'en-US')
$rec.LoadGrammar($gramWake); $rec.LoadGrammar($gramPtt)
try { $rec.SetInputToDefaultAudioDevice() } catch { Write-Host 'No microphone found. Plug in a headset or USB microphone and run again.'; exit 1 }

Register-ObjectEvent -InputObject $rec -EventName SpeechRecognized -SourceIdentifier 'fala' | Out-Null
$rec.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Write-Host 'Copilot voice ready: hold RIGHT CTRL and talk, or say "copilot ..."'
$segurando = $false; $joy = $false; $ultimaConsulta = [DateTime]::MinValue
function Estado-Voz { try { Invoke-RestMethod "$Server/api/voice-state" -TimeoutSec 1 } catch { $null } }
while ($true) {
  # joystick PTT (copilot/ptt from X-Plane), asked to the server 5 times a second
  if (([DateTime]::Now - $ultimaConsulta).TotalMilliseconds -gt 200) { $ultimaConsulta = [DateTime]::Now; $st = Estado-Voz; $joy = [bool]($st -and $st.ptt) }
  $tecla = ((([Tecla]::GetAsyncKeyState($PttKey) -band 0x8000) -ne 0) -or $joy)
  if ($tecla -ne $segurando) { $segurando = $tecla; $gramPtt.Enabled = $tecla; if ($tecla) { [console]::Beep(880, 60) } }
  $e = Wait-Event -SourceIdentifier 'fala' -Timeout 0.05
  if ($e) {
    $r = $e.SourceEventArgs.Result; Remove-Event -EventIdentifier $e.EventIdentifier
    $texto = $r.Text -replace '^copilot\s+', ''
    if ($r.Confidence -lt $MinConfidence) { Write-Host ("ignored ({0:N2}): {1}" -f $r.Confidence, $texto); continue }
    # the microphone may hear the copilot itself: a phrase equal to one the copilot said in the last 6 s is dropped
    $st = Estado-Voz; $norm = ($texto.ToLower() -replace '[!?.,]', '' -replace '\s+', ' ').Trim()
    # cancel words always go through: the copilot may have just said "Disregard" itself
    if ($st -and $norm -notmatch '^(cancel|stop|disregard)$' -and @($st.recent) -contains $norm) { Write-Host ("ignored, the copilot's own voice: {0}" -f $texto); continue }
    Write-Host ("heard ({0:N2}): {1}" -f $r.Confidence, $texto)
    # Sent without waiting for the answer: while a flow or checklist runs the listener must still hear "cancel".
    # The server reads back out loud; a WebClient per phrase because one WebClient takes one request at a time.
    try { $wc = New-Object System.Net.WebClient; $wc.Headers['Content-Type'] = 'application/json'; $wc.UploadStringAsync([uri]"$Server/api/cmd", 'POST', (@{ text = $texto; confidence = [math]::Round($r.Confidence, 2) } | ConvertTo-Json)) } catch { Write-Host "server error: $($_.Exception.Message)" }
  }
}
