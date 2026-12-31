// One AudioContext (owned through Tone.js) and one mix for every instrument.
//   instrument bus ─┬─────────────── master ─ compressor ─┬─ speakers
//                   └─ reverb send ─ reverb ──┘           ├─ analyser
//                                                         └─ recorder tap
import * as Tone from 'tone';
import type { InstrumentId } from '../core/types';
import { DRUM_NAMES, drumSample, midiHz, pluckedString, type DrumName, type KitId } from './synthesis';

export interface PluckVoice { bend(cents: number, glide?: number): void }

/** What the instrument engines need from audio; tests substitute a fake. */
export interface InstrumentAudio {
  noteOn(midi: number, velocity: number): void;
  noteOff(midi: number): void;
  allNotesOff(): void;
  pluck(midi: number, velocity: number, position: number, muted?: boolean): PluckVoice | null;
  drum(name: DrumName, velocity: number): void;
}

const RECORDED: Partial<Record<DrumName, string>> = {
  kick: 'kick', snare: 'snare', hihat: 'hihat', tom: 'tom1', floor: 'tom3',
};
const RECORDED_URL = 'https://cdn.jsdelivr.net/gh/Tonejs/audio@master/drum-samples/acoustic-kit/';

export class AudioEngine implements InstrumentAudio {
  private ctx!: AudioContext;
  private master!: GainNode;
  private buses!: Record<InstrumentId, GainNode>;
  private piano!: Tone.PolySynth;
  private tap!: MediaStreamAudioDestinationNode;
  private analyser!: AnalyserNode;
  private strings = new Map<string, AudioBuffer>();
  private drums = new Map<string, AudioBuffer>();
  private kit: KitId = 'studio';
  private meterData = new Float32Array(512);
  volumes: Record<InstrumentId | 'master', number> = { master: 0.85, piano: 0.8, guitar: 0.85, drums: 0.8 };
  ready = false;

  /** Must first be called from a click or key press (browser autoplay rules). */
  async start() {
    if (this.ready) { await this.ctx.resume(); return; }
    // lookAhead 0: play on the next audio block instead of Tone's default 100 ms later.
    Tone.setContext(new Tone.Context({ latencyHint: 'interactive', lookAhead: 0 }));
    await Tone.start();
    const ctx = (this.ctx = Tone.getContext().rawContext as unknown as AudioContext);

    this.master = ctx.createGain();
    this.master.gain.value = this.volumes.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.tap = ctx.createMediaStreamDestination();
    this.master.connect(comp);
    comp.connect(ctx.destination);
    comp.connect(this.analyser);
    comp.connect(this.tap);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(1.8);
    reverb.connect(this.master);
    const bus = (id: InstrumentId, send: number) => {
      const g = ctx.createGain();
      g.gain.value = this.volumes[id];
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(this.master);
      g.connect(s);
      s.connect(reverb);
      return g;
    };
    this.buses = { piano: bus('piano', 0.25), guitar: bus('guitar', 0.2), drums: bus('drums', 0.08) };

    this.piano = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'custom', partials: [1, 0.5, 0.28, 0.17, 0.1, 0.06, 0.035] },
      envelope: { attack: 0.004, decay: 1.6, sustain: 0.12, release: 0.5 },
      volume: -9,
    });
    this.piano.maxPolyphony = 32;
    Tone.connect(this.piano, this.buses.piano);

    this.ready = true;
    this.setKit(this.kit);
  }

  private impulse(seconds: number) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) * 0.5;
    }
    return buf;
  }

  private buffer(samples: Float32Array<ArrayBuffer>) {
    const b = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    b.copyToChannel(samples, 0);
    return b;
  }

  setVolume(channel: InstrumentId | 'master', value: number) {
    this.volumes[channel] = value;
    if (!this.ready) return;
    const node = channel === 'master' ? this.master : this.buses[channel];
    node.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
  }

  /** Pre-renders the kit so the first hit has no delay. Resolves to false if online samples failed. */
  async setKit(kit: KitId): Promise<boolean> {
    this.kit = kit;
    if (!this.ready) return true;
    const base = kit === 'recorded' ? 'studio' : kit;
    for (const d of DRUM_NAMES) {
      const key = `${base}:${d}`;
      if (!this.drums.has(key)) this.drums.set(key, this.buffer(drumSample(this.ctx.sampleRate, base, d)));
    }
    if (kit !== 'recorded') return true;
    const results = await Promise.all(Object.entries(RECORDED).map(async ([drum, file]) => {
      if (this.drums.has(`recorded:${drum}`)) return true;
      try {
        const res = await fetch(`${RECORDED_URL}${file}.mp3`);
        if (!res.ok) throw new Error(String(res.status));
        this.drums.set(`recorded:${drum}`, await this.ctx.decodeAudioData(await res.arrayBuffer()));
        return true;
      } catch { return false; } // that drum keeps the generated studio sound
    }));
    return results.every(Boolean);
  }

  noteOn(midi: number, velocity: number) {
    if (this.ready) this.piano.triggerAttack(midiHz(midi), Tone.now(), velocity);
  }
  noteOff(midi: number) {
    if (this.ready) this.piano.triggerRelease(midiHz(midi), Tone.now());
  }
  allNotesOff() {
    this.piano?.releaseAll();
  }

  pluck(midi: number, velocity: number, position: number, muted = false): PluckVoice | null {
    if (!this.ready) return null;
    // Plucking near an end sounds thinner than plucking the middle.
    const pick = Math.round(Math.min(0.5, Math.max(0.08, Math.min(position, 1 - position))) * 10) / 10 || 0.1;
    const bright = velocity > 0.65 ? 0.8 : 0.55;
    const key = `${midi}:${pick}:${bright}:${muted}`;
    let buf = this.strings.get(key);
    if (!buf) {
      buf = this.buffer(pluckedString(this.ctx.sampleRate, midiHz(midi),
        muted ? { duration: 0.18, bright: 0.3, pick, t60: 0.15 } : { bright, pick }));
      if (this.strings.size > 200) this.strings.delete(this.strings.keys().next().value!);
      this.strings.set(key, buf);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = 0.15 + 0.55 * velocity;
    src.connect(g);
    g.connect(this.buses.guitar);
    src.start();
    return {
      // Tone's wrapped context has no `detune` on buffer sources, so bend with playback speed.
      bend: (cents, glide = 0.025) => src.playbackRate.setTargetAtTime(2 ** (cents / 1200), this.ctx.currentTime, glide),
    };
  }

  drum(name: DrumName, velocity: number) {
    if (!this.ready) return;
    const buf = this.drums.get(`${this.kit}:${name}`) ?? this.drums.get(`studio:${name}`);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = 0.25 + 0.75 * velocity;
    src.connect(g);
    g.connect(this.buses.drums);
    src.start();
  }

  /** Current output loudness 0..1, after mixing. */
  level(): number {
    if (!this.ready) return 0;
    this.analyser.getFloatTimeDomainData(this.meterData);
    let sum = 0;
    for (const v of this.meterData) sum += v * v;
    return Math.sqrt(sum / this.meterData.length);
  }

  /** The latest slice of the mixed output, for drawing. Refreshed by level(). */
  get wave(): Float32Array { return this.meterData; }

  get recordStream() { return this.tap.stream; }
  get context() { return this.ctx; }
  get latencyMs() {
    return this.ready ? Math.round(((this.ctx.baseLatency ?? 0) + (this.ctx.outputLatency ?? 0)) * 1000) : 0;
  }
}
