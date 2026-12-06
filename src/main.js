import { createRoundState, applyEvent, EventPlayer, loadFixtureRound, formatSol, formatOre } from './feed.js';
import { createScene } from './scene.js';
import { createTownTracker, TIER_NAMES, pitchName, nameOf, fmtMult } from './town.js';
import { createPopups, rankDeltas, stallChipNode } from './popups.js';
import { createRegulars, REGULARS_POLICY } from './regulars.js';

// ORE BAZAAR — one market day, dawn to bell, on the fixture rounds.
// Each round is a DAY: it opens at dawn (porters haul the stock in),
// trades while the deploys land, settles with a bell when the round
// closes, dims through dusk into the teal night market, and the next
// round dawns. The town tracker remembers everything across days —
// stalls, streaks, rivalries, the gazette — so the town you return
// to is not the town you left.

// Round order comes from the extract manifest (fixtures/
// manifest.json, built by tools/build_extract.py from the census
// substrate) — the town plays real recorded rounds, in order.
let ROUND_ORDER = [];
let ALL_MINERS = [];

const fetchJson = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error('fetch failed: ' + url);
  return r.json();
};

const plazaEl = document.getElementById('plaza');
const bannerEl = document.getElementById('banner');
const factDayEl = document.getElementById('fact-day');
const factRoundEl = document.getElementById('fact-round');
const factKeepersEl = document.getElementById('fact-keepers');
const factPotEl = document.getElementById('fact-pot');
const factPhaseEl = document.getElementById('fact-phase');
const profileEl = document.getElementById('profile');
const panelEl = document.getElementById('panel');
const tabsEl = document.getElementById('tabs');
const boardBadgeEl = document.getElementById('board-badge');
const gazBadgeEl = document.getElementById('gaz-badge');
const regBadgeEl = document.getElementById('reg-badge');

const scene = createScene(plazaEl);
scene.start();
window.addEventListener('resize', () => scene.resize());

// Settlement popups: positions arrive already in viewport px
// (tagScreenPos / worldScreenPos), so the projector is identity.
const popups = createPopups({
  layer: document.getElementById('popups'),
  project: (p) => p
});

let town = createTownTracker();
const regulars = createRegulars();
let state = createRoundState();
const recordsById = new Map();
let openProfileId = null;
let reportOpen = false;
let activeTab = 'plaza';
let gazetteSeen = 0;
let festivalTile = -1;
let dayWinners = new Set(); // keeper ids who won the most recent closed day
const regularBeaconed = new Set(); // regulars already beaconed this round

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function hexCss(hex) { return '#' + (hex >>> 0).toString(16).padStart(6, '0'); }

function sol2(lamports) {
  const whole = Math.floor(lamports / 1e9);
  const frac2 = Math.floor((lamports % 1e9) / 1e7);
  return whole + '.' + String(frac2).padStart(2, '0');
}

function statRow(label, value) {
  return '<div class="p-row"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>';
}

function fingerprintGrid(perTile) {
  const max = Math.max(...perTile, 0);
  let cells = '';
  for (let i = 0; i < 25; i++) {
    const v = perTile[i];
    const alpha = v > 0 && max > 0 ? 0.2 + 0.8 * (v / max) : 0;
    const style = v > 0 ? ' style="background:rgba(232,179,61,' + alpha.toFixed(2) + ')"' : '';
    const label = v > 0 ? sol2(v) : '';
    cells += '<div class="p-cell' + (v > 0 ? ' on' : '') + '"' + style +
      ' title="Tile ' + i + ': ' + formatSol(v) + ' SOL">' + label + '</div>';
  }
  return '<div class="p-grid">' + cells + '</div>';
}

// ---------------- stalls: the town's memory, worn visibly ----------------
let garlandTiles = new Set(); // stalls whose holder took the last closed day

function refreshStalls() {
  // earned placement: the town plan deals pitches to slots by the
  // holder's lifetime record (layout.js) — champions' row first
  const lay = town.layout();
  const list = [];
  for (let t = 0; t < 25; t++) {
    list.push({
      tile: t,
      holder: town.holderOf(t),
      tier: town.tierOf(t),
      dark: town.isDark(t),
      garland: garlandTiles.has(t),
      golden: t === festivalTile,
      slot: lay[t].slot
    });
  }
  scene.refreshStalls(list);
}

// ---------------- merchant card + full report ----------------
function renderProfile() {
  if (!openProfileId) return;
  const record = recordsById.get(openProfileId);
  if (!record) return;
  const v = town.view(openProfileId);
  const liv = scene.liveryFor(record) || { torso: 0x888888, helmet: 0x555555 };
  const homes = scene.snapshotHomes();
  const home = homes[openProfileId];
  const share = state.total_deployed_lamports > 0 ? (v.roundSol / state.total_deployed_lamports) * 100 : 0;
  // The bell's verdict on the most recent closed day — going to a
  // stall and not going both land here, in numbers.
  const lastDayEntry = v.days.length ? v.days[v.days.length - 1] : null;
  const settled = (lastDayEntry && town.daysClosed() > 0 && lastDayEntry.day === town.daysClosed())
    ? lastDayEntry : null;
  let settleHtml = '';
  if (settled) {
    settleHtml = '<div class="p-sec">At the bell — day ' + settled.day + '</div>';
    if (settled.went) {
      settleHtml +=
        statRow('ORE gained', '+' + formatOre(settled.oreRaw) + ' ORE') +
        (settled.net > 0
          ? statRow('SOL gained', '+' + formatSol(settled.net) + ' SOL')
          : statRow('SOL lost', '−' + formatSol(-settled.net) + ' SOL')) +
        statRow('SOL back', formatSol(settled.returned) + ' of ' + formatSol(settled.deployed) + ' SOL') +
        (settled.multMilli >= 2000 ? statRow('Multiplier', '×' + fmtMult(settled.multMilli) + ' on the day') : '');
    } else {
      settleHtml +=
        statRow('Sat out', 'No stall visited') +
        statRow('SOL preserved', formatSol(settled.preserved) + ' SOL kept (typical stake)') +
        statRow('ORE missed', formatOre(settled.missedOreRaw) + ' ORE — modelled');
    }
  }
  const initials = record.handle.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase();
  const holderHere = v.homeTile >= 0 ? town.holderOf(v.homeTile) : null;

  let html =
    '<div class="p-head">' +
      '<div class="p-ident" style="background:linear-gradient(135deg,' + hexCss(liv.torso) + ',' + hexCss(liv.helmet) + ')">' + esc(initials) + '</div>' +
      '<div class="p-title">' +
        '<div class="p-eyebrow">Stall-keeper</div>' +
        '<div class="p-handle">' + esc(nameOf(record)) + '</div>' +
        '<div class="p-sub">' + esc(record.id) + ' · <span class="p-rank">rank #' + record.global_rank + '</span></div>' +
      '</div>' +
      '<button class="star' + (regulars.isRegular(openProfileId) ? ' on' : '') + '" data-fav="' + esc(openProfileId) + '" aria-label="Make a regular">' +
        (regulars.isRegular(openProfileId) ? '★' : '☆') + '</button>' +
      '<button class="p-close" data-close="1" aria-label="Close">&times;</button>' +
    '</div>' +
    '<div class="p-sec">Their stall</div>' +
    (v.homeTile >= 0
      ? statRow('Home pitch', 'Tile ' + v.homeTile + ' — ' + pitchName(v.homeTile)) +
        statRow('Stall', TIER_NAMES[town.tierOf(v.homeTile)] + (v.holdsHome ? ' · they hold it' : ' · held by ' + (holderHere ? nameOf(recordsById.get(holderHere)) || holderHere : '—')))
      : statRow('Home pitch', 'No deploys yet in this market')) +
    '<div class="p-sec">Today</div>' +
    statRow('Deployed today', formatSol(v.roundSol) + ' SOL') +
    statRow('Share of the day', share.toFixed(1) + '%') +
    statRow('Pitches worked', v.roundTiles + ' of 25') +
    statRow('Standing at', home ? 'tile ' + home.tile : 'the gate') +
    settleHtml +
    '<div class="p-sec">In this market</div>' +
    statRow('Days at the plaza', String(v.daysActive)) +
    statRow('Deploys', String(v.deploys)) +
    statRow('SOL deployed', formatSol(v.sol) + ' SOL') +
    statRow('ORE gained', '+' + formatOre(v.totals.oreGainedRaw) + ' ORE') +
    statRow('SOL gained', '+' + formatSol(v.totals.solGained) + ' SOL') +
    statRow('SOL lost', '−' + formatSol(v.totals.solLost) + ' SOL') +
    (v.totals.roundsSat > 0
      ? statRow('Days sat out', String(v.totals.roundsSat) + ' · kept ' + formatSol(v.totals.solPreserved) + ' SOL')
      : '') +
    (v.totals.bestMultMilli >= 2000 ? statRow('Best multiplier', '×' + fmtMult(v.totals.bestMultMilli)) : '') +
    statRow('Days taken', String(v.wins)) +
    (v.winStreak >= 2 ? statRow('Streak', v.winStreak + ' days in the money') : '') +
    (v.rival ? statRow('Rival', (nameOf(recordsById.get(v.rival.id)) || v.rival.id) + ' · ' + v.rival.count + ' days shared in the money') : '') +
    '<div class="p-lbl">Tile fingerprint — where they work</div>' +
    fingerprintGrid(v.perTile) +
    '<div class="p-sec">Lifetime record</div>' +
    statRow('Lifetime deployed', formatSol(record.lifetime_deployed_lamports) + ' SOL') +
    statRow('Lifetime ORE rewards', formatOre(record.lifetime_rewards_ore_atomic) + ' ORE') +
    statRow('Global rank', '#' + record.global_rank) +
    '<button class="report-btn" data-report="1">' + (reportOpen ? 'Hide full report' : 'Full merchant report') + '</button>';

  if (reportOpen) html += renderReport(v, record);

  html += '<div class="p-fine">Real census rounds — this market replays five recorded ORE rounds ' +
    'from the estate&rsquo;s census. SOL deployed is recorded fact. SOL returned and ORE won are the ' +
    'estate&rsquo;s pro-rata model over each round&rsquo;s recorded payout pools, recounted exactly; ' +
    'the day&rsquo;s timing is staged playback (the chain keeps no intra-round clock). A sat-out ' +
    'day&rsquo;s preserved SOL is the keeper&rsquo;s typical stake, unspent; its missed ORE is ' +
    'modelled on that stake and labelled as such. Names are short wallet addresses — these miners ' +
    'hold no .skr names, and none are invented for them.</div>';

  profileEl.innerHTML = html;
}

function renderReport(v, record) {
  let html = '<div class="p-sec">Full merchant report — ' + esc(nameOf(record)) + '</div>';
  html += '<div class="p-lbl">Day by day</div>';
  if (!v.days.length) {
    html += '<div class="lb-empty">No days traded yet in this market.</div>';
  } else {
    html += '<div class="rep-table">';
    html += '<div class="rep-row rep-head"><span>Day</span><span>SOL in</span><span>SOL back</span><span>ORE</span><span>Net</span><span>Mult</span></div>';
    for (const d of v.days) {
      if (d.went) {
        html += '<div class="rep-row"><span>' + d.day + ' · r' + d.round + '</span><span>' +
          formatSol(d.deployed) + '</span><span>' + formatSol(d.returned) + '</span><span>' +
          '+' + formatOre(d.oreRaw) + '</span><span>' +
          (d.net >= 0 ? '+' : '−') + formatSol(Math.abs(d.net)) + (d.won ? ' ◆' : '') + '</span><span>' +
          (d.multMilli >= 2000 ? '×' + fmtMult(d.multMilli) : '—') + '</span></div>';
      } else {
        html += '<div class="rep-row"><span>' + d.day + ' · r' + d.round + '</span><span>—</span><span>' +
          'kept ' + formatSol(d.preserved) + '</span><span>' +
          'missed ' + formatOre(d.missedOreRaw) + '*</span><span>sat out</span><span>—</span></div>';
      }
    }
    html += '</div>';
  }
  html += '<div class="p-lbl">Best pitches</div>';
  if (!v.bestTiles.length) {
    html += '<div class="lb-empty">No pitch history yet.</div>';
  } else {
    for (const b of v.bestTiles) {
      html += statRow('Tile ' + b.tile + ' — ' + pitchName(b.tile), formatSol(b.sol) + ' SOL · ' + Math.round(b.share * 100) + '% of their trade');
    }
  }
  html += '<div class="p-lbl">The window&rsquo;s tally</div>';
  html += statRow('ORE gained', '+' + formatOre(v.totals.oreGainedRaw) + ' ORE');
  html += statRow('SOL gained', '+' + formatSol(v.totals.solGained) + ' SOL');
  html += statRow('SOL lost', '−' + formatSol(v.totals.solLost) + ' SOL');
  html += statRow('Days sat out', String(v.totals.roundsSat));
  html += statRow('SOL preserved by sitting', formatSol(v.totals.solPreserved) + ' SOL');
  html += statRow('ORE missed sitting', formatOre(v.totals.missedOreRaw) + ' ORE — modelled');
  if (v.totals.bestMultMilli > 0) html += statRow('Best multiplier', '×' + fmtMult(v.totals.bestMultMilli));
  if (v.stallsWorked.length) {
    html += '<div class="p-lbl">Stalls worked</div>';
    for (const s of v.stallsWorked) {
      html += statRow('Tile ' + s.tile + ' — ' + pitchName(s.tile), s.rounds + (s.rounds === 1 ? ' round' : ' rounds'));
    }
  }
  html += '<div class="p-lbl">Form</div>';
  html += statRow('Current streak', v.winStreak > 0 ? v.winStreak + (v.winStreak === 1 ? ' day' : ' days') + ' in the money' : 'Out of the money');
  html += statRow('Best streak', v.bestWinStreak + (v.bestWinStreak === 1 ? ' day' : ' days'));
  html += statRow('Days taken', v.wins + ' of ' + v.daysActive + ' days traded');
  if (v.rival) {
    const rr = recordsById.get(v.rival.id);
    html += statRow('Chief rival', (rr ? nameOf(rr) : v.rival.id) + ' — ' + v.rival.count + ' days shared in the money');
  }
  html += '<div class="p-fine">Every figure in this report is recounted from the market&rsquo;s own event fold — ' +
    'deploys are recorded fact; returns and ORE are the pro-rata model over the rounds&rsquo; recorded pools; ' +
    '*missed ORE is modelled on the keeper&rsquo;s typical stake. Report depth is governed by a single policy ' +
    'constant (REGULARS_POLICY.reportDepth, currently &ldquo;open&rdquo;) — the Merchant Pass seam: depth is ' +
    'where a real pass would sit. In this build the report is free, in full.</div>';
  return html;
}

function openProfile(id, withReport) {
  if (!recordsById.has(id)) return;
  openProfileId = id;
  reportOpen = !!withReport;
  scene.setSelectedMiner(id);
  profileEl.hidden = false;
  renderProfile();
}

function closeProfile() {
  openProfileId = null;
  reportOpen = false;
  scene.setSelectedMiner(null);
  scene.clearFocus();
  profileEl.hidden = true;
  profileEl.innerHTML = '';
}

// THE selection entry point — canvas taps, board rows, regular chips
// and report buttons all drive selection through here.
function selectKeeper(id, opts) {
  if (id && recordsById.has(id)) {
    openProfile(id, opts && opts.report);
    scene.focusMiner(id);
  } else {
    closeProfile();
  }
}

scene.setMinerTapHandler((id) => { selectKeeper(id); });

profileEl.addEventListener('click', (e) => {
  if (!e.target || !e.target.closest) return;
  const fav = e.target.closest('[data-fav]');
  if (fav) { toggleRegular(fav.getAttribute('data-fav')); return; }
  if (e.target.closest('[data-report]')) { reportOpen = !reportOpen; renderProfile(); return; }
  if (e.target.closest('[data-close]')) closeProfile();
});

// ---------------- tabs: gazette / board / regulars ----------------
function roundRanks() {
  const rows = [];
  for (const [id, record] of recordsById) {
    const v = town.view(id);
    if (v.roundTiles > 0) rows.push({ id, record, sol: v.roundSol, wins: v.wins });
  }
  rows.sort((a, b) => (b.sol - a.sol) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return rows;
}

function updateBadges() {
  const n = roundRanks().length;
  boardBadgeEl.hidden = n === 0;
  boardBadgeEl.textContent = String(n);
  const unseen = Math.max(0, town.gazette().length - gazetteSeen);
  gazBadgeEl.hidden = unseen === 0;
  gazBadgeEl.textContent = String(unseen);
  const f = regulars.list().length;
  regBadgeEl.hidden = f === 0;
  regBadgeEl.textContent = String(f);
}

function starBtn(id) {
  const on = regulars.isRegular(id);
  return '<button class="star' + (on ? ' on' : '') + '" data-fav="' + esc(id) +
    '" aria-label="' + (on ? 'Remove regular' : 'Make a regular') + '">' + (on ? '★' : '☆') + '</button>';
}

function renderGazette() {
  const lines = town.gazette();
  let html = '<div class="lb-head"><div><div class="p-eyebrow">The Gazette</div>' +
    '<div class="lb-title">Word around the plaza</div></div>' +
    '<div class="lb-count">' + town.daysClosed() + (town.daysClosed() === 1 ? ' day' : ' days') + ' chronicled</div></div>';
  // your regulars first — their news leads
  const regIds = new Set(regulars.list());
  const regLines = lines.filter((l) => {
    for (const id of regIds) {
      const r = recordsById.get(id);
      if (r && l.text.indexOf(nameOf(r)) !== -1) return true;
    }
    return false;
  });
  // a gazette mention is a door: lines naming a keeper carry their
  // id, and the panel's one selection mechanism does the rest
  const lineHtml = (l, cls) => {
    let hit = null;
    for (const r of recordsById.values()) {
      if (l.text.indexOf(nameOf(r)) !== -1) { hit = r.id; break; }
    }
    return '<div class="gz-line ' + cls + '"' + (hit ? ' data-miner="' + esc(hit) + '"' : '') + '>' + esc(l.text) + '</div>';
  };
  if (regLines.length) {
    html += '<div class="p-sec">Your regulars</div>';
    for (const l of regLines.slice(-4).reverse()) {
      html += '<div class="gz-wrap"><span class="gz-day">Day ' + l.day + '</span>' + lineHtml(l, 'reg') + '</div>';
    }
  }
  if (!lines.length) {
    html += '<div class="lb-empty">Nothing chronicled yet — the first day is still trading. The town writes its story at the bell.</div>';
  } else {
    let lastDay = null;
    for (const l of [...lines].reverse()) {
      if (l.day !== lastDay) {
        lastDay = l.day;
        html += '<div class="p-sec">Day ' + l.day + ' — round ' + l.round + '</div>';
      }
      html += lineHtml(l, l.kind === 'motherlode' ? 'gold' : '');
    }
  }
  html += '<div class="p-fine">Every line is derived from the market&rsquo;s event fold and recount-checked — the gazette prints no rumours.</div>';
  panelEl.innerHTML = html;
}

function renderBoard() {
  const rows = roundRanks();
  const st = panelEl.scrollTop;
  let html =
    '<div class="lb-head"><div><div class="p-eyebrow">Leaderboard</div>' +
    '<div class="lb-title">Day ' + Math.max(1, town.day()) + ' — round ' + (state.round === null ? '—' : state.round) + '</div></div>' +
    '<div class="lb-count">' + rows.length + ' trading</div></div>';
  if (!rows.length) {
    html += '<div class="lb-empty">No deploys yet today — the board fills as keepers commit SOL.</div>';
  }
  rows.forEach((r, i) => {
    html +=
      '<div class="lb-row' + (r.id === openProfileId ? ' sel' : '') + '" data-miner="' + esc(r.id) + '">' +
        '<div class="lb-rank">' + (i + 1) + '</div>' +
        '<div class="lb-name">' + esc(nameOf(r.record)) +
          '<small>' + esc(r.id) +
          (r.wins > 0 ? ' · ' + r.wins + (r.wins === 1 ? ' day' : ' days') + ' taken this market' : '') +
          '</small></div>' +
        '<div class="lb-sol">' + formatSol(r.sol) + ' SOL</div>' +
        '<button class="rep-btn" data-report-for="' + esc(r.id) + '" aria-label="Full merchant report">▤</button>' +
        starBtn(r.id) +
      '</div>';
  });
  html += '<div class="p-fine">Ranked by SOL deployed today, from the same fold as the plaza. Tap a row to jump to the keeper; ▤ opens their full merchant report.</div>';
  panelEl.innerHTML = html;
  panelEl.scrollTop = st;
}

function renderRegulars() {
  const ranks = roundRanks();
  const rankOf = new Map(ranks.map((r, i) => [r.id, i + 1]));
  const solOf = new Map(ranks.map((r) => [r.id, r.sol]));
  const st = panelEl.scrollTop;
  const favRecords = regulars.list().map((id) => recordsById.get(id)).filter((r) => !!r);
  let html =
    '<div class="lb-head"><div><div class="p-eyebrow">Regulars</div>' +
    '<div class="lb-title">Your stall-keepers</div></div>' +
    '<div class="lb-count">' + favRecords.length + ' yours</div></div>';
  if (!favRecords.length) {
    html += '<div class="lb-empty">No regulars yet.<br>Star a keeper from the board or their card — your people line up here, wear a gold ring at the plaza, and their news leads the gazette.</div>';
  } else {
    html += '<div class="fav-grid">';
    for (const record of favRecords) {
      const liv = scene.liveryFor(record) || { torso: 0x888888, helmet: 0x555555 };
      const initials = record.handle.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase();
      const inRound = rankOf.has(record.id);
      html +=
        '<div class="fav-chip" data-miner="' + esc(record.id) + '">' +
          '<div class="p-ident" style="background:linear-gradient(135deg,' + hexCss(liv.torso) + ',' + hexCss(liv.helmet) + ')">' + esc(initials) + '</div>' +
          '<div class="fav-meta"><div class="fav-name">' + esc(nameOf(record)) + '</div>' +
          '<div class="fav-sub">' +
            (inRound ? '#' + rankOf.get(record.id) + ' today · ' + formatSol(solOf.get(record.id)) + ' SOL' : 'Not trading today') +
          '</div></div>' +
          '<button class="rep-btn" data-report-for="' + esc(record.id) + '" aria-label="Full merchant report">▤</button>' +
          starBtn(record.id) +
        '</div>';
    }
    html += '</div>';
  }
  html += '<div class="p-fine">Regulars live on this device only (browser storage on this origin) and follow the keeper across days and reloads.</div>';
  panelEl.innerHTML = html;
  panelEl.scrollTop = st;
}

function renderPanel() {
  if (activeTab === 'gazette') renderGazette();
  else if (activeTab === 'board') renderBoard();
  else if (activeTab === 'regulars') renderRegulars();
}

function switchTab(name) {
  activeTab = ['gazette', 'board', 'regulars'].includes(name) ? name : 'plaza';
  const buttons = tabsEl.querySelectorAll('button[data-tab]');
  for (const b of buttons) b.classList.toggle('on', b.getAttribute('data-tab') === activeTab);
  if (activeTab === 'plaza') { panelEl.hidden = true; return; }
  panelEl.hidden = false;
  if (activeTab === 'gazette') gazetteSeen = town.gazette().length;
  renderPanel();
  updateBadges();
}

function toggleRegular(id) {
  if (!id) return;
  regulars.toggle(id);
  scene.setRegulars(regulars.list());
  updateBadges();
  if (openProfileId) renderProfile();
  if (!panelEl.hidden) renderPanel();
}

tabsEl.addEventListener('click', (e) => {
  if (!e.target || !e.target.closest) return;
  const b = e.target.closest('button[data-tab]');
  if (b) switchTab(b.getAttribute('data-tab'));
});

panelEl.addEventListener('click', (e) => {
  if (!e.target || !e.target.closest) return;
  const fav = e.target.closest('[data-fav]');
  if (fav) { toggleRegular(fav.getAttribute('data-fav')); return; }
  const rep = e.target.closest('[data-report-for]');
  if (rep) {
    selectKeeper(rep.getAttribute('data-report-for'), { report: true });
    switchTab('plaza');
    return;
  }
  const row = e.target.closest('[data-miner]');
  if (row) {
    selectKeeper(row.getAttribute('data-miner'));
    switchTab('plaza');
  }
});

// ---------------- facts + phases ----------------
const PHASE_LABEL = { dawn: 'Dawn', trading: 'Trading', settlement: 'Settlement', dusk: 'Dusk', night: 'Night market' };

function updateFacts() {
  factDayEl.textContent = String(Math.max(1, town.day()));
  factRoundEl.textContent = state.round === null ? '—' : String(state.round);
  factKeepersEl.textContent = String((state.tiles || []).reduce((sum, t) => sum + (t.miner_count || 0), 0));
  factPotEl.textContent = formatSol(state.total_deployed_lamports) + ' SOL';
  factPhaseEl.textContent = PHASE_LABEL[scene.phase()] || '';
  // crowd density from the fold: keepers in the round + SOL in motion
  const keepersIn = (state.tiles || []).reduce((sum, t) => sum + (t.miner_count || 0), 0);
  const sol = state.total_deployed_lamports / 1e9;
  scene.setCrowdDensity(6 + keepersIn * 0.9 + Math.min(22, sol * 30));
  updateTransport();
}

function showBanner(text) {
  bannerEl.textContent = text;
  bannerEl.style.opacity = '1';
}
function hideBanner() { bannerEl.style.opacity = '0'; }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- the day loop ----------------
let capGeneration = 0; // bumped by capSeek to retire any live playRound
let folding = false;   // true while foldEvents seeks: per-event UI
                       // passes are batched into one at the fold's
                       // end (the fold itself is identical either
                       // way — only the painting is throttled, so a
                       // 3,800-event census day folds in one pass)

// The settlement burst: the winning stall's marking lights up
// and every cast visitor's result floats over their figure —
// ORE gained, SOL gained/lost, a multiplier badge when the day
// paid a multiple. Sitters get no chip: at the stall, absence is
// the signal; their result is in their record.
function firePopups(ev) {
  const s = town.lastSettlement();
  if (!s) return;
  scene.setStallWin(s.winTile);
  const entries = [];
  for (const [id, delta] of s.deltas) {
    const rec = recordsById.get(id);
    if (!rec || !rec.figure) continue; // chips belong to the cast — the town's faces
    entries.push({ id, delta });
  }
  const pinned = new Set(regulars.list());
  if (openProfileId) pinned.add(openProfileId);
  const ranked = rankDeltas(entries);
  ranked.sort((a, b) => ((pinned.has(b.id) ? 1 : 0) - (pinned.has(a.id) ? 1 : 0)));
  popups.burst(ranked.map((e) => ({
    id: e.id,
    delta: e.delta,
    getPos: () => scene.tagScreenPos(e.id) || scene.minerScreenPos(e.id)
  })), performance.now());
  popups.stallChip(
    () => scene.worldScreenPos(scene.stallChipPos(s.winTile)),
    stallChipNode(s.winTile, ev.ore_pool_raw, ev.returned_pool_lamports),
    performance.now()
  );
}

function handleEvent(ev) {
    applyEvent(state, ev);
    town.apply(ev);

    if (ev.kind === 'round_open') {
      // records MERGE (never clear): the town's record book is the
      // whole census window, loaded at boot; the roster just
      // re-asserts the cast. Figures, though, are the roster only.
      for (const m of ev.miners || []) recordsById.set(m.id, m);
      scene.setMiners(ev.miners);
      scene.setRegulars(regulars.list());
      popups.clear();
      hideBanner();
      refreshStalls();
    }

    if (ev.kind === 'deploy') {
      if (scene.phase() === 'dawn') scene.setPhase('trading');
      if (regulars.isRegular(ev.miner) && !regularBeaconed.has(ev.miner)) {
        regularBeaconed.add(ev.miner);
        scene.fireBeacon(ev.miner);
      }
      if (!folding) refreshStalls();
    }

    scene.applyEvent(ev);

    if (ev.kind === 'round_close') {
      scene.setPhase('settlement');
      dayWinners = new Set();
      garlandTiles = new Set();
      for (const id of town.ids()) {
        const v = town.view(id);
        const d = v.days[v.days.length - 1];
        if (d && d.day === town.daysClosed() && d.won) {
          dayWinners.add(id);
          // a keeper who took the day wears the garland on the stall
          // they hold — their home pitch, if it is theirs
          if (v.holdsHome && v.homeTile >= 0) garlandTiles.add(v.homeTile);
        }
      }
      showBanner('The bell — tile ' + ev.winning_tile + ' takes the day · ' + formatSol(ev.winning_tile_lamports) + ' SOL on the pitch');
      refreshStalls();
    }

    if (ev.kind === 'motherlode') {
      festivalTile = ev.tile;
      showBanner('MOTHERLODE — ' + formatOre(ev.amount_ore_atomic) + ' ORE on tile ' + ev.tile + ' · the Golden Caravan rides in');
      refreshStalls();
    }

    if (ev.kind === 'settlement') {
      firePopups(ev);
      refreshStalls();
    }

    if (folding) return;
    updateFacts();
    if (openProfileId) renderProfile();
    updateBadges();
    if (!panelEl.hidden) renderPanel();
}

// ---------------- day transport (the playback state machine) ----
// One driver owns the day: an EventPlayer for the current round, a
// dwell state for dusk/night, and the transport controls (play /
// pause / speed / scrub / skip-to-settlement). Every path — the
// unattended loop, a scrub, a skip — lands in a DEFINED state, and
// every position in the day is produced by the same fold
// (foldTo), so a seeked town and a played town at the same event
// offset are identical by construction, and the mechanisms matrix
// proves it (M8/M9 in the delivery report).
// Capture mode is known from the URL alone, and the transport
// needs it: in cap mode the driver loop still runs (one code path
// for playback, always), but nothing plays unless the rig asks —
// deterministic stills are preserved because a fold leaves the
// transport paused.
const CAP_MODE_EARLY = new URLSearchParams(location.search).has('cap');
const transport = { playing: !CAP_MODE_EARLY, speed: 1, scrubbing: false };
let dayIdx = 0;
let dayPlayer = null;
let dayEvents = null;
let dwell = null; // { phase: 'dusk'|'night', remainingMs }
let loadToken = 0;

const tpPlayEl = document.getElementById('tp-play');
const tpSpeedEl = document.getElementById('tp-speed');
const tpScrubEl = document.getElementById('tp-scrub');
const tpLabelEl = document.getElementById('tp-label');

function updateTransport() {
  tpPlayEl.textContent = transport.playing ? '❚❚' : '▶';
  tpPlayEl.setAttribute('aria-label', transport.playing ? 'Pause the day' : 'Play the day');
  tpSpeedEl.textContent = transport.speed + '×';
  tpLabelEl.textContent = 'Day ' + Math.max(1, town.day()) + ' · ' + (PHASE_LABEL[scene.phase()] || 'Dawn');
  if (dayPlayer && !transport.scrubbing && dayPlayer.durationMs > 0) {
    tpScrubEl.value = String(Math.round((dayPlayer.offsetMs / dayPlayer.durationMs) * 1000));
  }
}

function foldEvents(events, offsetMs) {
  state = createRoundState();
  regularBeaconed.clear();
  // every fold starts from a clean effect slate: scene effects
  // raised while folding EARLIER days of a multi-day seek (a
  // motherlode caravan, a win glow) must not leak into the day
  // the fold lands on — the target day's own fold re-raises
  // whatever its offset honestly carries
  scene.resetEffects();
  const p = new EventPlayer(events);
  p.onEvent(handleEvent);
  p.setSpeed(transport.speed);
  folding = true;
  try {
    p.seek(offsetMs);
  } finally {
    folding = false;
  }
  // one full UI pass at the fold's end — the state a played town
  // and a seeked town share, painted once
  refreshStalls();
  updateFacts();
  if (openProfileId) renderProfile();
  updateBadges();
  if (!panelEl.hidden) renderPanel();
  return p;
}

// Fold the market from scratch to (day, offset) — THE seek path,
// shared by the capture rig and every transport control.
async function foldTo(idx, offsetMs) {
  const token = ++loadToken;
  capGeneration++;
  town = createTownTracker();
  town.addRecords(ALL_MINERS);
  dayWinners = new Set();
  garlandTiles = new Set();
  festivalTile = -1;
  gazetteSeen = 0;
  dwell = null;
  scene.resetEffects();
  scene.setPhase('dawn');
  for (let i = 0; i < idx; i++) {
    const { events } = await loadFixtureRound(fetchJson, ROUND_ORDER[i]);
    if (token !== loadToken) return;
    foldEvents(events, Number.MAX_SAFE_INTEGER);
  }
  const { events } = await loadFixtureRound(fetchJson, ROUND_ORDER[idx]);
  if (token !== loadToken) return;
  dayIdx = idx;
  dayEvents = events;
  dayPlayer = foldEvents(events, offsetMs);
  updateFacts();
  updateTransport();
}

// Open a day INSIDE the running history (the unattended path —
// the town's memory carries across days; nothing resets but the
// round state and the player).
async function startDay(idx) {
  const token = ++loadToken;
  const { events } = await loadFixtureRound(fetchJson, ROUND_ORDER[idx]);
  if (token !== loadToken) return;
  dayIdx = idx;
  dayEvents = events;
  dwell = null;
  hideBanner();
  scene.setPhase('dawn');
  dayPlayer = foldEvents(events, 0);
  if (transport.playing) dayPlayer.play();
  updateFacts();
  updateTransport();
}

function settlementOffsetMs() {
  if (!dayEvents) return 0;
  const close = dayEvents.find((e) => e.kind === 'round_close');
  if (!close) return Number.MAX_SAFE_INTEGER;
  const open = dayEvents.find((e) => e.kind === 'round_open');
  return (close.t - (open ? open.t : 0)) + 1;
}

function setPlaying(on) {
  transport.playing = !!on;
  if (dayPlayer) {
    if (transport.playing) dayPlayer.play();
    else dayPlayer.pause();
  }
  updateTransport();
}

function skipToSettlement() {
  return foldTo(dayIdx, settlementOffsetMs());
}

// the driver: one rAF loop; paused means frozen, at any speed, in
// any phase, mid-eruption or mid-caravan — effects are scene-side
// and cosmetic; the fold only ever moves through this loop
let driveLast = null;
function drive(now) {
  requestAnimationFrame(drive);
  if (driveLast === null) driveLast = now;
  const dtMs = now - driveLast;
  driveLast = now;
  if (!transport.playing || transport.scrubbing) return;
  if (dwell) {
    dwell.remainingMs -= dtMs;
    if (dwell.remainingMs <= 0) {
      const was = dwell.phase;
      dwell = null;
      if (was === 'dusk') {
        hideBanner();
        scene.setPhase('night');
        updateFacts();
        dwell = { phase: 'night', remainingMs: 3400 / transport.speed };
      } else {
        startDay((dayIdx + 1) % ROUND_ORDER.length);
      }
    }
    return;
  }
  if (dayPlayer) {
    // keep the player's own switch in step with the transport's —
    // a fold leaves the player paused; pressing play (or a
    // visibility return) must move the fold, not just the flag
    if (!dayPlayer.playing) dayPlayer.play();
    dayPlayer.tick(now);
    if (dayPlayer.finished) {
      scene.setPhase('dusk');
      updateFacts();
      dwell = { phase: 'dusk', remainingMs: 2600 / transport.speed };
    }
  }
  updateTransport();
}

tpPlayEl.addEventListener('click', () => setPlaying(!transport.playing));
tpSpeedEl.addEventListener('click', () => {
  transport.speed = transport.speed === 1 ? 2 : transport.speed === 2 ? 4 : 1;
  if (dayPlayer) dayPlayer.setSpeed(transport.speed);
  updateTransport();
});
document.getElementById('tp-settle').addEventListener('click', () => skipToSettlement());
tpScrubEl.addEventListener('pointerdown', () => { transport.scrubbing = true; });
tpScrubEl.addEventListener('pointerup', () => { transport.scrubbing = false; });
tpScrubEl.addEventListener('input', () => {
  if (!dayPlayer || !(dayPlayer.durationMs > 0)) return;
  // scrubbing pauses playback into a defined state; play resumes
  setPlaying(false);
  foldTo(dayIdx, (Number(tpScrubEl.value) / 1000) * dayPlayer.durationMs);
});

// visibility: hidden freezes the world where it stands; return
// rebuilds instantly from the fold (the fold never moved) and
// resumes exactly the state it left — Seeker lifecycle discipline
let resumeOnVisible = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resumeOnVisible = transport.playing;
    // the transport itself pauses — not just the player — so the
    // fold is frozen by state, not by the browser's rAF policy
    // (rAF stopping in a hidden tab is the usual case, but a state
    // machine must not depend on it)
    transport.playing = false;
    if (dayPlayer) dayPlayer.pause();
    scene.stop();
  } else {
    scene.resize();
    scene.start();
    if (resumeOnVisible) { transport.playing = true; if (dayPlayer) dayPlayer.play(); }
    updateTransport();
  }
});

// Capture driver compatibility: fold every earlier day in full,
// then seek the target day to an exact event-time offset.
async function capSeek(name, offsetMs) {
  const idx = ROUND_ORDER.indexOf(name);
  if (idx < 0) throw new Error('unknown round ' + name);
  await foldTo(idx, offsetMs);
}

updateBadges();
scene.setRegulars(regulars.list());

// Capture mode (?cap): no ambient day starts; the capture rig
// drives days explicitly so phase screenshots are deterministic.
// The driver loop itself runs in BOTH modes — one playback code
// path — but in cap mode the transport starts paused, so a fold
// sits exactly where the rig put it until the rig presses play.
const CAP_MODE = CAP_MODE_EARLY;
if (CAP_MODE) {
  document.getElementById('transport').hidden = true;
}
requestAnimationFrame(drive);

// Boot: the extract manifest names the rounds; miners.json is
// the town's record book (every wallet in the window). Both load
// before the first day opens, in either mode.
let resolveReady;
const readyPromise = new Promise((r) => { resolveReady = r; });
async function boot() {
  const manifest = await fetchJson(import.meta.env.BASE_URL + 'fixtures/manifest.json');
  ROUND_ORDER = manifest.rounds.map((n) => n.replace(/\.json$/, ''));
  ALL_MINERS = await fetchJson(import.meta.env.BASE_URL + 'fixtures/miners.json');
  recordsById.clear();
  for (const m of ALL_MINERS) recordsById.set(m.id, m);
  town.addRecords(ALL_MINERS);
  if (CAP_MODE) {
    scene.setMiners(ALL_MINERS.filter((m) => m.figure));
    scene.setRegulars(regulars.list());
    refreshStalls();
  } else {
    await startDay(0);
  }
  resolveReady();
}
boot().catch((err) => { showBanner('The market is quiet — ' + err.message); resolveReady(); });

// ---------------- verification hooks (the Quarry's __quarry pattern) --
window.__bazaar = {
  getState: () => state,
  town: () => town.dump(),
  gazette: () => town.gazette(),
  view: (id) => town.view(id),
  snapshot: () => ({
    round: state.round,
    total_deployed_lamports: state.total_deployed_lamports,
    winning_tile: state.winning_tile,
    closed: state.closed,
    motherlode: state.motherlode,
    homes: scene.snapshotHomes()
  }),
  openProfile, closeProfile, selectKeeper, switchTab, toggleRegular,
  selectedId: () => openProfileId,
  regulars: () => ({ list: regulars.list(), persistent: regulars.isPersistent(), policy: REGULARS_POLICY.reportDepth }),
  setPhase: (p) => { scene.setPhase(p); updateFacts(); },
  phase: () => scene.phase(),
  interaction: () => scene.interactionState(),
  keeperScreenPos: (id) => scene.minerScreenPos(id),
  tagScreenPos: (id) => scene.tagScreenPos(id),
  capPlay: (name) => { setPlaying(true); return startDay(Math.max(0, ROUND_ORDER.indexOf(name))); },
  capSeek: (name, offsetMs) => capSeek(name, offsetMs),
  // transport + mechanism hooks (the hardening matrix drives these)
  transport: () => ({
    playing: transport.playing, speed: transport.speed, dayIdx,
    offsetMs: dayPlayer ? dayPlayer.offsetMs : -1,
    durationMs: dayPlayer ? dayPlayer.durationMs : -1,
    dwell: dwell ? dwell.phase : null
  }),
  setPlaying: (on) => setPlaying(on),
  setSpeed: (x) => { transport.speed = x; if (dayPlayer) dayPlayer.setSpeed(x); updateTransport(); },
  skipToSettlement: () => skipToSettlement(),
  foldTo: (idx, off) => foldTo(idx, off),
  setGov: (n) => scene.setGovernorStage(n),
  cam: () => scene.camState(),
  focusOnly: (id) => { scene.focusMiner(id); },
  resetView: () => { scene.resetView(); },
  // Independent-fold dump: a FRESH town tracker over the raw fixture
  // events (seq order, ROUND_ORDER) — compared line-for-line against
  // tools/recount.py, an independent implementation of the same rules.
  recountAll: async () => {
    const t2 = createTownTracker();
    t2.addRecords(ALL_MINERS);
    for (const name of ROUND_ORDER) {
      const { events } = await loadFixtureRound(fetchJson, name);
      const sorted = [...events].sort((a, b) => a.seq - b.seq);
      for (const ev of sorted) t2.apply(ev);
    }
    return t2.dump();
  }
};

window.__bazaar.setCamView = (name, tile) => scene.setCamView(name, tile);
window.__bazaar.markingState = () => scene.markingState();
window.__bazaar.pathsCheck = () => scene.pathsCheck();
window.__bazaar.gridCheck = () => scene.gridCheck();
window.__bazaar.medallionScreen = (tile) => scene.medallionScreen(tile);
window.__bazaar.stallChipScreen = (tile) => scene.worldScreenPos(scene.stallChipPos(tile));
window.__bazaar.popupCount = () => popups.count();
window.__bazaar.settlement = () => {
  const s = town.lastSettlement();
  if (!s) return null;
  return {
    day: s.day, round: s.round, winTile: s.winTile,
    deltas: Object.fromEntries(s.deltas),
    sitters: Object.fromEntries(s.sitters)
  };
};
window.__bazaar.capSettle = async (name) => {
  const idx = ROUND_ORDER.indexOf(name);
  if (idx < 0) throw new Error('unknown round ' + name);
  const { events } = await loadFixtureRound(fetchJson, name);
  const s = events.find((e) => e.kind === 'settlement');
  const open = events.find((e) => e.kind === 'round_open');
  const off = s ? (s.t - (open ? open.t : 0)) + 1 : Number.MAX_SAFE_INTEGER;
  await foldTo(idx, off);
  // hold the settled moment for capture: left playing, the
  // drive loop would roll dusk -> night -> the next day and
  // clear the win glow before a still can be taken
  setPlaying(false);
};
window.__bazaar.roundOrder = () => ROUND_ORDER.slice();
window.__bazaar.ready = readyPromise;
