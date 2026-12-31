// Synthetic 21-point hands, fed through the real gesture engine and Studio.
import type { InstrumentAudio } from '../src/audio/AudioEngine';
import { Studio } from '../src/core/Studio';
import { DEFAULT_MAPPING, type Detection, type MappingConfig, type Point3 } from '../src/core/types';
import { GestureRecognitionEngine } from '../src/gestures/GestureRecognitionEngine';

export interface Pose { x: number; y: number; curl?: number[]; pinch?: boolean; side?: 'Left' | 'Right' }

/** (x, y) is where the straight index fingertip is. */
export function hand({ x, y, curl = [], pinch = false, side = 'Right' }: Pose): Detection {
  const p = (dx: number, dy: number, z = 0): Point3 => ({ x: x + dx, y: y + dy, z });
  const points: Point3[] = [p(25, 190)];
  // thumb, well away from the index unless pinching
  points.push(p(-25, 165), p(-55, 140), p(-75, 115), p(-90, 92));
  [0, 30, 58, 84].forEach((dx, i) => {
    const bent = curl.includes(i + 1);
    points.push(p(dx, 90), p(dx, 50));
    points.push(bent ? p(dx, 55, -30) : p(dx, 25), bent ? p(dx, 78, -35) : p(dx, 0));
  });
  if (pinch) {
    points[3] = p(-22, 40);
    points[4] = p(-2, 8);
  }
  return { points, side };
}

export function rig(overrides: Partial<MappingConfig> = {}) {
  const log: string[] = [];
  const audio: InstrumentAudio = {
    noteOn: (m) => log.push(`on:${m}`),
    noteOff: (m) => log.push(`off:${m}`),
    allNotesOff: () => {},
    pluck: (m, _v, _u, muted) => { log.push(muted ? 'chuck' : `pluck:${m}`); return { bend: () => {} }; },
    drum: (d) => log.push(`drum:${d}`),
  };
  const config = { ...structuredClone(DEFAULT_MAPPING), easyPiano: false, ...overrides };
  const gestures = new GestureRecognitionEngine(config);
  const clicked: string[] = [];
  const studio = new Studio(audio, config, { at: () => null, click: (id) => clicked.push(id) });
  let t = 1;
  const frame = (...poses: Pose[]) => {
    t += 1 / 30;
    const { hands, lost } = gestures.update(poses.map(hand), t);
    studio.update(hands, lost, t);
    return hands;
  };
  const hold = (n: number, ...poses: Pose[]) => { for (let i = 0; i < n; i++) frame(...poses); };
  /** Move one or more hands in equal steps, then they stay where they end. */
  const move = (n: number, from: Pose[], to: Pose[]) => {
    for (let i = 1; i <= n; i++) {
      frame(...from.map((a, h) => ({ ...to[h], x: a.x + ((to[h].x - a.x) * i) / n, y: a.y + ((to[h].y - a.y) * i) / n })));
    }
  };
  const sounds = () => log.filter((l) => !l.startsWith('off'));
  return { studio, gestures, log, sounds, frame, hold, move, clicked, now: () => t };
}
