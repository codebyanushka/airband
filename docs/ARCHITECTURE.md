# Inspection findings and architecture

## The three reference repositories

| | [airwaves](https://github.com/shreyaandatta/airwaves) | [music-maker](https://github.com/Hashem-Al-Ghaili/music-maker) | [Cerberus air drum studio](https://github.com/CerberusMrXi/Cerberus-Air-Drum-Studio) |
|---|---|---|---|
| Licence | **None** (all rights reserved) | MIT (embeds LGPL lamejs) | MIT |
| Shape | Vite, JS/TS modules | One 3,400-line HTML file | One 845-line HTML file |
| Tracking | tasks-vision 0.10.14 | tasks-vision, from CDN | legacy `@mediapipe/hands` |
| Gestures | finger bend angle, One Euro filter | pinch, string crossing | per-frame downward velocity; fist, peace and thumb commands |
| Audio | Tone.js PolySynth | own Web Audio synths | CDN samples with synth fallback |

The drum URL originally given (`cerberus/air-drum-studio`) does not exist; the repository above is the one found by searching GitHub for that name.

**Conflicts:** three different trackers and camera set-ups, three audio graphs, and gestures that collide (a pinch bends the index finger; the drum app's fist and peace commands fire during ordinary playing).

**What was reused**

- airwaves: **no code**, because it has no licence. Its ideas (bend-angle presses, One Euro smoothing, a published algorithm) were implemented from scratch.
- music-maker (MIT): Karplus-Strong string synthesis, string-crossing detection, pinch-to-stretch and pull-to-bend. lamejs was left out.
- Cerberus (MIT): the downward-strike idea, rewritten with time-based speed and re-arming. Its gesture commands were dropped. Drum sounds are generated in code, because the Tone.js sample repository it loads from declares no licence; its acoustic kit is offered only as an online stream.

## Modules

```
camera ─ HandTrackingEngine ─ GestureRecognitionEngine ─ Studio (arbitration)
                                                          ├ PianoEngine ─┐
                                                          ├ GuitarEngine ├─ AudioEngine ─ RecordingEngine
                                                          └ DrumEngine ──┘
                                          InstrumentVisualizer draws Studio state
```

| Module | File | Job |
|---|---|---|
| HandTrackingEngine | `src/tracking/` | the single camera stream; the landmarker runs in a web worker on 640 px frames |
| GestureRecognitionEngine | `src/gestures/` | stable hand identity, smoothing, pinch, finger presses, velocity |
| Studio | `src/core/Studio.ts` | layout per mode and which instrument owns a gesture |
| Instrument engines | `src/instruments/` | keys, strings and pads; no DOM |
| AudioEngine | `src/audio/` | one AudioContext, per-instrument buses, master, reverb, limiter |
| RecordingEngine | `src/recording/` | capture and export |
| InstrumentVisualizer | `src/ui/` | canvas drawing |

## Arbitration in All Instruments mode

The screen is split: drum pads left, strings right (swappable), keyboard along the bottom. Then:

1. A pinching hand never presses keys or strums. If it holds a button or string it does nothing else.
2. A drum hit needs the palm to move down fast, so a finger flick cannot cause one. After a hit that hand is locked out of piano and guitar for 0.22 s.
3. A key press counts only if it was aimed inside the keyboard while the palm was not swinging.
4. Fingertips over the keyboard or a pad do not pluck strings.
5. Each instrument can be switched off or limited to one hand.
