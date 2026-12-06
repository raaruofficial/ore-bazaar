import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createParticles } from './particles.js';
import { createKeepers, liveryFor } from './keepers.js';
import { createCrowd } from './crowd.js';
import { buildStall, setStallDark, setStallGarland, setStallLampIntensity } from './stalls.js';
import { SLOT_TABLE, districtOf } from './layout.js';
import { computePaths } from './paths.js';
import { tex } from './textures.js';
import { PAL } from './palette.js';
import { mulberry32 } from './feed.js';

// The town — ORE BAZAAR v2. A composed market town, not a grid:
// a main street runs from the south gate to a plaza circle; the
// bell tower stands at the circle's heart with its fountain; the
// 25 pitches are DEALT to composed slots by earned placement
// (layout.js) — champions' row at the circle mouth and ring, the
// quiet to the back lanes — with real walking space between
// stalls. Every surface wears a real CC0 texture (textures.js)
// tinted from the one palette; the light is golden-hour first.
//
// Mechanisms are the hardened set (owner 2026-12-05): unified
// pointer gestures (tap = pointer-up, <=10px, <=600ms; pinch is
// the app's, never the browser's), desired-state damped camera
// (overshoot impossible), distance-aware focus bias, drag detaches
// snap, tap-away preserves user zoom, double-tap-empty goes home.

const AZ_BASE = (40 * Math.PI) / 180;
const EL_BASE = (46 * Math.PI) / 180;
const HOME_TARGET = new THREE.Vector3(0, 0.2, 2.6);
const GROUND_Y = 0.04;

const HEAT_STOPS = [
  new THREE.Color(0x2a2018),
  new THREE.Color(0x1e40af),
  new THREE.Color(0x10b981),
  new THREE.Color(0xf59e0b),
  new THREE.Color(0xef4444)
];

// placement: tile -> { x, z, faceRad, slot }
const placement = new Array(25);
function setPlacement(tile, slot) {
  const s = SLOT_TABLE[slot];
  placement[tile] = { x: s.x, z: s.z, faceRad: (s.faceDeg * Math.PI) / 180, slot };
}
for (let t = 0; t < 25; t++) setPlacement(t, t);

function stallAnchor(tile) {
  const p = placement[tile];
  return { x: p.x, z: p.z, face: p.faceRad };
}

function gatePoint(i, n) {
  // The cast waits in town: two files along the main street for
  // the first twenty, then a loose arc across the ring road's
  // south rim — sitters idle in the street and plaza, in plain
  // sight (v3: not going to a stall is a visible state, and a
  // 40-figure cast no longer fits the street alone).
  const file = i % 2;
  const row = Math.floor(i / 2);
  if (row < 10) {
    return {
      x: (file ? 1.55 : -1.55) + ((i * 13) % 3 - 1) * 0.06,
      y: GROUND_Y,
      z: 16.4 - row * 0.82
    };
  }
  const k = i - 20;
  const mid = (Math.max(0, n - 20) - 1) / 2;
  const a = (k - mid) * 0.085;
  return { x: Math.sin(a) * 8.8, y: GROUND_Y, z: Math.cos(a) * 8.8 };
}

const PHASES = {
  dawn:       { sky: 0xe8a58c, hemiSky: 0xffd9b0, hemiGround: 0x6a4a34, hemi: 0.6,  sun: 0xffb37a, sunI: 1.1,  sunPos: [16, 5, 4],    amb: 0.22, lantern: 0.5,  lamp: 0.9 },
  trading:    { sky: 0xa8c8e0, hemiSky: 0xd8ecff, hemiGround: 0x7a6248, hemi: 1.0,  sun: 0xffe2b0, sunI: 1.7,  sunPos: [10, 18, 7],   amb: 0.34, lantern: 0.06, lamp: 0.18 },
  settlement: { sky: 0xf0a868, hemiSky: 0xffd9a0, hemiGround: 0x5a3a24, hemi: 0.78, sun: 0xffb050, sunI: 1.6,  sunPos: [-12, 7, 5],   amb: 0.26, lantern: 0.4,  lamp: 1.0 },
  dusk:       { sky: 0x7a5a7e, hemiSky: 0xe0a888, hemiGround: 0x3a2a20, hemi: 0.52, sun: 0xff8a54, sunI: 0.6,  sunPos: [-14, 3.5, 3], amb: 0.18, lantern: 0.85, lamp: 1.8 },
  night:      { sky: 0x2c3a5e, hemiSky: 0x8aa0c8, hemiGround: 0x1e2438, hemi: 0.38, sun: 0xa8c0e8, sunI: 0.35, sunPos: [-7, 15, -9], amb: 0.14, lantern: 1.0,  lamp: 2.4 }
};

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PHASES.dawn.sky);
  scene.fog = new THREE.FogExp2(PHASES.dawn.sky, 0.0015);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);

  // ---------------- lights ----------------
  const hemi = new THREE.HemisphereLight(0xffd9b0, 0x6a4a34, 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffb37a, 1.1);
  sun.position.set(16, 5, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -26; sun.shadow.camera.right = 26;
  sun.shadow.camera.top = 26; sun.shadow.camera.bottom = -26;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);
  const amb = new THREE.AmbientLight(0xffe0b8, 0.22);
  scene.add(amb);
  const lanternLight = new THREE.PointLight(0xffb45e, 40, 40, 1.6);
  lanternLight.position.set(0, 4.6, 0);
  scene.add(lanternLight);

  const lightNow = {
    sky: new THREE.Color(PHASES.dawn.sky),
    hemiSky: new THREE.Color(PHASES.dawn.hemiSky),
    hemiGround: new THREE.Color(PHASES.dawn.hemiGround),
    hemi: PHASES.dawn.hemi,
    sun: new THREE.Color(PHASES.dawn.sun),
    sunI: PHASES.dawn.sunI,
    sunPos: new THREE.Vector3(...PHASES.dawn.sunPos),
    amb: PHASES.dawn.amb,
    lantern: PHASES.dawn.lantern,
    lamp: PHASES.dawn.lamp
  };
  let lightTarget = PHASES.dawn;
  let phaseName = 'dawn';

  // shared lamp-glass material (lamp posts + street string lights)
  const lampPostMat = new THREE.MeshStandardMaterial({
    map: tex('fabric'), color: 0xffe2a8, emissive: 0xffc36b, emissiveIntensity: 0.5, roughness: 0.5
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x8a6a42, emissive: 0xffca7a, emissiveIntensity: 0.15, roughness: 0.6
  });
  let waterMat = null;

  // ---------------- ground + town dressing ----------------
  {
    const grass = new THREE.Mesh(
      new THREE.CircleGeometry(64, 44),
      new THREE.MeshStandardMaterial({ map: tex('grass', 18, 18), color: 0xbdd29e, roughness: 1 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.05;
    grass.receiveShadow = true;
    scene.add(grass);

    const cobbleMat = new THREE.MeshStandardMaterial({ map: tex('cobble', 4.5, 4.5), color: 0xe6d8b8, roughness: 0.97 });
    const circle = new THREE.Mesh(new THREE.CylinderGeometry(7.0, 7.0, 0.09, 36), cobbleMat);
    circle.position.y = -0.005;
    circle.receiveShadow = true;
    scene.add(circle);
    const ringRoad = new THREE.Mesh(new THREE.RingGeometry(7.0, 10.4, 40),
      new THREE.MeshStandardMaterial({ map: tex('cobble', 6, 6), color: 0xd8c8a6, roughness: 0.97 }));
    ringRoad.rotation.x = -Math.PI / 2;
    ringRoad.position.y = 0.005;
    ringRoad.receiveShadow = true;
    scene.add(ringRoad);
    const street = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.09, 13.5),
      new THREE.MeshStandardMaterial({ map: tex('cobble', 1.6, 4.5), color: 0xe6d8b8, roughness: 0.97 }));
    street.position.set(0, -0.005, 12.6);
    street.receiveShadow = true;
    scene.add(street);

    const dirtMat = new THREE.MeshStandardMaterial({ map: tex('dirt', 6, 2), color: PAL.dirtPath, roughness: 1 });
    const backLane = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.07, 3.8), dirtMat);
    backLane.position.set(0, -0.01, -11.8);
    backLane.receiveShadow = true;
    scene.add(backLane);
    for (const sx of [-12.2, 12.2]) {
      const lane = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.07, 13.5),
        new THREE.MeshStandardMaterial({ map: tex('dirt', 2, 6), color: PAL.dirtPath, roughness: 1 }));
      lane.position.set(sx, -0.01, 0.5);
      lane.receiveShadow = true;
      scene.add(lane);
    }
  }

  // bell tower at the plaza heart + fountain at its base
  const bellPivot = new THREE.Group();
  let bellT = 99;
  {
    const stoneMat = new THREE.MeshStandardMaterial({ map: tex('rock', 2, 2), color: PAL.stone, roughness: 1 });
    const plasterMat = new THREE.MeshStandardMaterial({ map: tex('plaster', 2, 3), color: PAL.cream, roughness: 0.95 });
    // fountain basin
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.5, 0.46, 22, 1, true), stoneMat);
    basin.position.y = 0.23;
    basin.castShadow = true; basin.receiveShadow = true;
    scene.add(basin);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.1, 8, 26), stoneMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.47;
    rim.castShadow = true;
    scene.add(rim);
    waterMat = new THREE.MeshStandardMaterial({
      color: PAL.water, roughness: 0.15, metalness: 0.05,
      emissive: 0xffc36b, emissiveIntensity: 0.05, transparent: true, opacity: 0.94
    });
    const water = new THREE.Mesh(new THREE.CircleGeometry(2.3, 22), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.36;
    scene.add(water);
    // tower: plinth, shaft, belfry, terracotta cap
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, 0.6, 10), stoneMat);
    plinth.position.y = 0.3;
    plinth.castShadow = true;
    scene.add(plinth);
    const shaft = new THREE.Mesh(new RoundedBoxGeometry(1.55, 4.1, 1.55, 2, 0.05), plasterMat);
    shaft.position.y = 2.55;
    shaft.castShadow = true; shaft.receiveShadow = true;
    scene.add(shaft);
    const belfry = new THREE.Mesh(new RoundedBoxGeometry(1.8, 0.95, 1.8, 2, 0.04),
      new THREE.MeshStandardMaterial({ map: tex('wood', 2, 1), color: PAL.honeyDark, roughness: 0.95 }));
    belfry.position.y = 5.05;
    belfry.castShadow = true;
    scene.add(belfry);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.65, 1.25, 4),
      new THREE.MeshStandardMaterial({ map: tex('roof', 2, 1), color: 0xffffff, roughness: 0.95 }));
    cap.position.y = 6.1;
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    scene.add(cap);
    bellPivot.position.set(0, 5.3, 0);
    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshStandardMaterial({ map: tex('metal'), color: 0xd8a83c, emissive: 0x6a4a08, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.55, side: THREE.DoubleSide })
    );
    bell.position.y = -0.3;
    bellPivot.add(bell);
    scene.add(bellPivot);
  }

  // lamp posts: four around the circle, two flanking the street,
  // and a sagging string of lights across the street between them
  {
    const postMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: PAL.honeyDark, roughness: 0.95 });
    const postGeo = new THREE.CylinderGeometry(0.045, 0.065, 2.3, 7);
    const lampGeo = new THREE.SphereGeometry(0.11, 9, 7);
    function lampPost(x, z) {
      const p = new THREE.Mesh(postGeo, postMat);
      p.position.set(x, 1.15, z);
      p.castShadow = true;
      scene.add(p);
      const l = new THREE.Mesh(lampGeo, lampPostMat);
      l.position.set(x, 2.36, z);
      scene.add(l);
    }
    for (const aDeg of [30, 150, 210, 330]) {
      const a = (aDeg * Math.PI) / 180;
      lampPost(Math.sin(a) * 6.3, Math.cos(a) * 6.3);
    }
    lampPost(-2.7, 12.2);
    lampPost(2.7, 12.2);
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), lampPostMat);
      l.position.set(-2.7 + t * 5.4, 2.28 - Math.sin(t * Math.PI) * 0.34, 12.2);
      scene.add(l);
    }
  }

  // trees: round blob canopies on tapered trunks around the edges
  {
    const rand = mulberry32(4242);
    const trunkMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: PAL.honeyDark, roughness: 1 });
    const leafMats = [PAL.sage, PAL.moss, 0x7fa05e].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('leaves'), color: c, roughness: 1 }));
    const trunkGeo = new THREE.CylinderGeometry(0.09, 0.16, 1.3, 7);
    const blobGeo = new THREE.IcosahedronGeometry(0.85, 1);
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + rand() * 0.3;
      // keep the south gate sector clear (the street walks out there)
      const toSouth = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      if (Math.cos(a) > 0.86) continue;
      const r = 16.5 + rand() * 3.5;
      const x = Math.sin(a) * r, z = Math.cos(a) * r * 1.08;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.set(x, 0.6, z);
      trunk.castShadow = true;
      scene.add(trunk);
      const n = 2 + Math.floor(rand() * 2);
      for (let b = 0; b < n; b++) {
        const blob = new THREE.Mesh(blobGeo, leafMats[Math.floor(rand() * 3)]);
        const s = 0.8 + rand() * 0.7;
        blob.scale.set(s, s * 0.85, s);
        blob.position.set(x + (rand() - 0.5) * 0.9, 1.55 + rand() * 0.55, z + (rand() - 0.5) * 0.9);
        blob.castShadow = true;
        scene.add(blob);
      }
      void toSouth;
    }
  }

  // houses: the town's own rooftops — taller to the north (the
  // skyline rises behind the market), the gate left open south
  {
    const rand = mulberry32(777);
    const wallMats = [PAL.cream, PAL.creamDark, 0xeccfb2].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('plaster', 2, 2), color: c, roughness: 0.97 }));
    const roofMats = [0xffffff, 0xf3e2d2, 0xffe9d6].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('roof', 2, 1), color: c, roughness: 0.97 }));
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rand() * 0.16;
      if (Math.cos(a) > 0.88) continue; // south gate gap
      const rx = 20.5 + rand() * 2.0, rz = 22 + rand() * 2.0;
      const x = Math.sin(a) * rx, z = Math.cos(a) * rz;
      const northness = THREE.MathUtils.clamp(-Math.cos(a), 0, 1);
      const w = 2.2 + rand() * 1.3;
      const h = 1.7 + northness * 1.7 + rand() * 0.7;
      const house = new THREE.Mesh(new RoundedBoxGeometry(w, h, w * 0.85, 2, 0.05), wallMats[i % 3]);
      house.position.set(x, h / 2 - 0.04, z);
      house.rotation.y = -a;
      house.castShadow = true;
      scene.add(house);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 1.0 + rand() * 0.5, 4), roofMats[i % 3]);
      roof.position.set(x, h + 0.45, z);
      roof.rotation.y = -a + Math.PI / 4;
      roof.castShadow = true;
      scene.add(roof);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.42), windowMat);
      const inward = Math.atan2(-x, -z);
      win.position.set(x + Math.sin(inward) * (w * 0.44), h * 0.55, z + Math.cos(inward) * (w * 0.44));
      win.rotation.y = inward;
      scene.add(win);
    }
  }

  // gate arch at the street's south end
  {
    const postMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: PAL.honeyDark, roughness: 0.95 });
    for (const sx of [-2.9, 2.9]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 3.1, 8), postMat);
      p.position.set(sx, 1.55, 18.6);
      p.castShadow = true;
      scene.add(p);
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), lampPostMat);
      l.position.set(sx, 3.0, 18.6);
      scene.add(l);
    }
    const beam = new THREE.Mesh(new RoundedBoxGeometry(6.4, 0.28, 0.24, 2, 0.05), postMat);
    beam.position.set(0, 3.15, 18.6);
    beam.castShadow = true;
    scene.add(beam);
  }

  // grass tufts + flower patches in the negative space (instanced)
  {
    const rand = mulberry32(99173);
    const tuftGeo = new THREE.ConeGeometry(0.07, 0.26, 5);
    const tuftMat = new THREE.MeshStandardMaterial({ map: tex('leaves'), color: PAL.moss, roughness: 1 });
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, 170);
    const flowerGeo = new THREE.SphereGeometry(0.055, 6, 5);
    const flowerMat = new THREE.MeshStandardMaterial({ map: tex('leaves'), color: 0xffffff, roughness: 0.9 });
    const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, 70);
    const flowerCols = [new THREE.Color(PAL.rose), new THREE.Color(PAL.butter), new THREE.Color(0xf3e5c8), new THREE.Color(PAL.terracotta)];
    const dummy = new THREE.Object3D();
    const clear = (x, z) => {
      const r = Math.hypot(x, z);
      if (r < 10.8) return false;                                  // circle + ring road
      if (Math.abs(x) < 3.6 && z > 4) return false;                // street
      if (Math.abs(Math.abs(x) - 12.2) < 1.9 && z > -7 && z < 8) return false; // side lanes
      if (Math.abs(z + 11.8) < 2.2 && Math.abs(x) < 9.5) return false;         // back lane
      return true;
    };
    let ti = 0, fi = 0, guard = 0;
    while ((ti < 170 || fi < 70) && guard++ < 3000) {
      const a = rand() * Math.PI * 2;
      const r = 11 + rand() * 8.5;
      const x = Math.sin(a) * r, z = Math.cos(a) * r * 1.1;
      if (!clear(x, z)) continue;
      if (ti < 170) {
        dummy.position.set(x, 0.1, z);
        dummy.scale.setScalar(0.7 + rand() * 0.9);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.updateMatrix();
        tufts.setMatrixAt(ti++, dummy.matrix);
      }
      if (fi < 70 && rand() < 0.45) {
        dummy.position.set(x + 0.3, 0.09, z + 0.2);
        dummy.scale.setScalar(0.8 + rand() * 0.6);
        dummy.updateMatrix();
        flowers.setMatrixAt(fi, dummy.matrix);
        flowers.setColorAt(fi, flowerCols[Math.floor(rand() * 4)]);
        fi++;
      }
    }
    tufts.count = ti;
    flowers.count = fi;
    scene.add(tufts, flowers);
  }

  // settlement pulse ring
  const pulse = new THREE.Mesh(
    new THREE.RingGeometry(0.4, 0.55, 48),
    new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, side: THREE.DoubleSide, opacity: 0, depthWrite: false })
  );
  pulse.rotation.x = -Math.PI / 2;
  pulse.visible = false;
  scene.add(pulse);
  let pulseT = 99;

  // ---------------- pitch pads (heat) ----------------
  const pads = [];
  for (let tile = 0; tile < 25; tile++) {
    const material = new THREE.MeshStandardMaterial({
      map: tex('dirt', 1, 1), color: 0xb59a72, roughness: 0.95,
      emissive: HEAT_STOPS[0].clone(), emissiveIntensity: 1
    });
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(2.6, 0.07, 2.6, 2, 0.03), material);
    mesh.receiveShadow = true;
    scene.add(mesh);
    pads.push({ mesh, material, heat: 0, target: 0 });
  }
  function placePad(tile) {
    const p = placement[tile];
    const pad = pads[tile];
    pad.mesh.position.set(p.x, GROUND_Y - 0.005, p.z);
    pad.mesh.rotation.y = p.faceRad;
  }
  for (let t = 0; t < 25; t++) placePad(t);

  // ---------------- connected ground (v3) ----------------
  // Every stall's front joins the town's circulation by a dirt
  // apron DERIVED from its slot (paths.js — one layout source:
  // the same placement table that positions the stall positions
  // its path). No stall stands on bare grass; no pad floats.
  const pathGroup = new THREE.Group();
  scene.add(pathGroup);
  const pathMeshes = new Array(25).fill(null);
  const pathMat = new THREE.MeshStandardMaterial({
    map: tex('dirt', 1, 2), color: PAL.dirtPath, roughness: 1,
    polygonOffset: true, polygonOffsetFactor: -1
  });
  function layoutEntry(tile) {
    const p = placement[tile];
    return { tile, slot: p.slot, x: p.x, z: p.z, faceDeg: (p.faceRad * 180) / Math.PI };
  }
  function placePathStrip(tile) {
    const [info] = computePaths([layoutEntry(tile)]);
    const old = pathMeshes[tile];
    if (old) { pathGroup.remove(old); old.geometry.dispose(); }
    const geo = new THREE.PlaneGeometry(1.6, info.len);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, pathMat);
    mesh.position.set(info.cx, 0.03, info.cz);
    mesh.rotation.y = info.rotY;
    mesh.receiveShadow = true;
    pathGroup.add(mesh);
    pathMeshes[tile] = mesh;
    return info;
  }
  for (let t = 0; t < 25; t++) placePathStrip(t);

  // ---------------- stalls ----------------
  const stallGroups = new Array(25).fill(null);
  const stallState = new Array(25).fill(null).map(() => ({
    holder: undefined, tier: -1, golden: false, dark: false, garland: false, slot: -1
  }));
  let recordsById = new Map();

  function disposeStall(g) {
    // Kit geometry and textured materials are CACHED and shared
    // across stalls (stalls.js) — disposing them would break every
    // other stall. Only the per-stall canvas work (awning stripes,
    // painted signs, medallions) is truly owned by one stall.
    g.traverse((o) => {
      if (o.isMesh || o.isSprite) {
        const m = o.material;
        if (m && m.map && m.map.isCanvasTexture) { m.map.dispose(); m.dispose(); }
      }
    });
  }

  // ---------------- gold stacks (SOL on the pitch this round) ----
  const stacks = [];
  {
    const blockGeo = new RoundedBoxGeometry(0.3, 0.16, 0.3, 2, 0.03);
    for (let tile = 0; tile < 25; tile++) {
      const material = new THREE.MeshStandardMaterial({
        map: tex('metal'), color: 0xd88f18, emissive: 0xffb020, emissiveIntensity: 1.0, roughness: 0.4, metalness: 0.4
      });
      const group = new THREE.Group();
      const blocks = [];
      for (let k = 0; k < 20; k++) {
        const b = new THREE.Mesh(blockGeo, material);
        b.position.set((k % 2) * 0.32 - 0.16, Math.floor(k / 2) * 0.17 + 0.08, 0);
        b.visible = false;
        group.add(b);
        blocks.push(b);
      }
      scene.add(group);
      stacks.push({ group, blocks, lamports: 0, displayed: 0 });
    }
  }
  function placeStack(tile) {
    const a = stallAnchor(tile);
    const sin = Math.sin(a.face), cos = Math.cos(a.face);
    stacks[tile].group.position.set(
      a.x + (-0.85) * cos + 0.6 * sin, 0.07,
      a.z - (-0.85) * sin + 0.6 * cos
    );
  }
  for (let t = 0; t < 25; t++) placeStack(t);

  function refreshStalls(list) {
    for (const s of list || []) {
      const st = stallState[s.tile];
      const slotChanged = typeof s.slot === 'number' && s.slot !== st.slot;
      if (slotChanged) {
        st.slot = s.slot;
        setPlacement(s.tile, s.slot);
        placePad(s.tile);
        placeStack(s.tile);
        placePathStrip(s.tile);
        if (stallGroups[s.tile]) {
          const a = stallAnchor(s.tile);
          stallGroups[s.tile].position.set(a.x, 0.07, a.z);
          stallGroups[s.tile].rotation.y = a.face;
        }
      }
      const mustRebuild = st.holder !== s.holder || st.tier !== s.tier || st.golden !== s.golden;
      st.holder = s.holder; st.tier = s.tier; st.golden = s.golden;
      if (mustRebuild) {
        if (stallGroups[s.tile]) {
          scene.remove(stallGroups[s.tile]);
          disposeStall(stallGroups[s.tile]);
        }
        const rec = s.holder ? recordsById.get(s.holder) : null;
        const liv = rec ? liveryFor(rec) : { torso: 0x9a7a56, helmet: 0x77603c };
        const g = buildStall({
          tier: s.tier || 0,
          livery: liv,
          handle: rec ? rec.handle : null,
          skr: rec ? !!rec.skr : false,
          tile: s.tile,
          golden: !!s.golden,
          dark: !!s.dark,
          district: districtOf(SLOT_TABLE[st.slot >= 0 ? st.slot : s.tile])
        });
        const a = stallAnchor(s.tile);
        g.position.set(a.x, 0.07, a.z);
        g.rotation.y = a.face;
        if ((s.tier || 0) >= 3) g.scale.set(1.1, 1.04, 1.1); // shopfronts take the wider plots
        scene.add(g);
        stallGroups[s.tile] = g;
        setStallDark(g, st.dark);
        setStallGarland(g, st.garland);
      }
      if (st.dark !== s.dark) { st.dark = s.dark; if (stallGroups[s.tile]) setStallDark(stallGroups[s.tile], s.dark); }
      if (st.garland !== s.garland) { st.garland = s.garland; if (stallGroups[s.tile]) setStallGarland(stallGroups[s.tile], s.garland); }
    }
  }

  // ---------------- the Golden Caravan ----------------
  // Down the main street from the gate, once around the fountain,
  // and back out — the road finally means something.
  const caravan = new THREE.Group();
  let caravanT = -1;
  const caravanCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 19.8),
    new THREE.Vector3(0, 0, 13),
    new THREE.Vector3(0.6, 0, 8.6),
    new THREE.Vector3(3.2, 0, 4.7),
    new THREE.Vector3(4.5, 0, 0.6),
    new THREE.Vector3(3.4, 0, -3.2),
    new THREE.Vector3(0.6, 0, -4.6),
    new THREE.Vector3(-3.0, 0, -3.4),
    new THREE.Vector3(-4.5, 0, 0.4),
    new THREE.Vector3(-3.2, 0, 4.5),
    new THREE.Vector3(-0.6, 0, 8.6),
    new THREE.Vector3(0, 0, 13),
    new THREE.Vector3(0, 0, 19.8)
  ]);
  {
    const wood = new THREE.MeshStandardMaterial({ map: tex('wood'), color: PAL.honey, roughness: 0.9 });
    const goldCanvas = new THREE.MeshStandardMaterial({ map: tex('fabric'), color: 0xe3ac3c, roughness: 0.85 });
    const base = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.4, 2.3, 2, 0.06), wood);
    base.position.y = 0.62;
    base.castShadow = true;
    caravan.add(base);
    const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.09, 12);
    for (const [wx, wz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) {
      const w = new THREE.Mesh(wheelGeo, wood);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.3, wz);
      caravan.add(w);
    }
    const canopy = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 2.0, 10, 1, false, 0, Math.PI),
      goldCanvas
    );
    canopy.rotation.z = Math.PI / 2;
    canopy.rotation.y = Math.PI / 2;
    canopy.position.y = 0.85;
    canopy.castShadow = true;
    caravan.add(canopy);
    for (const pz of [-1.05, 1.05]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.5, 0.05), wood);
      pole.position.set(0.6, 1.4, pz);
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.4, 0.55),
        new THREE.MeshStandardMaterial({ map: tex('fabric'), color: PAL.gold, emissive: 0x8a5f10, emissiveIntensity: 0.7 })
      );
      cloth.position.set(0.6, 1.95, pz + 0.26);
      caravan.add(pole, cloth);
    }
    const crate = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.5, 0.6, 2, 0.05), wood);
    crate.position.set(-0.3, 1.05, 0.2);
    caravan.add(crate);
    caravan.visible = false;
    scene.add(caravan);
  }

  // ---------------- particles, keepers, crowd ----------------
  const fx = createParticles(scene);
  const keepers = createKeepers({ stallAnchor, gatePoint });
  scene.add(keepers.group);
  const crowd = createCrowd({ stallAnchor, gatePos: { x: 0, z: 17.4 }, plazaHalf: 13 });
  crowd.group.position.y = GROUND_Y;
  scene.add(crowd.group);

  // ---------------- fold-driven visuals ----------------
  const tileLamports = new Array(25).fill(0);
  let totalLamports = 0;

  function applyEvent(ev) {
    if (!ev) return;
    switch (ev.kind) {
      case 'round_open': {
        keepers.onRoundReset();
        clearStallWin();
        tileLamports.fill(0);
        totalLamports = 0;
        for (const s of stacks) { s.lamports = 0; }
        for (const p of pads) p.target = 0;
        break;
      }
      case 'deploy': {
        keepers.onDeploy(ev.miner, ev.tile);
        tileLamports[ev.tile] += ev.amount_lamports;
        totalLamports += ev.amount_lamports;
        stacks[ev.tile].lamports = tileLamports[ev.tile];
        for (let t = 0; t < 25; t++) {
          pads[t].target = totalLamports > 0 ? tileLamports[t] / totalLamports : 0;
        }
        break;
      }
      case 'round_close': {
        bellT = 0;
        pulseT = 0;
        const a = stallAnchor(ev.winning_tile);
        pulse.position.set(a.x, 0.12, a.z);
        fx.spawnBurst({
          x: a.x, y: 1.3, z: a.z,
          count: Math.min(320, 90 + Math.floor(ev.winning_tile_lamports / 400000)),
          color: new THREE.Color(0xffc63f),
          speed: 3.0, up: 6.0, spread: 2.2, life: 1.3, size: 0.3, gravity: 6
        });
        // the crowd gathers at the circle, spilling toward the winner
        crowd.setMode('settlement', { x: a.x * 0.42, z: a.z * 0.42 });
        break;
      }
      case 'motherlode': {
        caravanT = 0;
        caravan.visible = true;
        const a = stallAnchor(ev.tile);
        fx.spawnBurst({
          x: a.x, y: 1.6, z: a.z,
          count: 420, color: new THREE.Color(0xffd76a),
          speed: 3.6, up: 8.0, spread: 2.6, life: 1.7, size: 0.36, gravity: 5.5
        });
        break;
      }
      default:
        break;
    }
  }

  // ---------------- win glow (v3) ----------------
  // At settlement the winning stall's MARKING lights up — sign
  // emissive + medallion swell — in step with the payout popups,
  // so the eye lands on the right stall before the chips rise.
  let winGlow = null; // { tile, t }
  function setStallWin(tile) {
    clearStallWin();
    winGlow = { tile, t: 0 };
  }
  function clearStallWin() {
    if (!winGlow) return;
    const g = stallGroups[winGlow.tile];
    const mk = g && g.userData ? g.userData.marking : null;
    if (mk) {
      mk.signMat.emissiveIntensity = 0;
      mk.medallion.scale.set(mk.baseMedallionScale, mk.baseMedallionScale, 1);
      mk.medallionMat.color.setRGB(1, 1, 1);
    }
    winGlow = null;
  }
  function updateWinGlow(dt) {
    if (!winGlow) return;
    winGlow.t += dt;
    const DUR = 3.4;
    const f = winGlow.t / DUR;
    if (f >= 1) { clearStallWin(); return; }
    const g = stallGroups[winGlow.tile];
    const mk = g && g.userData ? g.userData.marking : null;
    if (!mk) return;
    const env = Math.pow(1 - f, 1.4);
    const pulse = 0.78 + 0.22 * Math.sin(winGlow.t * 14);
    mk.signMat.emissiveIntensity = 1.6 * env * pulse;
    const s = mk.baseMedallionScale * (1 + 0.38 * env * pulse);
    mk.medallion.scale.set(s, s, 1);
    const bright = 1 + 0.7 * env;
    mk.medallionMat.color.setRGB(bright, bright, bright);
  }

  function resetEffects() {
    caravanT = -1;
    caravan.visible = false;
    pulseT = 99;
    pulse.visible = false;
    bellT = 99;
    bellPivot.rotation.x = 0;
    clearStallWin();
    fx.clear();
  }

  // ---------------- phases ----------------
  function setPhase(name) {
    if (!PHASES[name]) return;
    phaseName = name;
    lightTarget = PHASES[name];
    crowd.setMode(name === 'dawn' ? 'queue' : name, null);
  }

  // ---------------- camera (desired-state discipline) -------------
  const fitCorners = [];
  for (const sx of [-14.5, 14.5]) {
    for (const y of [0, 5]) {
      for (const sz of [-14, 19.5]) {
        fitCorners.push(new THREE.Vector3(sx, y, sz));
      }
    }
  }
  const projected = new THREE.Vector3();
  let fitDistance = 30;

  function direction(az, el) {
    const ce = Math.cos(el);
    return { x: Math.sin(az) * ce, y: Math.sin(el), z: Math.cos(az) * ce };
  }

  // The Quarry's fit method: stand the real camera at a trial
  // distance, project the fit box's corners, scale so the town
  // fills the portrait frame.
  function computeFit() {
    const TRIAL = 30;
    const dir = direction(AZ_BASE, EL_BASE);
    camera.position.set(
      HOME_TARGET.x + dir.x * TRIAL,
      HOME_TARGET.y + dir.y * TRIAL,
      HOME_TARGET.z + dir.z * TRIAL
    );
    camera.lookAt(HOME_TARGET);
    camera.updateMatrixWorld(true);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of fitCorners) {
      projected.copy(c).project(camera);
      if (projected.x < minX) minX = projected.x;
      if (projected.x > maxX) maxX = projected.x;
      if (projected.y < minY) minY = projected.y;
      if (projected.y > maxY) maxY = projected.y;
    }
    const ndcW = maxX - minX;
    const ndcH = maxY - minY;
    fitDistance = camera.aspect < 1
      ? TRIAL * (ndcW / 1.92)
      : TRIAL * (ndcH / 1.8);
  }

  const cam = {
    az: AZ_BASE, el: EL_BASE, dist: 30, target: HOME_TARGET.clone(),
    dAz: AZ_BASE, dEl: EL_BASE, dDist: 30, dTarget: HOME_TARGET.clone()
  };
  let userDist = null;
  let focusId = null;

  // distance-aware focus bias: aim a touch SHORT of the keeper
  // (toward the camera) by a distance-scaled bias, so the keeper
  // rides high in the frame, clear of the merchant card — the
  // Quarry's lesson, where a fixed bias failed at zoom extremes.
  function focusTargetFor(pos) {
    const bias = THREE.MathUtils.clamp(cam.dDist * 0.09, 0.15, 0.85);
    return new THREE.Vector3(
      pos.x - Math.sin(cam.az) * bias,
      0.45,
      pos.z - Math.cos(cam.az) * bias
    );
  }

  function focusKeeper(id) {
    focusId = id;
    const pos = keepers.figurePosition(id);
    if (pos) cam.dTarget.copy(focusTargetFor(pos));
    const want = Math.min(userDist || fitDistance, fitDistance * 0.52);
    cam.dDist = Math.max(fitDistance * 0.4, want);
  }

  function clearFocus() {
    focusId = null;
    cam.dTarget.copy(HOME_TARGET);
    if (userDist) cam.dDist = userDist;
  }

  function resetView() {
    focusId = null;
    userDist = null;
    cam.dAz = AZ_BASE; cam.dEl = EL_BASE;
    cam.dDist = fitDistance;
    cam.dTarget.copy(HOME_TARGET);
  }

  // ---- gestures: ONE unified pointer system ---------------------
  // The app owns every gesture end to end: the page cannot zoom
  // (viewport lock + touch-action:none), pinch is measured from
  // live pointer pairs, a tap is a pointer-up that stayed within
  // 10px and 600ms and never shared the surface — drags and
  // pinches can never misfire a selection.
  let tapHandler = null;
  function setMinerTapHandler(fn) { tapHandler = fn; }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function pickAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    const tagId = keepers.pickTag({ x: ndc.x, y: ndc.y }, camera);
    if (tagId) return tagId;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(keepers.group.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o) {
        if (o.userData && o.userData.minerId) return o.userData.minerId;
        o = o.parent;
      }
    }
    return null;
  }

  const pointers = new Map(); // pointerId -> {x, y}
  let gesture = null;         // { mode:'maybe'|'drag'|'pinch', x0,y0,t0, maxDisp, lastX,lastY, pinchD }

  function applyZoom(f) {
    userDist = THREE.MathUtils.clamp((userDist || cam.dDist) * f, fitDistance * 0.4, fitDistance * 1.75);
    if (!focusId) cam.dDist = userDist;
  }

  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* shell quirks */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      gesture = {
        mode: 'maybe', x0: e.clientX, y0: e.clientY, t0: performance.now(),
        maxDisp: 0, lastX: e.clientX, lastY: e.clientY, pinchD: 0
      };
    } else if (pointers.size === 2) {
      // second finger down: the tap/drag is dead — this is a pinch
      const [p1, p2] = [...pointers.values()];
      gesture.mode = 'pinch';
      gesture.pinchD = Math.hypot(p1.x - p2.x, p1.y - p2.y);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !gesture) return;
    p.x = e.clientX; p.y = e.clientY;
    if (gesture.mode === 'pinch' && pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (gesture.pinchD > 0 && d > 0) applyZoom(gesture.pinchD / d);
      gesture.pinchD = d;
      return;
    }
    if (gesture.mode === 'maybe' || gesture.mode === 'drag') {
      const disp = Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0);
      gesture.maxDisp = Math.max(gesture.maxDisp, disp);
      if (gesture.mode === 'maybe' && disp > 10) {
        gesture.mode = 'drag';
        if (focusId) { focusId = null; cam.dTarget.copy(HOME_TARGET); } // drag-pan detaches snap
      }
      if (gesture.mode === 'drag') {
        const dx = e.clientX - gesture.lastX;
        const dy = e.clientY - gesture.lastY;
        cam.dAz -= dx * 0.005;
        cam.dEl = THREE.MathUtils.clamp(cam.dEl + dy * 0.004, 0.28, 1.35);
      }
      gesture.lastX = e.clientX;
      gesture.lastY = e.clientY;
    }
  });
  function endPointer(e, cancelled) {
    const wasGesture = gesture;
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      gesture = null;
      if (!cancelled && wasGesture && wasGesture.mode === 'maybe') {
        const dt = performance.now() - wasGesture.t0;
        if (dt <= 600 && wasGesture.maxDisp <= 10) {
          const id = pickAt(e.clientX, e.clientY);
          if (tapHandler) tapHandler(id);
        }
      }
    } else if (pointers.size === 1 && gesture) {
      // pinch released to one finger: re-arm as a fresh maybe —
      // the remaining finger can still drag, never retro-tap
      const [p] = [...pointers.values()];
      gesture = { mode: 'drag', x0: p.x, y0: p.y, t0: performance.now(), maxDisp: 99, lastX: p.x, lastY: p.y, pinchD: 0 };
    }
  }
  canvas.addEventListener('pointerup', (e) => endPointer(e, false));
  canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    applyZoom(Math.exp(e.deltaY * 0.0012));
  }, { passive: false });
  canvas.addEventListener('dblclick', (e) => {
    // double-tap on EMPTY ground goes home; on a keeper it is just
    // two selections (the card is the keeper's, not a reset)
    if (!pickAt(e.clientX, e.clientY)) resetView();
  });

  // ---------------- governor ----------------
  let fpsEstimate = 60;
  let govStage = 0;
  let govTimer = 0;
  let crowdScale = 1;
  let govForced = null;

  function applyGovernorStage() {
    crowdScale = govStage === 0 ? 1 : govStage === 1 ? 0.55 : 0.3;
    fx.setCountScale(crowdScale);
    const wantShadow = govStage < 2;
    if (sun.castShadow !== wantShadow) {
      sun.castShadow = wantShadow;
      scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    }
  }

  function updateGovernor(dt) {
    if (dt > 0) {
      const instant = 1 / dt;
      fpsEstimate = fpsEstimate * 0.92 + instant * 0.08;
    }
    govTimer += dt;
    if (govTimer < 1.2) return;
    govTimer = 0;
    if (govForced !== null) return;
    if (fpsEstimate < 26 && govStage < 2) govStage += 1;
    else if (fpsEstimate < 42 && govStage < 1) govStage = 1;
    else if (fpsEstimate > 56 && govStage > 0) govStage -= 1;
    else return;
    applyGovernorStage();
  }

  function setGovernorStage(n) {
    govForced = (n === null || n === undefined) ? null : THREE.MathUtils.clamp(Math.round(n), 0, 2);
    if (govForced !== null) { govStage = govForced; applyGovernorStage(); }
  }

  // ---------------- main loop ----------------
  let running = false;
  let lastNow = null;

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (lastNow === null) lastNow = now;
    let dt = (now - lastNow) / 1000;
    lastNow = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0) return;

    updateGovernor(dt);

    const k = 1 - Math.exp(-dt * 1.8);
    lightNow.sky.lerp(new THREE.Color(lightTarget.sky), k);
    lightNow.hemiSky.lerp(new THREE.Color(lightTarget.hemiSky), k);
    lightNow.hemiGround.lerp(new THREE.Color(lightTarget.hemiGround), k);
    lightNow.hemi += (lightTarget.hemi - lightNow.hemi) * k;
    lightNow.sun.lerp(new THREE.Color(lightTarget.sun), k);
    lightNow.sunI += (lightTarget.sunI - lightNow.sunI) * k;
    lightNow.sunPos.lerp(new THREE.Vector3(...lightTarget.sunPos), k);
    lightNow.amb += (lightTarget.amb - lightNow.amb) * k;
    lightNow.lantern += (lightTarget.lantern - lightNow.lantern) * k;
    lightNow.lamp += (lightTarget.lamp - lightNow.lamp) * k;

    scene.background.copy(lightNow.sky);
    scene.fog.color.copy(lightNow.sky);
    hemi.color.copy(lightNow.hemiSky);
    hemi.groundColor.copy(lightNow.hemiGround);
    hemi.intensity = lightNow.hemi;
    sun.color.copy(lightNow.sun);
    sun.intensity = lightNow.sunI;
    sun.position.copy(lightNow.sunPos);
    sun.target.position.set(0, 0, 2);
    amb.intensity = lightNow.amb;
    lanternLight.intensity = lightNow.lantern * 90;
    lampPostMat.emissiveIntensity = lightNow.lamp * 0.85;
    windowMat.emissiveIntensity = 0.12 + lightNow.lamp * 0.5;
    if (waterMat) waterMat.emissiveIntensity = 0.04 + lightNow.lamp * 0.1;

    for (let t = 0; t < 25; t++) {
      const g = stallGroups[t];
      if (g) setStallLampIntensity(g, stallState[t].dark ? 0.04 : lightNow.lamp * 0.55);
      const p = pads[t];
      p.heat += (p.target - p.heat) * (1 - Math.exp(-dt * 3));
      const h = Math.min(1, p.heat * 3.2);
      const seg = h * (HEAT_STOPS.length - 1);
      const i0 = Math.floor(seg);
      const i1 = Math.min(HEAT_STOPS.length - 1, i0 + 1);
      p.material.emissive.copy(HEAT_STOPS[i0]).lerp(HEAT_STOPS[i1], seg - i0);
      p.material.emissiveIntensity = 0.25 + h * 1.1;
      const s = stacks[t];
      const target = Math.min(20, Math.floor(s.lamports / 7500000));
      s.displayed += THREE.MathUtils.clamp(target - s.displayed, -dt * 14, dt * 14);
      const n = Math.floor(s.displayed);
      for (let b = 0; b < s.blocks.length; b++) s.blocks[b].visible = b < n;
    }

    if (bellT < 5) {
      bellT += dt;
      bellPivot.rotation.x = Math.sin(bellT * 9) * 0.45 * Math.exp(-bellT * 1.1);
    }
    if (pulseT < 1.6) {
      pulseT += dt;
      const f = pulseT / 1.6;
      pulse.visible = f < 1;
      pulse.scale.setScalar(1 + f * 9);
      pulse.material.opacity = 0.75 * (1 - f);
    } else pulse.visible = false;

    if (caravanT >= 0) {
      caravanT += dt;
      const DUR = 13;
      const f = caravanT / DUR;
      if (f >= 1) { caravanT = -1; caravan.visible = false; }
      else {
        const pos = caravanCurve.getPoint(f);
        const tan = caravanCurve.getTangent(f);
        caravan.position.copy(pos);
        caravan.rotation.y = Math.atan2(tan.x, tan.z);
        if (Math.floor(caravanT * 1.4) !== Math.floor((caravanT - dt) * 1.4)) {
          fx.spawnBurst({
            x: pos.x, y: 1.8, z: pos.z, count: 26,
            color: new THREE.Color(0xffd76a), speed: 1.2, up: 2.2, spread: 1, life: 0.9, size: 0.26, gravity: 3
          });
        }
      }
    }

    keepers.update(dt);
    crowd.update(dt);
    fx.update(dt);
    updateWinGlow(dt);

    // camera ease (exponential damping — overshoot impossible)
    const ck = 1 - Math.exp(-dt * 5.5);
    if (focusId) {
      const pos = keepers.figurePosition(focusId);
      if (pos) cam.dTarget.copy(focusTargetFor(pos));
    }
    cam.az += (cam.dAz - cam.az) * ck;
    cam.el += (cam.dEl - cam.el) * ck;
    cam.dist += (cam.dDist - cam.dist) * ck;
    cam.target.lerp(cam.dTarget, ck);
    const dir = direction(cam.az, cam.el);
    camera.position.set(
      cam.target.x + dir.x * cam.dist,
      cam.target.y + dir.y * cam.dist,
      cam.target.z + dir.z * cam.dist
    );
    camera.lookAt(cam.target);

    const scaleF = THREE.MathUtils.clamp(cam.dist / fitDistance, 0.75, 1.7);
    keepers.setTagStyle({
      scaleF,
      opacity: govStage === 1 ? 0.55 : 0.92,
      visible: govStage < 2
    });

    renderer.render(scene, camera);
  }

  function start() {
    if (running) return;
    running = true;
    lastNow = null;
    requestAnimationFrame(frame);
  }

  function stop() { running = false; }

  function resize() {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    computeFit();
    if (userDist) {
      userDist = THREE.MathUtils.clamp(userDist, fitDistance * 0.4, fitDistance * 1.75);
      if (!focusId) cam.dDist = userDist;
    } else if (!focusId) {
      cam.dDist = fitDistance; cam.dist = fitDistance;
    }
  }

  function setMiners(records) {
    recordsById = new Map((records || []).map((r) => [r.id, r]));
    keepers.setKeepers(records || []);
  }

  // Screen position of an arbitrary world point (viewport px) —
  // the popup layer's projector.
  function worldScreenPos(v) {
    if (!v) return null;
    projectedV.copy(v).project(camera);
    if (projectedV.z > 1) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (projectedV.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-projectedV.y * 0.5 + 0.5) * rect.height
    };
  }

  // World position above a stall's medallion (the stall chip's
  // anchor): the medallion's own world position, lifted a touch.
  function stallChipPos(tile) {
    const g = stallGroups[tile];
    const mk = g && g.userData ? g.userData.marking : null;
    if (!mk) return null;
    const v = new THREE.Vector3();
    mk.medallion.getWorldPosition(v);
    v.y += 0.55;
    return v;
  }

  // Connected-ground proof: recompute every stall's apron from
  // the live placement and count the fronts that reach town
  // circulation (paths.js is the one layout source).
  function pathsCheck() {
    const layout = [];
    for (let t = 0; t < 25; t++) layout.push(layoutEntry(t));
    const paths = computePaths(layout);
    return {
      connected: paths.filter((p) => p.connected).length,
      total: paths.length,
      paths: paths.map((p) => ({ tile: p.tile, connected: p.connected, len: Math.round(p.len * 100) / 100 }))
    };
  }

  // Named camera framings for the rig (and any future tour):
  // 'town' = the default framing the owner reads the market in;
  // 'high' = the plan view that proves the ground connects;
  // 'stall' = a close framing on one stall's marking.
  function setCamView(name, tile) {
    focusId = null;
    if (name === 'high') {
      cam.dAz = AZ_BASE; cam.dEl = 1.14; cam.dDist = fitDistance * 1.02;
      cam.dTarget.copy(HOME_TARGET);
    } else if (name === 'stall' && typeof tile === 'number') {
      const a = stallAnchor(tile);
      cam.dAz = a.face;
      cam.dEl = 0.58;
      cam.dDist = Math.max(4.2, fitDistance * 0.16);
      cam.dTarget.set(a.x + Math.sin(a.face) * 0.7, 1.1, a.z + Math.cos(a.face) * 0.7);
    } else {
      resetView();
    }
  }

  function snapshotHomes() { return keepers.snapshot(); }

  function setSelectedMiner(id) { keepers.setSelected(id); }

  const projectedV = new THREE.Vector3();
  function minerScreenPos(id) {
    const pos = keepers.figurePosition(id);
    if (!pos) return null;
    projectedV.copy(pos);
    projectedV.y += 0.45;
    projectedV.project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (projectedV.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-projectedV.y * 0.5 + 0.5) * rect.height
    };
  }

  function tagScreenPos(id) {
    const pos = keepers.tagPosition(id);
    if (!pos) return null;
    projectedV.copy(pos).project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (projectedV.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-projectedV.y * 0.5 + 0.5) * rect.height
    };
  }

  function setCrowdDensity(n) { crowd.setDensity(n * crowdScale); }

  resize();

  return {
    setMiners,
    applyEvent,
    start, stop, resize,
    snapshotHomes,
    setMinerTapHandler,
    setSelectedMiner,
    liveryFor: (rec) => liveryFor(rec),
    minerScreenPos, tagScreenPos,
    focusMiner: focusKeeper,
    clearFocus,
    resetView,
    setPhase,
    phase: () => phaseName,
    setCrowdDensity,
    refreshStalls,
    resetEffects,
    setGovernorStage,
    setStallWin,
    markingState: () => {
      const marked = [];
      for (let t = 0; t < 25; t++) {
        if (stallGroups[t] && stallGroups[t].userData.marking) marked.push(t);
      }
      let glowI = 0;
      if (winGlow) {
        const g = stallGroups[winGlow.tile];
        const mk = g && g.userData ? g.userData.marking : null;
        if (mk) glowI = mk.signMat.emissiveIntensity;
      }
      return { marked, glowTile: winGlow ? winGlow.tile : -1, glowI };
    },
    worldScreenPos,
    stallChipPos,
    pathsCheck,
    setCamView,
    setRegulars: (ids) => keepers.setRegulars(ids),
    fireBeacon: (id) => keepers.fireBeacon(id),
    camState: () => ({
      az: cam.az, el: cam.el, dist: cam.dist,
      dAz: cam.dAz, dEl: cam.dEl, dDist: cam.dDist,
      target: { x: cam.target.x, y: cam.target.y, z: cam.target.z },
      focusId, userDist, fitDistance
    }),
    interactionState: () => ({
      govStage, govForced, fps: Math.round(fpsEstimate), phase: phaseName,
      caravan: caravanT >= 0, caravanF: caravanT >= 0 ? Math.min(1, caravanT / 13) : -1
    })
  };
}
