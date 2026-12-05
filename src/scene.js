import * as THREE from 'three';
import { createParticles } from './particles.js';
import { createKeepers, liveryFor } from './keepers.js';
import { createCrowd } from './crowd.js';
import { buildStall, setStallDark, setStallGarland, setStallLampIntensity } from './stalls.js';
import { mulberry32 } from './feed.js';

// The plaza — ORE BAZAAR's one screen. A 5x5 market square whose 25
// pitches ARE the round's 25 tiles: stall at each pitch, keeper at
// the stall they're working, crowd density from the fold, and a day
// that turns dawn -> trading -> settlement -> dusk -> night on the
// round flow. Camera, picking, governor and tag discipline are the
// Quarry's proven patterns, re-fitted to a plaza.

const TILE = 2.2;
const GAP = 0.16;
const PITCH = TILE + GAP;
const SPAN = 5 * TILE + 4 * GAP;

const AZ_BASE = (45 * Math.PI) / 180;
const EL_BASE = (41 * Math.PI) / 180;
const HOME_TARGET = new THREE.Vector3(-0.8, 0, -0.8);

const HEAT_STOPS = [
  new THREE.Color(0x14100c),
  new THREE.Color(0x1e40af),
  new THREE.Color(0x10b981),
  new THREE.Color(0xf59e0b),
  new THREE.Color(0xef4444)
];

function tileCenter(tile) {
  const col = tile % 5;
  const row = Math.floor(tile / 5);
  return { x: (col - 2) * PITCH, z: (row - 2) * PITCH };
}

function stallAnchor(tile) {
  const c = tileCenter(tile);
  // stalls face the plaza centre (the centre pitch faces the gate, south)
  const dx = -c.x, dz = -c.z;
  const face = (dx === 0 && dz === 0) ? Math.atan2(0, 1) : Math.atan2(dx, dz);
  return { x: c.x, z: c.z, face };
}

function gatePoint(i, n) {
  const cols = Math.max(6, Math.ceil(Math.sqrt(n) * 1.6));
  const col = i % cols;
  const row = Math.floor(i / cols);
  return {
    x: (col - (cols - 1) / 2) * 0.62,
    y: 0,
    z: SPAN / 2 + 1.15 + row * 0.55
  };
}

const PHASES = {
  dawn:       { sky: 0x6e5570, hemiSky: 0xffd9a0, hemiGround: 0x3a2415, hemi: 0.55, sun: 0xff9a5c, sunI: 0.85, sunPos: [14, 4, 2],   amb: 0.18, lantern: 0.45, lamp: 0.8 },
  trading:    { sky: 0x8fb8cf, hemiSky: 0xbfe3ff, hemiGround: 0x5a4632, hemi: 0.95, sun: 0xffe6b8, sunI: 1.6,  sunPos: [8, 16, 6],   amb: 0.30, lantern: 0.05, lamp: 0.15 },
  settlement: { sky: 0xd9905f, hemiSky: 0xffd9a0, hemiGround: 0x4a2c18, hemi: 0.72, sun: 0xffab4a, sunI: 1.5,  sunPos: [-10, 6, 4],  amb: 0.24, lantern: 0.35, lamp: 0.9 },
  dusk:       { sky: 0x46355e, hemiSky: 0xc9a0c0, hemiGround: 0x2c1c14, hemi: 0.5,  sun: 0xff7b4d, sunI: 0.55, sunPos: [-12, 3, 2],  amb: 0.16, lantern: 0.8,  lamp: 1.7 },
  night:      { sky: 0x0a2e35, hemiSky: 0x9fd8d0, hemiGround: 0x0c1f22, hemi: 0.35, sun: 0x8fd0c8, sunI: 0.4,  sunPos: [-6, 14, -8], amb: 0.12, lantern: 1.0,  lamp: 2.3 }
};

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PHASES.dawn.sky);
  scene.fog = new THREE.FogExp2(PHASES.dawn.sky, 0.0055);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);

  // ---------------- lights ----------------
  const hemi = new THREE.HemisphereLight(0xffd9a0, 0x3a2415, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xff9a5c, 0.85);
  sun.position.set(14, 4, 2);
  scene.add(sun);
  const amb = new THREE.AmbientLight(0xffe0b8, 0.18);
  scene.add(amb);
  const lanternLight = new THREE.PointLight(0xffb45e, 40, 34, 1.6);
  lanternLight.position.set(0, 3.4, 0);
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

  // ---------------- ground + backdrop ----------------
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(30, 40),
    new THREE.MeshStandardMaterial({ color: 0x66513a, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  scene.add(ground);

  const plazaSlab = new THREE.Mesh(
    new THREE.BoxGeometry(SPAN + 2.6, 0.12, SPAN + 2.6),
    new THREE.MeshStandardMaterial({ color: 0x82704f, roughness: 0.97 })
  );
  plazaSlab.position.y = -0.06;
  scene.add(plazaSlab);

  // town silhouette: a ring of rooftops the market sits inside
  {
    const rand = mulberry32(777);
    const houseMat = new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 1 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x463322, roughness: 1 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rand() * 0.2;
      const r = SPAN / 2 + 3.6 + rand() * 1.2;
      const w = 1.6 + rand() * 1.0;
      const h = 1.3 + rand() * 1.3;
      const house = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.8), houseMat);
      house.position.set(Math.cos(a) * r, h / 2 - 0.05, Math.sin(a) * r);
      house.rotation.y = -a + Math.PI / 2;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, 0.9 + rand() * 0.5, 4), roofMat);
      roof.position.set(house.position.x, h + 0.4, house.position.z);
      roof.rotation.y = house.rotation.y + Math.PI / 4;
      scene.add(house, roof);
    }
  }

  // ---------------- pitch pads (heat) ----------------
  const pads = [];
  for (let tile = 0; tile < 25; tile++) {
    const c = tileCenter(tile);
    const material = new THREE.MeshStandardMaterial({
      color: 0x8a7355, roughness: 0.95,
      emissive: HEAT_STOPS[0].clone(), emissiveIntensity: 1
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(TILE, 0.07, TILE), material);
    mesh.position.set(c.x, 0.035, c.z);
    scene.add(mesh);
    pads.push({ material, heat: 0, target: 0 });
  }

  // ---------------- stalls ----------------
  const stallGroups = new Array(25).fill(null);
  const stallState = new Array(25).fill(null).map(() => ({
    holder: undefined, tier: -1, golden: false, dark: false, garland: false
  }));
  let recordsById = new Map();

  function disposeStall(g) {
    g.traverse((o) => {
      if (o.isMesh) {
        if (o.geometry) o.geometry.dispose();
        const m = o.material;
        if (m && m.map && m.map.isCanvasTexture) { m.map.dispose(); m.dispose(); }
      }
    });
  }

  function refreshStalls(list) {
    for (const s of list || []) {
      const st = stallState[s.tile];
      const mustRebuild = st.holder !== s.holder || st.tier !== s.tier || st.golden !== s.golden;
      st.holder = s.holder; st.tier = s.tier; st.golden = s.golden;
      if (mustRebuild) {
        if (stallGroups[s.tile]) {
          scene.remove(stallGroups[s.tile]);
          disposeStall(stallGroups[s.tile]);
        }
        const rec = s.holder ? recordsById.get(s.holder) : null;
        const liv = rec ? liveryFor(rec) : { torso: 0x8a7355, helmet: 0x6e5a44 };
        const g = buildStall({
          tier: s.tier || 0,
          livery: liv,
          handle: rec ? rec.handle : null,
          golden: !!s.golden
        });
        const a = stallAnchor(s.tile);
        g.position.set(a.x, 0.07, a.z);
        g.rotation.y = a.face;
        scene.add(g);
        stallGroups[s.tile] = g;
        setStallDark(g, st.dark);
        setStallGarland(g, st.garland);
      }
      if (st.dark !== s.dark) { st.dark = s.dark; if (stallGroups[s.tile]) setStallDark(stallGroups[s.tile], s.dark); }
      if (st.garland !== s.garland) { st.garland = s.garland; if (stallGroups[s.tile]) setStallGarland(stallGroups[s.tile], s.garland); }
    }
  }

  // ---------------- gold stacks (SOL on the pitch this round) ----------------
  const stacks = [];
  {
    const blockGeo = new THREE.BoxGeometry(0.3, 0.16, 0.3);
    for (let tile = 0; tile < 25; tile++) {
      const a = stallAnchor(tile);
      const material = new THREE.MeshStandardMaterial({
        color: 0xcc7a10, emissive: 0xffb020, emissiveIntensity: 1.1, roughness: 0.4
      });
      const group = new THREE.Group();
      // beside the stall, toward its left front
      const sin = Math.sin(a.face), cos = Math.cos(a.face);
      group.position.set(a.x + (-0.78) * cos + 0.55 * sin, 0.07, a.z - (-0.78) * sin + 0.55 * cos);
      const blocks = [];
      for (let k = 0; k < 20; k++) {
        const b = new THREE.Mesh(blockGeo, material);
        b.position.set((k % 2) * 0.32 - 0.16, Math.floor(k / 2) * 0.17 + 0.08, 0);
        b.visible = false;
        group.add(b);
        blocks.push(b);
      }
      scene.add(group);
      stacks.push({ blocks, lamports: 0, displayed: 0 });
    }
  }

  // ---------------- bell tower ----------------
  const bellPivot = new THREE.Group();
  let bellT = 99;
  {
    const stone = new THREE.MeshStandardMaterial({ color: 0x6e625a, roughness: 1 });
    const tower = new THREE.Mesh(new THREE.BoxGeometry(1.5, 4.8, 1.5), stone);
    const tx = SPAN / 2 + 2.6, tz = -(SPAN / 2 + 2.6);
    tower.position.set(tx, 2.4, tz);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.3, 4), new THREE.MeshStandardMaterial({ color: 0x38281a, roughness: 1 }));
    roof.position.set(tx, 5.45, tz);
    roof.rotation.y = Math.PI / 4;
    scene.add(tower, roof);
    bellPivot.position.set(tx, 4.45, tz);
    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshStandardMaterial({ color: 0xc9973f, emissive: 0x6a4a08, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.4, side: THREE.DoubleSide })
    );
    bell.position.y = -0.35;
    bellPivot.add(bell);
    scene.add(bellPivot);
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

  // ---------------- the Golden Caravan ----------------
  const caravan = new THREE.Group();
  let caravanT = -1;
  const caravanCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -(SPAN / 2 + 7)),
    new THREE.Vector3(0, 0, -5.5),
    new THREE.Vector3(2.6, 0, -2.2),
    new THREE.Vector3(2.2, 0, 1.8),
    new THREE.Vector3(-0.5, 0, 3.8),
    new THREE.Vector3(0, 0, 7),
    new THREE.Vector3(0, 0, SPAN / 2 + 7)
  ]);
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5c38, roughness: 0.9 });
    const goldCanvas = new THREE.MeshStandardMaterial({ color: 0xd8a83c, roughness: 0.85 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 2.3), wood);
    base.position.y = 0.62;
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
    caravan.add(canopy);
    for (const pz of [-1.05, 1.05]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.5, 0.05), wood);
      pole.position.set(0.6, 1.4, pz);
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.4, 0.55),
        new THREE.MeshStandardMaterial({ color: 0xe8b33d, emissive: 0x8a5f10, emissiveIntensity: 0.7 })
      );
      cloth.position.set(0.6, 1.95, pz + 0.26);
      caravan.add(pole, cloth);
    }
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.6), wood);
    crate.position.set(-0.3, 1.05, 0.2);
    caravan.add(crate);
    caravan.visible = false;
    scene.add(caravan);
  }

  // ---------------- particles, keepers, crowd ----------------
  const fx = createParticles(scene);
  const keepers = createKeepers({ stallAnchor, gatePoint });
  scene.add(keepers.group);
  const crowd = createCrowd({ stallAnchor, gatePos: { x: 0, z: SPAN / 2 + 1.4 }, plazaHalf: SPAN / 2 });
  scene.add(crowd.group);

  // ---------------- fold-driven visuals ----------------
  const tileLamports = new Array(25).fill(0);
  let totalLamports = 0;

  function applyEvent(ev) {
    if (!ev) return;
    switch (ev.kind) {
      case 'round_open': {
        keepers.onRoundReset();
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
        // THE BELL + the shower: the winning stall erupts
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
        crowd.setMode('settlement', { x: a.x, z: a.z });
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

  // ---------------- phases ----------------
  function setPhase(name) {
    if (!PHASES[name]) return;
    phaseName = name;
    lightTarget = PHASES[name];
    crowd.setMode(name === 'trading' ? 'trading' : name, null);
  }

  // ---------------- camera (the Quarry's desired-state discipline) ----
  const fitCorners = [];
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let syi = 0; syi < 2; syi++) {
      const y = syi === 0 ? 0 : 3.2;
      for (let sz = -1; sz <= 1; sz += 2) {
        fitCorners.push(new THREE.Vector3(sx * (SPAN / 2 + 2.3), y, sz * (SPAN / 2 + 2.3)));
      }
    }
  }
  const projected = new THREE.Vector3();
  let fitDistance = 24;

  function direction(az, el) {
    const ce = Math.cos(el);
    return { x: Math.sin(az) * ce, y: Math.sin(el), z: Math.cos(az) * ce };
  }

  // The Quarry's fit method, verbatim in approach: stand the real
  // camera at a trial distance, project the fit box's corners through
  // it, and scale so the plaza OVERFLOWS the portrait frame (~112% of
  // frame width) like the owner's reference framing. (A hand-rolled
  // quaternion version of this shipped first and framed empty sky —
  // the proven method replaced it.)
  function computeFit() {
    const TRIAL = 26;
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
      ? TRIAL * (ndcW / 2.24)
      : TRIAL * (ndcH / 1.92);
  }

  const cam = {
    az: AZ_BASE, el: EL_BASE, dist: 24, target: HOME_TARGET.clone(),
    dAz: AZ_BASE, dEl: EL_BASE, dDist: 24, dTarget: HOME_TARGET.clone()
  };
  let userDist = null;
  let focusId = null;

  function focusKeeper(id) {
    focusId = id;
    const pos = keepers.figurePosition(id);
    if (pos) cam.dTarget.copy(pos).setY(0.4);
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

  // ---- gestures: the app owns them all (tap / drag / pinch / wheel) --
  let tapHandler = null;
  function setMinerTapHandler(fn) { tapHandler = fn; }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pDown = null;
  let pinch = null;

  function toNdc(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: -(((e.clientY - rect.top) / rect.height) * 2 - 1)
    };
  }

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

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (pinch) return;
    pDown = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pDown || e.pointerId !== pDown.id) return;
    const dx = e.clientX - pDown.x;
    const dy = e.clientY - pDown.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) pDown.moved = true;
    if (pDown.moved) {
      cam.dAz -= dx * 0.005;
      cam.dEl = THREE.MathUtils.clamp(cam.dEl + dy * 0.004, 0.28, 1.35);
      pDown.x = e.clientX;
      pDown.y = e.clientY;
      if (focusId) { focusId = null; cam.dTarget.copy(HOME_TARGET); }
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!pDown || e.pointerId !== pDown.id) return;
    const wasDrag = pDown.moved;
    const dt = performance.now() - pDown.t;
    const x = e.clientX, y = e.clientY;
    pDown = null;
    if (wasDrag || dt > 600) return;
    const id = pickAt(x, y);
    if (tapHandler) tapHandler(id);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const f = Math.exp(e.deltaY * 0.0012);
    userDist = THREE.MathUtils.clamp((userDist || cam.dDist) * f, fitDistance * 0.4, fitDistance * 1.75);
    if (!focusId) cam.dDist = userDist;
  }, { passive: false });
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      pinch = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY) };
      pDown = null;
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (pinch && e.touches.length === 2) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      if (pinch.d > 0) {
        const f = pinch.d / d;
        userDist = THREE.MathUtils.clamp((userDist || cam.dDist) * f, fitDistance * 0.4, fitDistance * 1.75);
        if (!focusId) cam.dDist = userDist;
      }
      pinch.d = d;
    }
  }, { passive: true });
  canvas.addEventListener('touchend', () => { pinch = null; }, { passive: true });
  let lastTapAt = 0;
  canvas.addEventListener('dblclick', () => { resetView(); });

  // ---------------- governor ----------------
  let fpsEstimate = 60;
  let govStage = 0;
  let govTimer = 0;
  let crowdScale = 1;

  function updateGovernor(dt) {
    if (dt > 0) {
      const instant = 1 / dt;
      fpsEstimate = fpsEstimate * 0.92 + instant * 0.08;
    }
    govTimer += dt;
    if (govTimer < 1.2) return;
    govTimer = 0;
    if (fpsEstimate < 26 && govStage < 2) govStage += 1;
    else if (fpsEstimate < 42 && govStage < 1) govStage = 1;
    else if (fpsEstimate > 56 && govStage > 0) govStage -= 1;
    crowdScale = govStage === 0 ? 1 : govStage === 1 ? 0.55 : 0.3;
    fx.setCountScale(govStage === 0 ? 1 : govStage === 1 ? 0.55 : 0.3);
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

    // lighting ease toward the phase palette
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
    amb.intensity = lightNow.amb;
    lanternLight.intensity = lightNow.lantern * 90;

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

    // bell + pulse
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

    // caravan
    if (caravanT >= 0) {
      caravanT += dt;
      const DUR = 11;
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

    // camera ease (exponential damping — overshoot impossible)
    const ck = 1 - Math.exp(-dt * 5.5);
    if (focusId) {
      const pos = keepers.figurePosition(focusId);
      if (pos) cam.dTarget.set(pos.x, 0.4, pos.z);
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

    // tags: readable across zoom; governor fades/hides before facts go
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
    if (!userDist && !focusId) { cam.dDist = fitDistance; cam.dist = fitDistance; }
  }

  function setMiners(records) {
    recordsById = new Map((records || []).map((r) => [r.id, r]));
    keepers.setKeepers(records || []);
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
    setRegulars: (ids) => keepers.setRegulars(ids),
    fireBeacon: (id) => keepers.fireBeacon(id),
    interactionState: () => ({ govStage, fps: Math.round(fpsEstimate), phase: phaseName, caravan: caravanT >= 0, caravanF: caravanT >= 0 ? Math.min(1, caravanT / 11) : -1 })
  };
}
