/* ============================================================================
   VI BUILDINGS · T1-2 Modular Building Kit
   ----------------------------------------------------------------------------
   Authored, game-ready landmark towers that replace the generic box towers in
   six reserved city slots (see LANDMARK_SLOTS in game.html).

   Assets (Blender 5.3 -> glTF -> tools/optimize-asset.mjs promotion gate):
     assets/models/artdeco-tower.glb   20 x 16 x 71 m, 4,848 tris, 2 prims
     assets/models/glass-tower.glb     22 x 18 x 105 m, 7,884 tris, 2 prims
     assets/models/deco-midrise.glb    19 x 17 x 26 m, 2,256 tris, 3 prims

   Why this module exists rather than more procedural boxes:
     The generic towers are single BoxGeometry meshes with a tiled facade texture.
     They read as flat slabs at street level because they have no depth: no window
     reveals, no cornices, no setbacks, no silhouette. These three models carry
     real recessed window openings (0.6 m reveals), stepped art-deco crowns,
     brass banding and a lit-window mix, which is what makes a skyline read as a
     city instead of a bar chart.

   Budget: 6 landmarks x 2-3 primitives = 14 draw calls total for the whole map.
   That is cheaper than the 6 generic towers they replace (each was 1 mesh + a
   podium + 1-4 AC units + antenna + neon band = 4-8 draw calls each).

   Loaded asynchronously AFTER vi-perf.js has run its static batcher, so these
   meshes are never merged into a static chunk. They are added to `cols` and
   `bldRects` so collision and the minimap pick them up immediately.
   ========================================================================== */
(function () {
  'use strict';

  var BASE = 'assets/models/';
  var V = '?v=1b';   // bump whenever the .glb files are re-promoted
  var VARIANTS = {
    artdeco: { url: BASE + 'artdeco-tower.glb' + V, w: 20.0, d: 16.0, h: 71.2 },
    glass:   { url: BASE + 'glass-tower.glb' + V,   w: 22.0, d: 18.0, h: 105.4 },
    midrise: { url: BASE + 'deco-midrise.glb' + V,  w: 19.0, d: 17.0, h: 26.0 }
  };

  var slots = (typeof window.__viLandmarkSlots !== 'undefined') ? window.__viLandmarkSlots : [];
  if (!slots.length) return;
  if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
    console.warn('vi-buildings: THREE.GLTFLoader missing, landmarks skipped');
    return;
  }

  var loader = new THREE.GLTFLoader();
  if (THREE.DRACOLoader) {
    var dl = new THREE.DRACOLoader();
    dl.setDecoderPath('assets/vendor/three/draco/');
    loader.setDRACOLoader(dl);
  }

  var loaded = {};
  var placed = 0;
  var stats = { landmarks: 0, drawCalls: 0, tris: 0, failed: 0 };

  /* ---- material hygiene -------------------------------------------------
     The promotion gate runs with --no-palette so every authored material survives
     as its own primitive. What it cannot do is know about this scene's lighting:
     the city sits at dusk with a low warm sun, so any face pointing away from the
     sun gets only the HDRI fill and reads almost black. The generic towers hide
     that behind emissive window textures; these authored models have real stone,
     so the shadow side needs a lift or the landmark disappears into the skyline.
     Values below were tuned by eye against reports/screenshots/lm-artdeco-v*.png. */
  function tuneMaterial(m, meshName, kind) {
    if (!m) return;
    var n = meshName || '';
    if (kind === 'glass') {
      /* Curtain wall: at dusk a dark-teal glass slab is indistinguishable from a
         black box, so the facade itself carries a faint interior glow and the
         scattered lit floors burn cool white. */
      if (/Glass2/.test(n))      { m.emissive.setHex(0x2a4a58); m.emissiveIntensity = 1.5; m.envMapIntensity = 2.4; }
      else if (/Glass/.test(n))  { m.emissive.setHex(0x1a3040); m.emissiveIntensity = 1.2; m.envMapIntensity = 2.4; }
      else if (/Lit/.test(n))    { m.emissive.setHex(0xcfe4ff); m.emissiveIntensity = 3.0; m.envMapIntensity = 1.4; }
      else                       { m.emissive.setHex(0x14161a); m.emissiveIntensity = 0.5; m.envMapIntensity = 2.4; }
    } else if (/Limestone|Trim|Wall/.test(n)) {
      m.envMapIntensity = 2.6;          // pull more sky into the shadow side
      m.emissive.setHex(0x2a2118);      // faint warm bounce, not a glow
      m.emissiveIntensity = 0.55;
      if (m.roughness > 0.85) m.roughness = 0.85;
    } else if (/Lit|Neon/.test(n)) {
      m.emissive.setHex(0xffb060);      // lit windows read as warm interior light
      m.emissiveIntensity = 2.4;
      m.envMapIntensity = 1.4;
    } else if (/Brass/.test(n)) {
      m.envMapIntensity = 2.2;
      m.emissive.setHex(0x1a1004);
      m.emissiveIntensity = 0.4;
    } else {
      m.envMapIntensity = 2.0;          // glass / mullions / spandrels
    }
    m.dithering = true;
    m.needsUpdate = true;
  }

  function prepare(root, kind) {
    /* __noMerge keeps the static batcher (vi-perf.js isSkipped) from folding these
       meshes into a shared static chunk. Without it the batcher swallows 4 of the 5
       primitives and re-shades the survivors through its vertex-colour path, which
       turned the limestone tower into a dark grey slab. 36 draw calls is a fair price
       for six authored landmarks that actually read as architecture. */
    root.userData.__noMerge = true;
    root.traverse(function (o) {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = true;
      o.userData.kind = 'bld';
      o.userData.__noMerge = true;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < mats.length; i++) tuneMaterial(mats[i], o.name, kind);
    });
    return root;
  }

  function place(slot, gltf) {
    var V = VARIANTS[slot.kind];
    if (!V) return;

    var root = prepare(gltf.scene.clone(true), slot.kind);

    /* Deterministic per-slot yaw so the skyline does not look stamped.
       Slots are keyed by their world position, so a reload is identical. */
    var seed = Math.abs(Math.round(slot.x * 73856093 ^ slot.z * 19349663));
    var yaw = ((seed % 4) * Math.PI) / 2;

    root.position.set(slot.x, 0, slot.z);
    root.rotation.y = yaw;
    scene.add(root);

    /* Collision + minimap. The footprint is rotated by 90 deg multiples, so the
       axis-aligned rect is just w/d swapped on odd quarter-turns. */
    var swap = (Math.round(yaw / (Math.PI / 2)) % 2) === 1;
    var hw = (swap ? V.d : V.w) / 2;
    var hd = (swap ? V.w : V.d) / 2;
    var rect = [slot.x - hw, slot.x + hw, slot.z - hd, slot.z + hd];
    if (typeof cols !== 'undefined' && cols.push) cols.push(rect);
    if (typeof bldRects !== 'undefined' && bldRects.push) bldRects.push(rect);
    if (typeof MAPX !== 'undefined' && MAPX.blds) MAPX.blds.push([rect[0], rect[1], rect[2], rect[3], 'bld']);

    /* Count what we actually added so __viBuildings.getStats() is honest. */
    root.traverse(function (o) {
      if (!o.isMesh) return;
      stats.drawCalls += Array.isArray(o.material) ? o.material.length : 1;
      var g = o.geometry;
      if (g && g.index) stats.tris += g.index.count / 3;
      else if (g && g.attributes.position) stats.tris += g.attributes.position.count / 3;
    });
    stats.landmarks++;
    placed++;
  }

  /* ---- fallback ---------------------------------------------------------
     If a GLB 404s or Draco fails, drop a plain box in the slot so the city
     still has a building there instead of a hole in the block. */
  function fallback(slot) {
    var V = VARIANTS[slot.kind] || { w: 20, d: 16, h: 40 };
    var mat = (typeof std === 'function')
      ? std({ color: 0x6b6470, roughness: 0.8, metalness: 0.1 })
      : new THREE.MeshStandardMaterial({ color: 0x6b6470, roughness: 0.8 });
    var m = new THREE.Mesh(new THREE.BoxGeometry(V.w, V.h, V.d), mat);
    m.position.set(slot.x, V.h / 2, slot.z);
    m.castShadow = m.receiveShadow = true;
    m.userData.kind = 'bld';
    scene.add(m);
    var rect = [slot.x - V.w / 2, slot.x + V.w / 2, slot.z - V.d / 2, slot.z + V.d / 2];
    if (typeof cols !== 'undefined' && cols.push) cols.push(rect);
    if (typeof bldRects !== 'undefined' && bldRects.push) bldRects.push(rect);
    stats.failed++;
  }

  /* ---- load ------------------------------------------------------------- */
  var kinds = {};
  for (var i = 0; i < slots.length; i++) kinds[slots[i].kind] = true;

  var pending = Object.keys(kinds).map(function (kind) {
    return new Promise(function (resolve) {
      loader.load(
        VARIANTS[kind].url,
        function (gltf) { loaded[kind] = gltf; resolve(kind); },
        undefined,
        function (err) { console.warn('vi-buildings: ' + kind + ' failed', err); resolve(null); }
      );
    });
  });

  Promise.all(pending).then(function () {
    for (var s = 0; s < slots.length; s++) {
      var slot = slots[s];
      if (loaded[slot.kind]) place(slot, loaded[slot.kind]);
      else fallback(slot);
    }
    console.log(
      'vi-buildings: ' + stats.landmarks + '/' + slots.length + ' landmarks, ' +
      stats.drawCalls + ' draw calls, ' + Math.round(stats.tris) + ' tris' +
      (stats.failed ? ', ' + stats.failed + ' fallback' : '')
    );
  });

  window.__viBuildings = {
    getStats: function () { return stats; },
    slots: slots,
    variants: VARIANTS
  };
})();
