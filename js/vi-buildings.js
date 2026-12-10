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
  var V = '?v=1c';   // bump whenever the .glb files are re-promoted
  var VARIANTS = {
    artdeco: { url: BASE + 'artdeco-tower.glb' + V, w: 20.0, d: 16.0, h: 71.2 },
    glass:   { url: BASE + 'glass-tower.glb' + V,   w: 22.0, d: 18.0, h: 105.4 },
    midrise: { url: BASE + 'deco-midrise.glb' + V,  w: 19.0, d: 17.0, h: 26.0 },
    lighthouse: { url: BASE + 'lighthouse.glb' + V, w: 26.0, d: 20.0, h: 38.8 },
    marina:     { url: BASE + 'marina.glb' + V,     w: 74.0, d: 3.2,  h: 5.0 },
    bridge:     { url: BASE + 'causeway.glb' + V,   w: 26.0, d: 241.0, h: 12.9 }
  };

  /* Fixed-position landmarks. These are not city blocks — they sit on the shoreline and
     in the water, so they are placed by hand rather than through a reserved slot.
     The sea plane spans z = 355..1055 (vi-world.js), so anything past z = 355 is water. */
  var FIXED = [
    { kind: 'lighthouse', x: -205, z: 425, yaw: 0.35 },
    { kind: 'marina',     x: 150,  z: 392, yaw: 0.0 },
    /* Causeway: built along +Y in Blender, which is -Z in three.js, so yaw = PI turns
       it to run out to sea. The beach ramp lands at z ~337 on sand and the deck runs
       from z = 350 to z = 560 over open water, passing 35 m east of the lighthouse. */
    { kind: 'bridge',     x: -240, z: 350, yaw: Math.PI, noCollide: true }
  ];

  var slots = (typeof window.__viLandmarkSlots !== 'undefined') ? window.__viLandmarkSlots : [];
  if (!slots.length) return;
  if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
    console.warn('vi-buildings: THREE.GLTFLoader missing, landmarks skipped');
    return;
  }

  var loader = new THREE.GLTFLoader();
  if (THREE.DRACOLoader) {
    var dl = window.__viDracoShared();
    dl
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
    if (kind === 'lighthouse') {
      /* The lamp is the whole point of a lighthouse: it has to read as a light source
         from the far end of the beach, so it gets a real emissive and the lantern glass
         picks up a warm tint from it. */
      if (/Lamp/.test(n))       { m.emissive.setHex(0xfff0c0); m.emissiveIntensity = 9.0; m.envMapIntensity = 1.0; }
      else if (/Glass/.test(n)) { m.emissive.setHex(0xffd890); m.emissiveIntensity = 1.6; m.envMapIntensity = 2.2; }
      else if (/Red/.test(n))   { m.emissive.setHex(0x2a0604); m.emissiveIntensity = 0.5; m.envMapIntensity = 2.4; }
      else if (/White/.test(n)) { m.emissive.setHex(0x1c1a18); m.emissiveIntensity = 0.55; m.envMapIntensity = 2.6; }
      else                      { m.emissive.setHex(0x101012); m.emissiveIntensity = 0.4; m.envMapIntensity = 2.2; }
    } else if (kind === 'bridge') {
      /* The causeway is seen almost entirely in silhouette against the sunset, so the
         concrete needs a lift and the lamp heads have to read as real light sources
         from the beach. */
      if (/Lamp/.test(n))      { m.emissive.setHex(0xffdca0); m.emissiveIntensity = 6.0; m.envMapIntensity = 1.0; }
      else if (/Mark/.test(n)) { m.emissive.setHex(0xd8c020); m.emissiveIntensity = 0.8; m.envMapIntensity = 1.6; }
      else if (/Conc/.test(n)) { m.emissive.setHex(0x2a2622); m.emissiveIntensity = 0.75; m.envMapIntensity = 2.8; }
      else if (/Deck/.test(n)) { m.emissive.setHex(0x1a1a1c); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.4; }
      else                     { m.emissive.setHex(0x14161a); m.emissiveIntensity = 0.5; m.envMapIntensity = 2.4; }
    } else if (kind === 'ferris') {
      /* The wheel is the brightest thing on the beach at night, so the neon rings
         carry real emissive and the steel picks up the sunset. */
      if (/Neon2/.test(n))     { m.emissive.setHex(0x30d8ff); m.emissiveIntensity = 6.0; m.envMapIntensity = 1.0; }
      else if (/Neon/.test(n)) { m.emissive.setHex(0xff30a0); m.emissiveIntensity = 6.0; m.envMapIntensity = 1.0; }
      else if (/Glass/.test(n)){ m.emissive.setHex(0x2a3a48); m.emissiveIntensity = 1.2; m.envMapIntensity = 2.4; }
      else if (/White/.test(n)){ m.emissive.setHex(0x22201c); m.emissiveIntensity = 0.7; m.envMapIntensity = 2.8; }
      else if (/Red/.test(n))  { m.emissive.setHex(0x2a0808); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.4; }
      else                     { m.emissive.setHex(0x14161a); m.emissiveIntensity = 0.5; m.envMapIntensity = 2.4; }
    } else if (kind === 'marina') {
      /* Moored boats sit against the sunset, so the camera sees their shadow side almost
         exclusively. Without a lift the whole marina is a black silhouette on black water. */
      if (/Light/.test(n))       { m.emissive.setHex(0xffd8a0); m.emissiveIntensity = 4.0; m.envMapIntensity = 1.2; }
      else if (/Hull/.test(n))   { m.emissive.setHex(0x3a3c44); m.emissiveIntensity = 1.1; m.envMapIntensity = 3.4; }
      else if (/Deck/.test(n))   { m.emissive.setHex(0x2e2418); m.emissiveIntensity = 0.9; m.envMapIntensity = 3.0; }
      else if (/Trim/.test(n))   { m.emissive.setHex(0x3a2608); m.emissiveIntensity = 1.0; m.envMapIntensity = 3.0; }
      else if (/Canvas/.test(n)) { m.emissive.setHex(0x2a2824); m.emissiveIntensity = 0.9; m.envMapIntensity = 2.8; }
      else if (/Glass/.test(n))  { m.emissive.setHex(0x2a3a48); m.emissiveIntensity = 1.4; m.envMapIntensity = 2.6; }
      else                       { m.emissive.setHex(0x1a1a1c); m.emissiveIntensity = 0.7; m.envMapIntensity = 2.6; }
    } else if (kind === 'glass') {
      /* Curtain wall: realistic deep architectural blue-steel tinted glass with crisp
         reflections and refined warm/cool interior lit offices instead of flat pastel slabs. */
      if (/Glass2/.test(n))      { m.color.setHex(0x162c3b).convertSRGBToLinear(); m.roughness = 0.14; m.metalness = 0.72; m.emissive.setHex(0x0d2130); m.emissiveIntensity = 0.65; m.envMapIntensity = 2.0; }
      else if (/Glass/.test(n))  { m.color.setHex(0x102230).convertSRGBToLinear(); m.roughness = 0.12; m.metalness = 0.78; m.emissive.setHex(0x0a1824); m.emissiveIntensity = 0.55; m.envMapIntensity = 2.2; }
      else if (/Lit/.test(n))    { m.color.setHex(0xd8e8f8).convertSRGBToLinear(); m.roughness = 0.25; m.metalness = 0.15; m.emissive.setHex(0xffd7a4); m.emissiveIntensity = 2.1; m.envMapIntensity = 1.2; }
      else                       { m.color.setHex(0x28303b).convertSRGBToLinear(); m.roughness = 0.42; m.metalness = 0.55; m.emissive.setHex(0x10141c); m.emissiveIntensity = 0.4; m.envMapIntensity = 1.9; }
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

  /* ---- placement -------------------------------------------------------
     Landmarks are placed as individual meshes, NOT InstancedMesh. Instancing was
     tried and measured worse: an InstancedMesh has one bounding sphere covering
     every instance, so all 32 landmark primitives are submitted every frame no
     matter where the camera is. As individual meshes three.js frustum-culls them,
     and at a street-level viewpoint only two or three landmarks are in view, so
     the real cost is ~12 draw calls instead of a flat 32. */
  var dummy = new THREE.Object3D();

  function yawFor(slot) {
    /* Deterministic per-slot yaw so the skyline does not look stamped. Slots are
       keyed by their world position, so a reload is identical. Hand-placed
       shoreline landmarks carry an explicit yaw instead. */
    if (typeof slot.yaw === 'number') return slot.yaw;
    var seed = Math.abs(Math.round(slot.x * 73856093 ^ slot.z * 19349663));
    return ((seed % 4) * Math.PI) / 2;
  }

  function registerFootprint(slot) {
    var V = VARIANTS[slot.kind];
    if (!V) return;
    var yaw = yawFor(slot);
    /* The footprint is rotated by 90 deg multiples, so the axis-aligned rect is
       just w/d swapped on odd quarter-turns. Shoreline pieces (lighthouse rock,
       marina pontoon) sit in water the player cannot walk on, so they opt out of
       collision but still show on the minimap. */
    var swap = (Math.round(yaw / (Math.PI / 2)) % 2) === 1;
    var hw = (swap ? V.d : V.w) / 2;
    var hd = (swap ? V.w : V.d) / 2;
    var rect = [slot.x - hw, slot.x + hw, slot.z - hd, slot.z + hd];
    if (!slot.noCollide && typeof cols !== 'undefined' && cols.push) cols.push(rect);
    if (typeof bldRects !== 'undefined' && bldRects.push) bldRects.push(rect);
    if (typeof MAPX !== 'undefined' && MAPX.blds) MAPX.blds.push([rect[0], rect[1], rect[2], rect[3], 'bld']);
  }

  function bakeGltfModel(gltfScene, kind) {
    var meshes = [];
    gltfScene.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    if (typeof window.__viBakeVC === 'function' && meshes.length >= 2) {
      var res = window.__viBakeVC(gltfScene, meshes, function (m, nm) { tuneMaterial(m, nm, kind); }, false);
      if (res.baked) {
        var group = new THREE.Group();
        var bm = new THREE.Mesh(res.baked.geometry, res.baked.material);
        bm.name = 'viLandmark_' + kind;
        bm.castShadow = true; bm.receiveShadow = true; bm.frustumCulled = true;
        bm.userData.kind = 'bld'; bm.userData.__noMerge = true;
        group.add(bm);
        for (var ri = 0; ri < res.rest.length; ri++) {
          var rm = new THREE.Mesh(res.rest[ri].mesh.geometry, res.rest[ri].mat);
          rm.castShadow = true; rm.receiveShadow = true; rm.frustumCulled = true;
          rm.userData.kind = 'bld'; rm.userData.__noMerge = true;
          group.add(rm);
        }
        return { proto: group, drawCalls: 1 + res.rest.length, tris: res.baked.tris };
      }
    }
    return null;
  }

  /* Merge baked city-grid landmarks into 2 spatial world-space chunks (West x<0, East x>=0)
     sharing ONE PropVCAtlas material: collapses ~12 downtown landmark draws into 1-2 draws
     with tight bounding spheres and 100% identical vertex-color PBR + emissive! */
  var pendingGridChunks = { W: [], E: [] };
  var gridChunkMat = null;

  function mergeWorldBaked(items, mat, name) {
    if (!items.length) return;
    var totalV = 0;
    for (var i = 0; i < items.length; i++) {
      var g = items[i].geo;
      totalV += g.index ? g.index.count : g.attributes.position.count;
    }
    var pos = new Float32Array(totalV * 3);
    var nor = new Float32Array(totalV * 3);
    var col = new Float32Array(totalV * 3);
    var aR = new Float32Array(totalV);
    var aM = new Float32Array(totalV);
    var aE = new Float32Array(totalV * 3);
    var aEnv = new Float32Array(totalV);
    var v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    var m4 = new THREE.Matrix4();
    var vo = 0;
    for (var ii = 0; ii < items.length; ii++) {
      var it = items[ii], geo = it.geo;
      dummy.position.set(it.x, it.y || 0, it.z);
      dummy.rotation.set(0, it.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      m4.copy(dummy.matrix);
      nm.getNormalMatrix(m4);
      var P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
      var R = geo.attributes.aRough, M = geo.attributes.aMetal, E = geo.attributes.aEmissive, EV = geo.attributes.aEnvI;
      var I = geo.index;
      var cnt = I ? I.count : P.count;
      for (var k = 0; k < cnt; k++) {
        var vi = I ? I.getX(k) : k;
        v.fromBufferAttribute(P, vi).applyMatrix4(m4);
        pos[vo * 3] = v.x; pos[vo * 3 + 1] = v.y; pos[vo * 3 + 2] = v.z;
        n.fromBufferAttribute(N, vi).applyMatrix3(nm).normalize();
        nor[vo * 3] = n.x; nor[vo * 3 + 1] = n.y; nor[vo * 3 + 2] = n.z;
        col[vo * 3] = C.getX(vi); col[vo * 3 + 1] = C.getY(vi); col[vo * 3 + 2] = C.getZ(vi);
        aR[vo] = R ? R.getX(vi) : 0.7; aM[vo] = M ? M.getX(vi) : 0.1;
        aEnv[vo] = EV ? EV.getX(vi) : 2.0;
        aE[vo * 3] = E ? E.getX(vi) : 0; aE[vo * 3 + 1] = E ? E.getY(vi) : 0; aE[vo * 3 + 2] = E ? E.getZ(vi) : 0;
        vo++;
      }
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setAttribute('aRough', new THREE.BufferAttribute(aR, 1));
    out.setAttribute('aMetal', new THREE.BufferAttribute(aM, 1));
    out.setAttribute('aEmissive', new THREE.BufferAttribute(aE, 3));
    out.setAttribute('aEnvI', new THREE.BufferAttribute(aEnv, 1));
    out.computeBoundingSphere();
    var mesh = new THREE.Mesh(out, mat);
    mesh.name = name;
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.userData.kind = 'bld'; mesh.userData.__noMerge = true;
    scene.add(mesh);
    stats.drawCalls++;
    stats.tris += totalV / 3;
  }

  function placeKind(kind, gltf, list) {
    if (!list.length) return;
    // Bake each landmark variant ONCE into 1 single vertex-color-PBR geometry
    var bakedInfo = bakeGltfModel(gltf.scene, kind);
    var isShoreFixed = (kind === 'lighthouse' || kind === 'marina' || kind === 'bridge');
    // City-grid landmarks with clean 1-mesh PropVCAtlas bakes merge into West/East world chunks (12 -> 2 draws!)
    if (!isShoreFixed && bakedInfo && bakedInfo.drawCalls === 1 && bakedInfo.proto.children.length === 1) {
      var bm = bakedInfo.proto.children[0];
      if (!gridChunkMat) gridChunkMat = bm.material;
      // Sleek illuminated glass skyscraper lobby podium wrap for glass-tower.glb (replaces bare flat ground-floor box!)
      var lobbyMat = null;
      if (kind === 'glass') {
        var lc = document.createElement('canvas'); lc.width = 512; lc.height = 128;
        var lg = lc.getContext('2d');
        lg.fillStyle = '#151c24'; lg.fillRect(0, 0, 512, 128);
        for (var lb = 0; lb < 6; lb++) {
          var lx = lb * (512 / 6) + 5, lw = (512 / 6) - 10;
          var gr = lg.createLinearGradient(0, 26, 0, 124);
          gr.addColorStop(0, '#506f85'); gr.addColorStop(1, '#101b24');
          lg.fillStyle = gr; lg.fillRect(lx, 26, lw, 98);
        }
        lg.fillStyle = '#222b36'; lg.fillRect(0, 0, 512, 24);
        var le = document.createElement('canvas'); le.width = 512; le.height = 128;
        var leg = le.getContext('2d');
        leg.fillStyle = '#000'; leg.fillRect(0, 0, 512, 128);
        for (var lb2 = 0; lb2 < 6; lb2++) {
          var lx2 = lb2 * (512 / 6) + 8, lw2 = (512 / 6) - 16;
          var egr = leg.createLinearGradient(0, 30, 0, 122);
          egr.addColorStop(0, 'rgba(255,222,168,0.82)');
          egr.addColorStop(0.45, 'rgba(225,175,115,0.42)');
          egr.addColorStop(1, 'rgba(65,48,38,0.18)');
          leg.fillStyle = egr; leg.fillRect(lx2, 30, lw2, 92);
          leg.fillStyle = 'rgba(255,244,218,0.95)'; leg.fillRect(lx2 + 4, 34, lw2 - 8, 5);
        }
        leg.fillStyle = '#5ee8ff'; leg.fillRect(16, 12, 480, 4);
        var lTex = new THREE.CanvasTexture(lc); lTex.encoding = THREE.sRGBEncoding; lTex.wrapS = lTex.wrapT = THREE.RepeatWrapping;
        var eTex = new THREE.CanvasTexture(le); eTex.encoding = THREE.sRGBEncoding; eTex.wrapS = eTex.wrapT = THREE.RepeatWrapping;
        lobbyMat = new THREE.MeshStandardMaterial({
          map: lTex, emissiveMap: eTex, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.25,
          roughness: 0.22, metalness: 0.45, envMapIntensity: 1.4
        });
      }
      var lobbyGeo = null;
      if (kind === 'glass') {
        bm.geometry.computeBoundingBox();
        var lbb = bm.geometry.boundingBox;
        var lbw = lbb ? (lbb.max.x - lbb.min.x) + 0.45 : 22.8;
        var lbd = lbb ? (lbb.max.z - lbb.min.z) + 0.45 : 18.8;
        lobbyGeo = new THREE.BoxGeometry(lbw, 6.2, lbd);
      }
      var lobbyIM = (kind === 'glass' && lobbyMat) ? new THREE.InstancedMesh(lobbyGeo, lobbyMat, list.length) : null;
      for (var n = 0; n < list.length; n++) {
        var slot = list[n];
        var sideKey = slot.x < 0 ? 'W' : 'E';
        var yw = yawFor(slot);
        pendingGridChunks[sideKey].push({ geo: bm.geometry, x: slot.x, y: slot.y || 0, z: slot.z, yaw: yw });
        if (lobbyIM) {
          dummy.position.set(slot.x, (slot.y || 0) + 3.1, slot.z);
          dummy.rotation.set(0, yw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          lobbyIM.setMatrixAt(n, dummy.matrix);
        }
        registerFootprint(slot);
        stats.landmarks++;
        placed++;
      }
      if (lobbyIM) {
        lobbyIM.name = 'viLandmarkGlassLobbies';
        lobbyIM.instanceMatrix.needsUpdate = true;
        lobbyIM.receiveShadow = true; lobbyIM.castShadow = false; lobbyIM.frustumCulled = false;
        lobbyIM.userData.kind = 'bld'; lobbyIM.userData.__noMerge = true;
        scene.add(lobbyIM);
        stats.drawCalls++;
      }
      return;
    }
    for (var n = 0; n < list.length; n++) {
      var slot = list[n];
      var root;
      if (bakedInfo) {
        root = bakedInfo.proto.clone(true);
        stats.drawCalls += bakedInfo.drawCalls;
        stats.tris += bakedInfo.tris;
      } else {
        root = gltf.scene.clone(true);
        root.traverse(function (o) {
          if (!o.isMesh) return;
          o.castShadow = true; o.receiveShadow = true; o.frustumCulled = true;
          o.userData.kind = 'bld'; o.userData.__noMerge = true;
          var mats = Array.isArray(o.material) ? o.material : [o.material];
          for (var i = 0; i < mats.length; i++) tuneMaterial(mats[i], o.name, kind);
          stats.drawCalls++;
          var g = o.geometry;
          stats.tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
        });
      }
      root.userData.__noMerge = true;
      root.position.set(slot.x, slot.y || 0, slot.z);
      root.rotation.y = yawFor(slot);
      root.updateMatrixWorld(true);
      root.traverse(function (o) { o.updateMatrix(); o.matrixAutoUpdate = false; });
      scene.add(root);
      registerFootprint(slot);
      stats.landmarks++;
      placed++;
    }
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

  /* ---- Ferris wheel -----------------------------------------------------
     Composite landmark in three parts so the cabins stay upright:
       ferris-base.glb     legs, hub housing, boarding deck, ticket booth
       ferris-rotor.glb    two rims, 16 spokes, neon rings, 16 hangers
       ferris-gondola.glb  one cabin, instanced 16 times

     The wheel is built in Blender's XZ plane, which becomes three.js XY after the
     Y-up conversion, so the axle runs along Z and the wheel spins about Z. The
     rotor model carries the hub at y = 26, so it is offset down by that much
     inside a group placed at hub height — otherwise it orbits the ground. */
  var FERRIS = { x: -85, z: 300, yaw: 0, hubY: 26.0, radius: 22.0, cabins: 16 };
  var ferris = { rotor: null, cabins: [], spin: 0.055 };

  function buildFerris(baseGltf, rotorGltf, gondolaGltf) {
    function prep(root, kind) {
      root.userData.__noMerge = true;
      root.traverse(function (o) {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        o.userData.kind = 'bld';
        o.userData.__noMerge = true;
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        for (var i = 0; i < mats.length; i++) tuneMaterial(mats[i], o.name, kind);
        stats.drawCalls++;
        var g = o.geometry;
        stats.tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      });
      return root;
    }

    var baseBaked = bakeGltfModel(baseGltf.scene, 'ferris');
    var base = baseBaked ? baseBaked.proto : prep(baseGltf.scene.clone(true), 'ferris');
    if (baseBaked) { stats.drawCalls += baseBaked.drawCalls; stats.tris += baseBaked.tris; }
    base.position.set(FERRIS.x, 0, FERRIS.z);
    base.rotation.y = FERRIS.yaw;
    base.updateMatrixWorld(true);
    base.traverse(function (o) { o.updateMatrix(); o.matrixAutoUpdate = false; });
    scene.add(base);

    var rotor = new THREE.Group();
    rotor.position.set(FERRIS.x, FERRIS.hubY, FERRIS.z);
    rotor.rotation.y = FERRIS.yaw;
    var rotorBaked = bakeGltfModel(rotorGltf.scene, 'ferris');
    var rotorModel = rotorBaked ? rotorBaked.proto : prep(rotorGltf.scene.clone(true), 'ferris');
    if (rotorBaked) { stats.drawCalls += rotorBaked.drawCalls; stats.tris += rotorBaked.tris; }
    rotorModel.position.y = -FERRIS.hubY;   // spin about the hub, not the ground
    rotor.add(rotorModel);
    scene.add(rotor);
    ferris.rotor = rotor;

    /* Bake all 5 gondola primitives into ONE vertex-color-PBR InstancedMesh (5 -> 1 draw call)
       with a tight bounding sphere at the Ferris wheel so it frustum-culls to 0 downtown! */
    var cabMeshes = [];
    gondolaGltf.scene.traverse(function (o) { if (o.isMesh) cabMeshes.push(o); });
    var cabBaked = (typeof window.__viBakeVC === 'function' && cabMeshes.length)
      ? window.__viBakeVC(gondolaGltf.scene, cabMeshes, function (m, nm) { tuneMaterial(m, nm, 'ferris'); }, true)
      : null;
    if (cabBaked && cabBaked.baked) {
      var cg = cabBaked.baked.geometry;
      cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(FERRIS.x, FERRIS.hubY, FERRIS.z), FERRIS.radius + 6);
      var cim = new THREE.InstancedMesh(cg, cabBaked.baked.material, FERRIS.cabins);
      cim.castShadow = true; cim.receiveShadow = true; cim.frustumCulled = true;
      cim.userData.kind = 'bld'; cim.userData.__noMerge = true;
      cim.name = 'viFerrisCabin_0';
      scene.add(cim);
      ferris.cabins.push(cim);
      stats.drawCalls++;
      stats.tris += cabBaked.baked.tris * FERRIS.cabins;
    } else {
      for (var mi = 0; mi < cabMeshes.length; mi++) {
        var src = cabMeshes[mi];
        var mat = src.material.clone();
        tuneMaterial(mat, src.name || mat.name || '', 'ferris');
        var gClone = src.geometry.clone();
        gClone.boundingSphere = new THREE.Sphere(new THREE.Vector3(FERRIS.x, FERRIS.hubY, FERRIS.z), FERRIS.radius + 6);
        var im = new THREE.InstancedMesh(gClone, mat, FERRIS.cabins);
        im.castShadow = true; im.receiveShadow = true; im.frustumCulled = true;
        im.userData.kind = 'bld'; im.userData.__noMerge = true;
        im.name = 'viFerrisCabin_' + mi;
        scene.add(im);
        ferris.cabins.push(im);
        stats.drawCalls++;
        var g = src.geometry;
        stats.tris += (g.index ? g.index.count / 3 : g.attributes.position.count / 3) * FERRIS.cabins;
      }
    }

    /* Collision footprint for the boarding deck only — the wheel itself is 48 m
       up and the player walks under it. */
    var rect = [FERRIS.x - 13, FERRIS.x + 13, FERRIS.z - 5, FERRIS.z + 5];
    if (typeof cols !== 'undefined' && cols.push) cols.push(rect);
    if (typeof bldRects !== 'undefined' && bldRects.push) bldRects.push(rect);
    if (typeof MAPX !== 'undefined' && MAPX.blds) MAPX.blds.push([rect[0], rect[1], rect[2], rect[3], 'bld']);

    stats.landmarks++;
    placed++;
    console.log('vi-buildings: ferris wheel at ' + FERRIS.x + ',' + FERRIS.z +
      ' (' + FERRIS.cabins + ' cabins, ' + FERRIS.radius + ' m radius)');
  }

  /* Spin the wheel and keep the cabins upright — skip per-frame GPU upload when far away (>340m). */
  var ferrisDummy = new THREE.Object3D();
  var ferrisInitDone = false;
  var ferrisPrev = window.__viceTick;
  window.__viceTick = function (dt, tm) {
    if (ferrisPrev) { try { ferrisPrev(dt, tm); } catch (e) { console.warn(e); } }
    if (!ferris.rotor) return;
    ferris.rotor.rotation.z -= dt * ferris.spin;
    if (ferrisInitDone && typeof cam !== 'undefined' && cam) {
      var dx = cam.position.x - FERRIS.x, dz = cam.position.z - FERRIS.z;
      if (dx * dx + dz * dz > 340 * 340) return;
    }
    ferrisInitDone = true;
    var a0 = ferris.rotor.rotation.z;
    for (var m = 0; m < ferris.cabins.length; m++) {
      var im = ferris.cabins[m];
      for (var i = 0; i < FERRIS.cabins; i++) {
        var a = a0 + (i / FERRIS.cabins) * Math.PI * 2;
        ferrisDummy.position.set(
          FERRIS.x + Math.cos(a) * FERRIS.radius,
          FERRIS.hubY + Math.sin(a) * FERRIS.radius - 1.75,
          FERRIS.z
        );
        ferrisDummy.rotation.set(0, FERRIS.yaw, 0);
        ferrisDummy.scale.set(1, 1, 1);
        ferrisDummy.updateMatrix();
        im.setMatrixAt(i, ferrisDummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  };

  /* ---- load ------------------------------------------------------------- */
  var all = slots.concat(FIXED);
  var kinds = {};
  for (var i = 0; i < all.length; i++) kinds[all[i].kind] = true;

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

  var landmarksDone = false, ferrisDone = false;
  Promise.all(pending).then(function () {
    for (var kind in kinds) {
      if (!kinds.hasOwnProperty(kind)) continue;
      var list = all.filter(function (s) { return s.kind === kind; });
      if (loaded[kind]) placeKind(kind, loaded[kind], list);
      else for (var f = 0; f < list.length; f++) fallback(list[f]);
    }
    if (gridChunkMat) {
      mergeWorldBaked(pendingGridChunks.W, gridChunkMat, 'viLandmarks_W');
      mergeWorldBaked(pendingGridChunks.E, gridChunkMat, 'viLandmarks_E');
    }
    if (typeof window.__viFreezeStatic === 'function') { try { window.__viFreezeStatic(); } catch (e) {} }
    if (window.__viPerf && __viPerf.rewarmTextures) { try { __viPerf.rewarmTextures(); } catch (e) {} } // Round-3: async textures upload on budget, not first-sight
    landmarksDone = true;
    console.log(
      'vi-buildings: ' + stats.landmarks + '/' + all.length + ' landmarks, ' +
      stats.drawCalls + ' draw calls, ' + Math.round(stats.tris) + ' tris' +
      (stats.failed ? ', ' + stats.failed + ' fallback' : '')
    );
  });

  /* The Ferris wheel is a composite of three GLBs, so it loads separately from the
     single-GLB landmark path above. */
  var ferrisParts = {};
  var ferrisPending = ['base', 'rotor', 'gondola'].map(function (part) {
    return new Promise(function (resolve) {
      loader.load(
        BASE + 'ferris-' + part + '.glb' + V,
        function (gltf) { ferrisParts[part] = gltf; resolve(part); },
        undefined,
        function (err) { console.warn('vi-buildings: ferris-' + part + ' failed', err); resolve(null); }
      );
    });
  });
  Promise.all(ferrisPending).then(function () {
    if (ferrisParts.base && ferrisParts.rotor && ferrisParts.gondola) {
      buildFerris(ferrisParts.base, ferrisParts.rotor, ferrisParts.gondola);
    }
    ferrisDone = true;
  });

  window.__viBuildings = {
    isReady: function () { return landmarksDone && ferrisDone; },
    getStats: function () { return stats; },
    slots: slots,
    fixed: FIXED,
    variants: VARIANTS
  };
})();
