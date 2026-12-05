import * as THREE from 'three';
import { mulberry32 } from './feed.js';

// The stall kit — Minecraft law: every stall in the plaza is assembled
// from the same defined, combinable pieces (frame posts, counter,
// awning, crate stack, banner, lantern string, till, shopfront walls,
// sign). A keeper's standing decides WHICH pieces their stall carries:
//
//   tier 0  Lean-to        posts + slanted plank roof + counter plank + 1 crate
//   tier 1  Awning stall   + striped awning (keeper's livery colours) + till + crates
//   tier 2  Lantern stall  + lantern string + cloth banner + barrel
//   tier 3  Shopfront      + back/side walls + roof + painted sign + lantern pair
//
// The tier comes from the town fold (holder's fixture lifetime
// record) — presentation reads it, never invents it. Wear is real
// too: a stall whose holder has gone dark gets its shutter board and
// dims; a stall whose holder takes a day gets a garland; the
// motherlode holder's stall wears gold trim until the next festival.

const WOOD = 0x7a5c38;
const WOOD_DARK = 0x5d4429;
const PLANK = 0x8a6a42;
const CANVAS = 0xd8c49a;
const GOLD = 0xe8b33d;
const ROPE = 0x4a3826;

function darken(hex, f) {
  const r = Math.round(((hex >> 16) & 255) * f);
  const g = Math.round(((hex >> 8) & 255) * f);
  const b = Math.round((hex & 255) * f);
  return (r << 16) | (g << 8) | b;
}

const matCache = new Map();
function mat(hex, opts = {}) {
  const key = hex + '|' + (opts.e || 0) + '|' + (opts.ei || 0) + '|' + (opts.r ?? 0.9);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts.r ?? 0.9,
      metalness: 0.03,
      emissive: opts.e || 0x000000,
      emissiveIntensity: opts.ei || 0
    }));
  }
  return matCache.get(key);
}

function box(parent, w, h, d, material, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  parent.add(m);
  return m;
}

function awningTexture(colorA, colorB) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? colorB : colorA;
    g.fillRect(i * 32, 0, 32, 64);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function signTexture(text, bg, fg) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(7, 7, 498, 82);
  let size = 46;
  const font = (s) => `700 ${s}px ui-rounded, "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  g.font = font(size);
  while (g.measureText(text).width > 452 && size > 24) { size -= 3; g.font = font(size); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = fg;
  g.fillText(text, 256, 52);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function css(hex) { return '#' + (hex >>> 0).toString(16).padStart(6, '0'); }

// Builds one stall. `front` is a unit vector (x,z) the stall faces.
// All pieces are built facing +z locally, then the group is rotated.
export function buildStall({ tier, livery, handle, golden }) {
  const g = new THREE.Group();
  const rand = mulberry32(handle ? handle.length * 7919 + tier * 131 : 17);
  const colA = css(livery.torso);
  const colB = css(darken(livery.torso, 0.55));

  // platform
  box(g, 2.0, 0.1, 1.9, mat(PLANK), 0, 0.05, 0);
  // corner posts
  const postG = new THREE.BoxGeometry(0.09, 1.25, 0.09);
  for (const [px, pz] of [[-0.9, -0.8], [0.9, -0.8], [-0.9, 0.8], [0.9, 0.8]]) {
    const p = new THREE.Mesh(postG, mat(WOOD_DARK));
    p.position.set(px, 0.72, pz);
    g.add(p);
  }
  // counter across the front
  box(g, 1.9, 0.5, 0.3, mat(WOOD), 0, 0.35, 0.78);
  box(g, 2.0, 0.06, 0.42, mat(PLANK), 0, 0.63, 0.78);
  // back shelf
  box(g, 1.8, 0.05, 0.3, mat(WOOD), 0, 0.85, -0.72);

  const lanterns = [];

  if (tier === 0) {
    // slanted tarp roof in the keeper's muted livery — a lean-to is
    // canvas and hope, not an awning yet
    const tarpMat = new THREE.MeshStandardMaterial({
      map: awningTexture(css(darken(livery.torso, 0.5)), css(darken(livery.torso, 0.34))),
      roughness: 0.95, metalness: 0
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.04, 1.5), tarpMat);
    roof.position.set(0, 1.42, -0.15);
    roof.rotation.x = 0.18;
    g.add(roof);
    box(g, 0.42, 0.42, 0.42, mat(WOOD), -0.62, 0.31, 0.35); // one crate
  } else {
    // striped awning over the front two-thirds
    const awnMat = new THREE.MeshStandardMaterial({
      map: awningTexture(colA, colB), roughness: 0.95, metalness: 0
    });
    const awn = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, 1.6), awnMat);
    awn.position.set(0, 1.38, 0.12);
    awn.rotation.x = 0.13;
    g.add(awn);
    // till on the counter
    box(g, 0.34, 0.22, 0.26, golden ? mat(GOLD, { e: 0x8a5f10, ei: 0.6, r: 0.35 }) : mat(WOOD_DARK), 0.55, 0.77, 0.78);
    // crates beside the counter — count wobbles by keeper, fixed by seed
    const nCrates = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < nCrates; i++) {
      box(g, 0.4, 0.4, 0.4, mat(WOOD), -0.68 + (i % 2) * 0.44, 0.3 + Math.floor(i / 2) * 0.41, 0.3);
    }
  }

  if (tier >= 2) {
    // lantern string across the front: catenary of small warm lamps
    const lampGeo = new THREE.SphereGeometry(0.055, 8, 6);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0x554411, emissive: 0xffc36b, emissiveIntensity: 0.4, roughness: 0.4
    });
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = -0.95 + t * 1.9;
      const y = 1.3 - Math.sin(t * Math.PI) * 0.16;
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(x, y, 0.95);
      g.add(lamp);
      lanterns.push(lamp);
    }
    g.userData.lampMat = lampMat;
    // cloth banner hanging at the side, in livery colours
    const banner = box(g, 0.34, 0.62, 0.03, mat(livery.helmet), -1.0, 0.95, 0.4);
    banner.rotation.z = 0.04;
    // barrel
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.5, 10),
      mat(WOOD_DARK)
    );
    barrel.position.set(0.78, 0.35, 0.25);
    g.add(barrel);
  }

  if (tier >= 3) {
    // shopfront: back + side walls, flat roof, painted sign, lamp pair
    box(g, 2.0, 1.5, 0.08, mat(darken(livery.torso, 0.8)), 0, 0.85, -0.86);
    box(g, 0.08, 1.5, 1.7, mat(darken(livery.torso, 0.7)), -0.96, 0.85, 0);
    box(g, 0.08, 1.5, 1.7, mat(darken(livery.torso, 0.7)), 0.96, 0.85, 0);
    box(g, 2.15, 0.07, 2.0, mat(WOOD_DARK), 0, 1.66, 0);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.32, 0.05),
      new THREE.MeshStandardMaterial({
        map: signTexture((handle || 'stall') + '.skr', '#1c1410', '#ffd76a'),
        roughness: 0.8
      })
    );
    sign.position.set(0, 1.48, 0.9);
    g.add(sign);
    const lampGeo = new THREE.SphereGeometry(0.06, 8, 6);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0x554411, emissive: 0xffc36b, emissiveIntensity: 0.4, roughness: 0.4
    });
    for (const px of [-0.85, 0.85]) {
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(px, 1.32, 0.92);
      g.add(lamp);
      lanterns.push(lamp);
    }
    if (!g.userData.lampMat) g.userData.lampMat = lampMat;
  }

  // shutter board (wear): shown when the holder has gone dark
  const shutter = box(g, 1.7, 0.8, 0.04, mat(darken(PLANK, 0.6)), 0, 0.62, 0.94);
  shutter.rotation.z = 0.05;
  shutter.visible = false;

  // garland (the holder took a day): a gold bead string under the awning
  const garland = new THREE.Group();
  const beadGeo = new THREE.SphereGeometry(0.035, 6, 5);
  const beadMat = mat(GOLD, { e: 0x8a5f10, ei: 0.7, r: 0.35 });
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.position.set(-0.8 + t * 1.6, 1.18 - Math.sin(t * Math.PI) * 0.1, 0.9);
    garland.add(bead);
  }
  garland.visible = false;
  g.add(garland);

  g.userData.parts = { shutter, garland, lanterns };
  return g;
}

export function setStallDark(stallGroup, dark) {
  // Darkness is carried by the shutter board + lamps going out (the
  // scene drives lamp intensity), never by fading shared materials.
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
