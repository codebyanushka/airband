export interface Point { x: number; y: number }
export interface Point3 extends Point { z: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** The virtual stage every engine works in: mirrored, 16:9, independent of screen size. */
export const STAGE_W = 1280;
export const STAGE_H = 720;

export type InstrumentId = 'piano' | 'guitar' | 'drums';
export type Mode = InstrumentId | 'all';
export type HandRule = 'any' | 'left' | 'right';
export type PressGesture = 'either' | 'curl' | 'tap';

export interface MappingConfig {
  easyPiano: boolean; // one octave of big keys, played by dipping an index finger
  enabled: Record<InstrumentId, boolean>; // used by All Instruments mode
  hand: Record<InstrumentId, HandRule>;
  pressGesture: PressGesture;
  pianoSensitivity: number; // 0.5 .. 1.5, higher = lighter touch
  drumSensitivity: number; // 0.5 .. 1.5, higher = softer strikes count
  pinchSensitivity: number; // 0.6 .. 1.6, higher = fingers need not touch
  pluckAllFingers: boolean;
  thumbPlaysPiano: boolean;
  drumPoint: 'index' | 'palm';
  swapSides: boolean; // All mode: guitar left, drums right
}

export const DEFAULT_MAPPING: MappingConfig = {
  easyPiano: true,
  enabled: { piano: true, guitar: true, drums: true },
  hand: { piano: 'any', guitar: 'any', drums: 'any' },
  pressGesture: 'either',
  pianoSensitivity: 1,
  drumSensitivity: 1,
  pinchSensitivity: 1,
  pluckAllFingers: false,
  thumbPlaysPiano: false,
  drumPoint: 'index',
  swapSides: false,
};

/** One hand as the tracker reports it, already mirrored into stage pixels. */
export interface Detection {
  points: Point3[]; // 21 landmarks
  side: 'Left' | 'Right'; // the player's own hand
}
