// Draws the stage: mirrored camera, instruments, effects and (optionally) hand landmarks.
import { coverMirror, lerp } from '../core/geometry';
import { STAGE_H, STAGE_W, type Point } from '../core/types';
import type { Studio } from '../core/Studio';
import type { HandState } from '../gestures/GestureRecognitionEngine';
import type { GuitarString } from '../instruments/GuitarEngine';

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const HAND_COLORS = ['#22d3ee', '#e879f9'];
const STRING_COLORS = ['#ffd166', '#ffc04d', '#ffb0a0', '#c9a7ff', '#8fd3ff', '#8ff0c0'];

interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Pop { x: number; y: number; text: string; t: number; color: string }

export class InstrumentVisualizer {
  private g: CanvasRenderingContext2D;
  private sparks: Spark[] = [];
  private pops: Pop[] = [];
  private last = 0;
  private swell = 0;
  debug = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    canvas.width = STAGE_W;
    canvas.height = STAGE_H;
    this.g = canvas.getContext('2d')!;
  }

  burst(p: Point, color: string, text: string, strength: number, t: number) {
    for (let i = 0; i < 6 + strength * 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 260 * strength;
      this.sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.55, color });
    }
    if (this.sparks.length > 240) this.sparks.splice(0, this.sparks.length - 240);
    this.pops.push({ x: p.x, y: p.y - 18, text, t, color });
    if (this.pops.length > 24) this.pops.shift();
  }

  render(studio: Studio, hands: HandState[], video: HTMLVideoElement | null, level: number, wave: Float32Array, t: number) {
    const g = this.g;
    const dt = Math.min(0.05, t - this.last);
    this.last = t;

    const bg = g.createRadialGradient(640, 260, 80, 640, 360, 820);
    bg.addColorStop(0, '#161b33');
    bg.addColorStop(1, '#05060d');
    g.fillStyle = bg;
    g.fillRect(0, 0, STAGE_W, STAGE_H);
    if (video && video.readyState >= 2) {
      const fit = coverMirror(video.videoWidth, video.videoHeight, STAGE_W, STAGE_H);
      g.save();
      g.translate(STAGE_W, 0);
      g.scale(-1, 1);
      g.globalAlpha = 0.62;
      g.drawImage(video, fit.ox, fit.oy, video.videoWidth * fit.scale, video.videoHeight * fit.scale);
      g.restore();
    }
    // darken the edges so the instruments stand out from the room behind them
    const vignette = g.createRadialGradient(640, 330, 260, 640, 360, 800);
    vignette.addColorStop(0, 'rgba(5,6,13,0)');
    vignette.addColorStop(1, 'rgba(5,6,13,0.82)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, STAGE_W, STAGE_H);
    g.fillStyle = `rgba(99,102,241,${Math.min(0.18, level * 0.6)})`;
    g.fillRect(0, 0, STAGE_W, STAGE_H);
    this.wave(level, wave, t);

    if (studio.active('guitar')) this.guitar(studio, t);
    if (studio.active('drums')) this.drums(studio, t);
    if (studio.active('piano')) this.piano(studio);
    this.effects(dt, t);
    this.hands(hands);
  }

  /** Ribbons across the top that drift when quiet and ripple with whatever is sounding. */
  private wave(level: number, samples: Float32Array, t: number) {
    const { g } = this;
    this.swell += (Math.min(1, level * 4) - this.swell) * 0.18; // rise fast, settle gently
    const mid = 112;
    const ribbons = [['#22d3ee', 1, 0], ['#818cf8', 0.72, 2.1], ['#e879f9', 0.5, 4.2]] as const;
    g.globalCompositeOperation = 'lighter';
    for (const [color, size, phase] of ribbons) {
      g.beginPath();
      for (let i = 0; i <= 128; i++) {
        const u = i / 128;
        const taper = Math.sin(Math.PI * u) ** 1.4;
        const sound = samples[i * 3] ?? 0;
        const y = mid + taper * size * (
          Math.sin(u * 11 + t * 1.6 + phase) * (9 + this.swell * 34) +
          Math.sin(u * 23 - t * 2.3 + phase) * (4 + this.swell * 14) +
          sound * 70);
        if (i) g.lineTo(u * STAGE_W, y);
        else g.moveTo(0, y);
      }
      g.strokeStyle = color + '30';
      g.lineWidth = 9;
      g.stroke();
      g.strokeStyle = color + 'cc';
      g.lineWidth = 2;
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
  }

  private piano(studio: Studio) {
    const { g } = this;
    const { piano } = studio;
    const { x, y, w, h } = piano.rect;
    const target = piano.target;

    // lacquered case with a red felt strip behind the keys
    this.panel(x - 14, y - 16, w + 28, h + 30, 16, 'rgba(10,11,22,0.88)', 'rgba(148,163,255,0.28)');
    g.fillStyle = '#9f1d46';
    g.fillRect(x, y - 6, w, 5);

    for (const black of [false, true]) {
      for (const k of piano.keys) {
        if (k.black !== black) continue;
        const down = piano.isDown(k.midi);
        const wanted = k.midi === target;
        const dy = down ? 4 : 0;
        const [top, bottom] = down ? ['#67e8f9', '#0891b2']
          : wanted ? ['#fde68a', '#f59e0b']
          : piano.hover.has(k.midi) ? ['#e0f7ff', '#8fdcf2']
          : black ? ['#363a55', '#090a12'] : ['rgba(248,250,255,0.93)', 'rgba(203,210,236,0.93)'];
        g.fillStyle = this.shade(k.y, k.y + k.h, top, bottom);
        g.beginPath();
        g.roundRect(k.x + 1.5, k.y + dy, k.w - 3, k.h - dy, black ? [2, 2, 8, 8] : [3, 3, 11, 11]);
        g.fill();
        if (black) { // a highlight makes the key look raised
          g.fillStyle = 'rgba(255,255,255,0.14)';
          g.fillRect(k.x + k.w * 0.22, k.y + dy + 6, k.w * 0.14, k.h - 26);
        } else {
          g.fillStyle = 'rgba(15,23,42,0.18)';
          g.fillRect(k.x + 4, k.y + k.h - 9, k.w - 8, 3);
          this.plain(k.name, k.x + k.w / 2, k.y + k.h - 24, piano.easy ? 24 : 14, down || wanted ? '#06202a' : '#475569');
        }
      }
    }
    if (piano.song) {
      const done = piano.target === null;
      this.text(done ? `${piano.song.name}: complete!` : `${piano.song.name} · play the gold key`, 640, y - 32, 18, '#fbbf24');
    }
  }

  /** Drums and cymbals drawn inside their pads, so what you see is what you can hit. */
  private drums(studio: Studio, t: number) {
    const { g } = this;
    for (const pad of studio.drums.pads) {
      const age = t - pad.hitAt;
      const flash = Math.max(0, 1 - age / 0.25);
      const cx = pad.x + pad.w / 2;
      const rx = pad.w / 2 - 2;
      const cymbal = pad.drum === 'crash' || pad.drum === 'ride' || pad.drum === 'hihat';
      const ry = pad.h * (cymbal ? 0.2 : 0.22);
      const top = pad.y + (cymbal ? pad.h * 0.36 : ry) + flash * 7;
      const oval = (y: number, sx = rx, sy = ry) => { g.beginPath(); g.ellipse(cx, y, sx, sy, 0, 0, Math.PI * 2); };

      if (cymbal) {
        g.strokeStyle = 'rgba(203,213,225,0.55)';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(cx, top); g.lineTo(cx, pad.y + pad.h - 8);
        g.moveTo(cx - 20, pad.y + pad.h); g.lineTo(cx, pad.y + pad.h - 14); g.lineTo(cx + 20, pad.y + pad.h);
        g.stroke();
        g.fillStyle = this.shade(top - ry, top + ry, flash ? '#fff7cc' : '#fde68a', flash ? '#fbbf24' : '#a16207');
        oval(top);
        g.fill();
        g.strokeStyle = 'rgba(120,80,10,0.5)';
        g.lineWidth = 1;
        for (const r of [0.75, 0.5]) { oval(top, rx * r, ry * r); g.stroke(); }
        g.fillStyle = '#fef3c7';
        oval(top - 2, rx * 0.16, ry * 0.24);
        g.fill();
        g.strokeStyle = pad.color;
        g.lineWidth = 2.5;
        oval(top);
        g.stroke();
      } else {
        const bottom = pad.y + pad.h - ry;
        g.fillStyle = this.shade(top, bottom + ry, pad.color + 'ee', pad.color + '55');
        g.beginPath();
        g.ellipse(cx, bottom, rx, ry, 0, 0, Math.PI);
        g.lineTo(cx - rx, top);
        g.lineTo(cx + rx, top);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(226,232,240,0.55)'; // tension rods
        g.lineWidth = 3;
        for (const u of [-0.7, -0.25, 0.25, 0.7]) {
          const edge = Math.sqrt(1 - u * u) * ry;
          g.beginPath();
          g.moveTo(cx + u * rx, top + edge); g.lineTo(cx + u * rx, bottom + edge - 3);
          g.stroke();
        }
        g.fillStyle = this.shade(top - ry, top + ry, '#f8fafc', flash ? pad.color : '#b6bfd6');
        oval(top);
        g.fill();
        g.strokeStyle = pad.color;
        g.lineWidth = 4;
        g.stroke();
      }
      if (flash > 0) {
        g.strokeStyle = `rgba(255,255,255,${flash * 0.75})`;
        g.lineWidth = 2;
        oval(top, rx + age * 130, ry + age * 70);
        g.stroke();
      }
      const ly = cymbal ? pad.y + pad.h * 0.72 : pad.y + pad.h * 0.6;
      this.text(pad.label, cx, ly, 16, '#fff');
    }
  }

  private guitar(studio: Studio, t: number) {
    const { g } = this;
    const { guitar } = studio;
    if (guitar.strings.length > 1) this.soundboard(guitar.strings);
    for (const s of guitar.strings) this.string(s, t, guitar.label(s));
    if (studio.preview) {
      const { a, b } = studio.preview;
      g.setLineDash([10, 8]);
      g.strokeStyle = '#fbbf24';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      g.setLineDash([]);
    }
    if (!guitar.strings.length) this.text('Pinch with both hands and pull apart to stretch a string', 640, 200, 20, '#fbbf24');
  }

  /** A faint wooden board and sound hole behind the strings, following wherever they are. */
  private soundboard(strings: GuitarString[]) {
    const { g } = this;
    const xs = strings.flatMap((s) => [s.a.x, s.b.x]);
    const ys = strings.flatMap((s) => [s.a.y, s.b.y]);
    const x = Math.min(...xs), y = Math.min(...ys) - 26;
    const w = Math.max(...xs) - x, h = Math.max(...ys) + 26 - y;
    this.panel(x, y, w, h, 28, 'rgba(120,70,30,0.2)', 'rgba(251,191,36,0.22)');
    const r = Math.min(w, h) * 0.3;
    for (const [radius, width, color] of [[r, 0, 'rgba(8,6,10,0.45)'], [r + 8, 3, 'rgba(251,191,36,0.3)'], [r + 16, 1, 'rgba(251,191,36,0.2)']] as const) {
      g.beginPath();
      g.arc(x + w / 2, y + h / 2, radius, 0, Math.PI * 2);
      if (width) { g.lineWidth = width; g.strokeStyle = color; g.stroke(); }
      else { g.fillStyle = color; g.fill(); }
    }
  }

  /** A plucked string rings as a sum of its harmonics; pluck position sets their strengths. */
  private string(s: GuitarString, t: number, label: string) {
    const { g } = this;
    const age = t - s.vib.t0;
    const amp = s.vib.amp * Math.exp(-age * 2.2);
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len, ny = -dx / len;
    const color = STRING_COLORS[s.slot];
    const pullAt = 0.5;
    g.beginPath();
    for (let i = 0; i <= 48; i++) {
      const u = i / 48;
      let off = s.pull * (u < pullAt ? u / pullAt : (1 - u) / (1 - pullAt));
      if (amp > 0.3) {
        for (let n = 1; n <= 4; n++) {
          // slowed down from audio rate so the eye can follow it
          off += (amp * 1.4 / (n * n)) * Math.sin(n * Math.PI * s.vib.pos) * Math.sin(n * Math.PI * u) * Math.cos(n * age * 55);
        }
      }
      const x = lerp(s.a.x, s.b.x, u) + nx * off, y = lerp(s.a.y, s.b.y, u) + ny * off;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    // a wide faint stroke under a thin bright one reads as glow, far cheaper than a blur
    const width = 4.4 - s.slot * 0.5; // bass strings are thicker
    g.strokeStyle = color + (amp > 0.5 ? '66' : '2e');
    g.lineWidth = width + (amp > 0.5 ? 10 : 5);
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
    g.fillStyle = color;
    for (const p of [s.a, s.b]) {
      g.beginPath();
      g.arc(p.x, p.y, 7, 0, Math.PI * 2);
      g.fill();
    }
    this.panel(s.a.x - 48, s.a.y - 12, 34, 24, 8, 'rgba(8,9,18,0.85)', color);
    this.plain(label, s.a.x - 31, s.a.y + 1, 13, color);
  }

  private effects(dt: number, t: number) {
    const { g } = this;
    this.sparks = this.sparks.filter((s) => (s.life -= dt) > 0);
    for (const s of this.sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      g.globalAlpha = s.life / 0.55;
      g.fillStyle = s.color;
      g.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    this.pops = this.pops.filter((p) => t - p.t < 0.7);
    for (const p of this.pops) {
      g.globalAlpha = 1 - (t - p.t) / 0.7;
      this.text(p.text, p.x, p.y - (t - p.t) * 60, 20, p.color);
    }
    g.globalAlpha = 1;
  }

  private hands(hands: HandState[]) {
    const { g } = this;
    for (const hand of hands) {
      const color = HAND_COLORS[hand.id];
      if (this.debug) {
        g.strokeStyle = color;
        g.lineWidth = 2;
        for (const [a, b] of BONES) {
          g.beginPath();
          g.moveTo(hand.points[a].x, hand.points[a].y);
          g.lineTo(hand.points[b].x, hand.points[b].y);
          g.stroke();
        }
        g.fillStyle = '#fff';
        for (const p of hand.points) g.fillRect(p.x - 2, p.y - 2, 4, 4);
        this.text(`${hand.side} · ${Math.round(hand.palmVel.y)} px/s ${hand.pinch ? '· pinch' : ''}`, hand.points[0].x, hand.points[0].y + 22, 13, color);
      }
      for (const f of hand.fingers) {
        if (f.index === 0) continue;
        g.beginPath();
        g.arc(f.tip.x, f.tip.y, f.pressed ? 13 : 7, 0, Math.PI * 2);
        g.fillStyle = f.pressed ? color : color + '55';
        g.fill();
        g.strokeStyle = color;
        g.lineWidth = 1.5;
        g.stroke();
      }
      g.strokeStyle = hand.pinch ? '#fbbf24' : 'rgba(251,191,36,0.5)';
      g.lineWidth = hand.pinch ? 4 : 1.5;
      g.beginPath();
      g.arc(hand.cursor.x, hand.cursor.y, hand.pinch ? 10 : 16, 0, Math.PI * 2);
      g.stroke();
    }
  }

  private panel(x: number, y: number, w: number, h: number, r: number, fill: string, line: string) {
    const { g } = this;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = line;
    g.lineWidth = 1.5;
    g.stroke();
  }

  private shade(from: number, to: number, a: string, b: string) {
    const gradient = this.g.createLinearGradient(0, from, 0, to);
    gradient.addColorStop(0, a);
    gradient.addColorStop(1, b);
    return gradient;
  }

  private plain(s: string, x: number, y: number, size: number, color: string) {
    const { g } = this;
    g.font = `700 ${size}px Inter, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(s, x, y);
  }

  private text(s: string, x: number, y: number, size: number, color: string) {
    const { g } = this;
    g.font = `600 ${size}px Inter, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(0,0,0,0.65)';
    g.strokeText(s, x, y);
    g.fillStyle = color;
    g.fillText(s, x, y);
  }
}
