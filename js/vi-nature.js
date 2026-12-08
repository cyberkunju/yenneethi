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
    var dl = new THREE.DRACOLoader();
    dl.setDecoderPath('assets/vendor/three/draco/');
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
    else if (/Frond/.test(name)) { m.emissive.setHex(0x0e1a0c); m.emissiveIntensity = 0.7; m.envMapIntensity = 2.2; }
    else if (/Nut/.test(name))   { m.emissive.setHex(0x1a1408); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.0; }
    else if (/Leaf/.test(name))  { m.emissive.setHex(0x0e1a0c); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.2; }
    else if (/Flower/.test(name)){ m.emissive.setHex(0x3a1020); m.emissiveIntensity = 1.1; m.envMapIntensity = 1.8; }
    else if (/Grass/.test(name)) { m.emissive.setHex(0x121a0a); m.emissiveIntensity = 0.6; m.envMapIntensity = 2.0; }
    else                         { m.emissive.setHex(0x14120e); m.emissiveIntensity = 0.5; m.envMapIntensity = 2.2; }
    m.needsUpdate = true;
  }

  function build(kind, gltf, list) {
    if (!list.length) return;
    var meshes = [];
    gltf.scene.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    if (!meshes.length) return;

    for (var mi = 0; mi < meshes.length; mi++) {
      var src = meshes[mi];
      var mat = src.material.clone();
      tune(mat, src.name || mat.name || '');
      var im = new THREE.InstancedMesh(src.geometry.clone(), mat, list.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.userData.kind = 'prop';
      im.userData.__noMerge = true;
      im.name = 'viNature_' + kind + '_' + mi;

      for (var n = 0; n < list.length; n++) {
        var p = list[n];
        dummy.position.set(p.x, (p.y !== undefined ? p.y : SAND_Y), p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        im.setMatrixAt(n, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);

      stats.drawCalls++;
      var g = src.geometry;
      var t = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      stats.tris += t * list.length;
    }
    stats.props++;
    stats.instances += list.length;
  }

  /* ---------- palms: procedural, not the GLB ----------
     palm.glb is authored lying along -Z with all nine fronds coplanar, so every palm in
     the world rendered as a flat green fan half buried in the sand (see js/vi-palm.js for
     the measurements). Build real geometry instead and instance that. */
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
    var mats = {
      trunk: new THREE.MeshStandardMaterial({ map: barkTex, color: 0x8a7a63, roughness: 1, metalness: 0, side: THREE.DoubleSide }),
      frond: new THREE.MeshStandardMaterial({ color: 0x3f6b2c, roughness: 0.74, metalness: 0, side: THREE.DoubleSide }),
      coconut: new THREE.MeshStandardMaterial({ color: 0x5a4a2a, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }),
    };
    tune(mats.trunk, 'Trunk'); tune(mats.frond, 'Frond'); tune(mats.coconut, 'Nut');
    var order = [['trunk', parts.trunk], ['frond', parts.frond], ['coconut', parts.coconut]];
    for (var mi = 0; mi < order.length; mi++) {
      var key = order[mi][0], geo = order[mi][1];
      var im = new THREE.InstancedMesh(geo, mats[key], list.length);
      im.castShadow = key !== 'frond';   // fronds are alpha-free but thin; skip their shadow cost
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.userData.kind = 'prop';
      im.userData.__noMerge = true;
      im.name = 'viNature_palm_' + mi;
      for (var n = 0; n < list.length; n++) {
        var p = list[n];
        dummy.position.set(p.x, (p.y !== undefined ? p.y : SAND_Y), p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        im.setMatrixAt(n, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
      stats.drawCalls++;
      var g2 = geo;
      var t2 = g2.index ? g2.index.count / 3 : (g2.attributes.position ? g2.attributes.position.count / 3 : 0);
      stats.tris += t2 * list.length;
    }
    stats.props++;
    stats.instances += list.length;
  }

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
    console.log(
      'vi-nature: ' + stats.instances + ' instances across ' + stats.props + ' prop types, ' +
      stats.drawCalls + ' draw calls, ' + Math.round(stats.tris) + ' tris'
    );
  });

  window.__viNature = { getStats: function () { return stats; }, placements: placements };
})();
