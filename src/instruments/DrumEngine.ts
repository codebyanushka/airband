// Pads are struck by a fast downward movement of the whole hand. The downward-strike
// idea follows Cerberus Air Drum Studio (MIT, see LICENSES/); speed is measured in
// px/s rather than per frame, and each hand must slow down before it can hit again.
import type { InstrumentAudio } from '../audio/AudioEngine';
import type { DrumName } from '../audio/synthesis';
import { clamp, inRect } from '../core/geometry';
import type { Point, Rect } from '../core/types';

export interface Pad extends Rect { drum: DrumName; label: string; color: string; hitAt: number }

const PADS: Record<DrumName, [string, string]> = {
  crash: ['Crash', '#60a5fa'], hihat: ['Hi-Hat', '#4ade80'], snare: ['Snare', '#fb923c'],
  kick: ['Kick', '#f43f5e'], tom: ['Tom', '#c4b5fd'], floor: ['Floor', '#a78bfa'], ride: ['Ride', '#fcd34d'],
};

/** No pad sits above another, so a downward swing can only reach the pad it aims at. */
export function padRow(area: Rect, drums: DrumName[], lift: number[]): Pad[] {
  const gap = 10;
  const w = (area.w - gap * (drums.length - 1)) / drums.length;
  return drums.map((drum, i) => ({
    drum, label: PADS[drum][0], color: PADS[drum][1], hitAt: -10,
    x: area.x + i * (w + gap), y: area.y - (lift[i] ?? 0), w, h: area.h,
  }));
}

export interface Strike {
  from: Point;
  to: Point;
  speedY: number; // px/s of the striking point, positive = down
  palmSpeedY: number; // px/s of the palm: a finger twitch moves the tip but not the palm
}

export class DrumEngine {
  pads: Pad[] = [];
  private armed = new Map<number, boolean>();
  private lastHit = new Map<string, number>();
  sensitivity = 1;
  onHit: (pad: Pad, velocity: number) => void = () => {};

  constructor(private audio: InstrumentAudio) {}

  get minSpeed() { return 620 / this.sensitivity; }

  padAt(p: Point): Pad | null {
    return this.pads.find((pad) => inRect(p, pad)) ?? null;
  }

  /** Feed every frame for every hand. Returns the pad hit on this frame, if any. */
  strike(hand: number, s: Strike, t: number): Pad | null {
    const min = this.minSpeed;
    if (s.speedY < min * 0.3) { this.armed.set(hand, true); return null; }
    if (s.speedY < min || s.palmSpeedY < min * 0.3 || this.armed.get(hand) === false) return null;
    // sample along the movement so a fast swing cannot skip over a pad
    let pad: Pad | null = null;
    for (let i = 1; i <= 4 && !pad; i++) {
      pad = this.padAt({ x: s.from.x + ((s.to.x - s.from.x) * i) / 4, y: s.from.y + ((s.to.y - s.from.y) * i) / 4 });
    }
    if (!pad) return null;
    this.armed.set(hand, false);
    const key = `${hand}:${pad.drum}`;
    if (t - (this.lastHit.get(key) ?? -1) < 0.09) return null;
    this.lastHit.set(key, t);
    this.hit(pad, clamp(0.35 + ((s.speedY - min) / (min * 3)) * 0.65, 0.35, 1), t);
    return pad;
  }

  hit(pad: Pad, velocity: number, t: number) {
    pad.hitAt = t;
    this.audio.drum(pad.drum, velocity);
    this.onHit(pad, velocity);
  }

  forget(hand: number) { this.armed.delete(hand); }
}
