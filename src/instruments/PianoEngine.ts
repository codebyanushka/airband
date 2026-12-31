// A floating keyboard with real white and black keys. Sources (a finger, the mouse,
// a computer key) press and release independently, so chords just work.
import type { InstrumentAudio } from '../audio/AudioEngine';
import { inRect } from '../core/geometry';
import type { Point, Rect } from '../core/types';

export interface PianoKey extends Rect { midi: number; black: boolean; name: string }

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const BLACK = new Set([1, 3, 6, 8, 10]);
export const noteName = (midi: number) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);

// Melodies as semitones above C of the chosen octave (all public domain).
export const SONGS: Record<string, number[]> = {
  'Twinkle Twinkle': [0, 0, 7, 7, 9, 9, 7, 5, 5, 4, 4, 2, 2, 0, 7, 7, 5, 5, 4, 4, 2, 7, 7, 5, 5, 4, 4, 2, 0, 0, 7, 7, 9, 9, 7, 5, 5, 4, 4, 2, 2, 0],
  'Ode to Joy': [4, 4, 5, 7, 7, 5, 4, 2, 0, 0, 2, 4, 4, 2, 2, 4, 4, 5, 7, 7, 5, 4, 2, 0, 0, 2, 4, 2, 0, 0],
  'Happy Birthday': [7, 7, 9, 7, 12, 11, 7, 7, 9, 7, 14, 12, 7, 7, 19, 16, 12, 11, 9, 17, 17, 16, 12, 14, 12],
};

export class PianoEngine {
  keys: PianoKey[] = [];
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  octave = 4;
  readonly octaves = 2;
  easy = false; // one octave only, so every key is twice as wide
  readonly hover = new Set<number>(); // keys a fingertip is over, so players see what will sound
  private held = new Map<string, number>(); // source -> midi
  song: { name: string; position: number } | null = null;
  onNote: (midi: number) => void = () => {};

  constructor(private audio: InstrumentAudio) {}

  layout(rect: Rect) {
    this.releaseAll();
    this.rect = rect;
    // Happy Birthday runs G to G, so the easy keyboard starts where the song does.
    const lowest = this.easy && this.song ? Math.min(...SONGS[this.song.name]) % 12 : 0;
    const base = 12 * (this.octave + 1) + lowest;
    const count = (this.easy ? 1 : this.octaves) * 12 + 1; // ends an octave up
    const whites = Array.from({ length: count }, (_, i) => i).filter((i) => !BLACK.has((base + i) % 12)).length;
    const w = rect.w / whites;
    let white = 0;
    this.keys = [];
    for (let i = 0; i < count; i++) {
      const midi = base + i;
      if (BLACK.has(midi % 12)) {
        // slimmer and shorter on the easy keyboard, so the white keys stay easy to hit
        const bw = w * (this.easy ? 0.42 : 0.66);
        this.keys.push({ midi, black: true, name: noteName(midi), x: rect.x + white * w - bw / 2, y: rect.y, w: bw, h: rect.h * (this.easy ? 0.5 : 0.58) });
      } else {
        this.keys.push({ midi, black: false, name: noteName(midi), x: rect.x + white * w, y: rect.y, w, h: rect.h });
        white++;
      }
    }
  }

  setOctave(octave: number) {
    this.octave = Math.min(6, Math.max(1, octave));
    this.layout(this.rect);
  }

  /** Black keys win where they overlap; a small margin forgives aim above and below. */
  keyAt(p: Point, margin = 0): PianoKey | null {
    const hit = this.keys.find((k) => k.black && inRect(p, k)) ?? this.keys.find((k) => !k.black && inRect(p, k));
    if (hit || !margin || !inRect(p, this.rect, margin)) return hit ?? null;
    const y = Math.min(this.rect.y + this.rect.h - 1, Math.max(this.rect.y + 1, p.y));
    return this.keyAt({ x: Math.min(this.rect.x + this.rect.w - 1, Math.max(this.rect.x, p.x)), y });
  }

  press(source: string, p: Point, velocity: number, margin = 0): PianoKey | null {
    const key = this.keyAt(p, margin);
    if (!key) return null;
    this.pressMidi(source, key.midi, velocity);
    return key;
  }

  pressMidi(source: string, midi: number, velocity: number) {
    this.release(source);
    const already = this.isDown(midi);
    this.held.set(source, midi);
    if (already) return; // another finger is already on this key: no double trigger
    this.audio.noteOn(midi, velocity);
    this.onNote(midi);
    this.advanceSong(midi);
  }

  release(source: string) {
    const midi = this.held.get(source);
    if (midi === undefined) return;
    this.held.delete(source);
    if (!this.isDown(midi)) this.audio.noteOff(midi);
  }

  releaseWhere(prefix: string) {
    for (const source of [...this.held.keys()]) if (source.startsWith(prefix)) this.release(source);
  }

  releaseAll() {
    for (const source of [...this.held.keys()]) this.release(source);
  }

  isDown(midi: number) {
    for (const m of this.held.values()) if (m === midi) return true;
    return false;
  }

  startSong(name: string | null) {
    this.song = name && SONGS[name] ? { name, position: 0 } : null;
    this.layout(this.rect);
  }

  /** The key the guided song wants next. */
  get target(): number | null {
    if (!this.song) return null;
    const note = SONGS[this.song.name][this.song.position];
    return note === undefined ? null : 12 * (this.octave + 1) + note;
  }

  private advanceSong(midi: number) {
    if (this.song && midi === this.target) this.song.position++;
  }
}
