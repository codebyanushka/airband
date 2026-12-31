import type { Point, Point3, Rect } from './types';

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export const inRect = (p: Point, r: Rect, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

/** Angle in degrees at `joint`, measured in 3D so hand tilt does not look like bending. */
export function jointAngle(a: Point3, joint: Point3, b: Point3): number {
  const ux = a.x - joint.x, uy = a.y - joint.y, uz = a.z - joint.z;
  const vx = b.x - joint.x, vy = b.y - joint.y, vz = b.z - joint.z;
  const n = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1;
  return (Math.acos(clamp((ux * vx + uy * vy + uz * vz) / n, -1, 1)) * 180) / Math.PI;
}

/** Where a camera frame lands on the stage with "cover" scaling, mirrored like a mirror. */
export function coverMirror(videoW: number, videoH: number, stageW: number, stageH: number) {
  const scale = Math.max(stageW / videoW, stageH / videoH);
  const ox = (stageW - videoW * scale) / 2;
  const oy = (stageH - videoH * scale) / 2;
  return {
    scale, ox, oy,
    map: (p: Point3): Point3 => ({
      x: stageW - (p.x * videoW * scale + ox),
      y: p.y * videoH * scale + oy,
      z: p.z * videoW * scale,
    }),
  };
}
