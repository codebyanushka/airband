// Pure sample generators (no Web Audio objects), so they can be unit tested.

export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Karplus-Strong plucked string with fractional-delay tuning and pick position.
 * Adapted from Music Maker (c) 2026 Hashem Al-Ghaili, MIT. See LICENSES/.
 */
export function pluckedString(
  sampleRate: number, freq: number,
  { duration = 2.6, bright = 0.62, pick = 0.2, t60 = 3.4 } = {},
): Float32Array<ArrayBuffer> {
  const n = Math.floor(sampleRate * duration);
  const data = new Float32Array(n);
  const period = sampleRate / freq;
  let N = Math.floor(period - 0.5);
  let frac = period - 0.5 - N;
  if (frac < 0.1) { N -= 1; frac += 1; }
  if (N < 2) N = 2;
  const C = (1 - frac) / (1 + frac); // all-pass coefficient for the fractional sample

  const line = new Float32Array(N);
  let lp = 0;
  for (let i = 0; i < N; i++) { lp += bright * (Math.random() * 2 - 1 - lp); line[i] = lp; }
  const off = Math.max(1, Math.round(pick * N)); // comb filter = where along the string it was plucked
  const excitation = line.slice();
  let peak = 1e-6;
  for (let i = 0; i < N; i++) {
    line[i] = excitation[i] - excitation[(i - off + N) % N];
    peak = Math.max(peak, Math.abs(line[i]));
  }
  for (let i = 0; i < N; i++) line[i] /= peak;

  const decay = Math.pow(0.001, 1 / (freq * t60));
  let idx = 0, prev = 0, apx = 0, apy = 0;
  for (let i = 0; i < n; i++) {
    const x = line[idx];
    const avg = 0.5 * (x + prev);
    prev = x;
    const y = C * avg + apx - C * apy;
    apx = avg;
    apy = y;
    line[idx] = y * decay;
    data[i] = x;
    if (++idx >= N) idx = 0;
  }
  return normalise(data, 0.85, Math.floor(sampleRate * 0.05));
}

function normalise(data: Float32Array<ArrayBuffer>, level: number, fade: number): Float32Array<ArrayBuffer> {
  let peak = 1e-6;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  for (let i = 0; i < data.length; i++) {
    const left = data.length - i;
    data[i] *= (level / peak) * (left < fade ? left / fade : 1);
  }
  return data;
}

export type DrumName = 'kick' | 'snare' | 'hihat' | 'tom' | 'floor' | 'crash' | 'ride';
export const DRUM_NAMES: DrumName[] = ['kick', 'snare', 'hihat', 'tom', 'floor', 'crash', 'ride'];

export type KitId = 'studio' | 'electronic' | 'trap' | 'recorded';
export const KITS: Record<KitId, string> = {
  studio: 'Studio', electronic: 'Electronic 808', trap: 'Trap', recorded: 'Acoustic (online)',
};

const KIT_SHAPE = {
  studio: { kick: [130, 48, 0.35], tone: 190, snap: 0.16, tom: [190, 120], metal: 1, hat: 0.05 },
  electronic: { kick: [110, 42, 0.8], tone: 180, snap: 0.2, tom: [230, 140], metal: 1.35, hat: 0.04 },
  trap: { kick: [160, 36, 1.2], tone: 240, snap: 0.11, tom: [260, 165], metal: 1.7, hat: 0.025 },
};

/** One drum hit rendered to samples. */
export function drumSample(sampleRate: number, kit: Exclude<KitId, 'recorded'>, drum: DrumName): Float32Array<ArrayBuffer> {
  const k = KIT_SHAPE[kit];
  const length = {
    kick: k.kick[2] + 0.1, snare: k.snap + 0.15, hihat: k.hat * 4, tom: 0.45, floor: 0.65, crash: 1.6, ride: 1.4,
  }[drum];
  const data = new Float32Array(Math.floor(sampleRate * length));
  let phase = 0, last = 0, hp = 0;
  // inharmonic square waves give cymbals their metallic ring
  const metal = [205, 304, 370, 522, 540, 800].map((f) => f * k.metal * (drum === 'ride' ? 1.5 : 2));

  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate;
    const noise = Math.random() * 2 - 1;
    let s = 0;
    if (drum === 'kick' || drum === 'tom' || drum === 'floor') {
      const [from, to] = drum === 'kick' ? k.kick : drum === 'tom' ? k.tom : [k.tom[1], k.tom[1] * 0.6];
      const freq = to + (from - to) * Math.exp(-t * (drum === 'kick' ? 28 : 14));
      phase += (2 * Math.PI * freq) / sampleRate;
      const decay = drum === 'kick' ? k.kick[2] / 5 : drum === 'tom' ? 0.11 : 0.17;
      s = Math.sin(phase) * Math.exp(-t / decay) + noise * 0.25 * Math.exp(-t / 0.004);
    } else if (drum === 'snare') {
      phase += (2 * Math.PI * k.tone) / sampleRate;
      hp = 0.7 * (hp + noise - last);
      s = hp * Math.exp(-t / (k.snap / 2.5)) + Math.sin(phase) * 0.6 * Math.exp(-t / 0.045);
    } else {
      let square = 0;
      for (const f of metal) square += (t * f) % 1 < 0.5 ? 1 : -1;
      const mix = square / 6 + noise * (drum === 'crash' ? 1.1 : 0.5);
      hp = 0.55 * (hp + mix - last);
      last = mix;
      const env = drum === 'hihat' ? Math.exp(-t / k.hat)
        : drum === 'crash' ? Math.exp(-t / 0.42)
        : 0.55 * Math.exp(-t / 0.5) + 0.45 * Math.exp(-t / 0.02);
      s = hp * env;
    }
    if (drum === 'snare') last = noise;
    data[i] = s;
  }
  const level = { kick: 0.95, snare: 0.8, hihat: 0.45, tom: 0.75, floor: 0.8, crash: 0.55, ride: 0.45 }[drum];
  return normalise(data, level, Math.floor(sampleRate * 0.01));
}
