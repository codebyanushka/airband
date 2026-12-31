// Turns raw landmarks into gestures: stable hand identity, smoothing, pinch,
// finger presses and velocities. Knows nothing about instruments or the DOM.
import { clamp, dist, jointAngle } from '../core/geometry';
import type { Detection, MappingConfig, Point, Point3 } from '../core/types';
import { OneEuro } from './oneEuro';

// thumb, index, middle, ring, pinky as [base, middle joint, tip]
const FINGERS = [[2, 3, 4], [5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]] as const;
export const TIPS = [4, 8, 12, 16, 20];

export interface FingerState {
  index: number; // 0 thumb .. 4 pinky
  tip: Point;
  pressed: boolean;
  justPressed: boolean;
  justReleased: boolean;
  strength: number; // 0..1, how fast it struck
  anchor: Point; // where the tip was before it bent: the key the player aimed at
}

export interface HandState {
  id: number; // 0 or 1, stable while the hand is visible
  side: 'Left' | 'Right';
  points: Point3[]; // smoothed
  size: number;
  palm: Point;
  palmVel: Point; // px/s
  indexTip: Point; // lightly smoothed, for strikes (low lag)
  indexVel: Point;
  prevIndexTip: Point;
  prevPalm: Point;
  cursor: Point; // between thumb and index
  pinch: boolean;
  pinchNear: boolean; // thumb and index almost touching: don't treat it as a key press
  pinchDown: boolean;
  pinchUp: boolean;
  fingers: FingerState[];
}

interface FingerMemory {
  pressed: boolean;
  bend: number;
  rest: number; // the joint angle this finger relaxes at
  base: number; // resting height of the tip relative to its knuckle
  anchor: Point;
  anchorAt: number;
  changedAt: number;
}

interface Slot {
  seen: number;
  filters: OneEuro[];
  wrist: Point;
  side: 'Left' | 'Right';
  sideVote: number;
  pinch: boolean;
  pinchCount: number;
  fingers: FingerMemory[] | null;
  state: HandState | null;
}

const LOST_AFTER = 0.2; // seconds
const DEBOUNCE = 0.07; // minimum seconds between changes of one finger

export class GestureRecognitionEngine {
  private slots: (Slot | null)[] = [null, null];

  constructor(private config: MappingConfig) {}

  reset() { this.slots = [null, null]; }

  /** @param t seconds. Returns visible hands plus the ids that just disappeared. */
  update(detections: Detection[], t: number): { hands: HandState[]; lost: number[] } {
    // The tracker occasionally reports one hand twice.
    const found: Detection[] = [];
    for (const d of detections) {
      if (!found.some((e) => dist(e.points[0], d.points[0]) < 60 && dist(e.points[8], d.points[8]) < 60)) found.push(d);
    }
    found.length = Math.min(found.length, 2);

    // Match each detection to the nearest existing hand, so identity survives label flicker.
    const pairs: { d: number; s: number; cost: number }[] = [];
    found.forEach((det, d) => this.slots.forEach((slot, s) => {
      if (slot) pairs.push({ d, s, cost: dist(det.points[0], slot.wrist) });
    }));
    pairs.sort((a, b) => a.cost - b.cost);
    const bySlot: (Detection | null)[] = [null, null];
    const used = new Set<number>();
    for (const p of pairs) {
      if (used.has(p.d) || bySlot[p.s] || p.cost > 400) continue;
      bySlot[p.s] = found[p.d];
      used.add(p.d);
    }
    const lost: number[] = [];
    found.forEach((det, d) => {
      if (used.has(d)) return;
      let s = this.slots.findIndex((slot, i) => !slot && !bySlot[i]);
      if (s < 0) s = bySlot.findIndex((x) => !x);
      if (s < 0) return;
      if (this.slots[s]) lost.push(s);
      this.slots[s] = {
        seen: t, filters: [], wrist: det.points[0], side: det.side, sideVote: 0,
        pinch: false, pinchCount: 0, fingers: null, state: null,
      };
      bySlot[s] = det;
    });

    const hands: HandState[] = [];
    this.slots.forEach((slot, id) => {
      if (!slot) return;
      const det = bySlot[id];
      if (det) hands.push(this.updateHand(slot, id, det, t));
      else if (t - slot.seen > LOST_AFTER) {
        this.slots[id] = null;
        lost.push(id);
      }
    });
    return { hands, lost };
  }

  private updateHand(slot: Slot, id: number, det: Detection, t: number): HandState {
    const prev = slot.state;
    const dt = prev ? Math.max(t - slot.seen, 1 / 120) : 1 / 30;
    slot.seen = t;
    slot.wrist = det.points[0];

    // Handedness only flips after several frames that disagree.
    if (det.side !== slot.side) {
      if (++slot.sideVote > 6) { slot.side = det.side; slot.sideVote = 0; }
    } else slot.sideVote = 0;

    if (!slot.filters.length) slot.filters = Array.from({ length: 63 }, () => new OneEuro());
    const points = det.points.map((p, i) => ({
      x: slot.filters[i * 3].filter(p.x, dt),
      y: slot.filters[i * 3 + 1].filter(p.y, dt),
      z: slot.filters[i * 3 + 2].filter(p.z, dt),
    }));

    const size = Math.max(dist(points[0], points[9]), dist(points[5], points[17]) * 1.25, 30);
    const palm = { x: det.points[9].x, y: det.points[9].y };
    const indexTip = prev
      ? { x: (prev.indexTip.x + 2 * det.points[8].x) / 3, y: (prev.indexTip.y + 2 * det.points[8].y) / 3 }
      : { x: det.points[8].x, y: det.points[8].y };
    const velocity = (now: Point, was: Point | undefined): Point =>
      was ? { x: (now.x - was.x) / dt, y: (now.y - was.y) / dt } : { x: 0, y: 0 };
    const palmVel = velocity(palm, prev?.palm);
    const indexVel = velocity(indexTip, prev?.indexTip);

    // Pinch with hysteresis and a two-frame debounce.
    // 3D distance: seen side-on, the thumb can sit "on" the index in 2D without touching it.
    const ratio = Math.hypot(dist(points[4], points[8]), points[4].z - points[8].z) / size;
    const sens = this.config.pinchSensitivity;
    const want = slot.pinch ? ratio < 0.46 * sens : ratio < 0.28 * sens;
    let pinchDown = false;
    let pinchUp = false;
    if (want !== slot.pinch) {
      if (++slot.pinchCount >= 2) {
        slot.pinch = want;
        slot.pinchCount = 0;
        pinchDown = want;
        pinchUp = !want;
      }
    } else slot.pinchCount = 0;
    const pinchNear = slot.pinch || ratio < 0.33 * sens;

    const fingers = this.updateFingers(slot, points, size, pinchNear, dt, t);

    slot.state = {
      id, side: slot.side, points, size, palm, palmVel, indexTip, indexVel,
      prevIndexTip: prev?.indexTip ?? indexTip,
      prevPalm: prev?.palm ?? palm,
      cursor: { x: (points[4].x + points[8].x) / 2, y: (points[4].y + points[8].y) / 2 },
      pinch: slot.pinch, pinchNear, pinchDown, pinchUp, fingers,
    };
    return slot.state;
  }

  private updateFingers(slot: Slot, points: Point3[], size: number, pinchNear: boolean, dt: number, t: number): FingerState[] {
    const sens = this.config.pianoSensitivity;
    const gesture = this.config.pressGesture;
    const first = !slot.fingers;
    slot.fingers ??= FINGERS.map(([base, mid, tip]) => ({
      pressed: false,
      bend: jointAngle(points[base], points[mid], points[tip]),
      rest: jointAngle(points[base], points[mid], points[tip]),
      base: (points[tip].y - points[base].y) / size,
      anchor: { x: points[tip].x, y: points[tip].y },
      anchorAt: t,
      changedAt: -1,
    }));

    return FINGERS.map(([base, mid, tip], i) => {
      const m = slot.fingers![i];
      const bend = jointAngle(points[base], points[mid], points[tip]);
      const rel = (points[tip].y - points[base].y) / size; // negative when the finger points up
      const drop = rel - m.base; // how far the tip has tapped downwards
      const bendSpeed = first ? 0 : (m.bend - bend) / dt; // deg/s, positive while closing
      m.bend = bend;

      // A curl is a change from how this finger normally rests, so relaxed or
      // side-on hands don't hold keys down just by looking bent.
      const bent = m.rest - bend; // degrees closed past rest
      const curled = gesture !== 'tap' && (m.pressed ? bent > 14 / sens && bend < 168 : bent > 28 / sens);
      const tapped = gesture !== 'curl' && drop > (m.pressed ? 0.1 : 0.24) / sens;
      // Thumbs barely bend at the joint and pinches bend the index, so both are gated.
      const blocked = first || (i === 0 && !this.config.thumbPlaysPiano) || (pinchNear && i <= 1);
      const want = !blocked && (curled || tapped);

      let justPressed = false;
      let justReleased = false;
      if (want !== m.pressed && t - m.changedAt >= DEBOUNCE) {
        m.pressed = want;
        m.changedAt = t;
        justPressed = want;
        justReleased = !want;
      }

      if (!m.pressed) m.rest += (bend - m.rest) * clamp(dt * (bend > m.rest ? 12 : 1.5), 0, 1);
      // The resting height follows the hand slowly, and faster when the finger extends.
      if (!m.pressed) m.base += (rel - m.base) * clamp(dt * (rel < m.base ? 12 : 2.5), 0, 1);
      const tipPoint = { x: points[tip].x, y: points[tip].y };
      if (!m.pressed && m.rest - bend < 8 && drop < 0.1) {
        m.anchor = tipPoint;
        m.anchorAt = t;
      }

      return {
        index: i,
        tip: tipPoint,
        pressed: m.pressed,
        justPressed,
        justReleased,
        strength: clamp(Math.max(bendSpeed / 500, (drop * 2) / 1), 0.15, 1),
        anchor: t - m.anchorAt < 0.3 ? m.anchor : tipPoint,
      };
    });
  }
}
