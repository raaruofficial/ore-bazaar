// ORE BAZAAR — connected ground (owner requirement 2026-12-05:
// "there are no clear pathways going up to certain stalls, they
// are floating"). In v2 the stalls and the ground were placed
// independently and reconciled by eye; back-row stalls sat on
// dirt pads in open grass.
//
// The rule now: ONE layout source. The town fold's SLOT_TABLE is
// the only place stall positions exist, and every stall's path is
// DERIVED from its slot — an apron strip running from the stall's
// front, along its facing, until it reaches ground that already
// connects (plaza disc, ring road, main street, back lane, side
// lanes). A stall can never land somewhere the paths don't reach,
// because the path is computed from the same numbers as the stall.
// The scene renders these strips; the rig asserts 25/25 fronts
// connected (tools + __bazaar.pathsCheck share this module).
//
// Geometry mirrors scene.js: plaza disc r 7 at origin; ring road
// annulus r 7..10.4; main street box x[-2.8,2.8], z[5.9,19.3];
// back lane box x[-8.75,8.75], z[-13.7,-9.9]; side lanes boxes
// x[±10.9,±13.5], z[-6.3,7.3]. Ground level y=0 everywhere the
// strips run (the street's z>10.4 stretch sits at plaza level).

export function inCirculation(x, z) {
  const r = Math.hypot(x, z);
  if (r <= 10.45) return true;                                   // plaza + ring road
  if (Math.abs(x) <= 2.85 && z >= 5.9 && z <= 19.4) return true; // main street
  if (Math.abs(x) <= 8.8 && z >= -13.75 && z <= -9.85) return true; // back lane
  if (Math.abs(Math.abs(x) - 12.2) <= 1.35 && z >= -6.35 && z <= 7.35) return true; // side lanes
  return false;
}

// For each slot { x, z, faceDeg }: the apron from just in front of
// the stall to the first circulation point along the facing.
// Returns { tile, slot, cx, cz, len, rotY, frontX, frontZ,
// endX, endZ, connected } — center/length/rotation describe the
// strip mesh; connected is the proof bit (end inside circulation
// AND strip length within sane bounds).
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
