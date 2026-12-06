// THE TOWN PLAN — v4 (owner direction 2026-12-05 21:32 PST):
// THE TOWN IS THE BOARD. The Bazaar is laid out as the same 5x5
// plot grid the Quarry pit uses — the stall for tile N stands on
// plot N, at the same relative position tile N occupies on the
// board, numbered the board's own way (row-major from the
// north-west corner, exactly as the Quarry's tileCenter):
//
//        z=-10 (north)
//          0   1   2   3   4
//          5   6   7   8   9
//   x=-10 10  11  12  13  14  x=+10
//         15  16  17  18  19
//         20  21  22  23  24
//          z=+10 (south)
//
// A player who knows the pit can read the town, and vice versa:
// the two apps are two views of one place. This module is the
// ONE layout source — stall positions, paths, plot ground and
// the rig's spatial assertions all derive from these numbers.
//
// What v4 retires: v2's composed street/plaza geography and the
// earned-placement deal (pitches dealt to composed slots by the
// holder's lifetime record). Geography is no longer earned — it
// is the board. A keeper's record still dresses their stall
// (tier, garland, gold) exactly as before; prominence reads
// through the dressing, never through position. The fold's pitch
// ASSIGNMENTS (who holds which tile) are untouched, and the
// recount (tools/recount.py) mirrors this module exactly.
//
// Geometry: plots on a PITCH grid; each plot's ground slab is
// PLOT wide, so the gaps between slabs are the STREETS (STREET
// wide) — circulation follows the grid. The board slab extends
// HALF a street past the outer plots (BOARD_HALF), giving a
// perimeter street of the same width. The bell stands on the
// centre plot (12), sharing it with tile 12's stall: the
// monument occupies the plot's north side, the stall its south
// side, fronting the south-centre street where the town gathers.

export const PITCH = 5.0;                    // plot centre spacing
export const PLOT = 3.4;                     // plot slab width
export const STREET = PITCH - PLOT;          // 1.6 — street width
export const BOARD_HALF = 2 * PITCH + PLOT / 2 + STREET; // 13.3 — slab half-extent

// The board's own mapping (the Quarry's tileCenter, verbatim):
// tile N -> row floor(N/5) north->south, col N%5 west->east.
export function plotOf(tile) {
  const row = Math.floor(tile / 5);
  const col = tile % 5;
  return { x: (col - 2) * PITCH, z: (row - 2) * PITCH, row, col };
}

// Where the stall GROUP stands on its plot. Every stall stands
// at its plot centre — except tile 12, which shares its plot
// with the bell monument: the stall takes the plot's south side
// (the monument its north), still ON plot 12.
export function stallStandOf(tile) {
  const p = plotOf(tile);
  if (tile === 12) return { x: p.x, z: p.z + 1.0 };
  return { x: p.x, z: p.z };
}

// Facing: every stall fronts the grid street between it and the
// centre — the dominant axis toward the centre, exact diagonals
// on the diagonal tiles, so a stall's front (and its sign, and
// its visitors) always addresses a street, never another plot.
// faceDeg: 0 faces south (+z), 90 east (+x), 180 north, -90 west.
// Tile 12 faces south, onto the gathering street.
export function faceDegOf(tile) {
  if (tile === 12) return 0;
  const col = (tile % 5) - 2;          // -2..2, west->east
  const row = Math.floor(tile / 5) - 2; // -2..2, north->south
  const ax = Math.abs(col), az = Math.abs(row);
  if (ax > az) return col < 0 ? 90 : -90;      // face east/west toward centre
  if (az > ax) return row < 0 ? 0 : 180;       // face south/north toward centre
  // exact diagonal: face the centre corner-to-corner
  if (col < 0 && row < 0) return 45;
  if (col > 0 && row < 0) return -45;
  if (col < 0 && row > 0) return 135;
  return -135;
}

// The grid's natural grouping: four 2x2 corner quadrants and the
// centre cross (middle row + middle column). The ground wears
// this structure (plot-slab tint per quadrant, civic cream on
// the cross) so "which quadrant is hot" reads in both apps.
export function quadrantOf(tile) {
  const row = Math.floor(tile / 5);
  const col = tile % 5;
  if (row === 2 || col === 2) return 'cross';
  if (row < 2 && col < 2) return 'NW';
  if (row < 2 && col > 2) return 'NE';
  if (row > 2 && col < 2) return 'SW';
  return 'SE';
}

// District dressing by plot geography (presentation only): the
// west flank is the lantern-lit food row, the east flank the
// goods-and-crates row, the centre column keeps civic dress.
export function districtOf(pos) {
  if (pos.x <= -4) return 'food';
  if (pos.x >= 4) return 'goods';
  return 'civic';
}

// The layout of record: tile -> its plot on the board. Identity
// by construction (slot === tile — the v2 "slot" survives in the
// dump shape only, so recount comparisons stay line-for-line).
export function computeLayout() {
  const out = new Array(25);
  for (let t = 0; t < 25; t++) {
    const s = stallStandOf(t);
    out[t] = { tile: t, slot: t, x: s.x, z: s.z, faceDeg: faceDegOf(t) };
  }
  return out;
}
