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
    var dl = window.__viDracoShared();
    dl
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

  function wrapStreetGeo(baseGeo, set, yPad, rPad) {
    var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (var i = 0; i < set.length; i++) {
      var p = set[i];
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
    var cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
    var rad = Math.hypot((maxX - minX) * 0.5, (maxZ - minZ) * 0.5) + (rPad || 8);
    var g = new THREE.BufferGeometry();
    g.attributes = baseGeo.attributes;
    g.index = baseGeo.index;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, yPad || 2.5, cz), rad);
    return g;
  }

  function addStreetChunked(baseGeo, mat, list, namePrefix, castSh, yPad, rPad, gridN) {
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
      var set = cells[ci];
      var gWrap = wrapStreetGeo(baseGeo, set, yPad, rPad);
      var im = new THREE.InstancedMesh(gWrap, mat, set.length);
      im.castShadow = !!castSh;
      im.receiveShadow = true;
      im.frustumCulled = true;
      im.userData.kind = 'prop';
      im.userData.__noMerge = true;
      im.name = namePrefix + (cells.length > 1 ? '_c' + ci : '');
      for (var n = 0; n < set.length; n++) {
        var it = set[n];
        dummy.position.set(it.x, SIDEWALK_Y, it.z);
        dummy.rotation.set(0, it.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        im.setMatrixAt(n, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
      stats.drawCalls++;
      stats.tris += triPerInst * set.length;
    }
  }

  function buildInstances(kind, gltf, list) {
    if (!list.length) return;
    var meshes = [];
    gltf.scene.traverse(function (o) { if (o.isMesh) meshes.push(o); });
    if (!meshes.length) return;

    var isSignal = (kind === 'signal');
    // Skip shadow casting on tiny 1m parking meters & newsboxes (keeps tall signals & bus stops casting shadows!)
    var castSh = (kind === 'signal' || kind === 'busstop');
    var staticPrims = [], lampPrims = [];
    for (var mi = 0; mi < meshes.length; mi++) {
      var src = meshes[mi];
      var name = src.name || (src.material && src.material.name) || '';
      if (isSignal && /Red|Amber|Green/.test(name)) lampPrims.push(src);
      else staticPrims.push(src);
    }

    // Bake all static untextured primitives of each prop into ONE single InstancedMesh (4 draws total for all street furniture!)
    if (staticPrims.length) {
      if (typeof window.__viBakeVC === 'function') {
        var res = window.__viBakeVC(gltf.scene, staticPrims, tune, true);
        if (res.baked) {
          addStreetChunked(res.baked.geometry, res.baked.material, list, 'viStreet_' + kind, castSh, isSignal ? 3.5 : 1.5, 10, 1);
        }
        for (var ri = 0; ri < res.rest.length; ri++) {
          addStreetChunked(res.rest[ri].mesh.geometry, res.rest[ri].mat, list, 'viStreet_' + kind + '_r' + ri, castSh, 2.0, 10, 1);
        }
      } else {
        for (var si = 0; si < staticPrims.length; si++) {
          var s0 = staticPrims[si], m0 = s0.material.clone();
          tune(m0, s0.name || m0.name || '');
          addStreetChunked(s0.geometry, m0, list, 'viStreet_' + kind + '_' + si, castSh, 2.0, 10, 1);
        }
      }
    }

    // Collapse ALL 6 traffic signal lamp primitives (red/amber/green x 2 phase groups) into ONE InstancedMesh
    // using instanceColor (updated only when phase flips every 1.5-5s -> 6 draw calls -> 1 draw call!)
    if (lampPrims.length) {
      var l0 = lampPrims[0];
      var lampGeo = l0.geometry.clone();
      var lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      lampMat.name = 'viStreetSigLamps';
      var totalLamps = list.length * lampPrims.length;
      var lampIM = new THREE.InstancedMesh(lampGeo, lampMat, totalLamps);
      lampIM.castShadow = false;
      lampIM.receiveShadow = false;
      lampIM.frustumCulled = false;
      lampIM.userData.kind = 'prop';
      lampIM.userData.__noMerge = true;
      lampIM.name = 'viStreet_sig_lamps';
      var lampMeta = [];
      var idx = 0;
      var mRel = new THREE.Matrix4(), mInst = new THREE.Matrix4();
      gltf.scene.updateMatrixWorld(true);
      for (var li = 0; li < lampPrims.length; li++) {
        var lsrc = lampPrims[li];
        var lname = lsrc.name || (lsrc.material && lsrc.material.name) || '';
        var slot = /Red/.test(lname) ? 'red' : /Amber/.test(lname) ? 'amber' : 'green';
        // Compute local offset of this lamp primitive relative to l0 if geometry differs
        mRel.copy(lsrc.matrixWorld);
        for (var n = 0; n < list.length; n++) {
          var p = list[n];
          dummy.position.set(p.x, SIDEWALK_Y, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          mInst.multiplyMatrices(dummy.matrix, mRel);
          lampIM.setMatrixAt(idx, mInst);
          lampMeta.push({ g: n & 1, slot: slot });
          idx++;
        }
      }
      lampIM.instanceMatrix.needsUpdate = true;
      scene.add(lampIM);
      lamps._im = lampIM;
      lamps._meta = lampMeta;
      lamps._lastKey = '';
      stats.drawCalls++;
      var lg = lampGeo;
      var lt = lg.index ? lg.index.count / 3 : (lg.attributes.position ? lg.attributes.position.count / 3 : 0);
      stats.tris += lt * totalLamps;
    }
    stats.props++;
    stats.instances += list.length;
  }

  var streetReady = false;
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
    if (typeof window.__viFreezeStatic === 'function') { try { window.__viFreezeStatic(); } catch (e) {} }
    if (window.__viPerf && __viPerf.rewarmTextures) { try { __viPerf.rewarmTextures(); } catch (e) {} } // Round-3: async textures upload on budget, not first-sight
    streetReady = true;
    console.log(
      'vi-street: ' + stats.instances + ' instances across ' + stats.props + ' prop types, ' +
      stats.drawCalls + ' draw calls, ' + Math.round(stats.tris) + ' tris'
    );
  });

  var CYCLE = 12.0, GREEN_T = 5.0, AMBER_T = 1.5;
  var linC = function (hex, mul) {
    var c = new THREE.Color(hex);
    if (c.convertSRGBToLinear) c.convertSRGBToLinear();
    return c.multiplyScalar(mul);
  };
  var LAMP_ON = { red: linC(0xff1a10, 3.4), amber: linC(0xff8a10, 3.2), green: linC(0x10ff55, 3.4) };
  var LAMP_OFF = { red: linC(0x280604, 1.0), amber: linC(0x281804, 1.0), green: linC(0x042810, 1.0) };
  var prevTick = window.__viceTick;
  window.__viceTick = function (dt, tm) {
    if (prevTick) { try { prevTick(dt, tm); } catch (e) { console.warn(e); } }
    var im = lamps._im;
    if (!im) return;
    var t0 = tm % CYCLE, t1 = (tm + CYCLE * 0.5) % CYCLE;
    var s0 = t0 < GREEN_T ? 'green' : t0 < GREEN_T + AMBER_T ? 'amber' : 'red';
    var s1 = t1 < GREEN_T ? 'green' : t1 < GREEN_T + AMBER_T ? 'amber' : 'red';
    var key = s0 + '|' + s1;
    if (key === lamps._lastKey) return;
    lamps._lastKey = key;
    var meta = lamps._meta;
    for (var i = 0; i < meta.length; i++) {
      var m = meta[i];
      var st = m.g === 0 ? s0 : s1;
      im.setColorAt(i, m.slot === st ? LAMP_ON[m.slot] : LAMP_OFF[m.slot]);
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  };

  window.__viStreet = {
    isReady: function () { return streetReady; },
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
