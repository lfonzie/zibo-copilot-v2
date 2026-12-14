# Voice: what the copilot uses and the offline options

Estimates for a typical sim PC: 6-core CPU, RTX 3060 class GPU, Windows 11, X-Plane 11 on Vulkan.

## Today

* **Recognition:** Windows `System.Speech`, en-US, offline, with a closed grammar of 737 phraseology (`scripts/windows/voice-ptt.ps1`).
  * A closed grammar is what makes it reliable with an accent: it can only return phrases the copilot knows.
  * It costs almost no CPU, and nothing to install.
  * Listening: hold RIGHT CTRL (or another key, `-PttKey`), hold a joystick button bound in X-Plane to
    `copilot/push_to_talk`, or start the phrase with "copilot".
* **Confidence:**
  * phrases under 0.55 are ignored;
  * critical commands (gear, flaps, IRS, fuel pumps off, start switches, packs/bleeds off, APU off, speedbrake down,
    parking brake release) under 0.80 are read back as "Confirm, gear up?" and wait 10 s for "confirm" or "negative".
* **Own voice:** a phrase equal to one the copilot said in the last 6 s is dropped (`/api/voice-state`).
* **Speech:**
  * voice: Windows OneCore "Microsoft Mark" through WinRT (`scripts/windows/tts.ps1`, setting `voice.windowsVoice`: `auto` or a voice name), more natural than the SAPI voices, with
    "Microsoft David" as fallback;
  * queue: `src/voice.cjs` keeps a priority queue (`src/lib/fala.cjs`) for the Windows, macOS and Linux voices: warnings first, then callouts, then readbacks;
  * stale lines: a readback that waited more than 8 s is dropped, except checklist and flow lines and "Confirm, ...?"
    questions, which are always spoken; "cancel" drops what is waiting (warnings stay).
* **Confirm echo:** a "confirm" heard while the copilot is still asking "Confirm, ...?" is ignored (it is most likely
  the microphone hearing the copilot); answer after the question.
* **Flows:** "after takeoff flow", "shutdown flow" and "secure flow" (gear up, fuel pumps, IRS) count as critical too.

## Options evaluated for free speech (not a closed grammar)

| Option | Download | CPU/GPU while flying | Accuracy on 737 phrases | Verdict |
|---|---|---|---|---|
| Windows `System.Speech` grammar (today) | none | negligible | high inside the grammar, nothing outside | keep as the main path |
| whisper.cpp, model `tiny.en` | about 75 MB model + about 2 MB binary | about 1 to 2 s per phrase on 4 CPU threads; competes with X-Plane's main thread | good on clear speech, weak on numbers said fast | candidate for a "free text" mode only |
| whisper.cpp, `base.en` or `small.en` on the RTX 3060 (CUDA) | 142 to 466 MB + CUDA build | fast, but takes GPU time and VRAM from X-Plane (Vulkan) and may cost FPS | better | only with an FPS test |
| Vosk (Kaldi) small en-US | about 40 MB | low | lower than Whisper; supports a grammar list | not better than today |
| Windows 11 online dictation | none | low | good | not offline: excluded |

### Recommendation

Keep the closed grammar as the command path: it is the most reliable for cockpit phraseology and costs nothing.
whisper.cpp `tiny.en` on the CPU could be added later as an optional mode for free questions ("what is the wind at
destination"), and only after an FPS test in flight. It needs a download, so it waits for the owner's OK.

## To test in the sim

1. Install the xlua helper (`aircraft/xlua/copilot_cdu`), bind a joystick button to `copilot/push_to_talk` (Settings, Joystick, Copilot group) and talk while holding it.
2. Say "gear up" softly or with noise until the copilot asks "Confirm, gear up?", then answer "negative".
3. During a long checklist readback, provoke a warning (for example a high sink rate on approach): the warning must be
   spoken before the rest of the checklist.
