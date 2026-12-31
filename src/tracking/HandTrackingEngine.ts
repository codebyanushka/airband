// The one and only camera stream in the app, and the hand tracker reading it.
// Tracking runs in a worker; browsers that can't do that fall back to the main thread.
import { FilesetResolver, type HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { coverMirror } from '../core/geometry';
import { STAGE_H, STAGE_W, type Detection } from '../core/types';
import { createLandmarker } from './landmarker';

// The model looks at a small image anyway; bigger camera frames only cost time.
const WIDTH = 640;
const HEIGHT = 360;

type Result = Pick<HandLandmarkerResult, 'landmarks' | 'handedness'>;

export class HandTrackingEngine {
  readonly video = document.createElement('video');
  private worker: Worker | null = null;
  private landmarker: HandLandmarker | null = null; // fallback only
  private stream: MediaStream | null = null;
  private lastVideoTime = -1;
  private busy = false;
  private fresh: Result | null = null;
  private starting: Promise<void> | null = null;
  delegate: 'GPU' | 'CPU' = 'GPU';
  fps = 0;
  private frames = 0;
  private fpsSince = 0;

  get running() { return !!this.stream && !!(this.worker || this.landmarker); }
  get threaded() { return !!this.worker; }

  /** Safe to call repeatedly: the camera and model are only set up once. */
  start(onStatus: (s: string) => void = () => {}): Promise<void> {
    this.starting ??= this.init(onStatus).catch((e) => {
      this.starting = null;
      this.stop();
      throw e;
    });
    return this.starting;
  }

  private async init(onStatus: (s: string) => void) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This page cannot open a camera. Use Chrome or Edge on http://localhost or https.');
    }
    onStatus('Waiting for camera permission…');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: WIDTH }, height: { ideal: HEIGHT }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
      audio: false,
    });
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.srcObject = this.stream;
    await this.video.play();

    onStatus('Loading the hand tracker…');
    const base = new URL(import.meta.env.BASE_URL, location.href).href;
    try {
      await this.startWorker(base);
    } catch (error) {
      console.warn('Tracking worker unavailable, using the main thread:', error);
      const files = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
      ({ landmarker: this.landmarker, delegate: this.delegate } = await createLandmarker(files, base));
    }
  }

  private startWorker(base: string) {
    return new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL('./handWorker.ts', import.meta.url), { type: 'module' });
      const fail = (reason: string) => { clearTimeout(timer); worker.terminate(); reject(new Error(reason)); };
      const timer = setTimeout(() => fail('timed out'), 20_000);
      worker.onerror = (e) => fail(e.message || 'worker failed to load');
      worker.onmessage = ({ data }) => {
        if (data.type === 'error') return fail(data.message);
        clearTimeout(timer);
        this.delegate = data.delegate;
        this.worker = worker;
        this.busy = false;
        worker.onmessage = (e) => { this.fresh = e.data; this.busy = false; };
        resolve();
      };
      worker.postMessage({ type: 'init', base });
    });
  }

  /** Call every animation frame. Returns hands when a new result is ready, else null. */
  detect(nowMs: number): Detection[] | null {
    const v = this.video;
    if (!this.running || v.readyState < 2) return null;

    if (v.currentTime !== this.lastVideoTime && !this.busy) {
      this.lastVideoTime = v.currentTime;
      if (this.worker) {
        this.busy = true; // one frame in flight: a slow machine drops frames instead of queueing them
        const worker = this.worker;
        const height = Math.round((WIDTH * v.videoHeight) / v.videoWidth);
        createImageBitmap(v, { resizeWidth: WIDTH, resizeHeight: height }).then(
          (bitmap) => worker.postMessage({ type: 'frame', bitmap, time: nowMs }, [bitmap]),
          () => { this.busy = false; },
        );
      } else this.fresh = this.landmarker!.detectForVideo(v, nowMs);
    }

    const res = this.fresh;
    if (!res) return null;
    this.fresh = null;

    this.frames++;
    if (nowMs - this.fpsSince > 1000) {
      this.fps = Math.round((this.frames * 1000) / (nowMs - this.fpsSince));
      this.frames = 0;
      this.fpsSince = nowMs;
    }

    const fit = coverMirror(v.videoWidth, v.videoHeight, STAGE_W, STAGE_H);
    return res.landmarks.map((lm, i) => ({
      points: lm.map(fit.map),
      // MediaPipe labels handedness as if the image were already mirrored; ours is raw.
      side: res.handedness[i]?.[0]?.categoryName === 'Left' ? 'Right' : 'Left',
    }));
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.worker?.terminate();
    this.worker = null;
    this.landmarker?.close();
    this.landmarker = null;
    this.video.srcObject = null;
    this.starting = null;
  }
}
