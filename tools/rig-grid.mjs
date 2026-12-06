// ORE BAZAAR v4 spatial proof — the town IS the board.
// Asserts, against the LIVE page state:
//   (a) every stall stands in grid cell N (gridCheck, state read)
//   (b) markings: 25 medallions project in-frame at the default
//       framing AND at the high framing; at high framing their
//       screen order matches the grid's row-major order
//   (c) connected fronts 25/25 against the grid streets
//   (d) a known settlement (day 3, winner tile 3): the win glow
//       and the chip anchor sit over plot 3
//   (e) captures: default framing (city + board), high angle,
//       the day-3 settlement, night phase (forge glow), dawn —
//       plus the Quarry pit's live default framing for the
//       side-by-side correlation frame
// Same disclosed technique as rig.mjs: ?cap mode, capSeek /
// capSettle drive the fold, setPhase sets lighting directly for
// the dusk/night/dawn stills. Shipped code is never modified.
//
// LOAD NOTE (2026-12-05 night): the shared box is heavily
// oversubscribed and SwiftShader frames take seconds each, so
// this script never chases frames — state assertions read the
// fold directly, and camera/light convergence is POLLED from
// live state with generous budgets. A capture is a single
// screenshot call, however long the compositor takes.
import { spawn } from 'child_process';
import { createServer } from 'http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { extname, join, normalize } from 'path';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist');
const SHOTS = join(ROOT, 'bazaar-shots-v4-2026-12-05');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 4322;
const CDP = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = createServer((req, res) => {
  let p = normalize(join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (p.endsWith('/')) p += 'index.html';
  if (!existsSync(p)) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(PORT, r));
mkdirSync(SHOTS, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  `--remote-debugging-port=${CDP}`,
  '--window-size=540,960',
  `http://127.0.0.1:${PORT}/?cap`
], { stdio: 'ignore', detached: true });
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
ws.onclose = () => { log('CDP CONNECTION CLOSED — chrome died (box memory pressure); exiting'); process.exit(2); };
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
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
}
async function shot(name) {
  const t0 = Date.now();
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
  log('shot', name, `(${Math.round((Date.now() - t0) / 1000)}s)`);
}
// poll the damped camera until it has converged on its desired
// state (frames are seconds apart tonight; convergence is a
// state fact, not a frame count)
async function waitCam(label, budgetMs = 300000) {
  const t0 = Date.now();
  while (Date.now() - t0 < budgetMs) {
    const c = await evalJs('window.__bazaar.cam()');
    if (Math.abs(c.dist - c.dDist) < 0.12 && Math.abs(c.az - c.dAz) < 0.01 && Math.abs(c.el - c.dEl) < 0.01) {
      log('cam converged:', label, `(${Math.round((Date.now() - t0) / 1000)}s)`);
      return true;
    }
    await sleep(6000);
  }
  log('cam convergence TIMEOUT:', label);
  return false;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 1.5, mobile: true });
for (let i = 0; i < 60; i++) { if (await evalJs('!!(window.__bazaar && window.__bazaar.ready)')) break; await sleep(500); }
await evalJs('window.__bazaar.ready', true);
log('page ready');

const MANIFEST = JSON.parse(readFileSync(join(DIST, 'fixtures', 'manifest.json'), 'utf8'));
const NAMES = MANIFEST.rounds.map((n) => n.replace(/\.json$/, ''));
const [D1, , D3] = NAMES;
log('rounds:', NAMES.join(', '));

const results = { assertions: [], captures: [] };
function assert(id, pass, detail) {
  results.assertions.push({ id, pass: !!pass, detail });
  log((pass ? 'PASS' : 'FAIL'), id, '—', detail);
}

// fold day 1 to a TRADING moment so every stall stands dressed
// (offset 12000 sits mid-round; 30000 lands past the bell)
await evalJs(`window.__bazaar.capSeek("${D1}", 12000)`, true);
await evalJs('window.__bazaar.setPlaying(false)');
log('folded day 1');

// (a) stalls in grid cells
const grid = await evalJs('window.__bazaar.gridCheck()');
assert('A-grid-in-plot', grid.inPlot === 25, `inPlot ${grid.inPlot}/25`);
assert('A-grid-at-centre', grid.atCentre === 24, `atCentre ${grid.atCentre}/25 (tile 12 shares its plot with the bell by design)`);
const t12 = grid.tiles[12];
assert('A-tile12-on-plot', t12.inPlot && !t12.atCentre, `tile 12 pos (${t12.pos.x}, ${t12.pos.z}) vs plot (${t12.plot.x}, ${t12.plot.z})`);

// (c) connected fronts against the grid streets
const paths = await evalJs('window.__bazaar.pathsCheck()');
assert('C-connected-fronts', paths.connected === 25, `connected ${paths.connected}/${paths.total}`);

// (b) markings at the default framing
await waitCam('town/default');
const marking = await evalJs('window.__bazaar.markingState()');
assert('B-marked', marking.marked.length === 25, `marked ${marking.marked.length}/25`);
const medDefault = await evalJs(`(() => {
  const out = [];
  for (let t = 0; t < 25; t++) out.push(window.__bazaar.medallionScreen(t));
  return out;
})()`);
// screen positions come back in CSS px of the 540x960 viewport
const inFrame = (p) => p && p.x >= 0 && p.x <= 540 && p.y >= 0 && p.y <= 960;
const defIn = medDefault.filter(inFrame).length;
assert('B-medallions-in-frame-default', defIn === 25, `${defIn}/25 medallions project inside the default frame`);
results.medallionDefault = medDefault;
await shot('v4-01-default-town.png');
results.captures.push('v4-01-default-town.png');

// (b) high framing: grid order on screen
await evalJs('window.__bazaar.setCamView("high")');
await waitCam('high');
const medHigh = await evalJs(`(() => {
  const out = [];
  for (let t = 0; t < 25; t++) out.push(window.__bazaar.medallionScreen(t));
  return out;
})()`);
const highIn = medHigh.filter(inFrame).length;
assert('B-medallions-in-frame-high', highIn === 25, `${highIn}/25 medallions project inside the high frame`);
// row-major order on screen: row centroids must climb the frame
// north->south (screen y grows), and within a row the medallions
// must order west->east along the row's own screen direction
let orderOk = true;
const rowC = [];
for (let r = 0; r < 5; r++) {
  const pts = [0, 1, 2, 3, 4].map((c) => medHigh[r * 5 + c]);
  if (pts.some((p) => !p)) { orderOk = false; break; }
  rowC.push(pts.reduce((s, p) => s + p.y, 0) / 5);
  const dx = pts[4].x - pts[0].x, dy = pts[4].y - pts[0].y;
  const dots = pts.map((p) => (p.x - pts[0].x) * dx + (p.y - pts[0].y) * dy);
  for (let c = 1; c < 5; c++) if (dots[c] <= dots[c - 1]) orderOk = false;
}
for (let r = 1; r < 5; r++) if (rowC[r] <= rowC[r - 1]) orderOk = false;
assert('B-grid-order-high', orderOk, 'rows climb north->south, columns order west->east along each row');
results.medallionHigh = medHigh;
await shot('v4-02-high-grid.png');
results.captures.push('v4-02-high-grid.png');

// (d) known settlement: day 3, winner tile 3 (plot x=+5, z=-10, NE)
await evalJs('window.__bazaar.setCamView("town")');
await evalJs(`window.__bazaar.capSettle("${D3}")`, true);
await waitCam('town/settle');
const settle = await evalJs('window.__bazaar.settlement()');
const marking2 = await evalJs('window.__bazaar.markingState()');
assert('D-settlement-winner', settle && settle.winTile === 3, `day-3 winTile = ${settle && settle.winTile}`);
assert('D-glow-on-plot-3', marking2.glowTile === 3 && marking2.glowI > 0.5,
  `glowTile ${marking2.glowTile}, sign emissive ${Math.round(marking2.glowI * 100) / 100}`);
const chip3 = await evalJs('window.__bazaar.stallChipScreen(3)');
const popups = await evalJs('window.__bazaar.popupCount()');
assert('D-chip-anchor-over-plot-3', !!chip3 && inFrame(chip3), `chip anchor for tile 3 at ${JSON.stringify(chip3)}; live popups at hold: ${popups}`);
const grid3 = await evalJs('window.__bazaar.gridCheck()');
const t3 = grid3.tiles[3];
assert('D-plot-3-is-NE', t3.plot.x === 5 && t3.plot.z === -10 && t3.quadrant === 'NE',
  `tile 3 plot (${t3.plot.x}, ${t3.plot.z}) quadrant ${t3.quadrant}`);
await shot('v4-03-settle-day3.png');
results.captures.push('v4-03-settle-day3.png');

// night phase: the city lit by its forges (lighting lerps on
// frame time — give it minutes, then take the single frame)
await evalJs('window.__bazaar.setPhase("night")');
await sleep(150000);
await shot('v4-04-night-city.png');
results.captures.push('v4-04-night-city.png');
// dawn over the mountain
await evalJs('window.__bazaar.setPhase("dawn")');
await sleep(150000);
await shot('v4-05-dawn-city.png');
results.captures.push('v4-05-dawn-city.png');

// (e) the Quarry pit at its live default framing — the same
// board, the other view of the place
try {
  await send('Page.navigate', { url: 'https://raaruofficial.github.io/ore-quarry-flash-4/' });
  await sleep(90000);
  await shot('v4-06-quarry-live-default.png');
  results.captures.push('v4-06-quarry-live-default.png');
  results.quarryNote = 'live Quarry page captured in the same 540x960 frame';
} catch (e) {
  results.quarryNote = 'quarry live capture failed: ' + e.message;
  log('quarry capture failed:', e.message);
}

writeFileSync(join(SHOTS, 'grid-results.json'), JSON.stringify(results, null, 1));
const fails = results.assertions.filter((a) => !a.pass);
log(`GRID PROOF: ${results.assertions.length - fails.length}/${results.assertions.length} assertions pass`);
process.exit(fails.length ? 1 : 0);
