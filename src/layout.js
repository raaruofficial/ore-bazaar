// THE TOWN PLAN — where the 25 pitches SIT in the world (v2,
// owner verdict 2026-12-05: the flat 5x5 grid was sterile, crowded,
// generic). The fold still assigns HOLDERS to tiles exactly as v1;
// this module decides the geography those tiles are rendered at:
//
//   - a MAIN STREET runs from the south gate (z ~ +18) to a central
//     PLAZA CIRCLE, kept clear as negative space;
//   - the BELL TOWER stands at the circle's heart, fountain at its
//     base — the composition's anchor;
//   - stalls line the street, ring the circle, and fill mid and
//     back lanes with real walking space between them;
//   - EARNED PLACEMENT: slots are listed in PROMINENCE ORDER and
//     pitches are dealt to them by their holder's fixture lifetime
//     record (the same record that sets stall tiers) — champions'
//     row first, the quiet and the un-held to the back lanes. Who
//     is prime is readable at a glance, and the rule is recounted
//     (tools/recount.py mirrors this table and the ranking rule).
//
// faceDeg: 0 faces south (+z), 90 east (+x), 180 north, -90 west.
// A stall's true face adds a small deterministic jitter per tile
// (hand-placed feel, never random per load).

export const SLOT_TABLE = [
  { x: 3.0, z: 7.3, faceDeg: -158 },   // 0  circle mouth, east — champions' row
  { x: -3.0, z: 7.3, faceDeg: 158 },   // 1  circle mouth, west
  { x: 5.87, z: 5.87, faceDeg: -135 }, // 2  ring south-east
  { x: -5.87, z: 5.87, faceDeg: 135 }, // 3  ring south-west
  { x: 8.3, z: 0, faceDeg: -90 },      // 4  ring east
  { x: -8.3, z: 0, faceDeg: 90 },      // 5  ring west
  { x: 5.87, z: -5.87, faceDeg: -45 }, // 6  ring north-east
  { x: 0, z: -8.3, faceDeg: 0 },       // 7  ring north
  { x: -5.87, z: -5.87, faceDeg: 45 }, // 8  ring north-west
  { x: -3.4, z: 10.4, faceDeg: 90 },   // 9  main street west, near
  { x: 3.4, z: 10.4, faceDeg: -90 },   // 10 main street east, near
  { x: -3.4, z: 13.6, faceDeg: 90 },   // 11 main street west, mid
  { x: 3.4, z: 13.6, faceDeg: -90 },   // 12 main street east, mid
  { x: -12.2, z: 5.5, faceDeg: 90 },   // 13 west lane, south (lantern row)
  { x: 12.2, z: 5.5, faceDeg: -90 },   // 14 east lane, south (goods row)
  { x: -3.4, z: 16.8, faceDeg: 90 },   // 15 main street west, gate
  { x: 3.4, z: 16.8, faceDeg: -90 },   // 16 main street east, gate
  { x: -12.2, z: 0.5, faceDeg: 90 },   // 17 west lane, mid
  { x: 12.2, z: 0.5, faceDeg: -90 },   // 18 east lane, mid
  { x: -1.9, z: -11.8, faceDeg: 0 },   // 19 back lane, inner west
  { x: -12.2, z: -4.5, faceDeg: 90 },  // 20 west lane, north
  { x: 12.2, z: -4.5, faceDeg: -90 },  // 21 east lane, north
  { x: 1.9, z: -11.8, faceDeg: 0 },    // 22 back lane, inner east
  { x: -5.6, z: -11.8, faceDeg: 0 },   // 23 back lane, west
  { x: 5.6, z: -11.8, faceDeg: 0 }     // 24 back lane, east
];

// District dressing by slot geography (presentation only): the
// west flank is the lantern-lit food row, the east flank the
// goods-and-crates row, the civic heart keeps its own dress.
export function districtOf(slot) {
  if (slot.x <= -4) return 'food';
  if (slot.x >= 4) return 'goods';
  return 'civic';
}

// Deterministic per-tile face jitter, -3..+3 degrees (integer math,
// identical in the Python recount).
export function jitterDeg(tile) {
  return ((tile * 29) % 7) - 3;
}

// Earned placement: rank the 25 tiles by holder lifetime deployed
// (descending; un-held tiles count 0), ties by lower tile first.
// Rank r takes SLOT_TABLE[r]. `lifetimeOf(tile)` returns lamports.
// Returns an array indexed by tile: { tile, slot, x, z, faceDeg }.
export function computeLayout(lifetimeOf) {
  const order = [];
  for (let t = 0; t < 25; t++) order.push({ tile: t, life: lifetimeOf(t) || 0 });
  order.sort((a, b) => (b.life - a.life) || (a.tile - b.tile));
  const out = new Array(25);
  order.forEach((e, rank) => {
    const s = SLOT_TABLE[rank];
    out[e.tile] = {
      tile: e.tile,
      slot: rank,
      x: s.x,
      z: s.z,
      faceDeg: s.faceDeg + jitterDeg(e.tile)
    };
  });
  return out;
}
