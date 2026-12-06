import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from './feed.js';
import { tex } from './textures.js';
import { PAL } from './palette.js';

// The stall kit — Minecraft law, Stardew dress (v2 art direction,
// owner 2026-12-05): every stall is assembled from the same defined,
// combinable pieces, but now the pieces are REAL textures (CC0
// ambientCG: wood grain, woven fabric, terracotta tile, plaster,
// metal plate) tinted from the one palette table, and the shapes
// are chunky-cute — squat and wide, roofs overhanging, edges
// rounded, nothing a hard primitive.
//
//   tier 0  Lean-to        posts + slanted tarp + counter plank + crate + sack
//   tier 1  Awning stall   + woven striped awning + till + crates + flower box
//   tier 2  Lantern stall  + lantern string + cloth banner + barrel
//   tier 3  Shopfront      + plaster walls + pitched terracotta roof + sign
//
// Districts dress, never data: the west flank (food row) hangs
// extra lanterns and bunting; the east flank (goods row) stacks
// crates and barrels; the civic heart gets flower boxes.
//
// The tier comes from the town fold (holder's fixture lifetime
// record) — presentation reads it, never invents it. Wear is real
// too: a dark holder's stall gets its shutter board; a day-winner's
// stall wears the garland; the motherlode stall wears gold trim.

function darken(hex, f) {
  const r = Math.round(((hex >> 16) & 255) * f);
  const g = Math.round(((hex >> 8) & 255) * f);
  const b = Math.round((hex & 255) * f);
  return (r << 16) | (g << 8) | b;
}

const matCache = new Map();
function tmat(texName, tint = 0xffffff, opts = {}) {
  const key = texName + '|' + tint + '|' + (opts.e || 0) + '|' + (opts.ei || 0) + '|' + (opts.r ?? 0.92) + '|' + (opts.rx || 1) + '|' + (opts.metal || 0);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({
      map: tex(texName, opts.rx || 1, opts.ry || 1),
      color: tint,
      roughness: opts.r ?? 0.92,
      metalness: opts.metal ?? 0.02,
      emissive: opts.e || 0x000000,
      emissiveIntensity: opts.ei || 0
    }));
  }
  return matCache.get(key);
}

const geoCache = new Map();
function rbox(w, h, d, r = 0.03) {
  const key = 'rb' + w + '|' + h + '|' + d + '|' + r;
  if (!geoCache.has(key)) geoCache.set(key, new RoundedBoxGeometry(w, h, d, 2, r));
  return geoCache.get(key);
}

function box(parent, geo, material, x, y, z, ry = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function awningTexture(colorA, colorB) {
  // woven stripes: livery bands with a fine weave grain drawn in
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? colorB : colorA;
    g.fillRect(i * 32, 0, 32, 128);
  }
  g.globalAlpha = 0.08;
  g.fillStyle = '#000000';
  for (let y = 0; y < 128; y += 3) g.fillRect(0, y, 256, 1);
  g.globalAlpha = 0.05;
  g.fillStyle = '#ffffff';
  for (let x = 0; x < 256; x += 3) g.fillRect(x, 0, 1, 128);
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// The stall sign — EVERY tier, no exceptions (owner requirement
// 2026-12-05: "Are there clear markings on the stalls?" — in v2
// only shopfronts had one, handle only). The TILE NUMBER large,
// the keeper's name under it, on a board over the front of every
// stall. Finish scales with tier (plank → gilt board); presence
// and legibility never do.
function signTexture(tile, name, tier, dark) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = dark ? '#171310' : (tier >= 2 ? '#2b1e10' : '#3a2a18');
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 3;
  for (let y = 64; y < 256; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  g.strokeStyle = dark ? '#4a4238' : (tier >= 3 ? '#e8c766' : '#c9a24d');
  g.lineWidth = tier >= 3 ? 10 : 6;
  g.strokeRect(10, 10, 492, 236);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = dark ? '#6b6257' : '#f7ead0';
  g.font = '700 102px ui-rounded, "Avenir Next", "Segoe UI", system-ui, sans-serif';
  g.fillText('TILE ' + tile, 256, 94, 470);
  g.fillStyle = dark ? '#575046' : (tier >= 3 ? '#e8c766' : '#d9c08a');
  g.font = '700 46px ui-rounded, "Avenir Next", "Segoe UI", system-ui, sans-serif';
  g.fillText(name.length > 16 ? name.slice(0, 16) : name, 256, 198, 470);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Floating tile-number medallion (SimCity marker): a gold-ringed
// disc sprite above every stall — the tile number readable at the
// DEFAULT town framing, where a 3D board alone is too small. It
// brightens and swells with the sign glow when the tile wins.
function medallionTexture(tile, dark) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.beginPath();
  g.arc(128, 128, 112, 0, Math.PI * 2);
  g.fillStyle = dark ? '#221c15' : '#2b1e10';
  g.fill();
  g.lineWidth = 14;
  g.strokeStyle = dark ? '#57503f' : '#e8c766';
  g.stroke();
  g.beginPath();
  g.arc(128, 128, 88, 0, Math.PI * 2);
  g.lineWidth = 3;
  g.strokeStyle = dark ? '#454033' : '#8a6d2f';
  g.stroke();
  g.fillStyle = dark ? '#7a7264' : '#f7ead0';
  g.font = '700 104px ui-rounded, "Avenir Next", "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(tile), 128, 134);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function css(hex) { return '#' + (hex >>> 0).toString(16).padStart(6, '0'); }

const FLOWER_COLS = [PAL.rose, PAL.butter, PAL.sage, 0xe8e0f0];

// Builds one stall. Local +z is the front (counter side); the group
// is rotated to the pitch's face by the scene.
export function buildStall({ tier, livery, handle, skr, tile, golden, district, dark }) {
  const g = new THREE.Group();
  const rand = mulberry32(handle ? handle.length * 7919 + tier * 131 : 17);
  const colA = css(livery.torso);
  const colB = css(darken(livery.torso, 0.62));

  const woodMat = tmat('wood', PAL.honey);
  const woodDark = tmat('wood', PAL.honeyDark);
  const fabricMat = (tint) => tmat('fabric', tint);

  // platform — squat and wide, honey planks
  box(g, rbox(2.25, 0.12, 2.05, 0.04), woodMat, 0, 0.06, 0);
  // tapered corner posts
  const postGeo = new THREE.CylinderGeometry(0.05, 0.075, 1.18, 7);
  for (const [px, pz] of [[-0.98, -0.85], [0.98, -0.85], [-0.98, 0.85], [0.98, 0.85]]) {
    const p = new THREE.Mesh(postGeo, woodDark);
    p.position.set(px, 0.68, pz);
    p.castShadow = true;
    g.add(p);
  }
  // counter across the front + overhanging top slab
  box(g, rbox(2.05, 0.4, 0.32, 0.05), woodMat, 0, 0.32, 0.8);
  box(g, rbox(2.2, 0.06, 0.48, 0.02), tmat('wood', 0xd8b083), 0, 0.55, 0.8);
  // back shelf
  box(g, rbox(1.9, 0.05, 0.3, 0.02), woodDark, 0, 0.78, -0.75);

  const lanterns = [];
  let lampMat = null;
  function makeLampMat() {
    if (!lampMat) {
      lampMat = new THREE.MeshStandardMaterial({
        map: tex('fabric'), color: 0xffe2a8, emissive: 0xffc36b, emissiveIntensity: 0.4, roughness: 0.5
      });
    }
    return lampMat;
  }
  function lamp(x, y, z, s = 0.055) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(s, 8, 6), makeLampMat());
    m.position.set(x, y, z);
    g.add(m);
    lanterns.push(m);
    return m;
  }
  function crate(x, y, z, s = 0.4) {
    return box(g, rbox(s, s, s, 0.04), woodMat, x, y, z, (rand() - 0.5) * 0.2);
  }
  function sack(x, y, z, tint) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.21, 9, 7), fabricMat(tint));
    m.scale.set(1, 0.78, 1);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  }
  function barrel(x, z) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.5, 10), woodDark);
    b.position.set(x, 0.37, z);
    b.castShadow = true;
    g.add(b);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.05, 10), tmat('metal', 0x8a8a8a, { metal: 0.5, r: 0.5 }));
    band.position.set(x, 0.45, z);
    g.add(band);
  }
  function flowerBox(x, z) {
    box(g, rbox(0.62, 0.14, 0.16, 0.03), woodDark, x, 0.62, z);
    const cols = [PAL.rose, PAL.butter, PAL.sage];
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5),
        new THREE.MeshStandardMaterial({ map: tex('leaves'), color: cols[i % 3], roughness: 0.9 }));
      f.position.set(x - 0.22 + i * 0.15, 0.73, z);
      g.add(f);
    }
  }

  if (tier === 0) {
    // slanted woven tarp in the keeper's muted livery — canvas and hope
    const tarp = new THREE.Mesh(rbox(2.2, 0.05, 1.6, 0.02), new THREE.MeshStandardMaterial({
      map: awningTexture(css(darken(livery.torso, 0.55)), css(darken(livery.torso, 0.38))),
      roughness: 0.95
    }));
    tarp.position.set(0, 1.32, -0.12);
    tarp.rotation.x = 0.17;
    tarp.castShadow = true;
    g.add(tarp);
    crate(-0.66, 0.32, 0.32);
    sack(0.62, 0.24, 0.3, PAL.sage);
  } else {
    // woven striped awning, generous overhang + valance strip
    const awn = new THREE.Mesh(rbox(2.45, 0.05, 1.85, 0.02), new THREE.MeshStandardMaterial({
      map: awningTexture(colA, colB), roughness: 0.95
    }));
    awn.position.set(0, 1.3, 0.16);
    awn.rotation.x = 0.12;
    awn.castShadow = true;
    g.add(awn);
    const valance = new THREE.Mesh(rbox(2.45, 0.16, 0.03, 0.01), new THREE.MeshStandardMaterial({
      map: awningTexture(colB, colA), roughness: 0.95
    }));
    valance.position.set(0, 1.16, 1.06);
    g.add(valance);
    // till on the counter — real metal plate, gold trim for the festival holder
    box(g, rbox(0.36, 0.22, 0.27, 0.04),
      golden ? tmat('metal', PAL.gold, { e: 0x8a5f10, ei: 0.55, r: 0.35, metal: 0.6 })
             : tmat('metal', 0xb8b0a0, { r: 0.45, metal: 0.5 }),
      0.58, 0.69, 0.8);
    const nCrates = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < nCrates; i++) {
      crate(-0.7 + (i % 2) * 0.45, 0.32 + Math.floor(i / 2) * 0.41, 0.28);
    }
    sack(0.7, 0.24, -0.3, PAL.rose);
  }

  if (tier >= 2) {
    // lantern string across the front
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      lamp(-0.98 + t * 1.96, 1.2 - Math.sin(t * Math.PI) * 0.15, 1.0, 0.052);
    }
    // cloth banner at the side, woven, in livery colours
    const banner = box(g, rbox(0.36, 0.6, 0.03, 0.01), fabricMat(livery.helmet), -1.06, 0.88, 0.4);
    banner.rotation.z = 0.04;
    barrel(0.82, 0.22);
  }

  if (tier >= 3) {
    // shopfront: plaster walls (tinted toward the livery), pitched
    // terracotta roof, painted sign, lamp pair, flower box
    box(g, rbox(2.15, 1.42, 0.09, 0.03), tmat('plaster', PAL.cream), 0, 0.83, -0.92);
    box(g, rbox(0.09, 1.42, 1.8, 0.03), tmat('plaster', PAL.creamDark), -1.03, 0.83, 0);
    box(g, rbox(0.09, 1.42, 1.8, 0.03), tmat('plaster', PAL.creamDark), 1.03, 0.83, 0);
    const roofMat = tmat('roof', 0xffffff, { rx: 2 });
    const r1 = box(g, rbox(2.5, 0.06, 1.35, 0.02), roofMat, 0, 1.72, 0.5);
    r1.rotation.x = 0.5;
    const r2 = box(g, rbox(2.5, 0.06, 1.35, 0.02), roofMat, 0, 1.72, -0.5);
    r2.rotation.x = -0.5;
    lamp(-0.88, 1.24, 0.95, 0.058);
    lamp(0.88, 1.24, 0.95, 0.058);
    flowerBox(0, 1.02);
  }

  // ---- THE MARKING (every tier): sign board on two poles over
  // the front + floating number medallion above it. The board's
  // size and finish grow with tier; the medallion is identical
  // town-wide so the eye learns one symbol. signMat/medallionMat
  // are the win-glow handles (scene pulses them at settlement).
  const SIGN_W = [1.5, 1.7, 1.9, 2.2][tier];
  const SIGN_Y = [1.98, 2.02, 2.1, 2.42][tier];
  const SIGN_Z = tier >= 3 ? 0.55 : 0.95;
  const signTex = signTexture(tile, skr ? (handle || 'stall') + '.skr' : (handle || 'stall'), tier, dark);
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex, roughness: 0.85,
    emissive: 0xffb84d, emissiveMap: signTex, emissiveIntensity: 0
  });
  const sign = new THREE.Mesh(rbox(SIGN_W, SIGN_W * 0.5, 0.05, 0.02), signMat);
  sign.position.set(0, SIGN_Y, SIGN_Z);
  sign.castShadow = true;
  g.add(sign);
  const poleMat = tier >= 3 ? tmat('metal', PAL.gold, { r: 0.4, metal: 0.6 }) : woodDark;
  const poleBase = tier >= 3 ? 1.45 : 0.1;         // shopfront poles rise from the roofline
  const poleTop = SIGN_Y - SIGN_W * 0.25;          // the board's bottom edge
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.045, Math.max(0.2, poleTop - poleBase), 6);
  for (const px of [-(SIGN_W / 2 - 0.14), SIGN_W / 2 - 0.14]) {
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(px, (poleBase + poleTop) / 2, SIGN_Z - 0.02);
    pole.castShadow = true;
    g.add(pole);
  }
  const medallionMat = new THREE.SpriteMaterial({
    map: medallionTexture(tile, dark), transparent: true, depthWrite: false
  });
  const medallion = new THREE.Sprite(medallionMat);
  medallion.scale.set(0.95, 0.95, 1);
  medallion.position.set(0, SIGN_Y + SIGN_W * 0.25 + 0.62, SIGN_Z);
  g.add(medallion);
  g.userData.marking = { signMat, medallion, medallionMat, baseMedallionScale: 0.95 };

  // district dressing — feel only, no data
  if (district === 'food') {
    lamp(-1.12, 1.05, 0.95, 0.06);
    lamp(1.12, 1.05, 0.95, 0.06);
    // bunting: little woven flags across the front
    const flagCols = [PAL.rose, PAL.butter, PAL.sage, PAL.terracotta];
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 3), fabricMat(flagCols[i % 4]));
      flag.position.set(-0.9 + t * 1.8, 1.08 - Math.sin(t * Math.PI) * 0.08, 1.04);
      flag.rotation.x = Math.PI;
      g.add(flag);
    }
  } else if (district === 'goods') {
    crate(0.95, 0.32, -0.45, 0.42);
    crate(0.95, 0.73, -0.45, 0.34);
    barrel(-0.85, -0.45);
  } else if (tier >= 1) {
    flowerBox(-0.55, 1.0);
  }

  if (lampMat) g.userData.lampMat = lampMat;

  // shutter board (wear): shown when the holder has gone dark
  const shutter = box(g, rbox(1.8, 0.8, 0.04, 0.02), tmat('wood', darken(PAL.honey, 0.55)), 0, 0.58, 1.0);
  shutter.rotation.z = 0.05;
  shutter.visible = false;

  // garland (the holder took a day): gold beads under the awning
  const garland = new THREE.Group();
  const beadGeo = new THREE.SphereGeometry(0.035, 6, 5);
  const beadMat = new THREE.MeshStandardMaterial({
    map: tex('metal'), color: PAL.gold, emissive: 0x8a5f10, emissiveIntensity: 0.7, roughness: 0.35, metalness: 0.5
  });
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.position.set(-0.8 + t * 1.6, 1.1 - Math.sin(t * Math.PI) * 0.1, 0.98);
    garland.add(bead);
  }
  garland.visible = false;
  g.add(garland);

  g.userData.parts = { shutter, garland, lanterns };
  return g;
}

export function setStallDark(stallGroup, dark) {
  const p = stallGroup.userData.parts;
  if (p) p.shutter.visible = !!dark;
}

export function setStallGarland(stallGroup, on) {
  const p = stallGroup.userData.parts;
  if (p) p.garland.visible = !!on;
}

export function setStallLampIntensity(stallGroup, v) {
  const m = stallGroup.userData.lampMat;
  if (m) m.emissiveIntensity = v;
}
