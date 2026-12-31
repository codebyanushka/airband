// Strings stretched in the air. Top string is the lowest, as on a held guitar.
// The crossing test and pull-to-bend are adapted from Music Maker
// (c) 2026 Hashem Al-Ghaili, MIT. See LICENSES/.
import type { InstrumentAudio, PluckVoice } from '../audio/AudioEngine';
import { clamp, dist, lerp } from '../core/geometry';
import type { Point, Rect } from '../core/types';
import { noteName } from './PianoEngine';

export const TUNINGS: Record<string, number[]> = {
  'Standard (EADGBE)': [40, 45, 50, 55, 59, 64],
  'Drop D': [38, 45, 50, 55, 59, 64],
  'Half step down': [39, 44, 49, 54, 58, 63],
  'Open G': [38, 43, 50, 55, 59, 62],
  'Open D': [38, 45, 50, 54, 57, 62],
  'DADGAD': [38, 45, 50, 55, 57, 62],
};

// pitch classes with the root first; null = open strings
export const CHORDS: Record<string, number[] | null> = {
  Open: null,
  C: [0, 4, 7], G: [7, 11, 2], Am: [9, 0, 4], F: [5, 9, 0],
  D: [2, 6, 9], Em: [4, 7, 11], E: [4, 8, 11], A: [9, 1, 4], Dm: [2, 5, 9],
};

/**
 * Fret for each string so any tuning can play any chord: the lowest fret that gives a chord tone.
 * Strings below the first one that can play the root are muted, so the root sits in the bass.
 */
export function voiceChord(tuning: number[], chord: number[] | null): (number | null)[] {
  if (!chord) return tuning.map(() => 0);
  const lowest = (open: number, wanted: number[]) => {
    for (let fret = 0; fret <= 4; fret++) if (wanted.includes((open + fret) % 12)) return fret;
    return null;
  };
  let rooted = false;
  return tuning.map((open, i) => {
    if (!rooted) {
      const fret = lowest(open, [chord[0]]);
      // only look for a bass root on the three lowest strings
      if (fret !== null) { rooted = true; return fret; }
      if (i < 2) return null;
      rooted = true;
    }
    return lowest(open, chord);
  });
}

export interface GuitarString {
  id: number;
  a: Point;
  b: Point;
  slot: number; // position in the tuning, 0 = lowest
  vib: { amp: number; t0: number; pos: number };
  pull: number; // sideways pull in px while pinched
  track: Map<string, { side: number; d: number; p: Point; t: number }>;
  last: Map<string, number>;
  voice: PluckVoice | null;
  born: number;
}

export type Grip =
  | { kind: 'end'; string: GuitarString; end: 'a' | 'b' }
  | { kind: 'body'; string: GuitarString; u: number }
  | { kind: 'free' };

export const MIN_LENGTH = 140;
const PULL_MAX = 90;

export class GuitarEngine {
  strings: GuitarString[] = [];
  tuningName = 'Standard (EADGBE)';
  chord = 'Open';
  private nextId = 1;
  onPluck: (s: GuitarString, at: Point, label: string, velocity: number) => void = () => {};

  constructor(private audio: InstrumentAudio) {}

  get tuning() { return TUNINGS[this.tuningName]; }

  setTuning(name: string) { if (TUNINGS[name]) this.tuningName = name; }
  setChord(name: string) { if (name in CHORDS) this.chord = name; }

  midiFor(s: GuitarString): { midi: number; muted: boolean } {
    const fret = voiceChord(this.tuning, CHORDS[this.chord])[s.slot];
    return { midi: this.tuning[s.slot] + (fret ?? 0), muted: fret === null };
  }

  label(s: GuitarString) {
    const { midi, muted } = this.midiFor(s);
    return muted ? '×' : noteName(midi);
  }

  addString(p: Point, q: Point, t: number): GuitarString | null {
    if (dist(p, q) < MIN_LENGTH || this.strings.length >= 6) return null;
    const [a, b] = p.x <= q.x ? [p, q] : [q, p];
    const s: GuitarString = {
      id: this.nextId++, a: { ...a }, b: { ...b }, slot: 0, vib: { amp: 0, t0: 0, pos: 0.5 },
      pull: 0, track: new Map(), last: new Map(), voice: null, born: t,
    };
    this.strings.push(s);
    this.order();
    return s;
  }

  /** Six strings at once, filling a rectangle. */
  layStrings(area: Rect, t: number) {
    this.strings = [];
    for (let i = 0; i < 6; i++) {
      const y = area.y + (area.h * i) / 5;
      this.addString({ x: area.x, y }, { x: area.x + area.w, y }, t - 1);
    }
  }

  remove(s: GuitarString) {
    this.strings = this.strings.filter((x) => x !== s);
    this.order();
  }

  clear() { this.strings = []; }

  private order() {
    this.strings.sort((m, n) => m.a.y + m.b.y - (n.a.y + n.b.y));
    this.strings.forEach((s, i) => (s.slot = i));
  }

  pluck(s: GuitarString, u: number, velocity: number, t: number) {
    const { midi, muted } = this.midiFor(s);
    s.voice = this.audio.pluck(midi, velocity, u, muted);
    s.vib = { amp: muted ? 4 : 7 + 18 * velocity, t0: t, pos: clamp(u, 0.08, 0.92) };
    const at = { x: lerp(s.a.x, s.b.x, u), y: lerp(s.a.y, s.b.y, u) };
    this.onPluck(s, at, this.label(s), velocity);
  }

  /** A fingertip at `p`. A string sounds when the tip passes from one side of it to the other. */
  sweep(pointer: string, p: Point, t: number) {
    for (const s of this.strings) {
      const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
      const len2 = dx * dx + dy * dy;
      const d = ((p.x - s.a.x) * dy - (p.y - s.a.y) * dx) / Math.sqrt(len2);
      if (Math.abs(d) < 3) continue; // dead band absorbs tracking jitter
      const side = d > 0 ? 1 : -1;
      const prev = s.track.get(pointer);
      s.track.set(pointer, { side, d, p: { ...p }, t });
      if (!prev || prev.side === side || t - prev.t > 0.4 || dist(prev.p, p) > 420 || t - s.born < 0.35) continue;
      const k = prev.d / (prev.d - d);
      const x = lerp(prev.p.x, p.x, k), y = lerp(prev.p.y, p.y, k);
      const u = ((x - s.a.x) * dx + (y - s.a.y) * dy) / len2;
      if (u < 0 || u > 1 || t - (s.last.get(pointer) ?? -1) < 0.09) continue;
      s.last.set(pointer, t);
      const speed = dist(prev.p, p) / Math.max(t - prev.t, 0.008);
      this.pluck(s, u, clamp(0.3 + speed / 2600, 0.3, 1), t);
    }
  }

  forget(prefix: string) {
    for (const s of this.strings) for (const key of [...s.track.keys()]) if (key.startsWith(prefix)) s.track.delete(key);
  }

  /** What a pinch at `p` takes hold of. */
  gripAt(p: Point): Grip {
    for (const s of this.strings) {
      for (const end of ['a', 'b'] as const) if (dist(p, s[end]) < 34) return { kind: 'end', string: s, end };
    }
    let best: Grip = { kind: 'free' };
    let bestDist = 20;
    for (const s of this.strings) {
      const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
      const u = ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy);
      if (u < 0.06 || u > 0.94) continue;
      const d = dist(p, { x: s.a.x + dx * u, y: s.a.y + dy * u });
      if (d < bestDist) { bestDist = d; best = { kind: 'body', string: s, u }; }
    }
    return best;
  }

  drag(grip: Grip, p: Point) {
    if (grip.kind === 'end') grip.string[grip.end] = { ...p };
    if (grip.kind === 'body') {
      const s = grip.string;
      const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
      s.pull = clamp(((p.x - s.a.x) * dy - (p.y - s.a.y) * dx) / Math.hypot(dx, dy), -PULL_MAX, PULL_MAX);
      s.voice?.bend((Math.abs(s.pull) / PULL_MAX) * 200);
    }
  }

  releaseGrip(grip: Grip, t: number) {
    if (grip.kind === 'end') {
      const s = grip.string;
      if (dist(s.a, s.b) < MIN_LENGTH / 2) this.remove(s);
      else {
        if (s.a.x > s.b.x) [s.a, s.b] = [s.b, s.a];
        s.track.clear();
        this.order();
      }
    }
    if (grip.kind === 'body') {
      const s = grip.string;
      const pulled = Math.abs(s.pull);
      s.pull = 0;
      s.voice?.bend(0, 0.02);
      s.track.clear();
      if (pulled >= 14) this.pluck(s, grip.u, clamp(0.35 + pulled / PULL_MAX, 0.35, 1), t);
    }
  }
}
