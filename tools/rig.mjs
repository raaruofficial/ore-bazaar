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
const SHOTS = join(ROOT, 'bazaar-shots-2026-12-05');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 4321;
const CDP = 9333;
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

// v3: the rounds are real census rounds named by the extract
// manifest — read the same files the page serves.
const MANIFEST = JSON.parse(readFileSync(join(DIST, 'fixtures', 'manifest.json'), 'utf8'));
const NAMES = MANIFEST.rounds.map((n) => n.replace(/\.json$/, ''));
const [D1, D2, D3, D4, FEST] = NAMES;
const ROUND_JSON = (name) => JSON.parse(readFileSync(join(DIST, 'fixtures', 'rounds', name + '.json'), 'utf8'));
log('rounds:', NAMES.join(', '));

const mode = process.argv[2] || 'dump';

if (mode === 'detail') {
  // just the texture close framing (also the tail of mech mode):
  // festival fold, focus the champion's stall card-free, then
  // wheel-zoom the way a player would
  mkdirSync(SHOTS, { recursive: true });
  const bx = (expr, awaitP = false) => evalJs('window.__bazaar.' + expr, awaitP);
  await bx('capSeek("' + FEST + '", Number.MAX_SAFE_INTEGER)', true);
  await sleep(600);
  const champId = await evalJs(`(() => {
    const homes = window.__bazaar.snapshot().homes;
    const layout = window.__bazaar.town().layout;
    let best = null, bestSlot = 99;
    for (const [id, h] of Object.entries(homes)) {
      if (h.tile >= 0 && layout[h.tile].slot < bestSlot) { bestSlot = layout[h.tile].slot; best = id; }
    }
    return best;
  })()`);
  log('detail keeper:', champId);
  await bx('closeProfile()');
  await bx(`focusOnly("${champId}")`);
  const pump = async (ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(90);
    }
  };
  await pump(3500);
  const champPos = await bx(`keeperScreenPos("${champId}")`);
  if (champPos) {
    for (let i = 0; i < 3; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(champPos.x), y: Math.round(champPos.y), deltaX: 0, deltaY: -260 });
      await sleep(120);
    }
    await pump(3000);
  }
  await shot('14-closeup-detail.png');
  log('detail shot complete');
}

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
  // settle: wait while PUMPING frames — the headless compositor
  // only renders on demand, and phase-light lerps, keeper walks
  // and the damped camera all advance per rendered frame; a plain
  // sleep would photograph the transition half-finished (it did:
  // the first v2 trading still wore dawn's sky)
  async function settle(ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(90);
    }
  }

  if (process.env.SHOTS_TAIL === '1') {
    // tail-only pass: the three v3 captures that close the set
    // (sitters, connected ground, sign closeup) — each is a
    // self-contained capSettle / camera state, so a pass that
    // lost its process late (service restart) can finish the
    // set without re-shooting the whole day sequence
    await evalJs(`window.__bazaar.capSettle("${FEST}")`, true);
    await settle(3800);
    await shot('17-sitters-street.png');
    await evalJs('window.__bazaar.setCamView("high")');
    await settle(2600);
    await shot('18-paths-high.png');
    log('pathsCheck:', JSON.stringify(await evalJs('window.__bazaar.pathsCheck()')));
    await evalJs('window.__bazaar.setCamView("stall", 23)');
    await settle(2600);
    await shot('19-sign-closeup.png');
    log('shots tail complete');
    process.exit(0);
  }

  if (process.env.SHOTS_CLOSE === '1') {
    // close-framing only (13): the section that closes the
    // shots block, runnable alone when a pass died before it
    await seek(FEST, 'Number.MAX_SAFE_INTEGER');
    const closeId = await evalJs(`(() => {
      const homes = window.__bazaar.snapshot().homes;
      const layout = window.__bazaar.town().layout;
      let best = null, bestSlot = 99;
      for (const [id, h] of Object.entries(homes)) {
        if (h.tile >= 0 && layout[h.tile].slot < bestSlot) { bestSlot = layout[h.tile].slot; best = id; }
      }
      return best;
    })()`);
    log('close-up keeper:', closeId);
    await evalJs('window.__bazaar.closeProfile()');
    await evalJs(`window.__bazaar.focusOnly("${closeId}")`);
    await settle(6000);
    await shot('13-closeup-stall.png');
    log('shots close complete');
    process.exit(0);
  }

  // --- Day 1: dawn -> trading -> settlement -> dusk -> night ---
  await seek(D1, 200);
  await settle(1600);
  await shot('01-dawn.png');
  await seek(D1, 14000);
  await settle(3200);
  await shot('02-trading.png');
  await seek(D1, 'Number.MAX_SAFE_INTEGER');
  await settle(2200);
  await shot('03-settlement.png');
  await evalJs('window.__bazaar.setPhase("dusk")');
  await settle(1600);
  await shot('04-dusk.png');
  await evalJs('window.__bazaar.setPhase("night")');
  await settle(1600);
  await shot('05-night-market.png');
  await evalJs('window.__bazaar.switchTab("gazette")');
  await sleep(700);
  await shot('06-gazette-day1.png');
  await evalJs('window.__bazaar.switchTab("plaza")');

  // --- Day 5 (motherlode): the full fold ends at the bell; the
  // motherlode event (last in the round) starts the Golden Caravan,
  // which crosses over 11 render-seconds — settlement burst first,
  // then the caravan mid-plaza. ---
  await seek(FEST, 'Number.MAX_SAFE_INTEGER');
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

  // --- merchant card + full report: the window's best
  // multiplier — the sniper whose day-3 turn the gazette leads
  // with — chosen from the fold itself, not a fixture id ---
  const townDump = await evalJs('window.__bazaar.town()');
  let storyId = null, bestBM = -1;
  for (const [id, k] of Object.entries(townDump.keepers)) {
    if (k.totals && k.totals.bestMultMilli > bestBM) { bestBM = k.totals.bestMultMilli; storyId = id; }
  }
  log('story keeper:', storyId, 'bestMultMilli:', bestBM);
  await evalJs(`window.__bazaar.selectKeeper("${storyId}", { report: true })`);
  await sleep(1800);
  await shot('09-merchant-report.png');
  await evalJs('(() => { const secs = document.querySelectorAll("#profile .p-sec"); for (const s of secs) { if (s.textContent.indexOf("Full merchant report") === 0) { s.scrollIntoView(); return true; } } return false; })()');
  await sleep(700);
  await shot('09b-merchant-report-detail.png');
  await evalJs('window.__bazaar.closeProfile()');

  // --- board + regulars ---
  await evalJs(`window.__bazaar.toggleRegular("${storyId}")`);
  await evalJs('window.__bazaar.switchTab("board")');
  await sleep(700);
  await shot('10-board.png');
  await evalJs('window.__bazaar.switchTab("regulars")');
  await sleep(700);
  await shot('11-regulars.png');
  await evalJs('window.__bazaar.switchTab("gazette")');
  await sleep(700);
  await shot('12-gazette-full.png');
  await evalJs('window.__bazaar.switchTab("plaza")');

  // --- v3: markings at the DEFAULT framing (the owner's test:
  // tile numbers readable across the town without zooming) ---
  await evalJs('window.__bazaar.resetView()');
  await seek(D2, 14000);
  await settle(2600);
  await shot('15-markings-default.png');

  // --- v3: settlement popups on the sniper day — the multiplier
  // moment, chips over figures, a losing stall in the same frame ---
  await evalJs(`window.__bazaar.capSettle("${D3}")`, true);
  await settle(650);
  await shot('16-settlement-popups.png');

  // --- v3: sitters in the street — day 5 settled, chips faded,
  // the sat-out cast still standing at the gate and the plaza arc ---
  await evalJs(`window.__bazaar.capSettle("${FEST}")`, true);
  await settle(3800);
  await shot('17-sitters-street.png');

  // --- v3: connected ground from above + the paths proof ---
  await evalJs('window.__bazaar.setCamView("high")');
  await settle(2600);
  await shot('18-paths-high.png');
  log('pathsCheck:', JSON.stringify(await evalJs('window.__bazaar.pathsCheck()')));

  // --- v3: one sign, close — TILE 23, the festival winner ---
  await evalJs('window.__bazaar.setCamView("stall", 23)');
  await settle(2600);
  await shot('19-sign-closeup.png');
  await evalJs('window.__bazaar.resetView()');
  await settle(1200);

  // --- close framing: one stall, near camera — the texture proof.
  // Pick whoever stands at a prime slot (ring / circle mouth) and
  // let the snap camera settle on them.
  const closeId = await evalJs(`(() => {
    const homes = window.__bazaar.snapshot().homes;
    const layout = window.__bazaar.town().layout;
    let best = null, bestSlot = 99;
    for (const [id, h] of Object.entries(homes)) {
      if (h.tile >= 0 && layout[h.tile].slot < bestSlot) { bestSlot = layout[h.tile].slot; best = id; }
    }
    return best;
  })()`);
  log('close-up keeper:', closeId);
  // focus WITHOUT the card (the card would cover the stall) and
  // pump frames — the headless compositor only renders on demand,
  // and the damped camera needs real frames to travel
  await evalJs('window.__bazaar.closeProfile()');
  await evalJs(`window.__bazaar.focusOnly("${closeId}")`);
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 6000) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(100);
    }
  }
  await shot('13-closeup-stall.png');
  await evalJs('window.__bazaar.resetView()');
  log('capture matrix complete');
} else if (mode === 'mech') {
  // ============ MECHANISMS MATRIX (M1–M18) ============
  // Instrumented runs against the shipped mechanisms, Quarry
  // S0–S7 style: one named case per behavior, PASS/FAIL printed
  // from live state probes — never from reading the code.
  mkdirSync(SHOTS, { recursive: true });
  const results = [];
  const bx = (expr, awaitP = false) => evalJs('window.__bazaar.' + expr, awaitP);
  function report(id, name, pass, detail) {
    results.push({ id, name, pass: !!pass, detail });
    log((pass ? 'PASS' : 'FAIL'), id, name, '—', detail);
  }
  async function mouse(type, x, y, extra = {}) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
  }
  async function tap(x, y, holdMs = 0) {
    await mouse('mousePressed', x, y);
    if (holdMs) await sleep(holdMs);
    await mouse('mouseReleased', x, y);
  }
  async function drag(x1, y1, x2, y2, steps = 8) {
    await mouse('mousePressed', x1, y1);
    for (let i = 1; i <= steps; i++) {
      await mouse('mouseMoved', x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps);
      await sleep(30);
    }
    await mouse('mouseReleased', x2, y2);
  }
  async function touch(type, points) {
    await send('Input.dispatchTouchEvent', {
      type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 }))
    });
  }
  const cam = () => bx('cam()', false);
  const sel = () => bx('selectedId()');
  const dumpStr = async () => JSON.stringify(await bx('town()'));
  // wait until a keeper is standing still (walks run on render
  // time; a tap aimed at a walking keeper tests the walk, not the
  // tap) — probe twice with pumped frames between
  async function stablePos(id, useTag = false) {
    let prev = null;
    let stableIters = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 20000 && stableIters++ < 8) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      const p = await bx(useTag ? `tagScreenPos("${id}")` : `keeperScreenPos("${id}")`);
      if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 2) return p;
      prev = p;
      await sleep(300);
    }
    return prev;
  }

  // Tap a keeper's tag with a tight offset search. Proven
  // necessary by the TAPGRID diagnostic (tools/probe data,
  // 2026-12-05): at default framing a tag's pick box is only a
  // few px tall, and sub-10px drift between measuring a position
  // and tapping it (camera damping, figure settle, idle bob)
  // makes a single centre tap miss a box that verifiably exists
  // (one hit in the grid at +6px). The search mirrors a user's
  // precise tap on a small tag; the mechanism claim is unchanged
  // — a tap inside the pick box selects, drags/holds never do.
  // The tag position is re-measured before every attempt (a
  // neighbour hit focuses the camera and moves everything).
  async function tapOnKeeper(id) {
    const offs = [[0, 0], [0, 5], [0, -5], [5, 0], [-5, 0], [0, 10], [0, -10], [5, 5], [-5, 5], [5, -5], [-5, -5], [0, 15]];
    for (const [dx, dy] of offs) {
      const c = await bx(`tagScreenPos("${id}")`);
      if (!c) return null;
      await tap(c.x + dx, c.y + dy);
      await sleep(350);
      if ((await sel()) === id) return { x: c.x + dx, y: c.y + dy };
      if (await sel()) { await bx('selectKeeper(null)'); await sleep(250); }
    }
    return null;
  }

  if (process.env.M15ONLY === '1') {
    // standalone M15 (the case is self-contained: its own settle,
    // read at the settle moment) — for use when the full suite's
    // wall-clock under a loaded box outlives the glow elsewhere
    await bx('capSettle("' + D3 + '")', true);
    const mk0 = await bx('markingState()');
    try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* one tick */ }
    const mk = await bx('markingState()');
    report('M15', 'stall markings on all 25 stalls; winner lit at settlement',
      mk0.marked.length === 25 && mk0.glowTile === 3 && mk.glowI > 0.2,
      `marked=${mk0.marked.length}/25, glowTile=${mk0.glowTile} (day-3 winner), sign emissive=${mk.glowI.toFixed(2)}`);
    process.exit(0);
  }

  if (process.env.POPSHOTS === '1') {
    // the popup burst lives 3.4 wall-clock seconds; the shots
    // pass's settle() pumps outlived it under load. Fire three
    // captures back-to-back off the settle — no pumps between —
    // and keep them all; whichever lands inside the burst wins.
    mkdirSync(SHOTS, { recursive: true });
    await bx('capSettle("' + D3 + '")', true);
    await shot('pop-a.png');
    await shot('pop-b.png');
    await shot('pop-c.png');
    log('popshots done');
    process.exit(0);
  }

  if (process.env.GLOWGRID === '1') {
    // diagnostic: watch the win glow's lifecycle after a settle
    await bx('capSettle("' + D3 + '")', true);
    for (let i = 0; i < 12; i++) {
      const mk = await bx('markingState()');
      const s = await bx('settlement()');
      log('glowgrid', i, 'glowTile=' + mk.glowTile, 'glowI=' + mk.glowI.toFixed(3), 'winTile=' + (s ? s.winTile : 'none'));
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(120);
    }
    log('glowgrid done');
    process.exit(0);
  }

  if (process.env.TAPGRID === '1') {
    // diagnostic: freeze day 1 mid-round and tap a grid around
    // one keeper's tag + figure points, recording selections
    const TG = process.env.TAPGRID_ID || 'AbP4xfG6TvvkbXZwLTwM4pW9E39F4hjDii6g5gDRhcw9';
    await bx('capSeek("' + D1 + '", 14000)', true);
    await bx('setPlaying(false)');
    await bx('resetView()');
    for (let i = 0; i < 10; i++) { try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ } await sleep(150); }
    const tag = await bx(`tagScreenPos("${TG}")`);
    const fig = await bx(`keeperScreenPos("${TG}")`);
    log('tapgrid target', TG, 'tag', JSON.stringify(tag), 'fig', JSON.stringify(fig));
    const trial = async (label, x, y) => {
      await bx('selectKeeper(null)');
      await sleep(200);
      await tap(x, y);
      await sleep(400);
      const got = await sel();
      log('tapgrid', label, Math.round(x) + ',' + Math.round(y), '->', got === TG ? 'TARGET' : (got ? 'other:' + got.slice(0, 8) : 'null'));
    };
    if (tag) {
      await trial('tag center', tag.x, tag.y);
      for (const dy of [-24, -16, -10, -6, -3, 3, 6, 10, 16, 24]) await trial('tag dy' + dy, tag.x, tag.y + dy);
      for (const dx of [-14, -8, 8, 14]) await trial('tag dx' + dx, tag.x + dx, tag.y);
    }
    if (fig) {
      await trial('fig center', fig.x, fig.y);
      for (const dy of [-30, -15, 15, 30]) await trial('fig dy' + dy, fig.x, fig.y + dy);
    }
    log('tapgrid done');
    process.exit(0);
  }

  await bx('capSeek("' + D1 + '", 14000)', true);
  // freeze the town for targeting: left playing, the round runs
  // on at 4x and every measured position walks away from the tap
  await bx('setPlaying(false)');
  await sleep(1500);

  // pick a standing keeper for tap tests — an ISOLATED one: tags
  // are the primary tap target by design, so the target keeper's
  // tag must be clear of every other keeper's figure and tag, or
  // the tap honestly selects the neighbour (that is the mechanism
  // working, not failing). Walks settle first (positions measured
  // mid-walk ranked the wrong keeper in the v3 cast of 40), and
  // candidates are tried in isolation order until one selects
  // cleanly — the way a user's precise tap would.
  await bx('resetView()');
  {
    // pump until the damped camera is home and still (positions
    // measured against a moving camera ranked the wrong keeper)
    for (let i = 0; i < 14; i++) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      const c = await cam();
      if (Math.abs(c.dist - c.dDist) < 0.6 && Math.abs(c.target.x - 0) < 0.1 && Math.abs(c.target.z - 2.6) < 0.1) break;
      await sleep(150);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 5000) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(120);
    }
  }
  const tapCandidates = await evalJs(`(() => {
    const B = window.__bazaar;
    const homes = B.snapshot().homes;
    const ids = Object.keys(homes).filter((id) => homes[id].tile >= 0);
    const pos = {};
    for (const id of ids) { pos[id] = { f: B.keeperScreenPos(id), t: B.tagScreenPos(id) }; }
    const scored = [];
    for (const id of ids) {
      if (!pos[id].t) continue;
      let nearest = 1e9;
      for (const other of ids) {
        if (other === id) continue;
        for (const k of ['f', 't']) {
          const p = pos[other][k];
          if (!p) continue;
          nearest = Math.min(nearest, Math.hypot(p.x - pos[id].t.x, p.y - pos[id].t.y));
        }
      }
      scored.push({ id, nearest, x: pos[id].t.x, y: pos[id].t.y });
    }
    scored.sort((a, b) => b.nearest - a.nearest);
    return scored.slice(0, 4);
  })()`);
  log('tap candidates:', tapCandidates.map((c) => c.id.slice(0, 8)).join(', '));
  let tapId = null;
  let tapPos = null;
  for (const cand of tapCandidates) {
    const hit = await tapOnKeeper(cand.id);
    if (hit) { tapId = cand.id; tapPos = hit; break; }
  }
  if (!tapId) { tapId = tapCandidates[0].id; tapPos = await bx(`tagScreenPos("${tapId}")`); }
  log('tap target:', tapId);

  // M2 — tap semantics: the targeting phase's successful tap is
  // M2a's evidence (a re-tap after deselect would aim at a
  // position the focus camera has since moved away from)
  report('M2a', 'tap (<=10px, <=600ms) selects', (await sel()) === tapId, 'selected=' + (await sel()));
  await drag(tapPos.x, tapPos.y, tapPos.x + 42, tapPos.y + 10);
  await sleep(400);
  report('M2b', 'drag never misfires a tap', (await sel()) === tapId, 'selection unchanged after 42px drag');
  await bx('selectKeeper(null)');
  await tap(tapPos.x, tapPos.y, 850);
  await sleep(400);
  report('M2c', 'long-press (>600ms) does not select', (await sel()) === null, 'selected=' + (await sel()));

  // M1 — pinch is the app's; the page never zooms
  const dBefore = (await cam()).dDist;
  await touch('touchStart', [[260, 460], [300, 500]]);
  await sleep(60);
  await touch('touchMove', [[230, 430], [330, 530]]);
  await sleep(60);
  await touch('touchMove', [[200, 400], [360, 560]]);
  await sleep(60);
  await touch('touchEnd', []);
  await sleep(500);
  const scale = await evalJs('window.visualViewport ? window.visualViewport.scale : 1');
  const dAfter = (await cam()).dDist;
  report('M1', 'pinch zooms the camera, never the page', scale === 1 && dAfter < dBefore * 0.97,
    `viewport scale=${scale}, cam dDist ${dBefore.toFixed(1)} -> ${dAfter.toFixed(1)}`);

  // M3 — drag-pan detaches snap (drag from bare canvas at the
  // frame's left edge — the merchant card covers the centre-bottom
  // when a keeper is selected, and a drag that starts on the card
  // is the card's gesture, not the camera's)
  await bx(`selectKeeper("${tapId}")`);
  await sleep(300);
  const focBefore = (await cam()).focusId;
  await drag(48, 300, 128, 322);
  await sleep(400);
  const focAfter = (await cam()).focusId;
  report('M3', 'drag-pan detaches snap', focBefore === tapId && focAfter === null,
    `focus ${focBefore} -> ${focAfter}, selection kept=${(await sel()) === tapId}`);

  // M4 — tap-away preserves user zoom
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 270, y: 480, deltaX: 0, deltaY: -420 });
  await sleep(500);
  const ud = (await cam()).userDist;
  await bx(`selectKeeper("${tapId}")`);
  await sleep(300);
  await tap(270, 90); // sky — empty
  await sleep(600);
  const c4 = await cam();
  report('M4', 'tap-away preserves user zoom', (await sel()) === null && Math.abs(c4.userDist - ud) < 0.01 && Math.abs(c4.dDist - ud) < 0.6,
    `userDist ${ud && ud.toFixed(1)} kept, dDist back to ${c4.dDist.toFixed(1)}`);

  // M5 — double-tap on empty ground resets home
  await drag(270, 500, 350, 470);
  await sleep(300);
  await mouse('mousePressed', 270, 90); await mouse('mouseReleased', 270, 90);
  await sleep(120);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 270, y: 90, button: 'left', buttons: 1, clickCount: 2 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 270, y: 90, button: 'left', buttons: 0, clickCount: 2 });
  await sleep(900);
  const c5 = await cam();
  report('M5', 'double-tap-empty resets home', Math.abs(c5.dAz - 0.698) < 0.02 && c5.userDist === null && Math.abs(c5.dDist - c5.fitDistance) < 0.8,
    `dAz=${c5.dAz.toFixed(3)}, userDist=${c5.userDist}, dDist=${c5.dDist.toFixed(1)} vs fit ${c5.fitDistance.toFixed(1)}`);

  // M6 — mid-flight retargeting settles on the new keeper
  const ids = await evalJs('Object.keys(window.__bazaar.snapshot().homes).filter((id) => window.__bazaar.snapshot().homes[id].tile >= 0)');
  const idA = ids[0], idB = ids[Math.min(3, ids.length - 1)];
  await bx(`selectKeeper("${idA}")`);
  await sleep(150);
  await bx(`selectKeeper("${idB}")`);
  await sleep(2600);
  const tp6 = await bx(`tagScreenPos("${idB}")`);
  const inBand = tp6 && tp6.x > 60 && tp6.x < 480 && tp6.y > 150 && tp6.y < 720;
  report('M6', 'mid-flight retarget settles on B', (await cam()).focusId === idB && inBand,
    `focus=${(await cam()).focusId}, B tag at ${tp6 ? Math.round(tp6.x) + ',' + Math.round(tp6.y) : 'none'}`);

  // M7 — selection coherence: tabs, phase change, camera move
  await bx('switchTab("board")'); await sleep(250);
  await bx('switchTab("gazette")'); await sleep(250);
  await bx('switchTab("plaza")');
  await bx('setPhase("dusk")');
  await sleep(300);
  const profVisible = await evalJs('!document.getElementById("profile").hidden');
  report('M7a', 'selection survives tabs + phase change', (await sel()) === idB && profVisible, 'card open, selection=' + (await sel()));
  await shot('mech-m7-selection.png');
  await bx('selectKeeper(null)');
  await sleep(300);
  const c7 = await cam();
  report('M7b', 'clearing selection leaves no orphans', (await sel()) === null && c7.focusId === null, 'focus and card cleared together');

  // M8 — transport determinism: played path == seeked path at same offset
  await bx('foldTo(1, 0)', true);
  await bx('setSpeed(4)');
  await bx('setPlaying(true)');
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      const off = (await bx('transport()')).offsetMs;
      if (off >= 20000) break;
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(100);
    }
  }
  await bx('setPlaying(false)');
  const playedOff = (await bx('transport()')).offsetMs;
  const playedDump = await dumpStr();
  await bx(`foldTo(1, ${Math.floor(playedOff)})`, true);
  const seekedDump = await dumpStr();
  report('M8', 'played fold == seeked fold at same offset', playedDump === seekedDump,
    `offset ${Math.round(playedOff)}ms, dumps ${playedDump === seekedDump ? 'identical' : 'DIVERGE'}`);
  await bx('setSpeed(1)');

  // M9 — transport controls land in defined states
  const off1 = (await bx('transport()')).offsetMs;
  await sleep(700);
  const off2 = (await bx('transport()')).offsetMs;
  report('M9a', 'pause freezes the fold offset', off1 === off2, `offset ${off1} held over 700ms`);
  await bx('skipToSettlement()', true);
  await sleep(400);
  const snap9 = await bx('snapshot()');
  report('M9b', 'skip-to-settlement lands at the bell', snap9.closed === true && snap9.winning_tile !== null && (await bx('phase()')) === 'settlement',
    `closed=${snap9.closed}, winner tile=${snap9.winning_tile}, phase=${await bx('phase()')}`);
  const settleDump = await dumpStr();
  await bx('capSeek("' + D2 + '", 3000)', true);
  const backDump = await dumpStr();
  const backSnap = await bx('snapshot()');
  report('M9c', 'scrub-back restores the earlier fold exactly', backSnap.closed === false && backDump !== settleDump && backDump === (await (async () => { await bx('foldTo(1, 3000)', true); return dumpStr(); })()),
    'closed=false again, dump stable across refolds');

  // M10 — resize/orientation mid-selection
  await bx('capSeek("' + D2 + '", 14000)', true);
  await sleep(800);
  const idR = await evalJs('Object.keys(window.__bazaar.snapshot().homes).find((id) => window.__bazaar.snapshot().homes[id].tile >= 0)');
  await bx(`selectKeeper("${idR}")`);
  await sleep(1200);
  const fitP = (await cam()).fitDistance;
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1.5, mobile: true });
  await evalJs('window.dispatchEvent(new Event("resize"))');
  await sleep(1200);
  const c10 = await cam();
  report('M10', 'rotation keeps selection + sane framing', (await sel()) === idR && Math.abs(c10.fitDistance - fitP) > 1 && c10.focusId === idR,
    `fit ${fitP.toFixed(1)} -> ${c10.fitDistance.toFixed(1)}, selection kept`);
  await shot('mech-m10-landscape.png');
  await send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 1.5, mobile: true });
  await evalJs('window.dispatchEvent(new Event("resize"))');
  await sleep(800);

  // M11 — visibility: hidden freezes, visible resumes (simulated
  // visibility state — the headless shell has no real tab switch;
  // the handler path itself is what is exercised. Frames are
  // pumped throughout: on a real screen rAF flows whenever the
  // tab is visible, so the freeze must come from the transport's
  // state, never from a starved frame loop)
  async function pumpWait(ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(80);
    }
  }
  await bx('foldTo(0, 4000)', true);
  await bx('setPlaying(true)');
  await pumpWait(600);
  await evalJs(`(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  })()`);
  await pumpWait(300);
  const offH1 = (await bx('transport()')).offsetMs;
  await pumpWait(700);
  const offH2 = (await bx('transport()')).offsetMs;
  await evalJs(`(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    return true;
  })()`);
  await pumpWait(700);
  const offV = (await bx('transport()')).offsetMs;
  report('M11', 'tab-hidden freezes, return resumes from the fold', offH1 === offH2 && offV > offH2,
    `frozen at ${offH1} while hidden, resumed to ${offV}`);
  await bx('setPlaying(false)');

  // M12 — governor stage 2: every mechanism still works
  await bx('setGov(2)');
  await sleep(900);
  const stage = (await bx('interaction()')).govStage;
  await shot('mech-m12-stage2.png');
  let m12tap = false;
  let m12sel = null;
  {
    await bx('capSeek("' + D1 + '", 14000)', true);
    await bx('setPlaying(false)');
    // isolate the claim under test (a tap on a standing keeper at
    // stage 2): close the card M10 left open — a tap that lands on
    // the card is the card's gesture — and let the camera come
    // home so positions are still
    await bx('selectKeeper(null)');
    await bx('resetView()');
    const hit12 = await tapOnKeeper(tapId);
    if (hit12) { m12sel = await sel(); m12tap = m12sel === tapId; }
  }
  await bx('skipToSettlement()', true);
  const snap12 = await bx('snapshot()');
  report('M12', 'stage-2 governor: tap + transport intact', stage === 2 && m12tap && snap12.closed === true,
    `stage=${stage}, figure-tap selected=${m12sel}, skip settled=${snap12.closed}`);
  await bx('setGov(null)');

  // M13 — seek out of a live caravan: effects die, fold is dawn's
  await bx('capSeek("' + FEST + '", Number.MAX_SAFE_INTEGER)', true);
  {
    const t0 = Date.now();
    let car = false;
    while (Date.now() - t0 < 30000) {
      car = (await bx('interaction()')).caravan;
      if (car) break;
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(120);
    }
    log('caravan live before interrupt:', car);
  }
  await sleep(600);
  await bx('foldTo(4, 200)', true);
  await sleep(400);
  const carAfter = (await bx('interaction()')).caravan;
  const dawnDump = await dumpStr();
  await bx('capSeek("' + FEST + '", 200)', true);
  const dawnDump2 = await dumpStr();
  report('M13', 'seek mid-caravan: caravan gone, fold is dawn', carAfter === false && dawnDump === dawnDump2,
    `caravan=${carAfter}, dawn dumps ${dawnDump === dawnDump2 ? 'identical' : 'DIVERGE'}`);

  // ============ v3 MECHANISMS (M14–M18) ============
  async function pumpFrames(ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(90);
    }
  }

  // M14 — settlement popups: chips over figures at the bell, a
  // multiplier badge carrying the sniper day's best multiple, at
  // least one losing chip — and the fold's settlement deltas
  // equal the extract's settlement event, wallet for wallet
  await bx('capSettle("' + D3 + '")', true);
  await pumpFrames(700);
  const popInfo = await evalJs(`(() => {
    const pops = [...document.querySelectorAll('#popups .pop')];
    return {
      n: pops.length,
      mults: [...document.querySelectorAll('#popups .pop-mult')].map((e) => e.textContent),
      losses: document.querySelectorAll('#popups .pop-loss').length,
      gains: document.querySelectorAll('#popups .pop-gain').length,
      ores: document.querySelectorAll('#popups .pop-ore').length
    };
  })()`);
  const s3 = await bx('settlement()');
  const extract3 = ROUND_JSON(D3).find((e) => e.kind === 'settlement');
  let deltasMatch = !!s3 && Object.keys(s3.deltas).length === Object.keys(extract3.deltas).length;
  if (deltasMatch) {
    for (const [id, exp] of Object.entries(extract3.deltas)) {
      const got = s3.deltas[id];
      if (!got || got.deployed !== exp[0] || got.returned !== exp[1] || got.oreRaw !== exp[2] ||
          got.net !== exp[1] - exp[0] ||
          got.multMilli !== (exp[0] > 0 ? Number((BigInt(exp[1]) * 1000n) / BigInt(exp[0])) : 0)) {
        deltasMatch = false;
        break;
      }
    }
  }
  report('M14', 'settlement popups + fold deltas == extract deltas',
    popInfo.n > 0 && popInfo.mults.length > 0 && popInfo.losses > 0 && popInfo.ores > 0 && deltasMatch,
    `chips=${popInfo.n}, mult badges=${popInfo.mults.join('/')}, loss rows=${popInfo.losses}, ore rows=${popInfo.ores}, deltas==extract=${deltasMatch}`);
  await shot('mech-m14-popups.png');

  // M15 — markings: all 25 stalls carry sign + medallion, and the
  // winning stall's marking is lit in step with the popups
  // (M15's own settle: the glow lives 3.4 render-seconds by
  // design — glowTile is synchronous state set inside
  // firePopups; one pumped frame applies the emissive. The
  // GLOWGRID diagnostic proved tile 3 lit at 0.50 after one
  // frame; reading after M14's screenshot + pumps outlived it.)
  await bx('capSettle("' + D3 + '")', true);
  const mk0 = await bx('markingState()');
  try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* one tick */ }
  const mk = await bx('markingState()');
  report('M15', 'stall markings on all 25 stalls; winner lit at settlement',
    mk0.marked.length === 25 && mk0.glowTile === 3 && mk.glowI > 0.2,
    `marked=${mk0.marked.length}/25, glowTile=${mk0.glowTile} (day-3 winner), sign emissive=${mk.glowI.toFixed(2)}`);

  // M16 — connected ground, proven from the live placement
  const pc = await bx('pathsCheck()');
  report('M16', 'connected ground: every stall front reaches circulation',
    pc.connected === 25 && pc.total === 25, `connected=${pc.connected}/${pc.total}`);

  // M17 — the sat-out result: on the festival day the fold holds
  // sitters who are NOT in the deltas (no chip — absence is the
  // signal), and a sitter with a trading history carries a real
  // preserved-SOL tally in their record
  await bx('capSettle("' + FEST + '")', true);
  await pumpFrames(400);
  const s5 = await bx('settlement()');
  const sitterIds = Object.keys(s5.sitters);
  let preservedOk = false, sampleSitter = null;
  for (const id of sitterIds) {
    if (s5.deltas[id]) continue;
    const v = await bx(`view("${id}")`);
    if (v && v.totals.solPreserved > 0 && v.totals.roundsSat >= 1) { preservedOk = true; sampleSitter = id; break; }
  }
  report('M17', 'sat-out result: sitters chip-free with preserved tallies',
    sitterIds.length >= 8 && preservedOk,
    `sitters=${sitterIds.length} on the festival day, sample=${sampleSitter ? sampleSitter.slice(0, 8) + '…' : 'none'} preserved>0`);

  // M18 — per-individual tally vs the extract: the sniper's day-3
  // row (deployed / returned / ORE / multiplier) matches the
  // settlement event exactly
  let sniperId = null, sniperExp = null, sniperBest = -1;
  for (const [id, exp] of Object.entries(extract3.deltas)) {
    const m = exp[0] > 0 ? exp[1] / exp[0] : 0;
    if (m > sniperBest) { sniperBest = m; sniperId = id; sniperExp = exp; }
  }
  const vSnipe = await bx(`view("${sniperId}")`);
  const dRow = vSnipe ? vSnipe.days.find((d) => d.day === 3) : null;
  report('M18', 'individual tally recounts against the extract',
    !!dRow && dRow.deployed === sniperExp[0] && dRow.returned === sniperExp[1] &&
      dRow.oreRaw === sniperExp[2] && dRow.multMilli >= 20000,
    `sniper=${sniperId.slice(0, 8)}… day3 deployed=${dRow && dRow.deployed}, returned=${dRow && dRow.returned}, oreRaw=${dRow && dRow.oreRaw}, multMilli=${dRow && dRow.multMilli}`);

  // --- texture close framing: focus the champion's stall, then
  // wheel-zoom the way a player would — one stall, near camera,
  // wood grain / fabric weave / paving stones individually readable
  await bx('closeProfile()');
  await bx('setGov(null)');
  await bx('capSeek("' + FEST + '", Number.MAX_SAFE_INTEGER)', true);
  await sleep(600);
  const champId = await evalJs(`(() => {
    const homes = window.__bazaar.snapshot().homes;
    const layout = window.__bazaar.town().layout;
    let best = null, bestSlot = 99;
    for (const [id, h] of Object.entries(homes)) {
      if (h.tile >= 0 && layout[h.tile].slot < bestSlot) { bestSlot = layout[h.tile].slot; best = id; }
    }
    return best;
  })()`);
  await bx(`focusOnly("${champId}")`);
  {
    const t0 = Date.now();
    while (Date.now() - t0 < 3500) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(90);
    }
  }
  const champPos = await bx(`keeperScreenPos("${champId}")`);
  if (champPos) {
    for (let i = 0; i < 3; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(champPos.x), y: Math.round(champPos.y), deltaX: 0, deltaY: -260 });
      await sleep(120);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      try { await send('Page.captureScreenshot', { format: 'png' }); } catch { /* pump */ }
      await sleep(90);
    }
  }
  await shot('14-closeup-detail.png');
  await bx('resetView()');

  const fails = results.filter((r) => !r.pass);
  log(`MECH MATRIX: ${results.length - fails.length}/${results.length} PASS` + (fails.length ? ' — FAILING: ' + fails.map((f) => f.id).join(', ') : ''));
  writeFileSync(join(SHOTS, 'mech-results.json'), JSON.stringify(results, null, 1));
}

ws.close();
server.close();
process.exit(0);
