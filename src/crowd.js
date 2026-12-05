import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from './feed.js';
import { tex } from './textures.js';
import { COATS } from './palette.js';

// The crowd — the market's murmur made visible. Anonymous townsfolk
// (no tags, no identities: identity belongs to the keepers alone) who
// drift the aisles between stalls. Their DENSITY is data: the scene
// sets a target headcount from the round fold (keepers in the round +
// SOL in motion), and the crowd eases toward it. At dawn a shift of
// them becomes porters, hauling crates from the gate to the stalls;
// at settlement they converge on the winning stall; at night they go
// home and the plaza belongs to the lanterns.

const SKIN = 0xd9a878;

export function createCrowd(deps) {
  const { stallAnchor, gatePos, plazaHalf } = deps;
  const group = new THREE.Group();
  const MAX = 56;
  const rand = mulberry32(20261204);
  const figures = [];

  const matCache = new Map();
  const mat = (hex) => {
    if (!matCache.has(hex)) {
      matCache.set(hex, new THREE.MeshStandardMaterial({
        map: tex('fabric', 2, 2), color: hex, roughness: 0.94, metalness: 0.0
      }));
    }
    return matCache.get(hex);
  };
  const woodMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: 0xb98a52, roughness: 0.92 });

  const bodyGeo = new RoundedBoxGeometry(0.27, 0.43, 0.17, 2, 0.05);
  const headGeo = new RoundedBoxGeometry(0.18, 0.18, 0.18, 2, 0.05);
  const crateGeo = new RoundedBoxGeometry(0.34, 0.3, 0.34, 2, 0.04);

  for (let i = 0; i < MAX; i++) {
    const g = new THREE.Group();
    const coat = COATS[Math.floor(rand() * COATS.length)];
    const body = new THREE.Mesh(bodyGeo, mat(coat));
    body.position.y = 0.36;
    body.castShadow = true;
    const head = new THREE.Mesh(headGeo, mat(SKIN));
    head.position.y = 0.68;
    head.castShadow = true;
    const crate = new THREE.Mesh(crateGeo, woodMat);
    crate.position.set(0, 0.52, 0.24);
    crate.visible = false;
    g.add(body, head, crate);
    g.position.set(gatePos.x + (rand() - 0.5) * 4, 0, gatePos.z + rand() * 2);
    g.visible = false;
    group.add(g);
    figures.push({
      g, crate,
      target: null,
      speed: 0.55 + rand() * 0.5,
      phase: rand() * Math.PI * 2,
      wait: rand() * 2,
      porter: false,
      active: false
    });
  }

  let targetCount = 0;      // desired visible townsfolk
  let visibleCount = 0;
  let mode = 'trading';     // dawn | trading | settlement | dusk | night
  let focus = null;         // {x,z} settlement convergence point
  let clock = 0;

  function randomWaypoint() {
    // wander the aisles: pick a random stall front, offset into the aisle
    const tile = Math.floor(rand() * 25);
    const a = stallAnchor(tile);
    const spread = 1.6 + rand() * 1.8;
    return {
      x: a.x + (rand() - 0.5) * spread,
      z: a.z + (rand() - 0.5) * spread
    };
  }

  function pickTarget(f) {
    if (mode === 'dawn' && f.porter) {
      const tile = Math.floor(rand() * 25);
      const a = stallAnchor(tile);
      return { x: a.x, z: a.z };
    }
    if (mode === 'settlement' && focus && rand() < 0.65) {
      return { x: focus.x + (rand() - 0.5) * 2.4, z: focus.z + (rand() - 0.5) * 2.4 };
    }
    if (mode === 'night') return { x: gatePos.x + (rand() - 0.5) * 3, z: gatePos.z + rand() };
    return randomWaypoint();
  }

  function setDensity(n) {
    targetCount = Math.max(0, Math.min(MAX, Math.round(n)));
  }

  function setMode(m, focusPoint) {
    mode = m;
    focus = focusPoint || null;
    // dawn: the first eight active figures carry crates to the stalls
    let porters = 0;
    for (const f of figures) {
      f.porter = m === 'dawn' && porters < 8;
      if (f.porter) porters += 1;
      f.crate.visible = f.porter;
      f.target = null;
      f.wait = rand() * 1.2;
    }
  }

  function update(dtSec) {
    clock += dtSec;
    // ease the visible population toward the fold-driven target
    if (visibleCount < targetCount && clock % 0.12 < dtSec) visibleCount += 1;
    if (visibleCount > targetCount && clock % 0.2 < dtSec) visibleCount -= 1;

    let shown = 0;
    for (const f of figures) {
      const shouldShow = shown < visibleCount;
      f.g.visible = shouldShow;
      if (!shouldShow) { f.active = false; continue; }
      shown += 1;
      f.active = true;

      if (f.wait > 0) {
        f.wait -= dtSec;
        f.g.position.y = Math.max(0, Math.sin(clock * 2 + f.phase)) * 0.008;
        continue;
      }
      if (!f.target) f.target = pickTarget(f);
      const dx = f.target.x - f.g.position.x;
      const dz = f.target.z - f.g.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.25) {
        f.target = null;
        f.wait = 0.6 + rand() * 2.4;
        if (f.porter) { f.crate.visible = false; f.porter = false; }
        continue;
      }
      const step = Math.min(dist, f.speed * dtSec);
      f.g.position.x += (dx / dist) * step;
      f.g.position.z += (dz / dist) * step;
      f.g.position.y = Math.abs(Math.sin(clock * 7 * f.speed + f.phase)) * 0.02;
      f.g.rotation.y = Math.atan2(dx, dz);
    }
  }

  return { group, setDensity, setMode, update, count: () => visibleCount };
}
