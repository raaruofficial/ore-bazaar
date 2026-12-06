// ORE BAZAAR v4 side-by-side — capture the LIVE Quarry pit at
// its default framing in the same 540x960 frame as the town
// captures. The first attempt (inside rig-grid.mjs) caught a
// blank viewport: the live page was still loading under box
// load. This script retries captures until one carries real
// content (PNG size is the tell: a blank frame is ~6 KB, the
// rendered pit is hundreds of KB).
import { spawn } from 'child_process';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

const ROOT = new URL('..', import.meta.url).pathname;
const SHOTS = join(ROOT, 'bazaar-shots-v4-2026-12-05');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const CDP = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
mkdirSync(SHOTS, { recursive: true });
const chrome = spawn(CHROME, [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  `--remote-debugging-port=${CDP}`,
  '--window-size=540,960',
  'about:blank'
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
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 1.5, mobile: true });
await send('Page.navigate', { url: 'https://raaruofficial.github.io/ore-quarry-flash-4/' });
log('navigated to live quarry');
let best = null;
for (let attempt = 1; attempt <= 8; attempt++) {
  await sleep(30000);
  try {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const kb = Math.round((r.data.length * 3) / 4 / 1024);
    log(`attempt ${attempt}: ${kb} KB`);
    if (!best || r.data.length > best.length) best = r.data;
    if (kb > 120) break;
  } catch (e) {
    log(`attempt ${attempt}: capture failed: ${e.message}`);
  }
}
if (best) {
  writeFileSync(join(SHOTS, 'v4-06-quarry-pit-default.png'), Buffer.from(best, 'base64'));
  log('quarry frame written');
} else {
  log('NO quarry frame captured');
  process.exit(1);
}
process.exit(0);
