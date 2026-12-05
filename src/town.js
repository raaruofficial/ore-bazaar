// The town tracker — ORE BAZAAR's fold over the same fixture event
// stream the plaza plays. Everything the town remembers lives here:
// per-keeper aggregates across the market's days, stall holders and
// tiers, streaks, rivalries, dark stalls, and the gazette lines the
// town writes about itself.
//
// HONESTY LAW (estate): every number and every gazette claim in this
// module is derived from the event stream and miners.json — nothing
// is invented. A gazette line is a claim about the fold; the recount
// (tools/recount.py) re-derives every line independently and the two
// must agree exactly.
//
// Days: one fixture round = one market day. Days are counted in play
// order (the loop's ROUND_ORDER), 1-based: Day 1 is the first round
// the town ever plays.

import { computeLayout } from './layout.js';

export const TIER_NAMES = ['Lean-to', 'Awning stall', 'Lantern stall', 'Shopfront'];

// Stall tier from the holder's fixture lifetime record (miners.json
// lifetime_deployed_lamports) — the keeper's real standing, worn by
// the stall they hold. Thresholds in lamports.
export function tierForLifetime(lifetimeLamports) {
  if (lifetimeLamports >= 6500000000) return 3;
  if (lifetimeLamports >= 4500000000) return 2;
  if (lifetimeLamports >= 2500000000) return 1;
  return 0;
}

// Compass name for a pitch, from its grid position. Rows run north
// (row 0) to south (row 4); columns west (0) to east (4).
export function pitchName(tile) {
  if (tile === 12) return 'the centre pitch';
  const row = Math.floor(tile / 5);
  const col = tile % 5;
  const ns = row <= 1 ? 'north' : row >= 3 ? 'south' : '';
  const ew = col <= 1 ? 'west' : col >= 3 ? 'east' : '';
  const name = [ns, ew].filter(Boolean).join('-');
  return 'the ' + name + ' stalls';
}

function blankKeeper() {
  return {
    deploys: 0,
    sol: 0,
    wins: 0,
    days: new Set(),
    perTile: new Array(25).fill(0),
    perDay: new Map(), // day -> { round, sol, deploys, tiles:Set, won, bestTile, bestTileSol }
    winStreak: 0,
    bestWinStreak: 0,
    firstDay: null,
    lastDay: null,
    darkSince: null,      // first day of the current absence run (after having been active)
    darkReported: false   // gazette already noted this absence run
  };
}

export function createTownTracker() {
  const keepers = new Map();       // id -> aggregates (whole market life)
  const tileSol = new Map();       // tile -> Map(id -> sol) whole-life, for holders
  const records = new Map();       // id -> miners.json record (from round_open)
  const gazette = [];              // { day, round, kind, text }
  const contests = new Map();      // "a|b" -> { count, perTile:Map, reported3:false }
  let day = 0;
  let currentRound = null;
  let current = new Map();         // id -> { sol, tiles:Set, perTile:Map }
  let daysClosed = 0;
  let lastWinningTile = null;
  let tileWinStreak = 0;
  let motherlodeByDay = new Map(); // day -> { tile, amount_ore_atomic }

  function keeper(id) {
    let k = keepers.get(id);
    if (!k) { k = blankKeeper(); keepers.set(id, k); }
    return k;
  }

  function line(kind, text) {
    gazette.push({ day, round: currentRound, kind, text });
  }

  function apply(ev) {
    if (!ev || typeof ev !== 'object') return;
    switch (ev.kind) {
      case 'round_open': {
        day += 1;
        currentRound = ev.round;
        current = new Map();
        for (const m of ev.miners || []) records.set(m.id, m);
        break;
      }
      case 'deploy': {
        const k = keeper(ev.miner);
        k.deploys += 1;
        k.sol += ev.amount_lamports;
        if (ev.tile >= 0 && ev.tile < 25) {
          k.perTile[ev.tile] += ev.amount_lamports;
          let ts = tileSol.get(ev.tile);
          if (!ts) { ts = new Map(); tileSol.set(ev.tile, ts); }
          ts.set(ev.miner, (ts.get(ev.miner) || 0) + ev.amount_lamports);
        }
        k.days.add(day);
        if (k.firstDay === null) k.firstDay = day;
        k.lastDay = day;
        let d = k.perDay.get(day);
        if (!d) {
          d = { round: ev.round, sol: 0, deploys: 0, tiles: new Set(), won: false, bestTile: -1, bestTileSol: 0 };
          k.perDay.set(day, d);
        }
        d.sol += ev.amount_lamports;
        d.deploys += 1;
        d.tiles.add(ev.tile);
        let c = current.get(ev.miner);
        if (!c) { c = { sol: 0, tiles: new Set(), perTile: new Map() }; current.set(ev.miner, c); }
        c.sol += ev.amount_lamports;
        c.tiles.add(ev.tile);
        c.perTile.set(ev.tile, (c.perTile.get(ev.tile) || 0) + ev.amount_lamports);
        if (c.perTile.get(ev.tile) > d.bestTileSol) {
          d.bestTileSol = c.perTile.get(ev.tile);
          d.bestTile = ev.tile;
        }
        break;
      }
      case 'round_close': {
        daysClosed += 1;
        const winTile = ev.winning_tile;
        // winners + champion (most SOL on the winning tile today)
        let champ = null;
        let champSol = -1;
        for (const [id, c] of current) {
          const k = keeper(id);
          const d = k.perDay.get(day);
          if (c.tiles.has(winTile)) {
            k.wins += 1;
            if (d) d.won = true;
            k.winStreak += 1;
            if (k.winStreak > k.bestWinStreak) k.bestWinStreak = k.winStreak;
            const s = c.perTile.get(winTile) || 0;
            if (s > champSol || (s === champSol && champ !== null && id < champ)) {
              champ = id; champSol = s;
            }
          } else {
            k.winStreak = 0;
          }
        }
        // keepers absent today also break their win streak
        for (const [id, k] of keepers) {
          if (!current.has(id)) k.winStreak = 0;
        }
        // ---- gazette: the day's chronicle, in a fixed order ----
        const rec = champ ? records.get(champ) : null;
        if (champ && rec) {
          line('champion',
            rec.handle + '.skr took ' + pitchName(winTile) + ' — ' +
            (champSol / 1e9).toFixed(4) + ' SOL on tile ' + winTile + '.');
        }
        // tile win streak
        if (winTile === lastWinningTile) tileWinStreak += 1; else tileWinStreak = 1;
        lastWinningTile = winTile;
        if (tileWinStreak >= 2) {
          line('tile-streak', 'Tile ' + winTile + ' has paid out ' + tileWinStreak + ' days running.');
        }
        // keeper win streaks >= 2 (champion first, then id order)
        const streakers = [];
        for (const [id, k] of keepers) if (k.winStreak >= 2) streakers.push(id);
        streakers.sort();
        for (const id of streakers) {
          const r = records.get(id);
          if (r) line('streak', r.handle + '.skr is in the money ' + keepers.get(id).winStreak + ' days running.');
        }
        // rivalries: a rivalry is earned in the money, not in the
        // crowd — pairs who have BOTH stood on the winning pitch on
        // two different days. (An earlier rule — 3 shared pitches of
        // any kind — fired ~180 lines on the crowded day: with 24
        // keepers trading 5+ pitches a day, everyone "collides" with
        // everyone, and a gazette that prints everyone prints no one.)
        const winners = [];
        for (const [id, c] of current) if (c.tiles.has(winTile)) winners.push(id);
        winners.sort();
        const newRivalries = [];
        for (let i = 0; i < winners.length; i++) {
          for (let j = i + 1; j < winners.length; j++) {
            const a = winners[i], b = winners[j];
            const key = a + '|' + b;
            let c = contests.get(key);
            if (!c) { c = { count: 0, perTile: new Map(), reported: false }; contests.set(key, c); }
            c.count += 1;
            c.perTile.set(winTile, (c.perTile.get(winTile) || 0) + 1);
            if (c.count >= 2 && !c.reported) {
              c.reported = true;
              newRivalries.push({ a, b, count: c.count, perTile: c.perTile });
            }
          }
        }
        // Editorial cap, same law as above: a crossed pair prints
        // only if it is the headline rivalry of at least one of its
        // keepers (their top contest, by the topRival rule), and at
        // most two print per day — mutual headline pairs first, then
        // by shared days, then pair order. Every crossed pair was
        // still marked reported above: the crossing day is its one
        // chance, whether or not it made the page. (Without the cap,
        // the crowded day's winning pitch minted a dozen near-
        // identical lines at once and the gazette read as spam.)
        const crossed = [];
        for (const r of newRivalries) {
          const ta = topRival(r.a), tb = topRival(r.b);
          const aSide = !!ta && ta.id === r.b;
          const bSide = !!tb && tb.id === r.a;
          if (!aSide && !bSide) continue;
          crossed.push({ ...r, mutual: aSide && bSide });
        }
        crossed.sort((x, y) =>
          ((y.mutual ? 1 : 0) - (x.mutual ? 1 : 0)) ||
          (y.count - x.count) ||
          ((x.a + '|' + x.b) < (y.a + '|' + y.b) ? -1 : 1));
        for (const r of crossed.slice(0, 2)) {
          const ra = records.get(r.a), rb = records.get(r.b);
          if (!ra || !rb) continue;
          let topTile = -1, topN = -1;
          for (const [t, n] of r.perTile) if (n > topN) { topN = n; topTile = t; }
          line('rivalry',
            ra.handle + '.skr and ' + rb.handle + '.skr keep landing in the money together — ' +
            r.count + ' days shared on the winning pitch, most on tile ' + topTile + '.');
        }
        // returns + dark stalls
        for (const id of [...keepers.keys()].sort()) {
          const k = keepers.get(id);
          const activeToday = current.has(id);
          if (activeToday) {
            if (k.darkSince !== null && day - k.darkSince >= 2) {
              const r = records.get(id);
              if (r) line('return', r.handle + '.skr is back at the plaza after ' + (day - k.darkSince) + ' dark days.');
            }
            k.darkSince = null;
            k.darkReported = false;
          } else if (k.firstDay !== null && k.days.size >= 2) {
            if (k.darkSince === null) { k.darkSince = day; }
            if (!k.darkReported) {
              k.darkReported = true;
              const r = records.get(id);
              if (r) line('dark', r.handle + '.skr\u2019s stall stood dark today.');
            }
          }
        }
        break;
      }
      case 'motherlode': {
        motherlodeByDay.set(day, { tile: ev.tile, amount_ore_atomic: ev.amount_ore_atomic });
        // champion of the motherlode tile today = its top deployer
        let champ = null, champSol = -1;
        for (const [id, c] of current) {
          const s = c.perTile.get(ev.tile) || 0;
          if (s > champSol || (s === champSol && champ !== null && id < champ)) { champ = id; champSol = s; }
        }
        const r = champ ? records.get(champ) : null;
        line('motherlode',
          'THE GOLDEN CARAVAN — ' + (ev.amount_ore_atomic / 1e11).toFixed(2) +
          ' ORE fell on tile ' + ev.tile + '.' +
          (r ? ' ' + r.handle + '.skr takes the day of dreams.' : ''));
        break;
      }
      default:
        break;
    }
  }

  // Stall holder of a tile: the keeper with the most lifetime-in-loop
  // SOL on it (ties: lower id). Null before any deploy lands there.
  function holderOf(tile) {
    const ts = tileSol.get(tile);
    if (!ts) return null;
    let best = null, bestSol = -1;
    for (const [id, s] of ts) {
      if (s > bestSol || (s === bestSol && best !== null && id < best)) { best = id; bestSol = s; }
    }
    return best;
  }

  function tierOf(tile) {
    const h = holderOf(tile);
    if (!h) return 0;
    const rec = records.get(h);
    return rec ? tierForLifetime(rec.lifetime_deployed_lamports) : 0;
  }

  // A stall is dark when its holder has been absent for the whole of
  // the most recent closed day (and has a history of showing up).
  function isDark(tile) {
    const h = holderOf(tile);
    if (!h || daysClosed === 0) return false;
    const k = keepers.get(h);
    if (!k || k.days.size < 2) return false;
    return !k.perDay.has(daysClosed) && currentRoundClosed();
  }
  function currentRoundClosed() {
    // dark is judged on the last CLOSED day, not the day in play
    return daysClosed >= 1;
  }

  function topRival(id) {
    let best = null;
    for (const [key, c] of contests) {
      const [a, b] = key.split('|');
      if (a !== id && b !== id) continue;
      const other = a === id ? b : a;
      if (!best || c.count > best.count || (c.count === best.count && other < best.id)) {
        best = { id: other, count: c.count };
      }
    }
    return best && best.count >= 2 ? best : null;
  }

  // The merchant report's view of one keeper. Pure read.
  function view(id) {
    const k = keepers.get(id);
    const rec = records.get(id) || null;
    const sol = k ? k.sol : 0;
    let topTile = -1, topSol = 0;
    if (k) for (let i = 0; i < 25; i++) if (k.perTile[i] > topSol) { topSol = k.perTile[i]; topTile = i; }
    const days = [];
    if (k) {
      for (const [d, v] of [...k.perDay.entries()].sort((a, b) => a[0] - b[0])) {
        days.push({
          day: d, round: v.round, sol: v.sol, deploys: v.deploys,
          tiles: v.tiles.size, won: v.won, bestTile: v.bestTile
        });
      }
    }
    const bestTiles = [];
    if (k) {
      const idx = [...Array(25).keys()].sort((a, b) => (k.perTile[b] - k.perTile[a]) || (a - b));
      for (const t of idx) if (k.perTile[t] > 0 && bestTiles.length < 3) {
        bestTiles.push({ tile: t, sol: k.perTile[t], share: sol > 0 ? k.perTile[t] / sol : 0 });
      }
    }
    const c = current.get(id);
    return {
      id,
      record: rec,
      deploys: k ? k.deploys : 0,
      sol,
      wins: k ? k.wins : 0,
      daysActive: k ? k.days.size : 0,
      perTile: k ? k.perTile.slice() : new Array(25).fill(0),
      topTile, topShare: sol > 0 && topTile >= 0 ? topSol / sol : 0,
      winStreak: k ? k.winStreak : 0,
      bestWinStreak: k ? k.bestWinStreak : 0,
      days,
      bestTiles,
      rival: topRival(id),
      homeTile: topTile,
      holdsHome: topTile >= 0 && holderOf(topTile) === id,
      roundSol: c ? c.sol : 0,
      roundTiles: c ? c.tiles.size : 0,
      currentDay: day,
      currentRound
    };
  }

  // Earned placement (v2 town plan): where each tile's stall sits
  // in the world, dealt by the holder's fixture lifetime record —
  // the same record that sets tiers. Pure function of the fold;
  // the recount mirrors it exactly (layout.js + recount.py).
  function layout() {
    return computeLayout((tile) => {
      const h = holderOf(tile);
      if (!h) return 0;
      const rec = records.get(h);
      return rec ? rec.lifetime_deployed_lamports : 0;
    });
  }

  function dump() {
    const keepersOut = {};
    for (const id of [...keepers.keys()].sort()) {
      const v = view(id);
      keepersOut[id] = {
        deploys: v.deploys, sol: v.sol, wins: v.wins, daysActive: v.daysActive,
        perTile: v.perTile, topTile: v.topTile,
        winStreak: v.winStreak, bestWinStreak: v.bestWinStreak,
        days: v.days, bestTiles: v.bestTiles, rival: v.rival,
        homeTile: v.homeTile, holdsHome: v.holdsHome
      };
    }
    const stalls = [];
    for (let t = 0; t < 25; t++) stalls.push({ tile: t, holder: holderOf(t), tier: tierOf(t), dark: isDark(t) });
    return {
      daysClosed,
      keepers: keepersOut,
      stalls,
      gazette: gazette.slice(),
      motherlodeByDay: [...motherlodeByDay.entries()].map(([d, m]) => ({ day: d, tile: m.tile, amount_ore_atomic: m.amount_ore_atomic })),
      layout: layout()
    };
  }

  return {
    apply, view, holderOf, tierOf, isDark, dump, layout,
    gazette: () => gazette.slice(),
    day: () => day,
    round: () => currentRound,
    daysClosed: () => daysClosed,
    record: (id) => records.get(id) || null,
    ids: () => [...records.keys()]
  };
}
