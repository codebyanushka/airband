// The conductor: lays instruments out for each mode and decides which instrument a
// gesture belongs to. No DOM, so the arbitration rules are unit tested.
//
// Arbitration, in order:
//  1. A pinching hand never presses keys or strums. If the pinch has hold of a button or a
//     string it does nothing else; an empty pinch can still hit pads (a drummer's stick grip).
//  2. A fast downward movement of the palm over the pads is a drum strike. That hand is then
//     locked out of the piano and strings for a moment, so the follow-through plays nothing.
//  3. A finger press counts for the piano only if it was aimed inside the keyboard and the palm
//     is not swinging.
//  4. Open fingertips pluck strings, except where the keyboard or a pad is.
//  5. Each instrument can be limited to one hand in the mapping screen.
import type { InstrumentAudio } from '../audio/AudioEngine';
import { TIPS, type HandState } from '../gestures/GestureRecognitionEngine';
import { DrumEngine, padRow } from '../instruments/DrumEngine';
import { GuitarEngine, type Grip } from '../instruments/GuitarEngine';
import { PianoEngine } from '../instruments/PianoEngine';
import { clamp, dist, inRect } from './geometry';
import type { InstrumentId, MappingConfig, Mode, Point, Rect } from './types';

type PinchIntent =
  | { kind: 'string'; grip: Grip; at: number; start: Point }
  | { kind: 'create' }
  | { kind: 'button'; id: string; start: Point }
  | { kind: 'none' };

export interface ButtonHost {
  /** An on-screen button under this stage point, or null. */
  at(p: Point): string | null;
  click(id: string): void;
}

const STRIKE_LOCK = 0.22; // seconds
const KEY_MARGIN = 34;
const DIP_REACH = 70; // how far above the keys a dip still counts
const DIP_SPEED = 230; // px/s

export class Studio {
  mode: Mode = 'piano';
  readonly piano: PianoEngine;
  readonly guitar: GuitarEngine;
  readonly drums: DrumEngine;
  guitarArea: Rect = { x: 240, y: 190, w: 800, h: 300 };
  preview: { a: Point; b: Point } | null = null;
  private pinches = new Map<number, PinchIntent>();
  private lockedUntil = new Map<number, number>();
  private dipped = new Set<number>(); // hands whose finger is down on a key (easy piano)

  constructor(audio: InstrumentAudio, readonly config: MappingConfig, private buttons: ButtonHost) {
    this.piano = new PianoEngine(audio);
    this.guitar = new GuitarEngine(audio);
    this.drums = new DrumEngine(audio);
    this.setMode('piano', 0);
  }

  active(id: InstrumentId) {
    return this.mode === id || (this.mode === 'all' && this.config.enabled[id]);
  }

  setMode(mode: Mode, t: number) {
    const hadFullSet = this.guitar.strings.length === 6;
    this.mode = mode;
    this.reset();
    const all = mode === 'all';
    const swap = this.config.swapSides;
    this.piano.easy = this.config.easyPiano;
    this.piano.layout(all ? { x: 40, y: 455, w: 1200, h: 175 } : { x: 40, y: 340, w: 1200, h: 240 });
    this.drums.pads = all
      ? padRow({ x: swap ? 660 : 30, y: 235, w: 590, h: 125 }, ['crash', 'hihat', 'snare', 'kick', 'tom'], [50, 10, 0, 0, 30])
      : padRow({ x: 30, y: 380, w: 1220, h: 160 }, ['crash', 'hihat', 'snare', 'kick', 'tom', 'floor', 'ride'], [130, 50, 10, 0, 40, 30, 110]);
    this.drums.sensitivity = this.config.drumSensitivity;

    const area = all ? { x: swap ? 60 : 700, y: 150, w: 520, h: 240 } : { x: 240, y: 190, w: 800, h: 300 };
    // Keep strings the player made; re-lay only a full set that still needs to move.
    const moved = area.x !== this.guitarArea.x || area.w !== this.guitarArea.w;
    this.guitarArea = area;
    if (this.active('guitar') && (!this.guitar.strings.length || (moved && hadFullSet))) this.guitar.layStrings(area, t);
  }

  reset() {
    this.piano.releaseAll();
    this.piano.hover.clear();
    this.dipped.clear();
    this.pinches.clear();
    this.preview = null;
    this.lockedUntil.clear();
  }

  private allows(id: InstrumentId, hand: HandState) {
    const rule = this.config.hand[id];
    return this.active(id) && (rule === 'any' || rule === hand.side.toLowerCase());
  }

  update(hands: HandState[], lost: number[], t: number) {
    for (const id of lost) this.drop(id, t);
    this.drums.sensitivity = this.config.drumSensitivity;

    for (const hand of hands) {
      if (hand.pinchDown) this.pinchStart(hand, t);
      if (hand.pinch) this.pinchMove(hand);
      if (hand.pinchUp) this.pinchEnd(hand, hands, t);
    }
    this.stretch(hands);
    this.piano.hover.clear();
    for (const hand of hands) this.play(hand, t);
  }

  private drop(id: number, t: number) {
    this.piano.releaseWhere(`h${id}-`);
    this.dipped.delete(id);
    this.guitar.forget(`h${id}-`);
    this.drums.forget(id);
    const intent = this.pinches.get(id);
    if (intent?.kind === 'string') this.guitar.releaseGrip(intent.grip, t);
    if (intent?.kind === 'create') this.preview = null;
    this.pinches.delete(id);
    this.lockedUntil.delete(id);
  }

  private pinchStart(hand: HandState, t: number) {
    this.piano.releaseWhere(`h${hand.id}-`);
    this.guitar.forget(`h${hand.id}-`);
    const button = this.buttons.at(hand.cursor);
    let intent: PinchIntent = { kind: 'none' };
    if (button) intent = { kind: 'button', id: button, start: { ...hand.cursor } };
    else if (this.allows('guitar', hand)) {
      intent = { kind: 'string', grip: this.guitar.gripAt(hand.cursor), at: t, start: { ...hand.cursor } };
    }
    this.pinches.set(hand.id, intent);
  }

  private pinchMove(hand: HandState) {
    const intent = this.pinches.get(hand.id);
    if (intent?.kind === 'string') this.guitar.drag(intent.grip, hand.cursor);
  }

  /** Both hands pinching in open air: a string is being stretched between them. */
  private stretch(hands: HandState[]) {
    const open = hands.filter((h) => {
      const i = this.pinches.get(h.id);
      return h.pinch && (i?.kind === 'create' || (i?.kind === 'string' && i.grip.kind === 'free'));
    });
    if (open.length === 2) {
      for (const h of open) this.pinches.set(h.id, { kind: 'create' });
      this.preview = { a: { ...open[0].cursor }, b: { ...open[1].cursor } };
    }
  }

  private pinchEnd(hand: HandState, hands: HandState[], t: number) {
    const intent = this.pinches.get(hand.id);
    this.pinches.delete(hand.id);
    this.lockedUntil.set(hand.id, t + 0.15); // opening the fingers must not pluck or press
    if (!intent) return;
    if (intent.kind === 'button' && dist(intent.start, hand.cursor) < 70) this.buttons.click(intent.id);
    if (intent.kind === 'string') this.guitar.releaseGrip(intent.grip, t);
    if (intent.kind === 'create') {
      if (this.preview) this.guitar.addString(this.preview.a, this.preview.b, t);
      this.preview = null;
      for (const h of hands) if (this.pinches.get(h.id)?.kind === 'create') this.pinches.set(h.id, { kind: 'none' });
    }
  }

  /**
   * Easy piano: any quick downward movement of the index fingertip over the keys plays one,
   * whether the finger bent or the whole hand bobbed. Lifting lets it go.
   */
  private dip(hand: HandState, swinging: boolean) {
    const source = `h${hand.id}-1`;
    const { x: vx, y: vy } = hand.indexVel;
    const speed = DIP_SPEED / this.config.pianoSensitivity;
    // In All mode the strings and drums sit just above the keys, so reach stays tight there.
    const reach = this.mode === 'all' ? 12 : DIP_REACH;
    const over = inRect(hand.indexTip, this.piano.rect, reach);
    if (this.dipped.has(hand.id)) {
      if (vy < -speed * 0.4 || !over) {
        this.piano.release(source);
        this.dipped.delete(hand.id);
      }
    } else if (over && !swinging && !hand.pinch && vy > speed && vy > Math.abs(vx)) {
      const velocity = clamp(0.35 + vy / 1400, 0.35, 1);
      if (this.piano.press(source, hand.indexTip, velocity, reach)) this.dipped.add(hand.id);
    }
  }

  private play(hand: HandState, t: number) {
    const id = `h${hand.id}-`;
    const easy = this.config.easyPiano;
    if (!easy) for (const f of hand.fingers) if (f.justReleased) this.piano.release(id + f.index);
    if (this.allows('piano', hand)) {
      for (const i of easy ? [1] : [1, 2, 3, 4]) {
        const f = hand.fingers[i];
        const key = inRect(f.tip, this.piano.rect, KEY_MARGIN) && this.piano.keyAt(f.tip, KEY_MARGIN);
        if (key) this.piano.hover.add(key.midi);
      }
    }
    const intent = this.pinches.get(hand.id);
    const holding = intent?.kind === 'button' || intent?.kind === 'create'
      || (intent?.kind === 'string' && intent.grip.kind !== 'free');
    if (holding) return;

    if (this.allows('drums', hand)) {
      const palm = this.config.drumPoint === 'palm';
      const pad = this.drums.strike(hand.id, {
        from: palm ? hand.prevPalm : hand.prevIndexTip,
        to: palm ? hand.palm : hand.indexTip,
        speedY: palm ? hand.palmVel.y : hand.indexVel.y,
        palmSpeedY: hand.palmVel.y,
      }, t);
      if (pad) {
        this.lockedUntil.set(hand.id, t + STRIKE_LOCK);
        this.piano.releaseWhere(id);
      }
    }
    if (hand.pinch) return;
    if ((this.lockedUntil.get(hand.id) ?? 0) > t) {
      this.guitar.forget(id);
      return;
    }

    const swinging = this.active('drums') && hand.palmVel.y > this.drums.minSpeed * 0.7;
    if (this.allows('piano', hand) && easy) this.dip(hand, swinging);
    else if (this.allows('piano', hand) && !swinging) {
      for (const f of hand.fingers) {
        if (f.justPressed && inRect(f.anchor, this.piano.rect, KEY_MARGIN)) {
          this.piano.press(id + f.index, f.anchor, 0.25 + 0.75 * f.strength, KEY_MARGIN);
        }
      }
    }

    if (this.allows('guitar', hand)) {
      for (const i of this.config.pluckAllFingers ? [1, 2, 3, 4] : [1]) {
        const tip = hand.points[TIPS[i]];
        const busy = (this.active('piano') && inRect(tip, this.piano.rect)) || (this.active('drums') && this.drums.padAt(tip));
        if (busy) this.guitar.forget(id + i);
        else this.guitar.sweep(id + i, tip, t);
      }
    }
  }
}
