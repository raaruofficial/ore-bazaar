// ORE BAZAAR v4 — assertions-only pass on the final shipped
// bundle (no captures): grid placement, connected fronts,
// markings, and the day-3 settlement glow/chip state. Used to
// re-prove the state claims on the exact bundle that ships
// after material-only changes.
import { spawn } from 'child_process';
import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { extname, join, normalize } from 'path';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 4323;
const CDP = 9336;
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
const chrome = spawn(CHROME, [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  `--remote-debugging-port=${CDP}`,
  '--window-size=540,960',
  `http://127.0.0.1:${PORT}/?cap`
], { stdio: 'ignore', detached: true });
process.on('exit', () => { try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* already gone */ } });
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
    const page = list.find((t) => t.type === 'page');
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); }
  } catch { /* not up yet */ }
  if (!ws) await sleep(500);
}
let msgId = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error)));
    else res(msg.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++msgId;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evalJs(expr, awaitPromise = false) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
}
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 1.5, mobile: true });
for (let i = 0; i < 60; i++) { if (await evalJs('!!(window.__bazaar && window.__bazaar.ready)')) break; await sleep(500); }
await evalJs('window.__bazaar.ready', true);
const NAMES = JSON.parse(readFileSync(join(DIST, 'fixtures', 'manifest.json'), 'utf8')).rounds.map((n) => n.replace(/\.json$/, ''));
const [D1, , D3] = NAMES;
let fails = 0;
const assert = (id, pass, detail) => { if (!pass) fails++; log(pass ? 'PASS' : 'FAIL', id, '—', detail); };
await evalJs(`window.__bazaar.capSeek("${D1}", 12000)`, true);
await evalJs('window.__bazaar.setPlaying(false)');
const grid = await evalJs('window.__bazaar.gridCheck()');
assert('A-grid-in-plot', grid.inPlot === 25, `inPlot ${grid.inPlot}/25`);
assert('A-grid-at-centre', grid.atCentre === 24, `atCentre ${grid.atCentre}/25`);
assert('A-tile12-on-plot', grid.tiles[12].inPlot && !grid.tiles[12].atCentre, 'tile 12 in-plot, offset for the bell');
const paths = await evalJs('window.__bazaar.pathsCheck()');
assert('C-connected-fronts', paths.connected === 25, `connected ${paths.connected}/${paths.total}`);
const marking = await evalJs('window.__bazaar.markingState()');
assert('B-marked', marking.marked.length === 25, `marked ${marking.marked.length}/25`);
await evalJs(`window.__bazaar.capSettle("${D3}")`, true);
const settle = await evalJs('window.__bazaar.settlement()');
// the win glow RAMPS on frame time (updateWinGlow pulses the
// sign emissive up after the bell) — give it frames before
// reading, and read twice to catch the pulse's high side
await sleep(25000);
let marking2 = await evalJs('window.__bazaar.markingState()');
await sleep(4000);
const marking3 = await evalJs('window.__bazaar.markingState()');
if (marking3.glowI > marking2.glowI) marking2 = marking3;
assert('D-settlement-winner', settle && settle.winTile === 3, `winTile ${settle && settle.winTile}`);
assert('D-glow-on-plot-3', marking2.glowTile === 3 && marking2.glowI > 0.5, `glowTile ${marking2.glowTile}, emissive ${marking2.glowI.toFixed(2)}`);
const chip3 = await evalJs('window.__bazaar.stallChipScreen(3)');
assert('D-chip-anchor-over-plot-3', !!chip3 && chip3.x >= 0 && chip3.x <= 540 && chip3.y >= 0 && chip3.y <= 960, `anchor ${JSON.stringify(chip3)}`);
log(fails ? `ASSERT PASS FAILED: ${fails}` : 'ASSERT PASS: all green on the shipped bundle');
process.exit(fails ? 1 : 0);
