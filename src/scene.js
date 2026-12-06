import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createParticles } from './particles.js';
import { createKeepers, liveryFor } from './keepers.js';
import { createCrowd } from './crowd.js';
import { buildStall, setStallDark, setStallGarland, setStallLampIntensity } from './stalls.js';
import { plotOf, stallStandOf, faceDegOf, quadrantOf, districtOf, BOARD_HALF, PLOT } from './layout.js';
import { computePaths } from './paths.js';
import { tex } from './textures.js';
import { PAL } from './palette.js';
import { mulberry32 } from './feed.js';

// The town — ORE BAZAAR v4. THE TOWN IS THE BOARD: the market
// is the Quarry pit's own 5x5 grid (layout.js) — the stall for
// tile N stands on plot N, numbered the board's way, fronts on
// the grid streets, the bell on the centre plot. The ground is
// fully worked: plot slabs tinted by quadrant (the centre cross
// in civic cream), streets in the gaps, a perimeter street and
// the south approach. Every surface wears a real CC0 texture
// (textures.js) tinted from the one palette; the light is
// golden-hour first.
//
// Mechanisms are the hardened set (owner 2026-12-05): unified
// pointer gestures (tap = pointer-up, <=10px, <=600ms; pinch is
// the app's, never the browser's), desired-state damped camera
// (overshoot impossible), distance-aware focus bias, drag detaches
// snap, tap-away preserves user zoom, double-tap-empty goes home.

// The home camera wears the Quarry's own angles (az 45, el 41)
// and its fit law, so the two apps frame the one place the same
// way — the side-by-side correlation is visible, not asserted.
const AZ_BASE = (45 * Math.PI) / 180;
const EL_BASE = (41 * Math.PI) / 180;
const HOME_TARGET = new THREE.Vector3(0, 0, 0);
const GROUND_Y = 0.04;

const HEAT_STOPS = [
  new THREE.Color(0x2a2018),
  new THREE.Color(0x1e40af),
  new THREE.Color(0x10b981),
  new THREE.Color(0xf59e0b),
  new THREE.Color(0xef4444)
];

// placement: tile -> { x, z, faceRad, slot } — the board grid
// (layout.js is the one source; slot === tile by construction).
const placement = new Array(25);
function setPlacement(tile) {
  const s = stallStandOf(tile);
  placement[tile] = {
    x: s.x, z: s.z,
    faceRad: (faceDegOf(tile) * Math.PI) / 180,
    slot: tile
  };
}
for (let t = 0; t < 25; t++) setPlacement(t);

function stallAnchor(tile) {
  const p = placement[tile];
  return { x: p.x, z: p.z, face: p.faceRad };
}

// A point on the square ring of street at half-extent h around
// the centre, by arclength s in [0, 8h). Sides run south, east,
// north, west — the ring is street all the way round.
function ringPoint(h, s) {
  const side = Math.floor(s / (2 * h)) % 4;
  const t = s - Math.floor(s / (2 * h)) * 2 * h;
  if (side === 0) return { x: -h + t, z: h };
  if (side === 1) return { x: h, z: h - t };
  if (side === 2) return { x: h - t, z: -h };
  return { x: -h, z: -h + t };
}

function gatePoint(i, n) {
  // The cast waits AT THE BELL: two square rings of street
  // around the centre — the inner ring on the streets bounding
  // the bell plot (half 2.5), the outer on the streets bounding
  // the centre 3x3 (half 7.5). Sitters idle at the centre in
  // plain sight (not going to a stall is a visible state), and
  // at dawn the whole town gathers here before it disperses to
  // the stalls. Figures face the bell (keepers.js aims them at
  // the origin from their gate point).
  const innerCount = Math.min(n, Math.ceil(n * 0.4));
  let p;
  if (i < innerCount) {
    p = ringPoint(2.5, ((i + 0.5) * 20) / Math.max(1, innerCount));
  } else {
    const outerCount = Math.max(1, n - innerCount);
    p = ringPoint(7.5, (((i - innerCount) + 0.5) * 60) / outerCount);
  }
  return { x: p.x, y: GROUND_Y, z: p.z };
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
  let forgeMat = null;   // forge-glow windows of the mountain city
  let veinMat = null;    // glowing ore veins in the rock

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

    // THE BOARD (v4): one cobble slab under the whole 5x5 grid.
    // Every point of it that is not a plot is street — the grid
    // lines between plots, a perimeter street of the same width,
    // and the south approach running from the board's edge out
    // to the gate. No decorative void: plot, street, or centre.
    const cobbleMat = new THREE.MeshStandardMaterial({ map: tex('cobble', 7, 7), color: 0xdccdaa, roughness: 0.97 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(BOARD_HALF * 2, 0.09, BOARD_HALF * 2), cobbleMat);
    slab.position.y = -0.005;
    slab.receiveShadow = true;
    scene.add(slab);
    const approach = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.09, 19.7 - BOARD_HALF),
      new THREE.MeshStandardMaterial({ map: tex('cobble', 1, 2.2), color: 0xdccdaa, roughness: 0.97 }));
    approach.position.set(0, -0.005, (BOARD_HALF + 19.7) / 2);
    approach.receiveShadow = true;
    scene.add(approach);

    // Plot slabs: each plot's own ground, paving tinted by
    // QUADRANT — four warm corners and the centre cross in civic
    // cream — so the grid's grouping reads at town framing and
    // "which quadrant is hot" is a sentence in both apps. The
    // slab top sits flush with the heat pad's top (0.07).
    const QUAD_TINTS = {
      NW: 0xe9d3ac, NE: 0xe7bfa0, SW: 0xd2d4a4, SE: 0xeed096, cross: 0xf2e3c2
    };
    const plotMats = {};
    for (const q of Object.keys(QUAD_TINTS)) {
      plotMats[q] = new THREE.MeshStandardMaterial({
        map: tex('cobble', 1.3, 1.3), color: QUAD_TINTS[q], roughness: 0.97
      });
    }
    const plotGeo = new THREE.BoxGeometry(PLOT, 0.05, PLOT);
    for (let t = 0; t < 25; t++) {
      const c = plotOf(t);
      const m = new THREE.Mesh(plotGeo, plotMats[quadrantOf(t)]);
      m.position.set(c.x, 0.045, c.z);
      m.receiveShadow = true;
      scene.add(m);
    }
  }

  // The bell at the board's centre: the tower + fountain stand
  // on the CENTRE PLOT (12), on its north side — tile 12's stall
  // trades on the same plot's south side. The monument is scaled
  // to share a plot: fountain basin r ~0.95 around the plinth,
  // the tower rising ~5.2 over the board's middle.
  const bellPivot = new THREE.Group();
  let bellT = 99;
  {
    const monument = new THREE.Group();
    monument.position.set(0, 0, -0.95);
    scene.add(monument);
    const stoneMat = new THREE.MeshStandardMaterial({ map: tex('rock', 2, 2), color: PAL.stone, roughness: 1 });
    const plasterMat = new THREE.MeshStandardMaterial({ map: tex('plaster', 2, 3), color: PAL.cream, roughness: 0.95 });
    // fountain basin
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.03, 0.34, 20, 1, true), stoneMat);
    basin.position.y = 0.24;
    basin.castShadow = true; basin.receiveShadow = true;
    monument.add(basin);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 22), stoneMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.42;
    rim.castShadow = true;
    monument.add(rim);
    waterMat = new THREE.MeshStandardMaterial({
      color: PAL.water, roughness: 0.15, metalness: 0.05,
      emissive: 0xffc36b, emissiveIntensity: 0.05, transparent: true, opacity: 0.94
    });
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.92, 20), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.35;
    monument.add(water);
    // tower: plinth, shaft, belfry, terracotta cap
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.42, 10), stoneMat);
    plinth.position.y = 0.28;
    plinth.castShadow = true;
    monument.add(plinth);
    const shaft = new THREE.Mesh(new RoundedBoxGeometry(1.0, 3.1, 1.0, 2, 0.05), plasterMat);
    shaft.position.y = 2.0;
    shaft.castShadow = true; shaft.receiveShadow = true;
    monument.add(shaft);
    const belfry = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.7, 1.18, 2, 0.04),
      new THREE.MeshStandardMaterial({ map: tex('wood', 2, 1), color: PAL.honeyDark, roughness: 0.95 }));
    belfry.position.y = 3.9;
    belfry.castShadow = true;
    monument.add(belfry);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.95, 4),
      new THREE.MeshStandardMaterial({ map: tex('roof', 2, 1), color: 0xffffff, roughness: 0.95 }));
    cap.position.y = 4.7;
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    monument.add(cap);
    bellPivot.position.set(0, 4.05, -0.95);
    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshStandardMaterial({ map: tex('metal'), color: 0xd8a83c, emissive: 0x6a4a08, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.55, side: THREE.DoubleSide })
    );
    bell.position.y = -0.22;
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
    // four lamps dress the bell plot's corners; a sagging string
    // of lights crosses the approach at the gate arch
    for (const sx of [-1.55, 1.55]) {
      for (const sz of [-1.55, 1.55]) lampPost(sx, sz);
    }
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), lampPostMat);
      l.position.set(-2.7 + t * 5.4, 4.32 - Math.sin(t * Math.PI) * 0.34, 15.2);
      scene.add(l);
    }
  }

  // trees: round blob canopies on tapered trunks — the SOUTH
  // foreground only now (the mountain city owns the back and
  // sides): a green skirt at the frame's lower corners.
  {
    const rand = mulberry32(4242);
    const trunkMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: PAL.honeyDark, roughness: 1 });
    const leafMats = [PAL.sage, PAL.moss, 0x7fa05e].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('leaves'), color: c, roughness: 1 }));
    const trunkGeo = new THREE.CylinderGeometry(0.09, 0.16, 1.3, 7);
    const blobGeo = new THREE.IcosahedronGeometry(0.85, 1);
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + rand() * 0.3;
      // south sector only, and the approach stays clear
      if (Math.cos(a) < 0.42) continue;
      if (Math.abs(Math.sin(a)) < 0.22) continue;
      const r = 18.5 + rand() * 3.5;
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
    }
  }

  // ---------------- THE MOUNTAIN CITY (v4 art direction) ------
  // Owner, 2026-12-05 21:39 PST: "make it feel like an ore
  // themed city — we have our inner core with tiles and
  // everything but the background is something awesome. Think
  // erebor." The board is the city's INNER CORE; around and
  // behind it rises the ORE mountain-city: a carved massif
  // wrapping the back and sides, terraced stone levels climbing
  // its face carrying halls and forge houses, glowing ore veins
  // in the rock, mine mouths and scaffolds at its feet. It is
  // ATMOSPHERE at the edges and behind — painted in layered,
  // low geometry (shared materials, no new textures, no shadow
  // casting) — and it never competes with the board: the plots,
  // signs and medallions keep the frame's contrast and centre.
  // The day phases light it too: hall windows ride the shared
  // window material, forge windows and ore veins carry their
  // own glow that the frame loop raises as the lamps come up,
  // so the forges carry the night.
  {
    // NOTE on the colours: rock.jpg is a near-black basalt (mean
    // RGB ~30/255), so these materials carry >1 multiplier
    // colours — a hex tint can only multiply the texture DOWN
    // into black. The multipliers lift the rock's own detail
    // into a warm mid-stone (near range) and a cooler, darker
    // blue-grey (far range, for depth).
    const rockNear = new THREE.MeshStandardMaterial({
      map: tex('rock', 9, 9), color: new THREE.Color(2.7, 2.45, 2.15), roughness: 1, flatShading: true
    });
    const rockFar = new THREE.MeshStandardMaterial({
      map: tex('rock', 9, 9), color: new THREE.Color(1.75, 1.65, 2.0), roughness: 1, flatShading: true
    });
    const stoneMat = new THREE.MeshStandardMaterial({ map: tex('rock', 2, 1), color: new THREE.Color(2.1, 1.95, 1.7), roughness: 1 });
    const wallMats = [PAL.cream, PAL.creamDark, 0xd9c4a5].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('plaster', 2, 2), color: c, roughness: 0.97 }));
    const roofMats = [0xffffff, 0xf3e2d2, 0xd8dde2].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('roof', 2, 1), color: c, roughness: 0.97 }));
    const timberMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: PAL.honeyDark, roughness: 0.95 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x120d0a, roughness: 1 });
    forgeMat = new THREE.MeshStandardMaterial({
      map: tex('fabric'), color: 0xff9a3c, emissive: 0xff7a1a, emissiveIntensity: 0.7, roughness: 0.6
    });
    veinMat = new THREE.MeshStandardMaterial({
      map: tex('metal'), color: 0xa8741c, emissive: 0xffb020, emissiveIntensity: 0.5,
      roughness: 0.4, metalness: 0.4
    });
    const bannerMats = [0x9a3b2e, 0xc9962e].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('fabric', 1, 2), color: c, roughness: 0.9 }));

    // the stone dais the inner core sits on — a carved terrace
    // of the mountain itself, board slab and approach on top
    const dais = new THREE.Mesh(new THREE.BoxGeometry(37, 0.06, 37),
      new THREE.MeshStandardMaterial({ map: tex('rock', 8, 8), color: 0x8d7c66, roughness: 1 }));
    dais.position.y = -0.03;
    dais.receiveShadow = true;
    scene.add(dais);

    // the massif: chunky flat-shaded rock, near range wrapping
    // back and sides, far range behind for depth
    const rockGeo = new THREE.IcosahedronGeometry(1, 2);
    function mass(x, y, z, sx, sy, sz, mat, ry) {
      const m = new THREE.Mesh(rockGeo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.rotation.y = ry;
      scene.add(m);
      return m;
    }
    mass(0, 5, -44, 34, 26, 14, rockNear, 0.4);       // the great peak
    mass(-27, 2, -28, 18, 13, 13, rockNear, 1.1);    // west shoulder
    mass(27, 2, -28, 18, 13, 13, rockNear, 2.2);     // east shoulder
    mass(-34, 0, -2, 12, 10, 19, rockNear, 0.2);     // west ridge
    mass(34, 0, -2, 12, 10, 19, rockNear, 1.5);      // east ridge
    mass(-38, 6, -50, 24, 20, 14, rockFar, 0.7);     // far range
    mass(34, 8, -52, 26, 23, 15, rockFar, 1.9);

    // terraces climbing the face + the halls they carry
    const hallGeoCache = new Map();
    function hall(x, yTop, z, w, h, d, i, forge) {
      const g = new THREE.Group();
      const key = w + '|' + h + '|' + d;
      if (!hallGeoCache.has(key)) {
        hallGeoCache.set(key, {
          wall: new THREE.BoxGeometry(w, h, d),
          roof: new THREE.ConeGeometry(w * 0.78, h * 0.5 + 0.5, 4)
        });
      }
      const geo = hallGeoCache.get(key);
      const wall = new THREE.Mesh(geo.wall, wallMats[i % 3]);
      wall.position.y = h / 2;
      g.add(wall);
      const roof = new THREE.Mesh(geo.roof, roofMats[i % 3]);
      roof.position.y = h + (h * 0.5 + 0.5) / 2;
      roof.rotation.y = Math.PI / 4;
      g.add(roof);
      const winMat = forge ? forgeMat : windowMat;
      const nw = forge ? 1 : 2;
      for (let k = 0; k < nw; k++) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(forge ? 0.62 : 0.34, forge ? 0.5 : 0.42), winMat);
        win.position.set(nw === 1 ? 0 : (k - 0.5) * w * 0.42, h * 0.48, d / 2 + 0.02);
        g.add(win);
      }
      g.position.set(x, yTop, z);
      scene.add(g);
      return g;
    }
    const terraces = [
      { top: 4.2, w: 30, z: -21.5, d: 4.5 },
      { top: 7.6, w: 22, z: -24.5, d: 4.2 },
      { top: 11.0, w: 14, z: -27.5, d: 4.0 }
    ];
    for (const t of terraces) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(t.w, 1.2, t.d), stoneMat);
      m.position.set(0, t.top - 0.6, t.z);
      scene.add(m);
    }
    // terrace halls (deterministic — the city is a place, not a draw)
    const T1 = [[-12.5, 2.6, 1.9], [-8, 3.2, 2.4], [-3.5, 2.8, 2.0], [3.5, 3.0, 2.2], [8, 2.7, 2.5]];
    T1.forEach(([x, w, h], i) => hall(x, 4.2, -21.6, w, h, 2.2, i, false));
    hall(12.5, 4.2, -21.6, 3.0, 2.3, 2.4, 5, true);            // east forge, first terrace
    const T2 = [[-6.5, 2.6, 1.8], [-3, 3.0, 2.2], [0.5, 2.7, 1.9], [4, 3.1, 2.3], [7.5, 2.6, 1.8]];
    T2.forEach(([x, w, h], i) => hall(x, 7.6, -24.6, w, h, 2.1, i + 1, false));
    hall(-9.8, 7.6, -24.6, 2.9, 2.1, 2.3, 8, true);           // west forge, second terrace
    hall(10, 7.6, -24.6, 2.8, 2.0, 2.2, 9, false);
    hall(-5, 11.0, -27.6, 2.4, 1.7, 2.0, 10, false);
    hall(5, 11.0, -27.6, 2.4, 1.7, 2.0, 11, false);
    // the great hall crowns the face — the city's seat
    {
      const g = hall(0, 11.0, -27.8, 5.6, 3.6, 3.0, 12, false);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.22, 3.2),
        new THREE.MeshStandardMaterial({ map: tex('metal'), color: PAL.gold, emissive: 0x6a4a08, emissiveIntensity: 0.4, roughness: 0.4, metalness: 0.5 }));
      trim.position.y = 3.6;
      g.add(trim);
      const bigWin = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), forgeMat);
      bigWin.position.set(0, 1.8, 1.52);
      g.add(bigWin);
    }
    // banners hang from the terrace fronts — house colours
    // against the stone
    const bannerGeo = new THREE.BoxGeometry(0.85, 2.4, 0.06);
    const bannerSpots = [
      [-10, 2.9, -19.1], [-3.3, 2.9, -19.1], [3.3, 2.9, -19.1], [10, 2.9, -19.1],
      [-6, 6.3, -22.3], [6, 6.3, -22.3], [-3.4, 9.7, -25.4], [3.4, 9.7, -25.4]
    ];
    bannerSpots.forEach(([x, y, z], i) => {
      const b = new THREE.Mesh(bannerGeo, bannerMats[i % 2]);
      b.position.set(x, y, z);
      scene.add(b);
    });
    // terrace lantern strings: one instanced draw of warm orbs
    // along the terrace fronts (the shared lamp material rides
    // the phase loop — they come up at dusk with the town's)
    {
      const orbGeo = new THREE.SphereGeometry(0.1, 8, 6);
      const spots = [];
      for (const t of terraces) {
        const n = Math.floor(t.w / 2.6);
        for (let k = 0; k <= n; k++) {
          spots.push([ -t.w / 2 + (k * t.w) / n, t.top + 0.32, t.z + t.d / 2 + 0.15 ]);
        }
      }
      const orbs = new THREE.InstancedMesh(orbGeo, lampPostMat, spots.length);
      const dummy = new THREE.Object3D();
      spots.forEach(([x, y, z], i) => {
        dummy.position.set(x, y, z);
        dummy.updateMatrix();
        orbs.setMatrixAt(i, dummy.matrix);
      });
      scene.add(orbs);
    }
    // carved buttresses flank the terraces — worked rock
    // pillars the city's levels lean on, and the face the ore
    // veins run down
    for (const sx of [-13.5, 13.5]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(5.5, 8.4, 2.2), rockNear);
      b.position.set(sx, 4.2, -23.5);
      scene.add(b);
    }
    // ore veins: glowing seams in the buttress rock and on the
    // ridges' inner faces
    function vein(x, y, z, len, rz, ry) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.26, len, 0.1), veinMat);
      v.position.set(x, y, z);
      v.rotation.set(0, ry || 0, rz);
      scene.add(v);
    }
    vein(-14.5, 5.2, -22.35, 3.2, 0.6);
    vein(-12.3, 3.4, -22.35, 2.4, -0.4);
    vein(14.5, 5.0, -22.35, 3.0, -0.6);
    vein(12.4, 3.6, -22.35, 2.4, 0.45);
    vein(-22.4, 3.5, -4, 3.2, 0.8, Math.PI / 2);
    vein(22.4, 3.0, -5, 3.0, -0.8, Math.PI / 2);
    // gold crystal clusters at the vein feet and mine mouths
    const crystalGeo = new THREE.OctahedronGeometry(0.22);
    const crystalSpots = [
      [-8.6, 4.45, -20.2], [7.3, 4.45, -20.4], [-4.2, 7.85, -23.3], [9.8, 7.85, -23.1],
      [-13.2, 0.35, -13.6], [-15.6, 0.3, -14.2], [13.4, 0.35, -13.8], [15.8, 0.3, -14.0],
      [-21.5, 0.4, -2.2], [21.5, 0.35, -3.1]
    ];
    crystalSpots.forEach(([x, y, z], i) => {
      const c = new THREE.Mesh(crystalGeo, veinMat);
      c.position.set(x, y, z);
      c.scale.setScalar(0.7 + ((i * 37) % 5) * 0.22);
      c.rotation.set(i * 0.7, i * 1.1, 0);
      scene.add(c);
    });
    // mine mouths at the mountain's feet: foothill mounds with
    // timber-framed dark openings, a headframe over the west
    // mouth, a scaffold tower by the east
    function mineMouth(x, z, flip) {
      const g = new THREE.Group();
      const mound = new THREE.Mesh(rockGeo, rockNear);
      mound.scale.set(4.6, 3.1, 3.6);
      mound.position.y = 0.2;
      g.add(mound);
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.0, 0.3), darkMat);
      mouth.position.set(0, 0.95, 1.55);
      g.add(mouth);
      const postGeo = new THREE.BoxGeometry(0.16, 2.2, 0.16);
      for (const px of [-0.95, 0.95]) {
        const p = new THREE.Mesh(postGeo, timberMat);
        p.position.set(px, 1.05, 1.6);
        g.add(p);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.18), timberMat);
      lintel.position.set(0, 2.12, 1.6);
      g.add(lintel);
      g.position.set(x, 0, z);
      g.rotation.y = flip ? -0.35 : 0.35;
      scene.add(g);
      return g;
    }
    mineMouth(-14, -16.5, false);
    mineMouth(14, -16.5, true);
    {
      // headframe: two slanted legs, a crossbar, a wheel
      const legGeo = new THREE.BoxGeometry(0.14, 3.4, 0.14);
      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, timberMat);
        leg.position.set(-14 + s * 0.55, 1.65, -13.6);
        leg.rotation.z = s * 0.32;
        scene.add(leg);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.14, 0.14), timberMat);
      bar.position.set(-14, 3.25, -13.6);
      scene.add(bar);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 18),
        new THREE.MeshStandardMaterial({ map: tex('metal'), color: 0x8a8a8a, roughness: 0.5, metalness: 0.5 }));
      wheel.position.set(-14, 2.95, -13.6);
      scene.add(wheel);
    }
    {
      // scaffold tower by the east mouth: four posts, two
      // platforms, cross braces — the workings in progress
      const postGeo = new THREE.BoxGeometry(0.12, 3.6, 0.12);
      for (const px of [-0.7, 0.7]) {
        for (const pz of [-0.7, 0.7]) {
          const p = new THREE.Mesh(postGeo, timberMat);
          p.position.set(17.6 + px, 1.8, -12.8 + pz);
          scene.add(p);
        }
      }
      for (const y of [1.8, 3.55]) {
        const plat = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 1.7), timberMat);
        plat.position.set(17.6, y, -12.8);
        scene.add(plat);
      }
      const braceGeo = new THREE.BoxGeometry(0.08, 2.2, 0.08);
      for (const s of [-1, 1]) {
        const b = new THREE.Mesh(braceGeo, timberMat);
        b.position.set(17.6 + s * 0.7, 0.9, -12.8);
        b.rotation.z = s * 0.6;
        scene.add(b);
      }
    }
  }

  // THE MONUMENTAL GATE (v4): the mountain-city's door, in
  // stone — two pylons and a gold-trimmed lintel over the
  // approach, house banners hanging beneath it. The caravan and
  // the crowd enter the inner core through it.
  {
    const stoneMat = new THREE.MeshStandardMaterial({ map: tex('rock', 2, 3), color: new THREE.Color(2.2, 2.05, 1.8), roughness: 1 });
    const trimMat = new THREE.MeshStandardMaterial({
      map: tex('metal'), color: PAL.gold, emissive: 0x6a4a08, emissiveIntensity: 0.4, roughness: 0.4, metalness: 0.5
    });
    for (const sx of [-2.7, 2.7]) {
      const p = new THREE.Mesh(new RoundedBoxGeometry(1.3, 4.6, 1.3, 2, 0.05), stoneMat);
      p.position.set(sx, 2.3, 15.2);
      p.castShadow = true;
      scene.add(p);
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.13, 9, 7), lampPostMat);
      l.position.set(sx, 4.78, 15.2);
      scene.add(l);
    }
    const lintel = new THREE.Mesh(new RoundedBoxGeometry(6.8, 0.8, 1.5, 2, 0.05), stoneMat);
    lintel.position.set(0, 4.85, 15.2);
    lintel.castShadow = true;
    scene.add(lintel);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.16, 1.55), trimMat);
    trim.position.set(0, 4.4, 15.2);
    scene.add(trim);
    const bannerMats = [0x9a3b2e, 0xc9962e].map((c) =>
      new THREE.MeshStandardMaterial({ map: tex('fabric', 1, 2), color: c, roughness: 0.9 }));
    [-1.4, 1.4].forEach((x, i) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 0.06), bannerMats[i % 2]);
      b.position.set(x, 3.55, 15.2);
      scene.add(b);
    });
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
      if (Math.abs(x) < 18.9 && Math.abs(z) < 18.9) return false; // board + dais
      if (Math.abs(x) < 2.6 && z > 12) return false;               // the approach
      return true;
    };
    let ti = 0, fi = 0, guard = 0;
    while ((ti < 170 || fi < 70) && guard++ < 3000) {
      const a = rand() * Math.PI * 2;
      const r = 19.6 + rand() * 9;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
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
          district: districtOf(stallAnchor(s.tile))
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
  // In through the monumental gate on the eastern centre street
  // (x = +2.5), once around the bell plot on its streets, and
  // back out the same way — the circuit follows the grid.
  const caravan = new THREE.Group();
  let caravanT = -1;
  const caravanCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.5, 0, 20.5),
    new THREE.Vector3(2.5, 0, 10),
    new THREE.Vector3(2.5, 0, 2.5),
    new THREE.Vector3(-2.5, 0, 2.5),
    new THREE.Vector3(-2.5, 0, -2.5),
    new THREE.Vector3(2.5, 0, -2.5),
    new THREE.Vector3(2.5, 0, 2.5),
    new THREE.Vector3(2.5, 0, 10),
    new THREE.Vector3(2.5, 0, 20.5)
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
  const crowd = createCrowd({ stallAnchor, gatePos: { x: 0, z: 15.6 }, plazaHalf: 13 });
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
  // the fit box is the BOARD (the mountain city overflows the
  // frame on purpose — backdrop, not subject)
  const fitCorners = [];
  for (const sx of [-BOARD_HALF, BOARD_HALF]) {
    for (const y of [0, 5.5]) {
      for (const sz of [-BOARD_HALF, BOARD_HALF]) {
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
      ? TRIAL * (ndcW / 2.24)
      : TRIAL * (ndcH / 1.92);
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
    // the mountain city lights with the phases too: forge
    // windows burn brighter and the ore veins surface as the
    // lamps come up — the forges carry the night
    if (forgeMat) forgeMat.emissiveIntensity = 0.55 + lightNow.lamp * 1.5;
    if (veinMat) veinMat.emissiveIntensity = 0.35 + lightNow.lamp * 1.05;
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

  // SPATIAL PROOF (v4): every stall stands on its own plot.
  // Reads the LIVE stall groups against layout.js: a stall is
  // in-plot when its group position falls inside plot N's slab;
  // at-centre when it stands exactly on the plot centre (24 of
  // 25 — tile 12 shares its plot with the bell and stands on
  // the plot's south side by design).
  function gridCheck() {
    const tiles = [];
    let inPlot = 0, atCentre = 0;
    for (let t = 0; t < 25; t++) {
      const p = plotOf(t);
      const g = stallGroups[t];
      const entry = {
        tile: t, plot: { x: p.x, z: p.z }, row: p.row, col: p.col,
        quadrant: quadrantOf(t), faceDeg: faceDegOf(t),
        pos: g ? { x: Math.round(g.position.x * 100) / 100, z: Math.round(g.position.z * 100) / 100 } : null,
        inPlot: false, atCentre: false
      };
      if (g) {
        entry.inPlot = Math.abs(g.position.x - p.x) <= PLOT / 2 && Math.abs(g.position.z - p.z) <= PLOT / 2;
        entry.atCentre = Math.abs(g.position.x - p.x) < 0.01 && Math.abs(g.position.z - p.z) < 0.01;
        if (entry.inPlot) inPlot++;
        if (entry.atCentre) atCentre++;
      }
      tiles.push(entry);
    }
    return { inPlot, atCentre, total: 25, tiles };
  }

  // Screen position of a tile's medallion (viewport px) — the
  // markings-readability proof projects every medallion at a
  // named framing and counts what lands readable in frame.
  function medallionScreen(tile) {
    const g = stallGroups[tile];
    const mk = g && g.userData ? g.userData.marking : null;
    if (!mk) return null;
    const v = new THREE.Vector3();
    mk.medallion.getWorldPosition(v);
    return worldScreenPos(v);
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
    gridCheck,
    medallionScreen,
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
