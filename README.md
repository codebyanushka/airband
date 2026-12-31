# AIR BAND

Piano, guitar and drums played with your hands in front of a webcam. Everything runs in the browser: there is no backend and the video never leaves your computer.

**Live:** https://airband-one.vercel.app (desktop Chrome or Edge)

## Features

- **Piano** with an *Easy keys* mode (one octave of big keys) and a two-octave mode, plus guided songs
- **Guitar** with strings you stretch between your hands, six tunings, chords, strumming and string bending
- **Drums** with seven pads and Studio, Electronic 808, Trap and online Acoustic kits
- **All Instruments** mode that keeps the three from triggering each other
- Sound-reactive wave, hand-controlled buttons and a seven-step interactive tutorial
- Recording with export to WebM or WAV

## Play

The tutorial starts on your first visit; replay it with the **Tutorial** button.

| | Gesture |
|---|---|
| Piano | **Easy keys** (default): the key under your index finger lights up. Dip to play, lift for the next. Turn it off for two octaves, where any finger curls or taps and several make chords. |
| Guitar | Sweep a fingertip across strings. Pinch with both hands and pull apart to make a string. Pinch a string, pull and release to bend and snap it. Pinch an end to move it; shrink it to delete it. |
| Drums | Swing your whole hand down onto a pad. Faster is louder. |
| Buttons | Pinch and release over any button. |
| Keyboard | A–K piano (W E T Y U black keys), Z–M drums, 1–9 and 0 chords, space to record. |

**Tips:** face a light, keep your whole hand and wrist in frame, and adjust touch and sensitivity under *Mix & mapping* if hits are missed or fire by themselves.

## Run it locally

Needs Node 22.12 or later, a webcam, and Chrome or Edge.

```bash
git clone https://github.com/codebyanushka/airband.git
cd airband
npm install     # also downloads the hand-tracking model
npm run dev     # open the printed address, normally http://localhost:5173
```

## Deploy

It is a static Vite site. From the project folder:

```bash
npx vercel link --project airband
npx vercel --prod
```

## Test

```bash
npm test                                    # gesture, arbitration and audio logic
node tests/e2e.mjs camera.y4m [shots-dir]   # real Chrome with a video as the webcam (dev only)
```

The end-to-end test needs a `.y4m` clip of two hands that move downward now and then.

## Built with

TypeScript, Vite, MediaPipe Hand Landmarker (in a web worker), Tone.js and the Web Audio API. Design notes are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Parts are adapted from MIT projects; their licence texts are in `LICENSES/`.
