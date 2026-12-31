// End-to-end check in real Chrome with a fake webcam that plays a video of hands.
//   node tests/e2e.mjs <camera.y4m> [screenshot-dir]
// The video should show two hands that swing downward now and then.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { resolve } from 'node:path';

const [video, shots] = process.argv.slice(2);
if (!video) { console.error('usage: node tests/e2e.mjs <camera.y4m> [screenshot-dir]'); process.exit(2); }

const server = await createServer({ server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${resolve(video)}`, '--autoplay-policy=no-user-gesture-required',
  ],
});
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${detail}`); };
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, permissions: ['camera'] });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:5199/');
  await page.click('#start-camera');
  await page.waitForSelector('#permission', { state: 'hidden', timeout: 60_000 });

  check('tracking runs off the main thread', await page.evaluate(() => window.__airband.tracking.threaded));
  check('tutorial opens on first visit', await page.isVisible('#tutorial'));
  await page.waitForFunction(() => document.querySelector('#tutorial .step').textContent.startsWith('2/'), null, { timeout: 30_000 })
    .then(() => check('tutorial: seeing both hands completes step 1', true))
    .catch(() => check('tutorial: seeing both hands completes step 1', false));
  await page.click('#tutorial .quit');
  check('tutorial can be skipped', await page.isHidden('#tutorial'));

  // count camera streams and every sound the engines ask for
  await page.evaluate(() => {
    const { audio, studio } = window.__airband;
    window.__log = [];
    for (const name of ['noteOn', 'pluck', 'drum']) {
      const real = audio[name].bind(audio);
      audio[name] = (...a) => { window.__log.push([name, a[0]]); return real(...a); };
    }
    window.__peak = 0;
    setInterval(() => { window.__peak = Math.max(window.__peak, audio.level()); }, 10);
    window.__video = studio && window.__airband.tracking.video.srcObject.id;
  });
  const take = () => page.evaluate(() => { const r = { log: window.__log, peak: window.__peak }; window.__log = []; window.__peak = 0; return r; });
  const quiet = () => page.waitForTimeout(1500).then(take);

  await page.waitForFunction(() => window.__airband.getHands().length === 2, null, { timeout: 30_000 })
    .then(() => check('camera: both hands tracked', true))
    .catch(() => check('camera: both hands tracked', false));
  await page.waitForTimeout(2000);
  console.log('      ', (await page.textContent('#hud')), await page.evaluate(() => window.__airband.tracking.delegate));

  for (const mode of ['drums', 'guitar', 'all']) {
    await page.click(`[data-mode=${mode}]`);
    await quiet();
    await page.waitForTimeout(6500);
    const { log, peak } = await take();
    const kinds = [...new Set(log.map(([k, v]) => `${k}:${v}`))];
    const wanted = mode === 'guitar' ? 'pluck' : 'drum';
    check(`${mode}: camera movement produces ${wanted} sounds`, log.some(([k]) => k === wanted), `(${log.length} events: ${kinds.join(' ')})`);
    check(`${mode}: audible output`, peak > 0.01, `(peak rms ${peak.toFixed(3)})`);
    if (shots) await page.screenshot({ path: `${shots}/${mode}.png` });
  }

  // bending a ringing string uses the real audio engine, which fakes in the unit tests cannot vouch for
  const bend = await page.evaluate(() => {
    const { studio } = window.__airband;
    studio.setMode('guitar', 0);
    const s = studio.guitar.strings[2];
    try {
      studio.guitar.pluck(s, 0.5, 0.8, performance.now() / 1000);
      const grip = { kind: 'body', string: s, u: 0.5 };
      studio.guitar.drag(grip, { x: (s.a.x + s.b.x) / 2, y: s.a.y + 60 });
      studio.guitar.releaseGrip(grip, performance.now() / 1000);
      return 'ok';
    } catch (e) { return e.message; }
  });
  check('guitar: a ringing string can be bent and snapped', bend === 'ok', bend);

  // A still photo cannot curl a finger, so play the piano with the mouse through the real audio engine.
  await page.click('[data-mode=piano]');
  await quiet();
  const box = await page.locator('#canvas').boundingBox();
  await page.mouse.move(box.x + (box.width * 80) / 1280, box.y + (box.height * 540) / 720);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  const piano = await take();
  check('piano: a key sounds', piano.log.some(([k]) => k === 'noteOn') && piano.peak > 0.01, `(peak rms ${piano.peak.toFixed(3)})`);
  if (shots) await page.screenshot({ path: `${shots}/piano.png` });

  check('one camera stream across all mode switches',
    await page.evaluate(() => window.__video === window.__airband.tracking.video.srcObject.id));

  // recording: capture audio, then export WAV
  await page.click('#record');
  await page.keyboard.down('KeyA'); await page.waitForTimeout(700); await page.keyboard.up('KeyA');
  await page.click('#record');
  await page.waitForSelector('#save-wav:not([disabled])');
  const rec = await page.evaluate(async () => {
    const { recording, audio } = window.__airband;
    const wav = await recording.toWav(audio.context);
    const data = new Int16Array(await wav.arrayBuffer(), 44);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    return { bytes: recording.take.blob.size, wav: wav.size, peak };
  });
  check('recording exports non-silent audio', rec.peak > 500, JSON.stringify(rec));
  if (shots) await page.screenshot({ path: `${shots}/settings.png` });

  // the whole tutorial by mouse and keyboard, on a fresh visit without the camera
  const mouse = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  mouse.on('pageerror', (e) => errors.push(e.message));
  await mouse.goto('http://localhost:5199/');
  await mouse.click('#start-mouse');
  const area = await mouse.locator('#canvas').boundingBox();
  const at = (x, y) => [area.x + (area.width * x) / 1280, area.y + (area.height * y) / 720];
  const step = (n) => mouse.waitForFunction((n) => document.querySelector('#tutorial .step').textContent.startsWith(`${n}/`), n, { timeout: 8000 });
  const strum = async (x) => { await mouse.mouse.move(...at(x, 140)); await mouse.mouse.down(); await mouse.mouse.move(...at(x, 530), { steps: 30 }); await mouse.mouse.up(); };
  const keys = async (list) => { for (const k of list) await mouse.keyboard.press(k); };
  let reached = 1;
  try {
    await step(1); await mouse.click('#tutorial .next');
    await step(2); reached = 2; await keys(['KeyA', 'KeyS', 'KeyD']);
    await step(3); reached = 3; await mouse.waitForTimeout(500); await strum(640);
    await step(4); reached = 4; await mouse.click('#chords button:text-is("C")');
    await step(5); reached = 5; await mouse.click('#tutorial .next');
    await step(6); reached = 6; await keys(['KeyZ', 'KeyX', 'KeyC', 'KeyV']);
    await step(7); reached = 7; await mouse.waitForTimeout(500);
    await keys(['KeyA', 'KeyZ']); await strum(900);
    await mouse.locator('#tutorial').waitFor({ state: 'hidden', timeout: 8000 });
    reached = 8;
  } catch (e) { console.log('      ', e.message.split('\n')[0]); }
  check('tutorial: all seven steps can be completed', reached === 8, `(reached ${reached})`);
  if (shots) { await mouse.click('#tutorial-toggle'); await mouse.screenshot({ path: `${shots}/tutorial.png` }); }

  check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
