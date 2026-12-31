// Records exactly what the speakers play, optionally with the stage picture, and exports it.

export interface Take { blob: Blob; video: boolean }

export class RecordingEngine {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private video = false;
  take: Take | null = null;

  get recording() { return this.recorder?.state === 'recording'; }
  get seconds() { return this.recording ? (performance.now() - this.startedAt) / 1000 : 0; }

  start(audio: MediaStream, canvas: HTMLCanvasElement | null) {
    const stream = new MediaStream(audio.getAudioTracks());
    this.video = !!canvas;
    if (canvas) for (const track of canvas.captureStream(30).getVideoTracks()) stream.addTrack(track);
    const wanted = canvas ? ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    this.chunks = [];
    this.recorder = new MediaRecorder(stream, { mimeType: wanted.find((t) => MediaRecorder.isTypeSupported(t)) });
    this.recorder.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.recorder.start(500);
    this.startedAt = performance.now();
  }

  stop(): Promise<Take | null> {
    const rec = this.recorder;
    if (!rec || rec.state === 'inactive') return Promise.resolve(this.take);
    return new Promise((resolve) => {
      rec.onstop = () => {
        this.take = { blob: new Blob(this.chunks, { type: rec.mimeType }), video: this.video };
        this.recorder = null;
        resolve(this.take);
      };
      rec.stop();
    });
  }

  async toWav(context: BaseAudioContext): Promise<Blob> {
    if (!this.take) throw new Error('Nothing recorded yet.');
    const audio = await context.decodeAudioData(await this.take.blob.arrayBuffer());
    return encodeWav(Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)), audio.sampleRate);
  }
}

/** 16-bit PCM WAV. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const frames = channels[0].length;
  const block = channels.length * 2;
  const view = new DataView(new ArrayBuffer(44 + frames * block));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + frames * block, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * block, true);
  view.setUint16(32, block, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, frames * block, true);
  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      const v = Math.max(-1, Math.min(1, channel[i]));
      view.setInt16(at, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      at += 2;
    }
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
