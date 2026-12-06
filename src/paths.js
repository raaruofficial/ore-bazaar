// ORE BAZAAR — connected ground (owner requirement 2026-12-05:
// "there are no clear pathways going up to certain stalls, they
// are floating"). v4 keeps the law and changes the map: THE TOWN
// IS THE BOARD (layout.js) — the streets are the grid lines
// between the plots, and every stall's path is DERIVED from its
// plot: an apron strip running from the stall's front, along its
// facing, until it reaches a grid street. A stall cannot land
// where the paths don't reach, because the path is computed from
// the same numbers as the stall. The scene renders these strips;
// the rig asserts 25/25 fronts connected (tools +
// __bazaar.pathsCheck share this module).
//
// Circulation (v4): every point of the board slab that is not on
// a plot is street — the grid lines, the perimeter street, and
// the south approach road from the board's edge to the gate.

import { PITCH, PLOT, BOARD_HALF, plotOf } from './layout.js';

const HALF_PLOT = PLOT / 2;

// Is (x,z) on a plot slab? Cell-local test against the 5x5 grid.
export function onPlot(x, z) {
  if (Math.abs(x) > BOARD_HALF || Math.abs(z) > BOARD_HALF) return false;
  const col = Math.round(x / PITCH + 2);
  const row = Math.round(z / PITCH + 2);
  if (col < 0 || col > 4 || row < 0 || row > 4) return false;
  const c = plotOf(row * 5 + col);
  return Math.abs(x - c.x) <= HALF_PLOT && Math.abs(z - c.z) <= HALF_PLOT;
}

export function inCirculation(x, z) {
  // the south approach: board edge to the gate
  if (Math.abs(x) <= 1.7 && z > BOARD_HALF && z <= 19.7) return true;
  if (Math.abs(x) > BOARD_HALF || Math.abs(z) > BOARD_HALF) return false;
  return !onPlot(x, z);
}

// For each layout entry { tile, x, z, faceDeg }: the apron from
// just in front of the stall to the first circulation point along
// the facing. Returns { tile, slot, cx, cz, len, rotY, frontX,
// frontZ, endX, endZ, connected } — center/length/rotation
// describe the strip mesh; connected is the proof bit (end inside
// circulation AND strip length within sane bounds).
export function computePaths(layout) {
  return layout.map((s) => {
    const rad = (s.faceDeg * Math.PI) / 180;
    const fx = Math.sin(rad), fz = Math.cos(rad); // local +z after rotY(faceDeg)
    // the stall's front (counter) sits ~1.05 ahead of its centre;
    // visitors stand at ~1.55. The apron starts under the counter.
    const startD = 0.9;
    const sx = s.x + fx * startD, sz = s.z + fz * startD;
    let d = startD;
    let ex = sx, ez = sz;
    let connected = inCirculation(sx, sz);
    while (!connected && d < 14) {
      d += 0.1;
      ex = s.x + fx * d;
      ez = s.z + fz * d;
      connected = inCirculation(ex, ez);
    }
    const len = Math.max(0.6, d - startD + 0.5); // overlap into circulation
    const cx = s.x + fx * (startD + len / 2 - 0.25);
    const cz = s.z + fz * (startD + len / 2 - 0.25);
    return {
      tile: s.tile, slot: s.slot,
      cx, cz, len, rotY: rad,
      frontX: sx, frontZ: sz, endX: ex, endZ: ez,
      connected: connected && len <= 8
    };
  });
}
