// ORE BAZAAR — settlement popups (SimCity 5 language: clean
// rounded chips with an icon dot and a number, rising and fading
// with a scale pop). At round resolution every visitor who traded
// gets their result floated over their figure: ORE gained (gold),
// SOL gained (green) or SOL lost (rose), and a multiplier badge
// when the day paid a multiple of their stake. Sitters get NO
// chip — at the stall, absence is the signal; their result lives
// in their record (SOL preserved, ORE missed).
//
// DOM layer (not WebGL sprites): positions are projected from the
// scene each frame while a popup lives, so chips track figures
// through camera moves and stay crisp at any zoom. One element per
// person (rows inside), capped for legibility; the winning stall
// gets its own bigger chip. Pure presentation — every number
// arrives precomputed from the town fold's settlement record.
import { fmtMult } from './town.js';

const MAX_POPUPS = 20;
const LIFE_MS = 3400;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Build one popup element for a delta { deployed, returned,
// oreRaw, net, multMilli }.
export function popupNode(d) {
  const node = el('div', 'pop');
  if (d.multMilli >= 2000) node.classList.add('pop-big');
  const rows = el('div', 'pop-rows');
  if (d.oreRaw > 0) {
    const r = el('div', 'pop-row pop-ore');
    r.append(el('span', 'pop-ico', ''));
    r.append(el('span', 'pop-num', '+' + (d.oreRaw / 1e11).toFixed(2) + ' ORE'));
    rows.append(r);
  }
  if (d.net > 0) {
    const r = el('div', 'pop-row pop-gain');
    r.append(el('span', 'pop-ico', ''));
    r.append(el('span', 'pop-num', '+' + (d.net / 1e9).toFixed(4) + ' SOL'));
    rows.append(r);
  } else if (d.net < 0) {
    const r = el('div', 'pop-row pop-loss');
    r.append(el('span', 'pop-ico', ''));
    r.append(el('span', 'pop-num', '−' + (-d.net / 1e9).toFixed(4) + ' SOL'));
    rows.append(r);
  }
  if (rows.children.length) node.append(rows);
  if (d.multMilli >= 2000) {
    node.append(el('div', 'pop-mult', '×' + fmtMult(d.multMilli)));
  }
  return node;
}

export function stallChipNode(winTile, oreRaw, returnedLamports) {
  const node = el('div', 'pop pop-stall');
  const rows = el('div', 'pop-rows');
  const r1 = el('div', 'pop-row pop-ore');
  r1.append(el('span', 'pop-ico', ''));
  r1.append(el('span', 'pop-num', '+' + (oreRaw / 1e11).toFixed(2) + ' ORE paid out'));
  rows.append(r1);
  const r2 = el('div', 'pop-row pop-gain');
  r2.append(el('span', 'pop-ico', ''));
  r2.append(el('span', 'pop-num', (returnedLamports / 1e9).toFixed(2) + ' SOL back to visitors'));
  rows.append(r2);
  node.append(rows);
  node.append(el('div', 'pop-stall-label', 'TILE ' + winTile));
  return node;
}

// Priority for the visible cap: multiplier moments first, then
// the biggest ORE, then the biggest |net| — the day's stories
// surface even when the whole cast traded. Entries are
// { id, delta } objects (the fold's settlement shape).
export function rankDeltas(entries) {
  return entries.slice().sort((a, b) => {
    const am = a.delta.multMilli >= 2000 ? 1 : 0;
    const bm = b.delta.multMilli >= 2000 ? 1 : 0;
    if (am !== bm) return bm - am;
    if (b.delta.oreRaw !== a.delta.oreRaw) return b.delta.oreRaw - a.delta.oreRaw;
    return Math.abs(b.delta.net) - Math.abs(a.delta.net);
  });
}

export function createPopups({ layer, project }) {
  let live = []; // { node, getPos, born, delay }
  let rafOn = false;

  function frame(now) {
    let anyAlive = false;
    for (const p of live) {
      const age = now - p.born - p.delay;
      if (age < 0) { anyAlive = true; p.node.style.opacity = '0'; continue; }
      const t = age / LIFE_MS;
      if (t >= 1) { p.node.style.opacity = '0'; p.node.style.visibility = 'hidden'; continue; }
      anyAlive = true;
      const pos = project(p.getPos());
      if (!pos) { p.node.style.visibility = 'hidden'; continue; }
      p.node.style.visibility = 'visible';
      const rise = 46 * (1 - Math.pow(1 - Math.min(1, t * 1.15), 2));
      const pop = t < 0.14 ? 0.6 + (t / 0.14) * 0.4 : 1;
      const fade = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
      p.node.style.transform =
        'translate(-50%,-100%) translate(' + pos.x.toFixed(1) + 'px,' + (pos.y - rise).toFixed(1) + 'px) scale(' + pop.toFixed(3) + ')';
      p.node.style.opacity = String(Math.max(0, Math.min(1, fade)));
    }
    live = live.filter((p) => now - p.born - p.delay < LIFE_MS + 40);
    if (anyAlive || live.length) requestAnimationFrame(frame);
    else rafOn = false;
  }

  function kick() {
    if (!rafOn) { rafOn = true; requestAnimationFrame(frame); }
  }

  return {
    // entries: [{ id, delta, getPos }] — already priority-ranked
    // by the caller where it matters.
    burst(entries, now) {
      this.clear();
      const shown = entries.slice(0, MAX_POPUPS);
      shown.forEach((e, i) => {
        const node = popupNode(e.delta);
        layer.append(node);
        live.push({ node, getPos: e.getPos, born: now, delay: i * 85 });
      });
      kick();
      return shown.length;
    },
    stallChip(getPos, node, now) {
      layer.append(node);
      live.push({ node, getPos, born: now, delay: 0 });
      kick();
    },
    clear() {
      for (const p of live) p.node.remove();
      live = [];
    },
    count: () => live.length
  };
}
