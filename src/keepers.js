import * as THREE from 'three';
import { mulberry32 } from './feed.js';

// Stall-keepers — the Quarry miner figure machinery, re-dressed for
// the market: same low-poly figure, same .skr billboard name tags
// (the soul of the thing — a thing on a screen becomes a reference of
// a real person), same walk-to-work placement law, same selection
// ring + beacon. Differences: an apron in livery colours instead of
// a torso block, a hawking wave instead of a pick swing, and the
// queue is the plaza gate, not a pit rim.

const PALETTE = [
  0xd94f30, 0xe9c46a, 0x2a9d8f, 0x457b9d,
  0x9b5de5, 0xf15bb5, 0x60a561, 0xe07a5f,
  0x3d405b, 0x81b29a, 0xf2cc8f, 0xbc4749
];
const CHARCOAL = 0x33302c;
const SKIN = 0xc98d64;
const APRON = 0xe8dcc0;

function darken(hex, f) {
  const r = Math.round(((hex >> 16) & 255) * f);
  const g = Math.round(((hex >> 8) & 255) * f);
  const b = Math.round((hex & 255) * f);
  return (r << 16) | (g << 8) | b;
}

function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function liveryFor(record) {
  const rand = mulberry32(record.livery_seed);
  const ti = Math.floor(rand() * PALETTE.length);
  const torso = PALETTE[ti];
  let hi = Math.floor(rand() * PALETTE.length);
  if (PALETTE[hi] === torso) hi = (hi + 5) % PALETTE.length;
  const helmet = PALETTE[hi];
  const phase = rand() * Math.PI * 2;
  return { torso, helmet, phase };
}

export function createKeepers(deps) {
  const { stallAnchor, gatePoint } = deps;
  // stallAnchor(tile) -> { x, z, face } where face is the yaw the
  // stall (and a keeper standing at its front) uses.

  const group = new THREE.Group();
  const keepers = [];
  const byId = new Map();
  let clock = 0;

  // Slots around a stall front: keepers working the same pitch fan
  // out across its frontage, centre-out (the Sim City placement law —
  // the population stands where it works, distributed, not clustered).
  const slotOffsets = [];
  {
    const raw = [-0.62, -0.31, 0, 0.31, 0.62];
    const pts = [];
    for (const fz of [0, 0.34]) for (const fx of raw) pts.push({ fx, fz });
    pts.sort((a, b) => (Math.abs(a.fx) + a.fz * 2) - (Math.abs(b.fx) + b.fz * 2));
    for (const p of pts) slotOffsets.push(p);
    for (let i = 0; i < 15; i++) {
      const a = i * 2.399963;
      slotOffsets.push({ fx: Math.cos(a) * 0.85, fz: 0.55 + Math.abs(Math.sin(a)) * 0.3 });
    }
  }

  const matCache = new Map();
  const mat = (hex) => {
    const k = hex >>> 0;
    if (!matCache.has(k)) {
      matCache.set(k, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88, metalness: 0.03 }));
    }
    return matCache.get(k);
  };

  const S = 2.2; // figure scale reference (the Quarry's tile size)
  const geom = {
    leg: new THREE.BoxGeometry(0.045 * S, 0.11 * S, 0.05 * S),
    torso: new THREE.BoxGeometry(0.14 * S, 0.13 * S, 0.07 * S),
    apron: new THREE.BoxGeometry(0.115 * S, 0.105 * S, 0.012 * S),
    arm: new THREE.BoxGeometry(0.035 * S, 0.12 * S, 0.05 * S),
    head: new THREE.BoxGeometry(0.09 * S, 0.09 * S, 0.09 * S),
    band: new THREE.BoxGeometry(0.095 * S, 0.028 * S, 0.095 * S)
  };

  function addBox(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function tagTexture(text, selected) {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 112;
    const g = cv.getContext('2d');
    g.beginPath();
    if (typeof g.roundRect === 'function') g.roundRect(6, 6, 500, 100, 30);
    else g.rect(6, 6, 500, 100);
    g.fillStyle = selected ? 'rgba(34,25,8,0.88)' : 'rgba(10,8,6,0.66)';
    g.fill();
    g.lineWidth = selected ? 5 : 3;
    g.strokeStyle = selected ? 'rgba(232,179,61,0.95)' : 'rgba(232,217,189,0.28)';
    g.stroke();
    let size = 52;
    const font = (s) => `600 ${s}px ui-rounded, "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    g.font = font(size);
    while (g.measureText(text).width > 452 && size > 28) { size -= 4; g.font = font(size); }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = selected ? '#ffd76a' : '#f2ead8';
    g.fillText(text, 256, 60);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function buildFigure(record, index, count) {
    const liv = liveryFor(record);
    const figure = new THREE.Group();
    figure.userData.minerId = record.id;

    addBox(figure, geom.leg, mat(CHARCOAL), -0.035 * S, 0.055 * S, 0);
    addBox(figure, geom.leg, mat(CHARCOAL), 0.035 * S, 0.055 * S, 0);
    addBox(figure, geom.torso, mat(liv.torso), 0, 0.155 * S, 0);
    const apron = addBox(figure, geom.apron, mat(APRON), 0, 0.145 * S, 0.041 * S);
    apron.rotation.x = 0.03;

    const armMat = mat(darken(liv.torso, 0.75));
    addBox(figure, geom.arm, armMat, -0.0875 * S, 0.15 * S, 0);
    // right arm on a pivot — the hawking wave
    const pivot = new THREE.Group();
    pivot.position.set(0.0875 * S, 0.2 * S, 0);
    const armR = new THREE.Mesh(geom.arm, armMat);
    armR.position.y = -0.05 * S;
    pivot.add(armR);
    figure.add(pivot);

    addBox(figure, geom.head, mat(SKIN), 0, 0.255 * S, 0);
    addBox(figure, geom.band, mat(liv.helmet), 0, 0.285 * S, 0);

    const tagName = (record.handle ? String(record.handle) : record.id) + '.skr';
    const tagTexN = tagTexture(tagName, false);
    const tagTexS = tagTexture(tagName, true);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tagTexN, transparent: true, depthWrite: false, opacity: 0.92
    }));
    tag.position.set(0, 1.14 + (index % 4) * 0.15, 0);
    tag.scale.set(1.48, 0.32, 1);
    tag.renderOrder = 1;
    tag.userData.minerId = record.id;
    tag.raycast = () => {};
    figure.add(tag);

    const gp = gatePoint(index, count);
    figure.position.set(gp.x, gp.y, gp.z);
    figure.rotation.y = Math.atan2(-gp.x, -gp.z);

    return {
      id: record.id, record, index, figure, pivot, tag, tagTexN, tagTexS,
      phase: liv.phase,
      homeTile: null, slot: -1,
      state: 'gate',
      walk: null,
      gatePos: new THREE.Vector3(gp.x, gp.y, gp.z)
    };
  }

  function slotWorld(tile, slot) {
    const a = stallAnchor(tile);
    const off = slotOffsets[slot % slotOffsets.length];
    // offsets are in stall-local space: fx across the front, fz out
    // from the counter toward the plaza. Rotate by the stall's facing.
    const sin = Math.sin(a.face), cos = Math.cos(a.face);
    const lx = off.fx, lz = 0.95 + off.fz;
    return new THREE.Vector3(
      a.x + lx * cos + lz * sin,
      0,
      a.z - lx * sin + lz * cos
    );
  }

  function assignSlot(tile, selfId) {
    const used = new Set();
    for (const m of keepers) {
      if (m.id !== selfId && m.homeTile === tile) used.add(m.slot);
    }
    for (let i = 0; i < slotOffsets.length; i++) if (!used.has(i)) return i;
    return slotOffsets.length - 1;
  }

  function setKeepers(records) {
    for (const m of keepers) group.remove(m.figure);
    keepers.length = 0;
    byId.clear();
    records.forEach((record, index) => {
      const m = buildFigure(record, index, records.length);
      keepers.push(m);
      byId.set(m.id, m);
      group.add(m.figure);
    });
  }

  function onDeploy(minerId, tile) {
    const m = byId.get(minerId);
    if (!m || m.homeTile === tile) return;
    m.slot = assignSlot(tile, minerId);
    m.homeTile = tile;
    const target = slotWorld(tile, m.slot);
    const from = m.figure.position.clone();
    const distance = from.distanceTo(target);
    const duration = Math.max(0.3, Math.min(2.4, distance / (1.7 * S)));
    m.state = 'walk';
    m.walk = { from, to: target, t: 0, dur: duration };
  }

  function onRoundReset() {
    const count = keepers.length;
    for (const m of keepers) {
      m.homeTile = null;
      m.slot = -1;
      m.state = 'gate';
      m.walk = null;
      const gp = gatePoint(m.index, count);
      m.gatePos.set(gp.x, gp.y, gp.z);
      m.figure.position.set(gp.x, gp.y, gp.z);
      m.figure.rotation.y = Math.atan2(-gp.x, -gp.z);
    }
  }

  function update(dtSec) {
    clock += dtSec;
    const time = clock;
    for (const m of keepers) {
      if (m.state === 'walk' && m.walk) {
        const w = m.walk;
        w.t += dtSec;
        const progress = w.dur > 0 ? w.t / w.dur : 1;
        if (progress >= 1) {
          m.figure.position.copy(w.to);
          // face out from the stall, toward the customers (the stall's
          // own facing — local +z is the counter front)
          m.figure.rotation.y = stallAnchor(m.homeTile).face;
          m.state = 'work';
          m.walk = null;
        } else {
          m.figure.position.lerpVectors(w.from, w.to, progress);
          m.figure.position.y = Math.abs(Math.sin(progress * Math.PI * 6)) * 0.012 * S;
          const dx = w.to.x - w.from.x;
          const dz = w.to.z - w.from.z;
          m.figure.rotation.y = lerpAngle(m.figure.rotation.y, Math.atan2(dx, dz), Math.min(1, dtSec * 12));
          continue;
        }
      }
      if (m.state === 'work' && m.homeTile !== null) {
        // hawking: a slow wave + a gentle sway, phase-offset per keeper
        const s = Math.sin(time * 1.7 + m.phase);
        m.pivot.rotation.z = -0.5 + Math.max(0, s) * 0.55;
        m.figure.position.y = Math.max(0, Math.sin(time * 2 + m.phase)) * 0.005 * S;
      } else if (m.state === 'gate') {
        m.pivot.rotation.z = 0;
        m.figure.position.y = m.gatePos.y + Math.max(0, Math.sin(time * 2 + m.phase)) * 0.005 * S;
      }
    }
    updateRing();
    updateBeacon(dtSec);
  }

  function snapshot() {
    const out = {};
    for (const m of keepers) if (m.homeTile !== null) out[m.id] = { tile: m.homeTile, slot: m.slot };
    return out;
  }

  // ---- selection ring + beacon (the Quarry's one mechanism) ----
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.17 * S, 0.215 * S, 40),
    new THREE.MeshBasicMaterial({ color: 0xe8b33d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  ring.raycast = () => {};
  group.add(ring);

  // regulars' rings: a quieter, persistent gold ring under each of the
  // viewer's regulars — your people are marked the moment you arrive.
  const regularRingGeo = new THREE.RingGeometry(0.15 * S, 0.185 * S, 32);
  const regularRings = new Map();
  function setRegulars(ids) {
    const want = new Set(ids || []);
    for (const [id, mesh] of regularRings) {
      if (!want.has(id)) { group.remove(mesh); regularRings.delete(id); }
    }
    for (const id of want) {
      if (regularRings.has(id)) continue;
      const mesh = new THREE.Mesh(regularRingGeo, new THREE.MeshBasicMaterial({
        color: 0xe8b33d, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false
      }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.raycast = () => {};
      group.add(mesh);
      regularRings.set(id, mesh);
    }
  }

  let selectedId = null;
  function setSelected(id) {
    selectedId = id || null;
    ring.visible = !!(selectedId && byId.get(selectedId));
    for (const m of keepers) {
      if (!m.tag) continue;
      const sel = m.id === selectedId;
      m.tag.material.map = sel ? m.tagTexS : m.tagTexN;
      m.tag.renderOrder = sel ? 3 : 1;
    }
    if (selectedId) { beaconId = selectedId; beaconT = 0; }
  }

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * S, 0.3 * S, 3.4, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffc85e, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false
    })
  );
  beacon.visible = false;
  beacon.raycast = () => {};
  group.add(beacon);
  let beaconId = null;
  let beaconT = 1;

  function fireBeacon(id) { if (byId.get(id)) { beaconId = id; beaconT = 0; } }

  function updateBeacon(dtSec) {
    if (beaconId === null || beaconT >= 1) { beacon.visible = false; return; }
    const m = byId.get(beaconId);
    if (!m) { beacon.visible = false; return; }
    beaconT = Math.min(1, beaconT + dtSec / 2.4);
    const fade = Math.pow(1 - beaconT, 1.6);
    beacon.visible = fade > 0.01;
    beacon.position.set(m.figure.position.x, m.figure.position.y + 1.7, m.figure.position.z);
    beacon.material.opacity = 0.55 * fade * (0.78 + 0.22 * Math.sin(clock * 22));
    const s = 1 + 0.25 * Math.sin(beaconT * Math.PI);
    beacon.scale.set(s, 1, s);
  }

  function updateRing() {
    if (selectedId) {
      const m = byId.get(selectedId);
      if (!m) ring.visible = false;
      else {
        ring.visible = true;
        ring.position.set(m.figure.position.x, m.figure.position.y + 0.02, m.figure.position.z);
        ring.material.opacity = 0.65 + 0.3 * Math.sin(clock * 3.2);
      }
    }
    for (const [id, mesh] of regularRings) {
      const m = byId.get(id);
      if (!m) { mesh.visible = false; continue; }
      mesh.visible = true;
      mesh.position.set(m.figure.position.x, m.figure.position.y + 0.015, m.figure.position.z);
    }
  }

  function setTagStyle(style) {
    if (!style) return;
    const baseScale = typeof style.scaleF === 'number' ? style.scaleF : 1;
    const baseOpacity = typeof style.opacity === 'number' ? style.opacity : 0.92;
    for (const m of keepers) {
      if (!m.tag) continue;
      m.tag.visible = style.visible !== false;
      const sel = m.id === selectedId;
      const gate = m.state === 'gate';
      const f = baseScale * (sel ? 1.12 : 1) * (gate ? 0.72 : 1);
      m.tag.scale.set(1.48 * f, 0.32 * f, 1);
      m.tag.material.opacity = sel ? 1 : baseOpacity * (gate ? 0.8 : 1);
    }
  }

  const tagV = new THREE.Vector3();
  function pickTag(ndc, camera) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    let best = null, bestDist = Infinity;
    for (const m of keepers) {
      if (!m.tag || !m.tag.visible) continue;
      m.tag.getWorldPosition(tagV);
      const dist = tagV.distanceTo(camera.position);
      tagV.project(camera);
      if (tagV.z > 1 || tagV.z < -1) continue;
      const halfW = (m.tag.scale.x * 0.5) / (dist * tanV * camera.aspect);
      const halfH = (m.tag.scale.y * 0.5) / (dist * tanV);
      if (Math.abs(ndc.x - tagV.x) <= halfW && Math.abs(ndc.y - tagV.y) <= halfH) {
        if (dist < bestDist) { bestDist = dist; best = m.id; }
      }
    }
    return best;
  }

  function figurePosition(id) {
    const m = byId.get(id);
    return m ? m.figure.position : null;
  }

  function tagPosition(id) {
    const m = byId.get(id);
    if (!m || !m.tag) return null;
    return m.tag.getWorldPosition(new THREE.Vector3());
  }

  return {
    group, setKeepers, onDeploy, onRoundReset, update, snapshot,
    setSelected, setRegulars, fireBeacon, figurePosition, tagPosition,
    setTagStyle, pickTag, liveryFor
  };
}
