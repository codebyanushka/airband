# AIR BAND

Piano, guitar and drums played with your hands in front of a webcam. Everything runs in the browser; the video never leaves your computer.

## Run it

Needs Node 20 or later, a webcam, and Chrome or Edge.

```bash
npm install     # also downloads the hand-tracking model once
npm run dev     # open the printed address, normally http://localhost:5173
```

Click **Enable camera & play** and allow the camera. There is also a mouse-and-keyboard option for trying sounds without a camera.

For a production build: `npm run build && npm run preview`. To host it elsewhere, serve `dist/` over HTTPS (cameras require it).

## Play

A seven-step tutorial starts on your first visit and moves on as you do each gesture. Replay it with the **Tutorial** button.

| | Gesture |
|---|---|
| Piano | **Easy keys** (default): one octave of big keys; the one under your index finger lights up, dip to play, lift for the next. Turn it off for two octaves, where any finger curls or taps and several make chords. |
| Guitar | Sweep a fingertip across strings. Pinch with both hands and pull apart to make a string. Pinch a string, pull and release to bend and snap it. Pinch an end to move it; shrink it to delete it. |
| Drums | Swing your whole hand down onto a pad. Faster is louder. |
| Buttons | Pinch and release over any button (modes, chords, kits, octave, record). |
| Keyboard | A–K piano (W E T Y U black keys), Z–M drums, 1–9 and 0 chords, space to record. |

**Songs:** pick one in the piano toolbar and follow the gold key.
**Recording:** Record, play, then save from *Mix & mapping* as WebM audio or WAV. Tick *Include video* first to capture the picture too.

## Tips

- If it feels slow, close other tabs and apps using the camera, and keep hardware acceleration on in the browser settings.
- Face a light and keep your whole hand, wrist included, in frame.
- Sit or stand about an arm's length or more from the camera so two hands have room.
- Too many or too few hits? Adjust touch and sensitivity under *Mix & mapping*.

## Test

```bash
npm test                                    # gesture, arbitration and audio logic
node tests/e2e.mjs camera.y4m [shots-dir]   # real Chrome with a video as the webcam
```

The end-to-end test needs a `.y4m` clip of two hands that move downward now and then.

## Credits and licences

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Parts are adapted from MIT projects; their licence texts are in `LICENSES/`.
