// Self-hosts the hand tracker: copies the MediaPipe WASM out of node_modules and
// downloads the hand landmarker model once, so the app needs no CDN at run time.
import { cp, mkdir, stat, writeFile } from 'node:fs/promises';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

await mkdir('public/mediapipe', { recursive: true });
await mkdir('public/models', { recursive: true });
await cp('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe/wasm', { recursive: true });

const target = 'public/models/hand_landmarker.task';
if (!(await stat(target).catch(() => null))) {
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Model download failed: HTTP ${res.status}`);
  await writeFile(target, Buffer.from(await res.arrayBuffer()));
}
console.log('MediaPipe assets ready.');
