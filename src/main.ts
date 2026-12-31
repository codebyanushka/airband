// Wires the engines to the page: start screen, controls, per-frame loop, and the
// mouse/keyboard fallback.
import { AudioEngine } from './audio/AudioEngine';
import { KITS, type KitId } from './audio/synthesis';
import { Studio } from './core/Studio';
import { DEFAULT_MAPPING, STAGE_H, STAGE_W, type InstrumentId, type MappingConfig, type Mode, type Point } from './core/types';
import { GestureRecognitionEngine, type HandState } from './gestures/GestureRecognitionEngine';
import { CHORDS, TUNINGS } from './instruments/GuitarEngine';
import { SONGS } from './instruments/PianoEngine';
import { download, RecordingEngine } from './recording/RecordingEngine';
import { HandTrackingEngine } from './tracking/HandTrackingEngine';
import { InstrumentVisualizer } from './ui/InstrumentVisualizer';
import { Tutorial } from './ui/Tutorial';
import './ui/style.css';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const $$ = <T extends HTMLElement = HTMLElement>(s: string) => Array.from(document.querySelectorAll<T>(s));
const now = () => performance.now() / 1000;

function loadConfig(): MappingConfig {
  const config = structuredClone(DEFAULT_MAPPING);
  try {
    const saved = JSON.parse(localStorage.getItem('airband.mapping') ?? '{}');
    Object.assign(config, saved, {
      enabled: { ...config.enabled, ...saved.enabled },
      hand: { ...config.hand, ...saved.hand },
    });
  } catch { /* private mode or corrupt value: use the defaults */ }
  return config;
}
const config = loadConfig();
const saveConfig = () => { try { localStorage.setItem('airband.mapping', JSON.stringify(config)); } catch { /* not persisted */ } };

const canvas = $<HTMLCanvasElement>('#canvas');
const audio = new AudioEngine();
const tracking = new HandTrackingEngine();
const gestures = new GestureRecognitionEngine(config);
const recording = new RecordingEngine();
const view = new InstrumentVisualizer(canvas);

// --- pinching on-screen buttons ---
function stageToClient(p: Point) {
  const r = canvas.getBoundingClientRect();
  return { x: r.left + (p.x / STAGE_W) * r.width, y: r.top + (p.y / STAGE_H) * r.height };
}
function airButtonAt(p: Point): HTMLButtonElement | null {
  const c = stageToClient(p);
  // the header sits above the stage, so clamp to it when a hand reaches the top edge
  const y = p.y < 12 ? $('header').getBoundingClientRect().height / 2 : c.y;
  return document.elementFromPoint(c.x, y)?.closest<HTMLButtonElement>('button[data-air]') ?? null;
}
const buttonIds = new Map<string, HTMLButtonElement>();
const studio = new Studio(audio, config, {
  at(p) {
    const b = airButtonAt(p);
    if (!b || b.disabled) return null;
    b.dataset.airId ??= `b${buttonIds.size}`;
    buttonIds.set(b.dataset.airId, b);
    return b.dataset.airId;
  },
  click: (id) => buttonIds.get(id)?.click(),
});

const played = { notes: 0, plucks: 0, hits: 0 };
studio.guitar.onPluck = (_s, at, label, v) => { played.plucks++; view.burst(at, '#ffd166', label, v, now()); };
studio.drums.onHit = (pad, v) => { played.hits++; view.burst({ x: pad.x + pad.w / 2, y: pad.y + pad.h / 2 }, pad.color, '', v, now()); };
studio.piano.onNote = (midi) => {
  played.notes++;
  const k = studio.piano.keys.find((key) => key.midi === midi);
  if (k) view.burst({ x: k.x + k.w / 2, y: k.y }, '#22d3ee', k.name, 0.4, now());
};

// --- controls ---
function refresh() {
  for (const b of $$('#modes button')) b.classList.toggle('on', b.dataset.mode === studio.mode);
  for (const g of $$('#toolbar .group')) g.hidden = !studio.active(g.dataset.for as InstrumentId);
  $('#easy').classList.toggle('on', config.easyPiano);
  const keys = studio.piano.keys;
  $('#oct-label').textContent = `${keys[0].name}–${keys[keys.length - 1].name}`;
  for (const b of $$('#chords button')) b.classList.toggle('on', b.textContent === studio.guitar.chord);
}

const HINTS: Record<Mode, string> = {
  piano: 'Hold a fingertip over a key, then curl that finger',
  guitar: 'Sweep a finger across the strings · pinch a chord to change it',
  drums: 'Swing your whole hand down onto a drum',
  all: 'Drums, strings and keys together',
};

function setMode(mode: Mode) {
  studio.setMode(mode, now());
  $('#hint').textContent = mode === 'piano' && config.easyPiano ? 'Dip your index finger onto the highlighted key, lift, then the next' : HINTS[mode];
  refresh();
}
for (const b of $$('#modes button')) b.onclick = () => setMode(b.dataset.mode as Mode);

function button(label: string, onClick: () => void) {
  const b = document.createElement('button');
  b.textContent = label;
  b.dataset.air = '';
  b.onclick = onClick;
  return b;
}
const setChord = (name: string) => { studio.guitar.setChord(name); refresh(); };
for (const name of Object.keys(CHORDS)) $('#chords').append(button(name, () => setChord(name)));

for (const [id, label] of Object.entries(KITS)) {
  const b = button(label, async () => {
    for (const other of $$('#kits button')) other.classList.toggle('on', other === b);
    if (!(await audio.setKit(id as KitId))) $('#hud').textContent = 'Online samples unavailable; using Studio sounds.';
  });
  b.classList.toggle('on', id === 'studio');
  $('#kits').append(b);
}

$('#oct-down').onclick = () => { studio.piano.setOctave(studio.piano.octave - 1); refresh(); };
$('#oct-up').onclick = () => { studio.piano.setOctave(studio.piano.octave + 1); refresh(); };
const song = $<HTMLSelectElement>('#song');
song.append(new Option('Free play', ''), ...Object.keys(SONGS).map((n) => new Option(n, n)));
song.onchange = () => { studio.piano.startSong(song.value || null); refresh(); song.blur(); };
$('#easy').onclick = () => { config.easyPiano = !config.easyPiano; saveConfig(); setMode(studio.mode); };
const tuning = $<HTMLSelectElement>('#tuning');
tuning.append(...Object.keys(TUNINGS).map((n) => new Option(n, n)));
tuning.onchange = () => { studio.guitar.setTuning(tuning.value); tuning.blur(); };
$('#restring').onclick = () => studio.guitar.layStrings(studio.guitarArea, now());
$('#clear-strings').onclick = () => studio.guitar.clear();

const settings = $('#settings');
$('#settings-toggle').onclick = () => { settings.hidden = !settings.hidden; };

for (const input of $$<HTMLInputElement>('[data-volume]')) {
  const channel = input.dataset.volume as InstrumentId | 'master';
  input.value = String(audio.volumes[channel]);
  input.oninput = () => audio.setVolume(channel, Number(input.value));
}
for (const box of $$<HTMLInputElement>('[data-enable]')) {
  const id = box.dataset.enable as InstrumentId;
  box.checked = config.enabled[id];
  box.onchange = () => { config.enabled[id] = box.checked; saveConfig(); setMode(studio.mode); };
}
for (const select of $$<HTMLSelectElement>('[data-hand]')) {
  const id = select.dataset.hand as InstrumentId;
  select.append(new Option('Either', 'any'), new Option('Left', 'left'), new Option('Right', 'right'));
  select.value = config.hand[id];
  select.onchange = () => { config.hand[id] = select.value as MappingConfig['hand'][InstrumentId]; saveConfig(); studio.reset(); };
}
for (const el of $$<HTMLInputElement>('[data-config]')) {
  const key = el.dataset.config as keyof MappingConfig;
  const kind = el.type === 'checkbox' ? 'checkbox' : el.type === 'range' ? 'range' : 'select';
  if (kind === 'checkbox') el.checked = config[key] as boolean;
  else el.value = String(config[key]);
  el.addEventListener(kind === 'range' ? 'input' : 'change', () => {
    const value = kind === 'checkbox' ? el.checked : kind === 'range' ? Number(el.value) : el.value;
    Object.assign(config, { [key]: value });
    saveConfig();
    if (key === 'swapSides') setMode(studio.mode);
  });
}
$<HTMLInputElement>('#debug').onchange = (e) => { view.debug = (e.target as HTMLInputElement).checked; };

// --- tutorial ---
const tutorial = new Tutorial(
  $('#stage'),
  setMode,
  () => ({ ...played, hands: hands.length, chord: studio.guitar.chord, strings: studio.guitar.strings.length, camera: tracking.running }),
  {
    clearStrings: () => { studio.guitar.clear(); },
    restring: () => { setChord('Open'); if (studio.guitar.strings.length < 6) studio.guitar.layStrings(studio.guitarArea, now()); },
  },
);
$('#tutorial-toggle').onclick = () => { if (audio.ready) { settings.hidden = true; tutorial.begin(); } };

// --- recording ---
async function toggleRecording() {
  if (!audio.ready) return;
  const b = $('#record');
  if (recording.recording) {
    await recording.stop();
    b.textContent = '● Record';
    b.classList.remove('on');
    $<HTMLButtonElement>('#save-take').disabled = $<HTMLButtonElement>('#save-wav').disabled = false;
    settings.hidden = false;
  } else {
    recording.start(audio.recordStream, $<HTMLInputElement>('#record-video').checked ? canvas : null);
    b.classList.add('on');
  }
}
$('#record').onclick = toggleRecording;
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
$('#save-take').onclick = () => {
  if (!recording.take) return;
  const ext = recording.take.blob.type.includes('mp4') ? 'mp4' : 'webm';
  download(recording.take.blob, `air-band-${stamp()}.${ext}`);
};
$('#save-wav').onclick = async () => download(await recording.toWav(audio.context), `air-band-${stamp()}.wav`);

// --- start screen ---
async function start(withCamera: boolean) {
  const status = $('#status');
  const buttons = $$<HTMLButtonElement>('#permission button');
  buttons.forEach((b) => (b.disabled = true));
  try {
    await audio.start();
    if (withCamera) await tracking.start((s) => (status.textContent = s));
    $('#permission').hidden = true;
    setMode(studio.mode);
    if (!tutorial.seen) tutorial.begin();
  } catch (error) {
    const e = error as Error;
    status.textContent = e.name === 'NotAllowedError'
      ? 'Camera access was blocked. Allow it from the address bar, then try again.'
      : e.name === 'NotFoundError' ? 'No camera was found.' : `Could not start: ${e.message}`;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
$('#start-camera').onclick = () => start(true);
$('#start-mouse').onclick = () => start(false);

// --- mouse / touch fallback ---
function stagePoint(e: PointerEvent): Point {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * STAGE_W, y: ((e.clientY - r.top) / r.height) * STAGE_H };
}
canvas.addEventListener('pointerdown', (e) => {
  const p = stagePoint(e);
  canvas.setPointerCapture(e.pointerId);
  const pad = studio.active('drums') ? studio.drums.padAt(p) : null;
  if (pad) studio.drums.hit(pad, 0.85, now());
  else if (studio.active('piano') && studio.piano.keyAt(p)) studio.piano.press(`m${e.pointerId}`, p, 0.8);
  else if (studio.active('guitar')) studio.guitar.sweep(`m${e.pointerId}`, p, now());
});
canvas.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  const p = stagePoint(e);
  if (studio.active('guitar')) studio.guitar.sweep(`m${e.pointerId}`, p, now());
});
for (const type of ['pointerup', 'pointercancel'] as const) {
  canvas.addEventListener(type, (e) => {
    studio.piano.release(`m${e.pointerId}`);
    studio.guitar.forget(`m${e.pointerId}`);
  });
}

// --- computer keyboard ---
const PIANO_KEYS = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK'];
const DRUM_KEYS = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM'];
addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || !audio.ready) return;
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  const note = PIANO_KEYS.indexOf(e.code);
  const drum = DRUM_KEYS.indexOf(e.code);
  if (note >= 0 && studio.active('piano')) studio.piano.pressMidi(e.code, 12 * (studio.piano.octave + 1) + note, 0.8);
  else if (drum >= 0 && studio.active('drums') && studio.drums.pads[drum]) studio.drums.hit(studio.drums.pads[drum], 0.85, now());
  else if (/^Digit\d$/.test(e.code)) setChord(Object.keys(CHORDS)[(Number(e.code.slice(5)) + 9) % 10]);
  else if (e.code === 'Space') { e.preventDefault(); toggleRecording(); }
});
addEventListener('keyup', (e) => studio.piano.release(e.code));
addEventListener('blur', () => studio.piano.releaseAll());

// --- frame loop ---
let hands: HandState[] = [];
function processDetections(detections: Parameters<GestureRecognitionEngine['update']>[0], t: number) {
  const result = gestures.update(detections, t);
  hands = result.hands;
  studio.update(hands, result.lost, t);
}

function frame() {
  requestAnimationFrame(frame); // first, so one bad frame can never freeze the app
  const t = now();
  const detections = tracking.detect(performance.now());
  if (detections) processDetections(detections, t);
  for (const b of $$('button.air-hover')) b.classList.remove('air-hover');
  for (const h of hands) airButtonAt(h.cursor)?.classList.add('air-hover');
  view.render(studio, hands, tracking.running ? tracking.video : null, audio.level(), audio.wave, t);
  tutorial.update(t);

  const parts = [];
  if (tracking.running) parts.push(`${hands.length} hand${hands.length === 1 ? '' : 's'} · ${tracking.fps} fps`);
  if (recording.recording) parts.push(`REC ${Math.floor(recording.seconds / 60)}:${String(Math.floor(recording.seconds % 60)).padStart(2, '0')}`);
  const text = parts.join(' · ');
  if (parts.length && $('#hud').textContent !== text) $('#hud').textContent = text; // only touch the DOM on change
}
// A hidden tab stops animation frames; never leave notes ringing.
document.addEventListener('visibilitychange', () => { if (document.hidden) { studio.reset(); gestures.reset(); hands = []; } });

setMode('piano');
requestAnimationFrame(frame);

// Used by the end-to-end test.
if (import.meta.env.DEV) Object.assign(window, { __airband: { studio, audio, tracking, recording, view, processDetections, getHands: () => hands } });
