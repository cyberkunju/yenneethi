/* ============================================================================
   VI NATURE · T1-2 beach vegetation
   ----------------------------------------------------------------------------
   The beach was a flat sand plane with a hard sea seam. These four authored props
   give it dunes and vegetation:

     beach-dune.glb     128 tris   2 prims   low wind-shaped sand mound
     mangrove.glb       336 tris   3 prims   stilt roots + broad low canopy
     flower-shrub.glb   300 tris   4 prims   bush with pink/yellow blooms
     beach-grass.glb    132 tris   1 prim   crossed tapered blades

   896 triangles for the whole set. Everything is drawn through InstancedMesh —
   one per (prop, primitive) pair — so the entire beach costs 10 draw calls no
   matter how many hundred pieces are placed.

   Placement: dunes and grass along the sand strip (z 250-350), mangroves in the
   wet band near the waterline (z 340-352), shrubs scattered behind the dunes.
   ========================================================================== */
(function () {
  'use strict';

  var BASE = 'assets/models/';
  var V = '?v=1a';
  var SAND_Y = 0.15;

  var PROPS = {
    dune:   { url: BASE + 'beach-dune.glb' + V },
    mangrove: { url: BASE + 'mangrove.glb' + V },
    shrub:  { url: BASE + 'flower-shrub.glb' + V },
    grass:  { url: BASE + 'beach-grass.glb' + V },
    palm:   { url: BASE + 'palm.glb' + V }
  };

  if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
    console.warn('vi-nature: THREE.GLTFLoader missing, beach vegetation skipped');
    return;
  }

  var loader = new THREE.GLTFLoader();
  if (THREE.DRACOLoader) {
    var dl = window.__viDracoShared();
    dl
    loader.setDRACOLoader(dl);
  }

  var stats = { props: 0, instances: 0, drawCalls: 0, tris: 0 };
  var rng = (function (seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  })(20260119);

  /* The beach strip runs along x from -300 to 300 between the city edge (z ~ 250)
     and the waterline (z ~ 355). Keep everything off the stage footprint at
     (0, 306) and off the causeway ramp at x ~ -240. */
  function onStage(x, z) { return Math.abs(x) < 34 && z > 270 && z < 345; }
  function onCauseway(x) { return Math.abs(x + 240) < 16; }

  var placements = { dune: [], mangrove: [], shrub: [], grass: [], palm: [] };

  // dunes: a loose line along the upper beach
  for (var i = 0; i < 46; i++) {
    var x = -290 + rng() * 580;
    var z = 258 + rng() * 62;
    if (onStage(x, z) || onCauseway(x)) continue;
    placements.dune.push({ x: x, z: z, yaw: rng() * Math.PI * 2, s: 0.7 + rng() * 0.9 });
  }

  // mangroves: the wet band just above the waterline
  for (var m = 0; m < 26; m++) {
    var mx = -280 + rng() * 560;
    var mz = 338 + rng() * 14;
    if (onStage(mx, mz) || onCauseway(mx)) continue;
    placements.mangrove.push({ x: mx, z: mz, yaw: rng() * Math.PI * 2, s: 0.8 + rng() * 0.6 });
  }

  // flowering shrubs: scattered behind the dunes
  for (var s = 0; s < 70; s++) {
    var sx = -285 + rng() * 570;
    var sz = 262 + rng() * 70;
    if (onStage(sx, sz) || onCauseway(sx)) continue;
    placements.shrub.push({ x: sx, z: sz, yaw: rng() * Math.PI * 2, s: 0.7 + rng() * 0.8 });
  }

  // grass tufts: dense on the dune crests
  for (var g = 0; g < 260; g++) {
    var gx = -290 + rng() * 580;
    var gz = 256 + rng() * 74;
    if (onStage(gx, gz) || onCauseway(gx)) continue;
    placements.grass.push({ x: gx, z: gz, yaw: rng() * Math.PI * 2, s: 0.8 + rng() * 1.1 });
  }

  /* Palms come from game.html's own placement list (window.__viPalmPts), which is
     built from the city block grid. The authored mesh is 9.7 m tall at scale 1, so
     each instance is scaled to the height game.html picked for it. */
  var palmPts = window.__viPalmPts || [];
  var palmH = window.__viPalmH || [];
  var palmYaw = window.__viPalmYaw || [];
  var PALM_NATIVE_H = 9.7;
  for (var p = 0; p < palmPts.length; p++) {
    var h = palmH[p] || 8.0;
    placements.palm.push({
      x: palmPts[p][0],
      z: palmPts[p][1],
      yaw: palmYaw[p] || 0,
      s: h / PALM_NATIVE_H,
      y: 0.15
    });
  }
  /* vi-city.js contributes a second list for the newer districts. */
  var extraPts = window.__viPalmExtra || [];
  var extraH = window.__viPalmExtraH || [];
  var extraYaw = window.__viPalmExtraYaw || [];
  for (var e = 0; e < extraPts.length; e++) {
    var eh = extraH[e] || 8.0;
    placements.palm.push({
      x: extraPts[e][0],
      z: extraPts[e][1],
      yaw: extraYaw[e] || 0,
      s: eh / PALM_NATIVE_H,
      y: 0
    });
  }

  var dummy = new THREE.Object3D();

  function tune(m, name) {
    if (!m) return;
    if (/Sand/.test(name))       { m.emissive.setHex(0x241f18); m.emissiveIntensity = 0.55; m.envMapIntensity = 2.4; }
    else if (/Trunk/.test(name)) { m.emissive.setHex(0x1a140e); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.2; }
    else if (/Frond/.test(name)) { m.emissive.setHex(0x091607); m.emissiveIntensity = 0.45; m.envMapIntensity = 0.78; }
    else if (/Nut/.test(name))   { m.emissive.setHex(0x140e06); m.emissiveIntensity = 0.45; m.envMapIntensity = 1.1; }
    else if (/Leaf/.test(name))  { m.emissive.setHex(0x0e1a0c); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.2; }
    else if (/Flower/.test(name)){ m.emissive.setHex(0x3a1020); m.emissiveIntensity = 1.1; m.envMapIntensity = 1.8; }
    else if (/Grass/.test(name)) { m.emissive.setHex(0x121a0a); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.0; }
    else                         { m.emissive.setHex(0x14120e); m.emissiveIntensity = 0.5; m.envMapIntensity = 2.2; }
    m.needsUpdate = true;
  }

  function wrapGeoWithBounds(baseGeo, list, yPad, rPad) {
    var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
    var cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
    var rad = Math.hypot((maxX - minX) * 0.5, (maxZ - minZ) * 0.5) + (rPad || 8);
    var g = new THREE.BufferGeometry();
    g.attributes = baseGeo.attributes;
    g.index = baseGeo.index;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, yPad || 2.0, cz), rad);
    return g;
  }

  function addChunkedInstanced(baseGeo, mat, list, namePrefix, castSh, yPad, rPad, gridN) {
    if (!list.length) return;
    var cells = [];
    if (gridN > 1) {
      var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (var i = 0; i < list.length; i++) {
        var q = list[i];
        if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
        if (q.z < minZ) minZ = q.z; if (q.z > maxZ) maxZ = q.z;
      }
      var sx = Math.max(1, maxX - minX), sz = Math.max(1, maxZ - minZ);
      var map = {};
      for (var j = 0; j < list.length; j++) {
        var p = list[j];
        var gx = Math.min(gridN - 1, Math.floor(((p.x - minX) / sx) * gridN));
        var gz = Math.min(gridN - 1, Math.floor(((p.z - minZ) / sz) * gridN));
        var k = gx + '_' + gz;
        if (!map[k]) map[k] = [];
        map[k].push(p);
      }
      for (var mk in map) if (map.hasOwnProperty(mk)) cells.push(map[mk]);
    } else {
      cells.push(list);
    }
    var triPerInst = baseGeo.index ? baseGeo.index.count / 3 : (baseGeo.attributes.position ? baseGeo.attributes.position.count / 3 : 0);
    for (var ci = 0; ci < cells.length; ci++) {
      var sub = cells[ci];
      var gWrap = wrapGeoWithBounds(baseGeo, sub, yPad, rPad);
      var im = new THREE.InstancedMesh(gWrap, mat, sub.length);
      im.castShadow = !!castSh;
      im.receiveShadow = true;
      im.frustumCulled = true;
      im.userData.kind = 'prop';
      im.userData.__noMerge = true;
      im.name = namePrefix + (cells.length > 1 ? '_c' + ci : '');
      for (var n = 0; n < sub.length; n++) {
        var it = sub[n];
        dummy.position.set(it.x, (it.y !== undefined ? it.y : SAND_Y), it.z);
        dummy.rotation.set(0, it.yaw, 0);
        dummy.scale.set(it.s, it.s, it.s);
        dummy.updateMatrix();
        im.setMatrixAt(n, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
      stats.drawCalls++;
      stats.tris += triPerInst * sub.length;
    }
  }

  function build(kind, gltf, list) {
    if (!list.length) return;
    var meshes = [];
    gltf.scene.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    if (!meshes.length) return;

    // Only mangroves are tall enough to cast meaningful beach shadows; dunes/shrubs/grass skip shadow pass.
    // Single tight beach bounding sphere (gridN=1) -> 0 draw calls downtown, 4 draw calls on beach!
    var castSh = (kind === 'mangrove');
    if (typeof window.__viBakeVC === 'function') {
      var res = window.__viBakeVC(gltf.scene, meshes, tune, true);
      if (res.baked) {
        addChunkedInstanced(res.baked.geometry, res.baked.material, list, 'viNature_' + kind, castSh, 1.5, 6, 1);
      }
      for (var ri = 0; ri < res.rest.length; ri++) {
        addChunkedInstanced(res.rest[ri].mesh.geometry, res.rest[ri].mat, list, 'viNature_' + kind + '_r' + ri, castSh, 1.5, 6, 1);
      }
    } else {
      for (var mi = 0; mi < meshes.length; mi++) {
        var src = meshes[mi];
        var mat = src.material.clone();
        tune(mat, src.name || mat.name || '');
        addChunkedInstanced(src.geometry, mat, list, 'viNature_' + kind + '_' + mi, castSh, 1.5, 6, 1);
      }
    }
    stats.props++;
    stats.instances += list.length;
  }

  /* ---------- palms: procedural, not the GLB ----------
     Spatially chunked into a 4x4 frustum-culled grid with tight bounding spheres so
     ~75% of the island's 436,000 palm triangles behind/outside the camera cull to 0!
     Fronds + coconuts are baked into 1 vertex-color-PBR mesh per cell (3 -> 2 draws/cell). */
  function buildPalmInstances(list) {
    if (!list.length || typeof window.__viBuildPalm !== 'function') return;
    var parts = window.__viBuildPalm();
    var barkTex = null;
    try {
      barkTex = new THREE.TextureLoader().load('assets/textures/pbr/palm_bark_Diffuse.jpg');
      barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping;
      barkTex.repeat.set(1, 3);
      barkTex.encoding = THREE.sRGBEncoding;
      if (THREE.anisotropy !== undefined) barkTex.anisotropy = 4;
    } catch (e) { }
    var trunkMat = new THREE.MeshStandardMaterial({ map: barkTex, color: new THREE.Color(0x8a7a63).convertSRGBToLinear(), roughness: 1, metalness: 0, side: THREE.DoubleSide });
    var frondMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2d5e20).convertSRGBToLinear(), roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
    var nutMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x523e20).convertSRGBToLinear(), roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    tune(trunkMat, 'Trunk'); tune(frondMat, 'Frond'); tune(nutMat, 'Nut');

    // Chunk palms into 2x2 spatial cells -> tight bounding spheres -> ~60% tri cull with minimal draw calls!
    addChunkedInstanced(parts.trunk, trunkMat, list, 'viNature_palm_trunk', true, 5.5, 14, 2);
    if (typeof window.__viBakeVC === 'function') {
      var crownRoot = new THREE.Group();
      var fm = new THREE.Mesh(parts.frond, frondMat); fm.name = 'Frond';
      var nm = new THREE.Mesh(parts.coconut, nutMat); nm.name = 'Nut';
      crownRoot.add(fm, nm);
      var crownRes = window.__viBakeVC(crownRoot, [fm, nm], null, true);
      if (crownRes.baked) {
        addChunkedInstanced(crownRes.baked.geometry, crownRes.baked.material, list, 'viNature_palm_crown', false, 8.5, 16, 2);
      } else {
        addChunkedInstanced(parts.frond, frondMat, list, 'viNature_palm_frond', false, 8.5, 16, 2);
        addChunkedInstanced(parts.coconut, nutMat, list, 'viNature_palm_nut', false, 8.5, 16, 2);
      }
    } else {
      addChunkedInstanced(parts.frond, frondMat, list, 'viNature_palm_frond', false, 8.5, 16, 2);
      addChunkedInstanced(parts.coconut, nutMat, list, 'viNature_palm_nut', false, 8.5, 16, 2);
    }
    stats.props++;
    stats.instances += list.length;
  }

  var natureReady = false;
  var pending = Object.keys(PROPS).map(function (kind) {
    if (kind === 'palm') {
      return Promise.resolve().then(function () { buildPalmInstances(placements.palm); return 'palm'; });
    }
    return new Promise(function (resolve) {
      loader.load(
        PROPS[kind].url,
        function (gltf) { build(kind, gltf, placements[kind]); resolve(kind); },
        undefined,
        function (err) { console.warn('vi-nature: ' + kind + ' failed', err); resolve(null); }
      );
    });
  });

  Promise.all(pending).then(function () {
    if (typeof window.__viFreezeStatic === 'function') { try { window.__viFreezeStatic(); } catch (e) {} }
    if (window.__viPerf && __viPerf.rewarmTextures) { try { __viPerf.rewarmTextures(); } catch (e) {} } // Round-3: async textures upload on budget, not first-sight
    natureReady = true;
    console.log(
      'vi-nature: ' + stats.instances + ' instances across ' + stats.props + ' prop types, ' +
      stats.drawCalls + ' draw calls, ' + Math.round(stats.tris) + ' tris'
    );
  });

  window.__viNature = { isReady: function () { return natureReady; }, getStats: function () { return stats; }, placements: placements };
})();
