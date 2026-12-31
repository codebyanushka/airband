// Runs MediaPipe off the page's main thread, so detection can never freeze the UI.
import { HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { createLandmarker } from './landmarker';

let landmarker: HandLandmarker | null = null;

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      // MediaPipe loads its WASM glue with importScripts, which module workers lack:
      // evaluate it ourselves so that `ModuleFactory` exists globally.
      const glue = await (await fetch(`${data.base}mediapipe/wasm/vision_wasm_internal.js`)).text();
      (0, eval)(glue);
      const made = await createLandmarker({
        wasmLoaderPath: '',
        wasmBinaryPath: `${data.base}mediapipe/wasm/vision_wasm_internal.wasm`,
      }, data.base);
      landmarker = made.landmarker;
      postMessage({ type: 'ready', delegate: made.delegate });
    } catch (error) {
      postMessage({ type: 'error', message: String(error) });
    }
    return;
  }
  const bitmap: ImageBitmap = data.bitmap;
  let result: Pick<HandLandmarkerResult, 'landmarks' | 'handedness'> = { landmarks: [], handedness: [] };
  try {
    const r = landmarker!.detectForVideo(bitmap, data.time);
    result = { landmarks: r.landmarks, handedness: r.handedness };
  } finally {
    bitmap.close();
    postMessage({ type: 'result', ...result });
  }
};
