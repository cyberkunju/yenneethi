/* ============================================================================
   VI STREET · T1-2 street furniture
   ----------------------------------------------------------------------------
   Traffic signals, bus stops, parking meters and newspaper boxes, authored in
   Blender and promoted through tools/optimize-asset.mjs:

     traffic-signal.glb   272 tris   5 prims   mast arm, 3-lamp head, ped signal
     bus-stop.glb         244 tris   6 prims   shelter, glass, bench, sign
     parking-meter.glb    104 tris   3 prims
     news-box.glb          60 tris   4 prims

   Everything is drawn through InstancedMesh: one InstancedMesh per (prop,
   primitive) pair, so the whole set costs 18 draw calls no matter how many
   hundred pieces are placed. Placing them as ordinary meshes would be ~1,400
   draw calls and would blow the frame budget on its own.

   Placement follows the city grid: P = 76, N = 3, blocks 60 m, intersections
   BETWEEN blocks at (i*P + P/2, j*P + P/2). Sidewalk height is 0.15 m.
   ========================================================================== */
(function () {
  'use strict';

  var P = 76, N = 3, SIDEWALK_Y = 0.15;
  var BASE = 'assets/models/';
  var V = '?v=1a';

  var PROPS = {
    signal: { url: BASE + 'traffic-signal.glb' + V },
    busstop: { url: BASE + 'bus-stop.glb' + V },
    meter: { url: BASE + 'parking-meter.glb' + V },
    newsbox: { url: BASE + 'news-box.glb' + V }
  };

  if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
    console.warn('vi-street: THREE.GLTFLoader missing, street furniture skipped');
    return;
  }

  var loader = new THREE.GLTFLoader();
  if (THREE.DRACOLoader) {
    var dl = new THREE.DRACOLoader();
    dl.setDecoderPath('assets/vendor/three/draco/');
    loader.setDRACOLoader(dl);
  }

  var stats = { props: 0, instances: 0, drawCalls: 0, tris: 0 };

  /* ---- placement ------------------------------------------------------- */
  var placements = { signal: [], busstop: [], meter: [], newsbox: [] };
  var rng = (function (seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  })(20251207);

  // Traffic signals: two opposite corners of every intersection, arm reaching
  // out over the carriageway. The mast arm points along +X in model space, so
  // the yaw is chosen to swing it out over the road.
  for (var i = -N; i <= N; i++) {
    for (var j = -N; j <= N; j++) {
      var ix = i * P + P / 2, iz = j * P + P / 2;
      var corners = [
        { x: ix - 6.5, z: iz - 6.5, yaw: -Math.PI / 2 },
        { x: ix + 6.5, z: iz + 6.5, yaw: Math.PI / 2 }
      ];
      for (var c = 0; c < corners.length; c++) {
        placements.signal.push({ x: corners[c].x, z: corners[c].z, yaw: corners[c].yaw });
      }
    }
  }

  // Bus stops: one per block edge, facing the road, on the sidewalk.
  for (var bi = -N; bi <= N; bi++) {
    for (var bj = -N; bj <= N; bj++) {
      if (((bi + bj) & 1) !== 0) continue;          // every other block
      var bx = bi * P, bz = bj * P;
      var side = ((bi * 7 + bj * 13) % 4 + 4) % 4;
      var off = 24;
      if (side === 0) placements.busstop.push({ x: bx + off, z: bz - 30, yaw: 0 });
      else if (side === 1) placements.busstop.push({ x: bx - off, z: bz + 30, yaw: Math.PI });
      else if (side === 2) placements.busstop.push({ x: bx - 30, z: bz - off, yaw: Math.PI / 2 });
      else placements.busstop.push({ x: bx + 30, z: bz + off, yaw: -Math.PI / 2 });
    }
  }

  // Parking meters + news boxes: scattered along the sidewalk ring of each block.
  for (var mi = -N; mi <= N; mi++) {
    for (var mj = -N; mj <= N; mj++) {
      var mx = mi * P, mz = mj * P;
      for (var k = 0; k < 10; k++) {
        var t = (k + 0.5) / 10;
        var edge = k % 4;
        var u = -27 + t * 54;
        var px, pz, yaw;
        if (edge === 0) { px = mx + u; pz = mz - 28.6; yaw = 0; }
        else if (edge === 1) { px = mx + 28.6; pz = mz + u; yaw = -Math.PI / 2; }
        else if (edge === 2) { px = mx + u; pz = mz + 28.6; yaw = Math.PI; }
        else { px = mx - 28.6; pz = mz + u; yaw = Math.PI / 2; }
        if (rng() < 0.55) placements.meter.push({ x: px, z: pz, yaw: yaw });
        else if (rng() < 0.35) placements.newsbox.push({ x: px, z: pz, yaw: yaw + Math.PI });
      }
    }
  }

  /* ---- instancing ------------------------------------------------------ */
  var dummy = new THREE.Object3D();
  /* lamps[group][colour] -> the cloned material for that phase group. */
  var lamps = [{}, {}];

  function tune(m, name) {
    if (!m) return;
    if (/Red/.test(name))        { m.emissive.setHex(0xff1a10); m.emissiveIntensity = 3.2; }
    else if (/Green/.test(name)) { m.emissive.setHex(0x10ff55); m.emissiveIntensity = 0.5; }
    else if (/Amber/.test(name)) { m.emissive.setHex(0xff8a10); m.emissiveIntensity = 0.35; }
    else if (/Blue/.test(name))  { m.emissive.setHex(0x2a6aff); m.emissiveIntensity = 1.1; }
    else if (/Glass/.test(name)) { m.emissive.setHex(0x1a2a34); m.emissiveIntensity = 0.7; m.envMapIntensity = 2.4; }
    else                         { m.emissive.setHex(0x101012); m.emissiveIntensity = 0.45; m.envMapIntensity = 2.2; }
    m.needsUpdate = true;
  }

  function buildInstances(kind, gltf, list) {
    if (!list.length) return;
    var meshes = [];
    gltf.scene.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    if (!meshes.length) return;

    /* Traffic signals are split into two phase groups so the intersection actually
       cycles instead of every light in the city changing together. Only the three
       lamp primitives need splitting; the mast, head and name blade are shared. */
    var isSignal = (kind === 'signal');
    var groups = isSignal ? [list.filter(function (_, i) { return i % 2 === 0; }),
                             list.filter(function (_, i) { return i % 2 === 1; })] : [list];

    for (var mi = 0; mi < meshes.length; mi++) {
      var src = meshes[mi];
      var name = src.name || (src.material && src.material.name) || '';
      var isLamp = isSignal && /Red|Amber|Green/.test(name);
      var passes = isLamp ? groups : [list];

      for (var gi = 0; gi < passes.length; gi++) {
        var set = passes[gi];
        if (!set.length) continue;
        var geo = src.geometry.clone();
        var mat = src.material.clone();
        tune(mat, name);
        var im = new THREE.InstancedMesh(geo, mat, set.length);
        im.castShadow = true;
        im.receiveShadow = true;
        im.frustumCulled = false;      // instances span the whole map; per-instance culling is not available
        im.userData.kind = 'prop';
        im.userData.__noMerge = true;  // keep the static batcher away from instanced geometry
        im.name = 'viStreet_' + kind + '_' + mi + (isLamp ? '_g' + gi : '');

        for (var n = 0; n < set.length; n++) {
          var p = set[n];
          dummy.position.set(p.x, SIDEWALK_Y, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          im.setMatrixAt(n, dummy.matrix);
        }
        im.instanceMatrix.needsUpdate = true;
        scene.add(im);

        if (isLamp) {
          var slot = /Red/.test(name) ? 'red' : /Amber/.test(name) ? 'amber' : 'green';
          lamps[gi][slot] = mat;
        }

        stats.drawCalls++;
        var g = src.geometry;
        var t = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
        stats.tris += t * set.length;
      }
    }
    stats.props++;
    stats.instances += list.length;
  }

  var pending = Object.keys(PROPS).map(function (kind) {
    return new Promise(function (resolve) {
      loader.load(
        PROPS[kind].url,
        function (gltf) { buildInstances(kind, gltf, placements[kind]); resolve(kind); },
        undefined,
        function (err) { console.warn('vi-street: ' + kind + ' failed', err); resolve(null); }
      );
    });
  });

  Promise.all(pending).then(function () {
    console.log(
      'vi-street: ' + stats.instances + ' instances across ' + stats.props + ' prop types, ' +
      stats.drawCalls + ' draw calls, ' + Math.round(stats.tris) + ' tris'
    );
  });

  /* ---- traffic light cycle ---------------------------------------------
     Two phase groups running half a cycle apart. 12 s cycle: 5 s green,
     1.5 s amber, 5.5 s red. Only the emissive intensity of the three lamp
     materials changes, so this costs nothing per frame beyond three float
     writes — no geometry, no draw-call churn. */
  var CYCLE = 12.0, GREEN_T = 5.0, AMBER_T = 1.5;
  var ON = { red: 3.4, amber: 3.2, green: 3.4 }, OFF = 0.05;
  var prevTick = window.__viceTick;
  window.__viceTick = function (dt, tm) {
    if (prevTick) { try { prevTick(dt, tm); } catch (e) { console.warn(e); } }
    if (!lamps[0].red) return;
    for (var g = 0; g < 2; g++) {
      var t = (tm + g * CYCLE * 0.5) % CYCLE;
      var state = t < GREEN_T ? 'green' : t < GREEN_T + AMBER_T ? 'amber' : 'red';
      var L = lamps[g];
      if (L.red) L.red.emissiveIntensity = state === 'red' ? ON.red : OFF;
      if (L.amber) L.amber.emissiveIntensity = state === 'amber' ? ON.amber : OFF;
      if (L.green) L.green.emissiveIntensity = state === 'green' ? ON.green : OFF;
    }
  };

  window.__viStreet = {
    getStats: function () { return stats; },
    placements: placements,
    lamps: lamps,
    /* Current lamp state per phase group, so pedestrians can wait for a green instead of
       walking into traffic. Group 0 drives north-south crossings, group 1 east-west. */
    phase: function (tm) {
      var out = [];
      for (var g = 0; g < 2; g++) {
        var t = (tm + g * CYCLE * 0.5) % CYCLE;
        out.push(t < GREEN_T ? 'green' : t < GREEN_T + AMBER_T ? 'amber' : 'red');
      }
      return out;
    }
  };
})();
