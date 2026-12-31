import { describe, expect, it } from 'vitest';
import { drumSample, DRUM_NAMES, midiHz, pluckedString } from '../src/audio/synthesis';
import { CHORDS, TUNINGS, voiceChord } from '../src/instruments/GuitarEngine';
import { PianoEngine, SONGS } from '../src/instruments/PianoEngine';
import { encodeWav } from '../src/recording/RecordingEngine';
import { rig } from './hands';

const centre = (k: { x: number; y: number; w: number; h: number }) => ({ x: k.x + k.w / 2, y: k.y + k.h * 0.8 });

describe('piano', () => {
  it('plays the key under a finger when it curls, once, and releases it', () => {
    const r = rig();
    const c4 = r.studio.piano.keys.find((k) => k.midi === 60)!;
    const at = centre(c4);
    r.hold(10, at);
    r.hold(10, { ...at, curl: [1] });
    expect(r.log).toEqual(['on:60']);
    r.hold(10, at);
    expect(r.log).toEqual(['on:60', 'off:60']);
  });

  it('plays a chord from several fingers and keys from two hands', () => {
    const r = rig();
    const keys = r.studio.piano.keys.filter((k) => !k.black);
    const left = { ...centre(keys[1]), side: 'Left' as const };
    const right = centre(keys[9]);
    r.hold(10, left, right);
    r.hold(8, { ...left, curl: [1, 3] }, { ...right, curl: [1] });
    expect(r.sounds().length).toBe(3);
    expect(new Set(r.sounds()).size).toBe(3);
  });

  it('does not treat a pinch as a key press', () => {
    const r = rig();
    const at = centre(r.studio.piano.keys[4]);
    r.hold(10, at);
    r.hold(10, { ...at, pinch: true });
    expect(r.sounds()).toEqual([]);
  });

  it('has black keys that win over the white keys under them', () => {
    const p = rig().studio.piano;
    const black = p.keys.find((k) => k.black)!;
    expect(p.keyAt({ x: black.x + black.w / 2, y: black.y + 10 })!.midi).toBe(black.midi);
    expect(p.keys.length).toBe(25);
    p.setOctave(5);
    expect(p.keys.some((k) => k.midi === 72)).toBe(true);
  });

  it('advances a guided song only on the right note', () => {
    const p = new PianoEngine({ noteOn() {}, noteOff() {}, allNotesOff() {}, pluck: () => null, drum() {} });
    p.startSong('Twinkle Twinkle');
    p.pressMidi('a', p.target! + 1, 1);
    expect(p.song!.position).toBe(0);
    for (let i = 0; i < SONGS['Twinkle Twinkle'].length; i++) {
      p.pressMidi('a', p.target!, 1);
      p.release('a');
    }
    expect(p.target).toBeNull();
  });
});

describe('easy piano', () => {
  const setup = () => {
    const r = rig({ easyPiano: true });
    r.studio.setMode('piano', 0);
    return { r, keys: r.studio.piano.keys.filter((k) => !k.black) };
  };

  it('has one octave with wide white keys and slim black ones', () => {
    const { r, keys } = setup();
    expect(keys.map((k) => k.midi)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    expect(keys[0].w).toBe(150);
    const black = r.studio.piano.keys.filter((k) => k.black);
    expect(black.map((k) => k.midi)).toEqual([61, 63, 66, 68, 70]);
    expect(black[0].w).toBeCloseTo(63);
  });

  it('plays a black key when the finger dips onto it', () => {
    const { r } = setup();
    const black = r.studio.piano.keys.find((k) => k.midi === 61)!;
    const x = black.x + black.w / 2;
    r.hold(10, { x, y: 290 });
    r.move(4, [{ x, y: 290 }], [{ x, y: 370 }]);
    expect(r.sounds()).toEqual(['on:61']);
  });

  it('shows the key under the finger, and a small dip plays it once', () => {
    const { r, keys } = setup();
    const x = keys[2].x + 75;
    r.hold(10, { x, y: 420 });
    expect([...r.studio.piano.hover]).toEqual([64]);
    expect(r.sounds()).toEqual([]);
    r.move(4, [{ x, y: 420 }], [{ x, y: 470 }]);
    r.hold(10, { x, y: 470 });
    expect(r.log).toEqual(['on:64']);
    r.move(4, [{ x, y: 470 }], [{ x, y: 420 }]);
    r.hold(5, { x, y: 420 });
    expect(r.log).toEqual(['on:64', 'off:64']);
  });

  it('a curl plays too, and sliding sideways along the keys does not', () => {
    const { r, keys } = setup();
    r.hold(10, { x: keys[0].x + 75, y: 450 });
    r.move(20, [{ x: keys[0].x + 75, y: 450 }], [{ x: keys[6].x + 75, y: 450 }]);
    r.hold(5, { x: keys[6].x + 75, y: 450 });
    expect(r.sounds()).toEqual([]);
    r.hold(8, { x: keys[6].x + 75, y: 450, curl: [1] });
    expect(r.sounds()).toEqual(['on:71']);
  });

  it('every song can be finished on the keys shown', () => {
    const { r } = setup();
    for (const [name, notes] of Object.entries(SONGS)) {
      r.studio.piano.startSong(name);
      const shown = r.studio.piano.keys.map((k) => k.midi);
      for (const n of notes) expect(shown, name).toContain(60 + n);
    }
  });
});

describe('relaxed hands', () => {
  it('a hand that enters already bent, then holds still, plays nothing', () => {
    const r = rig();
    const at = centre(r.studio.piano.keys[4]);
    r.hold(60, { ...at, curl: [1, 2, 3] });
    expect(r.sounds()).toEqual([]);
  });
});

describe('guitar', () => {
  it('sweeping a finger strums the strings in order, lowest at the top', () => {
    const r = rig();
    r.studio.setMode('guitar', 0);
    r.hold(20, { x: 640, y: 150 });
    r.move(12, [{ x: 640, y: 150 }], [{ x: 640, y: 530 }]);
    expect(r.sounds()).toEqual(TUNINGS['Standard (EADGBE)'].map((m) => `pluck:${m}`));
  });

  it('two pinching hands pulled apart stretch a new string', () => {
    const r = rig();
    r.studio.setMode('guitar', 0);
    r.studio.guitar.clear();
    const a = { x: 560, y: 320, side: 'Left' as const }, b = { x: 720, y: 320 };
    r.hold(5, a, b);
    r.hold(5, { ...a, pinch: true }, { ...b, pinch: true });
    r.move(10, [{ ...a, pinch: true }, { ...b, pinch: true }], [{ ...a, x: 300, pinch: true }, { ...b, x: 1000, pinch: true }]);
    r.hold(3, { ...a, x: 300, pinch: true }, { ...b, x: 1000, pinch: true });
    r.hold(5, { ...a, x: 300 }, { ...b, x: 1000 });
    expect(r.studio.guitar.strings.length).toBe(1);
    const s = r.studio.guitar.strings[0];
    expect(s.b.x - s.a.x).toBeGreaterThan(600);
  });

  it('pinching a string, pulling and letting go snaps it', () => {
    const r = rig();
    r.studio.setMode('guitar', 0);
    const s = r.studio.guitar.strings[2];
    // cursor is midway between thumb and index tips: (x - 1, y + 4) when pinching
    const at = { x: 500, y: s.a.y - 4 };
    r.hold(3, { ...at, y: at.y });
    r.log.length = 0;
    r.hold(4, { ...at, pinch: true });
    r.move(6, [{ ...at, pinch: true }], [{ ...at, y: at.y + 60, pinch: true }]);
    r.hold(4, { ...at, y: at.y + 60, pinch: true });
    expect(Math.abs(s.pull)).toBeGreaterThan(30);
    r.log.length = 0;
    r.hold(3, { ...at, y: at.y + 60 });
    expect(r.sounds()).toEqual(['pluck:50']);
    expect(s.pull).toBe(0);
  });

  it('voices chords in any tuning using only chord tones', () => {
    for (const tuning of Object.values(TUNINGS)) {
      for (const [name, chord] of Object.entries(CHORDS)) {
        const frets = voiceChord(tuning, chord);
        const notes = frets.flatMap((f, i) => (f === null ? [] : [(tuning[i] + f) % 12]));
        expect(notes.length, `${name} ${tuning}`).toBeGreaterThanOrEqual(4);
        if (chord) notes.forEach((n) => expect(chord).toContain(n));
      }
    }
    // open C shape: x32010
    expect(voiceChord(TUNINGS['Standard (EADGBE)'], CHORDS.C)).toEqual([null, 3, 2, 0, 1, 0]);
  });
});

describe('drums', () => {
  const start = (r: ReturnType<typeof rig>, drum: string) => {
    r.studio.setMode('drums', 0);
    const pad = r.studio.drums.pads.find((p) => p.drum === drum)!;
    return { x: pad.x + pad.w / 2, pad };
  };

  it('a fast downward swing hits the pad once', () => {
    const r = rig();
    const { x, pad } = start(r, 'snare');
    r.hold(8, { x, y: pad.y - 140 });
    r.move(5, [{ x, y: pad.y - 140 }], [{ x, y: pad.y + 100 }]);
    r.hold(8, { x, y: pad.y + 100 });
    expect(r.sounds()).toEqual(['drum:snare']);
  });

  it('a slow movement and an upward movement make no sound', () => {
    const r = rig();
    const { x, pad } = start(r, 'snare');
    r.hold(8, { x, y: pad.y - 140 });
    r.move(60, [{ x, y: pad.y - 140 }], [{ x, y: pad.y + 100 }]);
    r.move(5, [{ x, y: pad.y + 100 }], [{ x, y: pad.y - 140 }]);
    expect(r.sounds()).toEqual([]);
  });

  it('two hands hit two pads at the same time', () => {
    const r = rig();
    const { x, pad } = start(r, 'snare');
    const other = r.studio.drums.pads.find((p) => p.drum === 'tom')!;
    const x2 = other.x + other.w / 2;
    const up = [{ x, y: pad.y - 150, side: 'Left' as const }, { x: x2, y: pad.y - 150 }];
    r.hold(8, ...up);
    r.move(5, up, up.map((p) => ({ ...p, y: pad.y + 90 })));
    expect(new Set(r.sounds())).toEqual(new Set(['drum:snare', 'drum:tom']));
  });
});

describe('All Instruments arbitration', () => {
  it('lets the three instruments play without triggering each other', () => {
    const r = rig();
    r.studio.setMode('all', 0);
    const kick = r.studio.drums.pads.find((p) => p.drum === 'kick')!;
    const x = kick.x + kick.w / 2;
    // left hand drums while the right hand strums
    const up = { x, y: kick.y - 130, side: 'Left' as const };
    const strum = { x: 950, y: 120 };
    r.hold(20, up, strum);
    r.move(5, [up, strum], [{ ...up, y: kick.y + 70 }, strum]);
    expect(r.sounds()).toEqual(['drum:kick']);
    r.hold(10, { ...up, y: kick.y + 70 }, strum);
    r.log.length = 0;
    r.move(12, [{ ...up, y: kick.y + 70 }, strum], [{ ...up, y: kick.y + 70 }, { x: 950, y: 420 }]);
    expect(r.sounds().length).toBe(6);
    expect(r.sounds().every((s) => s.startsWith('pluck:'))).toBe(true);
  });

  it('a key press in the keyboard sounds only the piano', () => {
    const r = rig();
    r.studio.setMode('all', 0);
    const key = r.studio.piano.keys[7];
    const at = centre(key);
    r.hold(20, at);
    r.hold(8, { ...at, curl: [1] });
    expect(r.sounds()).toEqual([`on:${key.midi}`]);
  });

  it('a drum swing that carries on into the keyboard presses no key', () => {
    const r = rig();
    r.studio.setMode('all', 0);
    const pad = r.studio.drums.pads.find((p) => p.drum === 'snare')!;
    const x = pad.x + pad.w / 2;
    r.hold(10, { x, y: 90 });
    r.move(3, [{ x, y: 90 }], [{ x, y: 300 }]);
    r.move(3, [{ x, y: 300 }], [{ x, y: 520, curl: [1, 2] }]);
    expect(r.sounds()).toEqual(['drum:snare']);
  });

  it('with easy piano on, strumming and drumming still press no key', () => {
    const r = rig({ easyPiano: true });
    r.studio.setMode('all', 0);
    r.hold(20, { x: 950, y: 120 });
    r.move(10, [{ x: 950, y: 120 }], [{ x: 950, y: 420 }]);
    const pad = r.studio.drums.pads.find((p) => p.drum === 'snare')!;
    const x = pad.x + pad.w / 2;
    r.hold(10);
    r.hold(10, { x, y: 90 });
    r.move(3, [{ x, y: 90 }], [{ x, y: 300 }]);
    r.move(3, [{ x, y: 300 }], [{ x, y: 520 }]);
    expect(r.sounds().filter((s) => s.startsWith('on:'))).toEqual([]);
  });

  it('honours the instrument switches and hand assignment', () => {
    const r = rig({ enabled: { piano: false, guitar: true, drums: true }, hand: { piano: 'any', guitar: 'any', drums: 'left' } });
    r.studio.setMode('all', 0);
    const pad = r.studio.drums.pads[2];
    const x = pad.x + pad.w / 2;
    r.hold(10, { x, y: pad.y - 130, side: 'Right' });
    r.move(5, [{ x, y: pad.y - 130, side: 'Right' }], [{ x, y: pad.y + 70, side: 'Right' }]);
    const key = centre(r.studio.piano.keys[3]);
    r.hold(10, key);
    r.hold(8, { ...key, curl: [1] });
    expect(r.sounds()).toEqual([]);
  });

  it('releases held notes when the hand leaves the frame', () => {
    const r = rig();
    const at = centre(r.studio.piano.keys[0]);
    r.hold(10, at);
    r.hold(8, { ...at, curl: [1] });
    r.hold(10);
    expect(r.log).toEqual(['on:60', 'off:60']);
  });
});

describe('audio and export', () => {
  it('synthesises a string at the requested pitch', () => {
    const sr = 48000;
    for (const midi of [40, 64, 76]) {
      const data = pluckedString(sr, midiHz(midi), { duration: 0.6 });
      const from = sr * 0.1, size = 4096, period = sr / midiHz(midi);
      let best = 0, lag = 0;
      for (let l = Math.floor(period * 0.7); l < period * 1.4; l++) {
        let sum = 0;
        for (let i = 0; i < size; i++) sum += data[from + i] * data[from + i + l];
        if (sum > best) { best = sum; lag = l; }
      }
      expect(Math.abs(lag - period)).toBeLessThanOrEqual(1);
    }
  });

  it('renders every drum in every generated kit', () => {
    for (const kit of ['studio', 'electronic', 'trap'] as const) {
      for (const d of DRUM_NAMES) {
        const data = drumSample(44100, kit, d);
        const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        expect(peak, `${kit} ${d}`).toBeGreaterThan(0.3);
        expect(peak).toBeLessThanOrEqual(1);
      }
    }
  });

  it('writes a valid WAV header', async () => {
    const blob = encodeWav([new Float32Array(100), new Float32Array(100)], 44100);
    expect(blob.size).toBe(44 + 400);
    expect(new TextDecoder().decode(await blob.slice(0, 4).arrayBuffer())).toBe('RIFF');
  });
});
