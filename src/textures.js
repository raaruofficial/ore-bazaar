import * as THREE from 'three';

// Real texture maps for every surface class — owner directive
// 2026-12-05: "I need everything to have real textures." All maps
// are CC0 (ambientCG), loaded from public/textures/ (vite copies
// them to dist/textures/). The estate's no-external-textures
// default is relaxed for this build by the owner's direct word —
// the same situational ruling he gave the Quarry world.
//
//   wood     Wood062          stall frames, counters, crates
//   dirt     Ground031        dirt lanes and paths
//   rock     Rock037          fountain + tower stone trim
//   metal    MetalPlates013   bell, tills, fittings
//   cobble   PavingStones128  street + plaza circle paving
//   grass    Grass001         the green around the town
//   plaster  Plaster001       shopfront + house walls
//   roof     RoofingTiles012A terracotta roofs (012A is the red
//            clay set; 013A proved to be charcoal slate — checked
//            pixel-by-pixel before adoption, not by name)
//   fabric   Fabric030        awnings, banners, livery cloth
//   leaves   Ground106        tree canopies (leafy mass)
//
// A texture that fails to load leaves the material's colour — the
// Quarry world's discipline: texture is the look, colour is the
// safety net, never the other way round.

const FILES = {
  wood: 'wood.jpg',
  dirt: 'dirt.jpg',
  rock: 'rock.jpg',
  metal: 'metal.jpg',
  cobble: 'cobble.jpg',
  grass: 'grass.jpg',
  plaster: 'plaster.jpg',
  roof: 'roof.jpg',
  fabric: 'fabric.jpg',
  leaves: 'leaves.jpg'
};

const cache = new Map();

export function tex(name, repeatX = 1, repeatY = 1) {
  const key = name + '|' + repeatX + '|' + repeatY;
  if (cache.has(key)) return cache.get(key);
  const url = import.meta.env.BASE_URL + 'textures/' + FILES[name];
  const t = new THREE.TextureLoader().load(url);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}
