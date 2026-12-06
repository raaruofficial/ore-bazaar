// ORE BAZAAR v4 hero-frame re-shoot — the default trading frame
// and the high grid frame ONLY, on the final shipped bundle
// (after the rock-multiplier material fix). Same disclosed
// technique as rig-grid.mjs: ?cap mode, capSeek drives the fold,
// camera convergence polled from live state.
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
ws.onclose = () => { log('CDP CLOSED — chrome died'); process.exit(2); };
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
async function waitCam(label, budgetMs = 300000) {
  const t0 = Date.now();
  while (Date.now() - t0 < budgetMs) {
    const c = await evalJs('window.__bazaar.cam()');
    if (Math.abs(c.dist - c.dDist) < 0.12 && Math.abs(c.az - c.dAz) < 0.01 && Math.abs(c.el - c.dEl) < 0.01) {
      log('cam converged:', label);
      return true;
    }
    await sleep(5000);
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
const D1 = MANIFEST.rounds.map((n) => n.replace(/\.json$/, ''))[0];
await evalJs(`window.__bazaar.capSeek("${D1}", 12000)`, true);
await evalJs('window.__bazaar.setPlaying(false)');
await waitCam('town/default');
await shot('v4-01-default-town.png');
await evalJs('window.__bazaar.setCamView("high")');
await waitCam('high');
await shot('v4-02-high-grid.png');
log('hero re-shoot complete');
process.exit(0);
