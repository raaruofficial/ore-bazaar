// ORE BAZAAR verification rig — serves dist/, drives the page in the
// Playwright chromium headless shell over CDP, and either dumps the
// JS town fold (for the independent Python recount diff) or runs the
// capture matrix across the day's phases.
//
//   node tools/rig.mjs dump    -> /tmp/bazaar-js-dump.json
//   node tools/rig.mjs shots   -> screenshots into bazaar-shots-2026-12-04/
//
// Disclosed capture technique (the Quarry's rig discipline): captures
// run in ?cap mode — the ambient loop is off and days are driven
// explicitly through __bazaar.capSeek (a fresh fold seeked to an
// exact event-time offset); dusk/night stills set the lighting phase
// directly via __bazaar.setPhase. Shipped code and fixtures are
// never modified for a capture.
import { spawn } from 'child_process';
import { createServer } from 'http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { extname, join, normalize } from 'path';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist');
const SHOTS = join(ROOT, 'bazaar-shots-2026-12-04');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 4321;
const CDP = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const server = createServer((req, res) => {
  let p = normalize(join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (p.endsWith('/')) p += 'index.html';
  if (!existsSync(p)) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(PORT, r));

const chrome = spawn(CHROME, [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  `--remote-debugging-port=${CDP}`,
  '--window-size=540,960',
  `http://127.0.0.1:${PORT}/?cap`
], { stdio: 'ignore', detached: true });
// Kill the whole chrome process GROUP on any exit — a thrown rig
// run otherwise orphans a chrome that keeps the CDP port and serves
// the NEXT run a stale page (bit us once: an old bundle "proved"
// capSeek missing when it was never loaded).
process.on('exit', () => { try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* already gone */ } });

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        return ws;
      }
    } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('CDP page target never appeared');
}

const ws = await connect();
let msgId = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.method === 'Runtime.exceptionThrown') {
    log('PAGE EXCEPTION:', JSON.stringify(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails).slice(0, 300));
  }
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
  }
};
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((res, rej) => {
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expr, awaitPromise = false) {
  const r = await send('Runtime.evaluate', {
    expression: expr, awaitPromise, returnByValue: true
  });
  if (r.exceptionDetails) {
    throw new Error('page exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
  }
  return r.result.value;
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
  log('shot', name);
}

async function waitFor(expr, timeoutMs, label) {
  const t0 = Date.now();
  let polls = 0;
  while (Date.now() - t0 < timeoutMs) {
    if (await evalJs(expr)) return true;
    await sleep(600);
    // The headless shell's compositor only pumps frames on demand:
    // a discarded screenshot request every few polls keeps rAF (and
    // therefore the page's own playback loop) moving while we wait.
    if (++polls % 3 === 0) { try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* kick only */ } }
  }
  throw new Error('timeout waiting for ' + label);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 1.5, mobile: true });
await waitFor('!!(window.__bazaar && window.__bazaar.ready)', 30000, '__bazaar.ready');
await evalJs('window.__bazaar.ready', true);
log('page ready');

const mode = process.argv[2] || 'dump';

if (mode === 'dump') {
  const dump = await evalJs('window.__bazaar.recountAll()', true);
  writeFileSync('/tmp/bazaar-js-dump.json', JSON.stringify(dump, null, 1));
  log('dump written:', dump.gazette.length, 'gazette lines,', Object.keys(dump.keepers).length, 'keepers');
} else if (mode === 'shots') {
  mkdirSync(SHOTS, { recursive: true });
  // Deterministic capture: real-time playback in the headless shell
  // runs at non-wall-clock speed in both directions (frames pump on
  // demand), so phase-chasing polls kept missing short phases. The
  // rig now uses __bazaar.capSeek — a fresh fold of the market's
  // history with the target day seeked to an exact event-time
  // offset. Phases the fold sets itself (dawn at open, trading at
  // first deploy, settlement at the bell) arrive through the real
  // handlers; dusk/night stills set the lighting phase directly
  // (the disclosed cosmetic step). The unattended day loop itself —
  // dawn->trading->settlement->dusk->night — was observed end to
  // end in a live playback probe before this technique was adopted.
  const seek = (name, off) => evalJs(`window.__bazaar.capSeek("${name}", ${off})`, true);

  // --- Day 1: dawn -> trading -> settlement -> dusk -> night ---
  await seek('round-ordinary-1', 200);
  await sleep(1000);
  await shot('01-dawn.png');
  await seek('round-ordinary-1', 14000);
  await sleep(2600);
  await shot('02-trading.png');
  await seek('round-ordinary-1', 'Number.MAX_SAFE_INTEGER');
  await sleep(1500);
  await shot('03-settlement.png');
  await evalJs('window.__bazaar.setPhase("dusk")');
  await sleep(900);
  await shot('04-dusk.png');
  await evalJs('window.__bazaar.setPhase("night")');
  await sleep(900);
  await shot('05-night-market.png');
  await evalJs('window.__bazaar.switchTab("gazette")');
  await sleep(700);
  await shot('06-gazette-day1.png');
  await evalJs('window.__bazaar.switchTab("plaza")');

  // --- Day 5 (motherlode): the full fold ends at the bell; the
  // motherlode event (last in the round) starts the Golden Caravan,
  // which crosses over 11 render-seconds — settlement burst first,
  // then the caravan mid-plaza. ---
  await seek('round-motherlode', 'Number.MAX_SAFE_INTEGER');
  await sleep(900);
  await shot('08-festival-settlement.png');
  // The caravan crosses on render-time (dt clamped per frame), and
  // the headless shell only renders when a frame is requested — so
  // pump frames until the caravan is mid-plaza, then shoot.
  {
    const t0 = Date.now();
    let f = -1;
    while (Date.now() - t0 < 45000) {
      f = await evalJs('window.__bazaar.interaction().caravanF');
      if (f >= 0.3 && f <= 0.8) break;
      if (f > 0.8 || f === -1) break;
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(120);
    }
    log('caravan frame at f =', f);
  }
  await shot('07-festival-caravan.png');

  // --- merchant card + full report (motherlode-mary, the day's name) ---
  await evalJs('window.__bazaar.selectKeeper("m-0007", { report: true })');
  await sleep(1800);
  await shot('09-merchant-report.png');
  await evalJs('(() => { const secs = document.querySelectorAll("#profile .p-sec"); for (const s of secs) { if (s.textContent.indexOf("Full merchant report") === 0) { s.scrollIntoView(); return true; } } return false; })()');
  await sleep(700);
  await shot('09b-merchant-report-detail.png');
  await evalJs('window.__bazaar.closeProfile()');

  // --- board + regulars ---
  await evalJs('window.__bazaar.toggleRegular("m-0007")');
  await evalJs('window.__bazaar.switchTab("board")');
  await sleep(700);
  await shot('10-board.png');
  await evalJs('window.__bazaar.switchTab("regulars")');
  await sleep(700);
  await shot('11-regulars.png');
  await evalJs('window.__bazaar.switchTab("gazette")');
  await sleep(700);
  await shot('12-gazette-full.png');
  log('capture matrix complete');
}

ws.close();
server.close();
process.exit(0);
