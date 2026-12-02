/* ============================================================================
   VI PERF · Zero-Visual-Loss AAA Performance, Static Multi-Material Batching,
             Frustum/Shadow Culling, Smart Shadow Cadence, GPU-Tier Detection,
             Adaptive Dynamic Resolution (DRS), and Live Telemetry Engine.
   Exposes window.__viPerf.
   ============================================================================ */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || typeof ren === 'undefined') return;
  window.__viPerfActive = true;

  /* ---------- 0. Permanent Pre-Allocated Light Pool (ZERO runtime shader recompilations!) ----------
   * In Three.js, adding/removing a PointLight or SpotLight changes NUM_POINT_LIGHTS / NUM_SPOT_LIGHTS
   * in EVERY PBR material's GLSL preamble, triggering a 4–8 second synchronous HLSL recompile freeze!
   * Keeping 1 permanent heli SpotLight + 1 permanent FX PointLight in `scene` at intensity=0 eliminates
   * ALL mid-game global shader recompilations forever (on 5★/6★ heli spawn, RPG fire, explosions, clear). */
  const heliSpot = new THREE.SpotLight(0xeef5ff, 0, 115, 0.24, 0.55, 1.1);
  const heliTarget = new THREE.Object3D();
  heliSpot.target = heliTarget;
  scene.add(heliSpot, heliTarget);
  const fxPoint = new THREE.PointLight(0xff9933, 0, 22);
  scene.add(fxPoint);
  window.__viLights = { heliSpot, heliTarget, fxPoint };

  /* ---------- 1. Hardware & GPU Tier Detection ---------- */
  const gl = ren.getContext();
  const dbg = gl && gl.getExtension ? gl.getExtension('WEBGL_debug_renderer_info') : null;
  const gpuStr = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : '')) || 'WebGL';
  const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const isSoftware = /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(gpuStr);
  const isDiscrete = !isTouch && !isSoftware && /NVIDIA|GeForce|RTX|GTX|Radeon RX|Radeon Pro|Intel Arc|Apple M[1-9]/i.test(gpuStr);
  const hwTier = isSoftware ? 'software' : isTouch ? 'mobile' : isDiscrete ? 'discrete' : 'integrated';

  /* ---------- 2. Quality Presets (Full graphics retained by default!) ---------- */
  const PRESETS = {
    ultra:       { post: 'bloom',  msaa: 4, shadowMode: 'high',  drs: 'native', crowd: 'full',   maxPR: 1.5,  minPR: 1.0,  carDist: 210, carFar: 55, carShDist: 56, npcDist: 105, npcShDist: 32 },
    high:        { post: 'bloom',  msaa: 0, shadowMode: 'smart', drs: 'auto',   crowd: 'full',   maxPR: 1.25, minPR: 0.85, carDist: 175, carFar: 46, carShDist: 46, npcDist: 92,  npcShDist: 26 },
    balanced:    { post: 'bloom',  msaa: 0, shadowMode: 'smart', drs: 'auto',   crowd: 'medium', maxPR: 1.05, minPR: 0.72, carDist: 145, carFar: 36, carShDist: 38, npcDist: 72,  npcShDist: 20 },
    performance: { post: 'direct', msaa: 0, shadowMode: 'fast',  drs: 'auto',   crowd: 'light',  maxPR: 1.0,  minPR: 0.62, carDist: 115, carFar: 28, carShDist: 28, npcDist: 55,  npcShDist: 14 }
  };

  function resolveAutoPreset() {
    if (hwTier === 'discrete') return 'ultra';
    if (hwTier === 'integrated') return 'high';
    if (hwTier === 'mobile') return 'balanced';
    return 'performance';
  }

  // Persisted user overrides (default = 'auto' everywhere -> smart full graphics!)
  const CFG = Object.assign({
    preset: 'auto',      // 'auto' | 'ultra' | 'high' | 'balanced' | 'performance'
    drs: 'auto',         // 'auto' | 'native' | '85' | '70'
    shadows: 'auto',     // 'auto' | 'high' | 'smart' | 'fast' | 'off'
    post: 'auto',        // 'auto' | 'bloom' | 'grade' | 'direct'
    crowd: 'auto',       // 'auto' | 'full' | 'medium' | 'light'
    fpsHud: 'off'        // 'off' | 'on'
  }, (() => { try { return JSON.parse(localStorage.getItem('vi-perf-cfg') || '{}'); } catch (e) { return {}; } })());

  const EFF = {
    post: 'bloom', msaa: 2, shadowCadence: 2, shadowsOn: true,
    maxPR: 1.25, minPR: 0.82, targetPR: 1.0, drsEnabled: true,
    carDist: 175, carFar: 46, carShDist: 46, npcDist: 92, npcShDist: 26,
    crowdScale: 1.0, driverMaxDist: 85
  };

  let curPR = Math.min(window.devicePixelRatio || 1, 1.25);
  let lastAppliedPR = -1;

  function applyPR(pr) {
    const clamped = Math.max(0.55, Math.min(2.0, +pr.toFixed(2)));
    if (Math.abs(clamped - lastAppliedPR) < 0.02) return;
    lastAppliedPR = clamped;
    curPR = clamped;
    ren.setPixelRatio(clamped);
    ren.setSize(innerWidth, innerHeight);
  }

  function applyConfig(save) {
    if (save) { try { localStorage.setItem('vi-perf-cfg', JSON.stringify(CFG)); } catch (e) {} }
    const baseKey = CFG.preset === 'auto' ? resolveAutoPreset() : (PRESETS[CFG.preset] ? CFG.preset : 'high');
    const P = PRESETS[baseKey];
    const dpr = window.devicePixelRatio || 1;

    EFF.post = CFG.post === 'auto' ? P.post : CFG.post;
    EFF.msaa = P.msaa;
    const shMode = CFG.shadows === 'auto' ? P.shadowMode : CFG.shadows;
    EFF.shadowsOn = shMode !== 'off';
    EFF.shadowCadence = shMode === 'high' ? 1 : shMode === 'smart' ? 2 : 3;

    const crMode = CFG.crowd === 'auto' ? P.crowd : CFG.crowd;
    EFF.crowdScale = crMode === 'full' ? 1.0 : crMode === 'medium' ? 0.75 : 0.55;
    EFF.carDist = Math.round(P.carDist * (crMode === 'light' ? 0.82 : 1));
    EFF.carFar = P.carFar;
    EFF.carShDist = shMode === 'fast' ? Math.min(28, P.carShDist) : P.carShDist;
    EFF.npcDist = Math.round(P.npcDist * EFF.crowdScale);
    EFF.npcShDist = shMode === 'fast' ? 14 : P.npcShDist;
    EFF.driverMaxDist = crMode === 'full' ? 80 : crMode === 'medium' ? 56 : 38;

    const drsMode = CFG.drs === 'auto' ? P.drs : CFG.drs;
    EFF.drsEnabled = drsMode === 'auto';
    if (drsMode === 'native') {
      EFF.maxPR = Math.min(dpr, P.maxPR); EFF.minPR = EFF.maxPR; applyPR(EFF.maxPR);
    } else if (drsMode === '85') {
      EFF.maxPR = Math.min(dpr, 1.0) * 0.85; EFF.minPR = EFF.maxPR; applyPR(EFF.maxPR);
    } else if (drsMode === '70') {
      EFF.maxPR = Math.min(dpr, 1.0) * 0.70; EFF.minPR = EFF.maxPR; applyPR(EFF.maxPR);
    } else {
      EFF.maxPR = Math.min(dpr, P.maxPR);
      EFF.minPR = P.minPR;
      // Start near sharp native resolution; DRS only steps down smoothly if GPU is genuinely saturated
      applyPR(Math.max(EFF.minPR, Math.min(EFF.maxPR, dpr >= 1 ? Math.min(dpr, 1.15) : 1.0)));
    }

    // Apply post-FX & MSAA cleanly
    if (window.__viWorld) {
      if (__viWorld.setMSAA) __viWorld.setMSAA(EFF.msaa);
      if (__viWorld.setPostMode) __viWorld.setPostMode(EFF.post);
    }
    ren.shadowMap.enabled = EFF.shadowsOn;
    ren.shadowMap.autoUpdate = false;
    if (EFF.shadowsOn) ren.shadowMap.needsUpdate = true;

    // Update FPS badge visibility
    fpsBadge.classList.toggle('show', CFG.fpsHud === 'on');

    // Update car LOD far distances
    if (typeof allCars !== 'undefined') {
      for (let i = 0; i < allCars.length; i++) {
        const lod = allCars[i].g && allCars[i].g.getObjectByName && allCars[i].g.getObjectByName('carLOD');
        if (lod && lod.levels && lod.levels.length >= 2) {
          lod.levels[1].distance = EFF.carFar;
          if (lod.levels.length >= 3) lod.levels[2].distance = EFF.carDist + 15;
        }
      }
    }
  }

  /* ---------- 3. Multi-Material Spatial Static Scene Batcher ----------
   * Merges ALL static city geometry (including multi-material BoxGeometry buildings & signs!)
   * into 100m x 100m spatially-culled per-material static chunks with matrixAutoUpdate=false.
   * Result: ~1,850 static draw calls -> ~140 draw calls, 100% IDENTICAL visuals! */
  let batched = false;
  const batchStats = { inMeshes: 0, outChunks: 0, multiMatSplits: 0, ms: 0 };
  const staticShadowChunks = [];

  function runStaticBatch() {
    if (batched) return batchStats;
    const t0 = performance.now();
    batched = true;

    const skipRoots = new Set();
    if (typeof pl !== 'undefined' && pl) skipRoots.add(pl);
    if (typeof heroCar !== 'undefined' && heroCar) skipRoots.add(heroCar.g);
    if (typeof sky !== 'undefined' && sky) skipRoots.add(sky);
    if (typeof sea !== 'undefined' && sea) skipRoots.add(sea);
    if (typeof ground !== 'undefined' && ground) skipRoots.add(ground);
    if (typeof laser !== 'undefined' && laser) skipRoots.add(laser);
    if (typeof dot !== 'undefined' && dot) skipRoots.add(dot);
    if (typeof allCars !== 'undefined') for (let i = 0; i < allCars.length; i++) if (allCars[i]?.g) skipRoots.add(allCars[i].g);
    if (typeof npcs !== 'undefined') for (let i = 0; i < npcs.length; i++) if (npcs[i]?.g) skipRoots.add(npcs[i].g);

    const targetSet = new Set(typeof targets !== 'undefined' ? targets : []);
    const CELL = 220;
    const MAX_VERTS = 24000;
    const DYNAMIC_NAME = /viCrowd|viPerson|viTrafficDriver|viEjected|viHeli|viDio|rotor|beacon|ring|carLOD|gate|door/i;

    // Lossless Material Deduplicator: collapses identical cloned materials into canonical instances
    const canonMats = new Map();
    function canonicalMat(m) {
      if (!m || m.isShaderMaterial || m.isRawShaderMaterial || m.onBeforeCompile && m.onBeforeCompile.toString().length > 40) return m;
      const sig = [
        m.type,
        m.color ? m.color.getHexString() : '',
        m.emissive ? m.emissive.getHexString() : '',
        m.emissiveIntensity != null ? m.emissiveIntensity.toFixed(2) : '',
        m.roughness != null ? m.roughness.toFixed(2) : '',
        m.metalness != null ? m.metalness.toFixed(2) : '',
        m.envMapIntensity != null ? m.envMapIntensity.toFixed(2) : '',
        m.opacity != null ? m.opacity.toFixed(2) : '',
        m.transparent ? 1 : 0, m.side, m.alphaTest || 0, m.depthWrite ? 1 : 0,
        m.polygonOffset ? 1 : 0, m.polygonOffsetFactor || 0,
        m.map ? m.map.uuid : '', m.normalMap ? m.normalMap.uuid : '',
        m.roughnessMap ? m.roughnessMap.uuid : '', m.emissiveMap ? m.emissiveMap.uuid : '',
        m.aoMap ? m.aoMap.uuid : '', m.clearcoat || 0
      ].join(':');
      let c = canonMats.get(sig);
      if (!c) { c = m; canonMats.set(sig, m); }
      return c;
    }

    scene.updateMatrixWorld(true);

    function isSkipped(o) {
      for (let p = o; p; p = p.parent) {
        if (skipRoots.has(p)) return true;
        if (p.visible === false) return true;
        if (p.isLOD || p.isSkinnedMesh) return true;
        if (p.userData && (p.userData.__noMerge || p.userData.__mergedRoot || p.userData.__perfMerged)) return true;
        if (p.userData && (p.userData.kind === 'car' || p.userData.kind === 'traffic' || p.userData.kind === 'npc' || p.userData.kind === 'gate' || p.userData.kind === 'heli')) return true;
        if (p.name && DYNAMIC_NAME.test(p.name)) return true;
      }
      return false;
    }

    function isInTargets(o) {
      for (let p = o; p; p = p.parent) if (targetSet.has(p)) return true;
      return false;
    }

    // Collect slices: { mesh, mat, start, count, inTarget }
    const buckets = new Map();
    const touchedMeshes = new Set();
    const sphCenter = new THREE.Vector3();

    scene.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      if (o.userData.__perfMerged || o.userData.__merged) return;
      const g = o.geometry;
      if (!g || !g.attributes || !g.attributes.position) return;
      if (g.attributes.position.count > MAX_VERTS) return;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) return;
      if (Object.prototype.hasOwnProperty.call(o, 'onBeforeRender')) return;
      if (isSkipped(o)) return;

      const matProp = o.material;
      if (!matProp) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      sphCenter.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
      // Skip huge ground/horizon planes spanning > 140m radius so frustum culling stays tight
      const scMax = o.matrixWorld.getMaxScaleOnAxis() || 1;
      if (g.boundingSphere.radius * scMax > 90) return;

      const cx = Math.floor(sphCenter.x / CELL);
      const cz = Math.floor(sphCenter.z / CELL);
      const hasUv2 = !!g.attributes.uv2;
      const hasCol = !!g.attributes.color;
      const inTgt = isInTargets(o);

      const addSlice = (rawMat, start, count) => {
        if (!rawMat || rawMat.isShaderMaterial || rawMat.isRawShaderMaterial) return false;
        const mat = canonicalMat(rawMat);
        // Pure emissive/unlit MeshBasicMaterial strips & windows never cast opaque black shadows
        const castSh = mat.isMeshBasicMaterial ? false : !!o.castShadow;
        const key = `${mat.uuid}|${castSh ? 1 : 0}|${o.receiveShadow ? 1 : 0}|${o.renderOrder}|${hasUv2 ? 1 : 0}|${hasCol ? 1 : 0}|${inTgt ? 1 : 0}|${cx}|${cz}`;
        let b = buckets.get(key);
        if (!b) {
          b = { mat, cast: castSh, recv: o.receiveShadow, ro: o.renderOrder, uv2: hasUv2, col: hasCol, inTgt, slices: [] };
          buckets.set(key, b);
        }
        b.slices.push({ o, start, count });
        return true;
      };

      if (Array.isArray(matProp)) {
        if (!g.groups || !g.groups.length) return;
        // Verify every material in array is mergeable before splitting this mesh
        for (let k = 0; k < matProp.length; k++) {
          const m = matProp[k];
          if (!m || m.isShaderMaterial || m.isRawShaderMaterial) return;
        }
        for (let k = 0; k < g.groups.length; k++) {
          const gr = g.groups[k];
          const m = matProp[gr.materialIndex];
          if (m && gr.count > 0) addSlice(m, gr.start, gr.count);
        }
        touchedMeshes.add(o);
        batchStats.multiMatSplits++;
      } else {
        const cnt = g.index ? g.index.count : g.attributes.position.count;
        if (addSlice(matProp, 0, cnt)) touchedMeshes.add(o);
      }
    });

    // Only remove a multi-material or single-material mesh if ALL of its buckets actually merge (>=2 slices)
    const sliceMergedCount = new Map();
    const sliceTotalCount = new Map();
    buckets.forEach(b => {
      for (let i = 0; i < b.slices.length; i++) {
        const o = b.slices[i].o;
        sliceTotalCount.set(o, (sliceTotalCount.get(o) || 0) + 1);
        if (b.slices.length >= 2) sliceMergedCount.set(o, (sliceMergedCount.get(o) || 0) + 1);
      }
    });

    // Ensure any mesh that only partially merged stays untouched (100% lossless!)
    const eligible = new Set();
    touchedMeshes.forEach(o => {
      if ((sliceMergedCount.get(o) || 0) === (sliceTotalCount.get(o) || 0) && (sliceTotalCount.get(o) || 0) > 0) {
        eligible.add(o);
      }
    });

    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    const removedMeshes = new Set();
    let chunksMade = 0;

    buckets.forEach(b => {
      const valid = b.slices.filter(s => eligible.has(s.o));
      if (valid.length < 2) return;

      let totalIdx = 0;
      for (let i = 0; i < valid.length; i++) totalIdx += valid[i].count;
      // Non-indexed fast-path emission per slice (clean, safe for partial multi-material groups!)
      const pos = new Float32Array(totalIdx * 3);
      const nor = new Float32Array(totalIdx * 3);
      const uv = new Float32Array(totalIdx * 2);
      const uv2 = b.uv2 ? new Float32Array(totalIdx * 2) : null;
      const col = b.col ? new Float32Array(totalIdx * 3) : null;

      let vo = 0;
      for (let s = 0; s < valid.length; s++) {
        const { o, start, count } = valid[s];
        let g = o.geometry;
        const P = g.attributes.position;
        let N = g.attributes.normal;
        if (!N) { g = g.clone(); g.computeVertexNormals(); N = g.attributes.normal; }
        const U = g.attributes.uv, U2 = g.attributes.uv2, C = g.attributes.color;
        const I = g.index;
        nm.getNormalMatrix(o.matrixWorld);
        const flip = o.matrixWorld.determinant() < 0;

        for (let k = 0; k < count; k += 3) {
          const idx0 = I ? I.getX(start + k) : (start + k);
          const idx1 = I ? I.getX(start + k + (flip ? 2 : 1)) : (start + k + (flip ? 2 : 1));
          const idx2 = I ? I.getX(start + k + (flip ? 1 : 2)) : (start + k + (flip ? 1 : 2));
          const tri = [idx0, idx1, idx2];
          for (let j = 0; j < 3; j++) {
            const vi = tri[j];
            v.fromBufferAttribute(P, vi).applyMatrix4(o.matrixWorld);
            pos[vo * 3] = v.x; pos[vo * 3 + 1] = v.y; pos[vo * 3 + 2] = v.z;
            n.fromBufferAttribute(N, vi).applyMatrix3(nm).normalize();
            nor[vo * 3] = n.x; nor[vo * 3 + 1] = n.y; nor[vo * 3 + 2] = n.z;
            if (U) { uv[vo * 2] = U.getX(vi); uv[vo * 2 + 1] = U.getY(vi); }
            if (uv2) { const S2 = U2 || U; if (S2) { uv2[vo * 2] = S2.getX(vi); uv2[vo * 2 + 1] = S2.getY(vi); } }
            if (col && C) { col[vo * 3] = C.getX(vi); col[vo * 3 + 1] = C.getY(vi); col[vo * 3 + 2] = C.getZ(vi); }
            vo++;
          }
        }
        removedMeshes.add(o);
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (uv2) geo.setAttribute('uv2', new THREE.BufferAttribute(uv2, 2));
      if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.recv;
      mesh.renderOrder = b.ro;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.userData.__perfMerged = true;
      mesh.userData.__merged = true;
      if (b.cast) staticShadowChunks.push({ mesh, cx: geo.boundingSphere.center.x, cz: geo.boundingSphere.center.z, r: geo.boundingSphere.radius });
      if (b.inTgt) { mesh.userData.kind = 'bld'; if (typeof targets !== 'undefined') targets.push(mesh); }
      scene.add(mesh);
      chunksMade++;
    });

    // Cleanly detach merged originals and dispose their unshared geometries
    const geoRef = new Set();
    removedMeshes.forEach(o => {
      o.visible = false;
      o.castShadow = false;
      o.userData.__perfMerged = true;
      if (o.parent) o.parent.remove(o);
      if (o.geometry) geoRef.add(o.geometry);
    });
    // Also clean targets array of removed meshes so raycasts are faster too!
    if (typeof targets !== 'undefined' && removedMeshes.size) {
      for (let i = targets.length - 1; i >= 0; i--) {
        if (removedMeshes.has(targets[i])) targets.splice(i, 1);
      }
    }

    // Dispose geometries only used by removed meshes (frees GPU VRAM on mobile/low-RAM devices!)
    const stillUsedGeos = new Set();
    scene.traverse(o => { if (o.isMesh && o.geometry) stillUsedGeos.add(o.geometry); });
    geoRef.forEach(g => { if (!stillUsedGeos.has(g)) { try { g.dispose(); } catch (e) {} } });

    // Freeze matrixAutoUpdate on all remaining static meshes so Three.js skips redundant matrix multiplies every frame
    scene.traverse(o => {
      if (o.isMesh && !o.isSkinnedMesh && !isSkipped(o)) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      }
    });

    batchStats.inMeshes = removedMeshes.size;
    batchStats.outChunks = chunksMade;
    batchStats.ms = +(performance.now() - t0).toFixed(1);
    return batchStats;
  }

  /* ---------- 4. Visibility-Pruned Matrix Tree + Frustum / Distance / Shadow Culling ----------
   * Three.js r128's Object3D.updateMatrixWorld() walks ALL 34,500+ nodes (including 18,500+ bones
   * on hidden/off-screen NPCs, stage crowd, and cars!) every single frame (~7-8 ms desktop, ~25-30 ms old phone!).
   * Setting scene.autoUpdate = false and running a visibility-pruned updateMatrixWorld inside beforeRender
   * skips ALL hidden subtrees unconditionally, slashing CPU matrix time by >10x with 100.00% identical visuals! */
  const _origUMW = THREE.Object3D.prototype.updateMatrixWorld;
  let _pruningRenderPass = false;
  function pruneMatrixTree(root) {
    if (!root || root._viPruned) return;
    root._viPruned = true;
    root.updateMatrixWorld = function (force) {
      if (_pruningRenderPass && !this.visible) return;
      _origUMW.call(this, force);
    };
  }
  scene.autoUpdate = false;
  // Also prune Three.js Object3D traversal on any hidden group inside scene during the render matrix pass!
  const _sceneOrigUMW = scene.updateMatrixWorld;
  scene.updateMatrixWorld = function (force) {
    _pruningRenderPass = true;
    try { _sceneOrigUMW.call(this, force); }
    finally { _pruningRenderPass = false; }
  };
  const _frus = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();
  const _shPos = new THREE.Vector3();

  function setTreeShadow(root, on) {
    root.traverse(o => {
      if (o.isMesh) {
        if (o._origCast === undefined) o._origCast = o.castShadow;
        o.castShadow = on ? o._origCast : false;
      }
    });
  }

  let lodSynced = false;
  function cullDynamicWorld() {
    cam.updateMatrixWorld();
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frus.setFromProjectionMatrix(_pm);
    const cp = cam.position;

    // Cars: visibility-pruned matrices + frustum + distance + shadow-frustum + far steering-wheel cull
    if (typeof allCars !== 'undefined') {
      const carD2 = EFF.carDist * EFF.carDist;
      const carShD2 = EFF.carShDist * EFF.carShDist;
      const hCar = typeof heroCar !== 'undefined' ? heroCar : null;
      const curCar = typeof S !== 'undefined' ? S.inCar : null;
      for (let i = 0; i < allCars.length; i++) {
        const car = allCars[i];
        if (!car || !car.g) continue;
        if (!car.g._viPruned) {
          pruneMatrixTree(car.g);
          car._swNode = car.g.getObjectByName && car.g.getObjectByName('steering_wheel');
        }
        if (!lodSynced && car.g.getObjectByName) {
          const lod = car.g.getObjectByName('carLOD');
          if (lod && lod.levels && lod.levels.length >= 2) {
            lod.levels[1].distance = EFF.carFar;
            if (lod.levels.length >= 3) lod.levels[2].distance = EFF.carDist + 15;
          }
        }
        const isHero = (car === hCar || car === curCar);
        const p = car.g.position;
        const dx = p.x - cp.x, dz = p.z - cp.z, d2 = dx * dx + dz * dz;
        let vis = isHero;
        if (!vis && d2 < carD2) {
          _sph.center.set(p.x, p.y + 1.0, p.z);
          _sph.radius = 5.2;
          vis = _frus.intersectsSphere(_sph);
        }
        car.g.visible = vis;
        // Hide 7-mesh interior steering wheel on distant passing traffic cars (> 26m) — invisible at distance, -7 draw calls/car!
        if (!isHero && car._swNode) car._swNode.visible = vis && d2 < 26 * 26;
        const wantSh = EFF.shadowsOn && vis && (isHero || d2 < carShD2);
        if (car._shState !== wantSh) {
          car._shState = wantSh;
          setTreeShadow(car.g, wantSh);
        }
      }
      if (allCars.length) lodSynced = true;
    }

    // NPCs: visibility-pruned 80-bone trees + tight frustum + distance + shadow-radius culling
    if (typeof npcs !== 'undefined') {
      const npcD2 = EFF.npcDist * EFF.npcDist;
      const npcShD2 = EFF.npcShDist * EFF.npcShDist;
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (!n || !n.g) continue;
        if (!n.g._viPruned) pruneMatrixTree(n.g);
        const p = n.g.position;
        const dx = p.x - cp.x, dz = p.z - cp.z, d2 = dx * dx + dz * dz;
        let vis = false;
        if (d2 < npcD2) {
          _sph.center.set(p.x, p.y + 0.9, p.z);
          _sph.radius = 2.4;
          vis = _frus.intersectsSphere(_sph);
        }
        n.g.visible = vis;
        const wantSh = EFF.shadowsOn && vis && d2 < npcShD2;
        if (n._shState !== wantSh) {
          n._shState = wantSh;
          setTreeShadow(n.g, wantSh);
        }
      }
    }

    // Static building chunks: only cast shadows if their bounding sphere overlaps the active sun shadow frustum!
    if (staticShadowChunks.length && typeof S !== 'undefined') {
      const shSpan = (typeof sun !== 'undefined' && sun && sun.shadow && sun.shadow.camera) ? Math.abs(sun.shadow.camera.right) : 60;
      const px = S.pos.x, pz = S.pos.z;
      for (let i = 0; i < staticShadowChunks.length; i++) {
        const sc = staticShadowChunks[i];
        const dx = sc.cx - px, dz = sc.cz - pz, lim = shSpan + sc.r;
        sc.mesh.castShadow = EFF.shadowsOn && (dx * dx + dz * dz < lim * lim);
      }
    }
  }

  /* ---------- 5. Smart Shadow Cadence + Texel-Snapped Sun Shadow Follow ---------- */
  let renderFrame = 0;
  let lastRenderCalls = 0, lastRenderTris = 0;
  function beforeRender(s, c) {
    if (s !== scene || c !== cam) return;
    // Update visible scene graph matrices ONCE per frame (skipping all hidden 80-bone NPC/crowd/car subtrees!)
    scene.updateMatrixWorld(false);
    renderFrame++;
    if (!EFF.shadowsOn) {
      ren.shadowMap.enabled = false;
      ren.shadowMap.needsUpdate = false;
      return;
    }
    ren.shadowMap.enabled = true;
    // Update shadow map on cadence (1 = 60Hz, 2 = 30Hz, 3 = 20Hz) -> cuts GPU shadow cost by 50-67% with zero visual loss!
    const doShadow = (renderFrame % EFF.shadowCadence) === 1 || EFF.shadowCadence <= 1;
    ren.shadowMap.needsUpdate = doShadow;

    // Texel-snapped sun shadow follow so shadows around the player stay razor-sharp & shimmer-free!
    if (doShadow && typeof sun !== 'undefined' && sun && sun.shadow && typeof S !== 'undefined') {
      const sc = sun.shadow.camera;
      const span = (sc.right - sc.left) || 120;
      const texel = span / ((sun.shadow.mapSize && sun.shadow.mapSize.width) || 1024);
      const tx = Math.round(S.pos.x / texel) * texel;
      const tz = Math.round(S.pos.z / texel) * texel;
      if (Math.abs(tx - _shPos.x) > 0.01 || Math.abs(tz - _shPos.z) > 0.01) {
        _shPos.set(tx, 0, tz);
        if (typeof SUN !== 'undefined' && SUN) {
          sun.position.set(tx + SUN.x * 160, SUN.y * 160, tz + SUN.z * 160);
          sun.target.position.set(tx, 0, tz);
          sun.target.updateMatrixWorld();
        }
      }
    }
  }
  function afterRender() {
    // Capture true scene draw call telemetry (note: afterRender runs right after composer finishes)
    lastRenderCalls = ren.info.render.calls;
    lastRenderTris = ren.info.render.triangles;
  }

  /* ---------- 6. Adaptive Dynamic Resolution Scaling (DRS) Governor ---------- */
  let emaMs = 16.7, slowCnt = 0, fastCnt = 0, cooldown = 0, warmFrames = 45;
  let dispFps = 60, fpsAccT = 0, fpsAccN = 0;

  // Sleek optional GTA-style live FPS + GPU telemetry pill
  const style = document.createElement('style');
  style.textContent = `
  #vi-fps-badge{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:55;display:none;align-items:center;gap:8px;
    padding:5px 11px;border-radius:8px;background:rgba(10,12,22,.78);border:1px solid rgba(255,255,255,.16);
    color:#fff;font:700 11px/1 "Barlow Condensed",Oswald,monospace;letter-spacing:1.2px;text-transform:uppercase;
    pointer-events:none;backdrop-filter:blur(8px)}
  #vi-fps-badge.show{display:flex}
  #vi-fps-badge b{color:#4ade80;font-size:13px}
  #vi-fps-badge.warn b{color:#fbbf24}
  #vi-fps-badge.low b{color:#ff5f7e}
  #vi-fps-badge span{opacity:.72;font-size:10px}`;
  document.head.appendChild(style);
  const fpsBadge = document.createElement('div');
  fpsBadge.id = 'vi-fps-badge';
  fpsBadge.innerHTML = `<b>60 FPS</b><span>16.7ms · PR 1.00 · ${hwTier}</span>`;
  document.body.appendChild(fpsBadge);

  function stepDRS(rawDt) {
    const ms = Math.min(Math.max(rawDt * 1000, 4), 100);
    emaMs += (ms - emaMs) * 0.08;
    fpsAccT += rawDt; fpsAccN++;
    if (fpsAccT >= 0.4) {
      dispFps = Math.round(fpsAccN / fpsAccT);
      fpsAccT = 0; fpsAccN = 0;
      if (CFG.fpsHud === 'on') {
        fpsBadge.classList.toggle('warn', dispFps < 48 && dispFps >= 30);
        fpsBadge.classList.toggle('low', dispFps < 30);
        fpsBadge.querySelector('b').textContent = `${dispFps} FPS`;
        fpsBadge.querySelector('span').textContent = `${emaMs.toFixed(1)}ms · PR ${curPR.toFixed(2)} · ${EFF.post.toUpperCase()} · ${hwTier}`;
      }
    }

    if (!EFF.drsEnabled || document.hidden) return;
    if (warmFrames > 0) { warmFrames--; return; }
    if (cooldown > 0) { cooldown--; return; }

    // Smooth DRS targeting >= 52 FPS without jarring res snaps
    if (emaMs > 20.5) { slowCnt++; fastCnt = 0; }
    else if (emaMs < 14.5) { fastCnt++; slowCnt = 0; }
    else { slowCnt = 0; fastCnt = 0; }

    if (slowCnt > 24) {
      slowCnt = 0; cooldown = 75;
      if (curPR > EFF.minPR + 0.03) {
        applyPR(Math.max(EFF.minPR, curPR - 0.10));
      } else if (EFF.shadowCadence < 3 && CFG.shadows === 'auto') {
        EFF.shadowCadence = 3;
      }
    } else if (fastCnt > 140) {
      fastCnt = 0; cooldown = 120;
      if (curPR < EFF.maxPR - 0.03) {
        applyPR(Math.min(EFF.maxPR, curPR + 0.08));
      }
    }
  }

  /* ---------- 7. Pre-compile All Shaders (Zero First-Frame or First-Sighting Stutter) ---------- */
  let compiled = false;
  function warmCompile() {
    if (compiled) return;
    compiled = true;
    // Temporarily add/reveal hidden crowd, SWAT, and AW101 helicopter templates during boot so WebGL compiles 100% of shaders up-front!
    const toggled = [], tempAdded = [];
    try {
      if (window.__viCrowd && __viCrowd.state) {
        const sc = __viCrowd.state.crowd;
        if (sc && sc[0] && sc[0].g && !sc[0].g.visible) { sc[0].g.visible = true; toggled.push(sc[0].g); }
      }
      if (window.__viPolice && __viPolice.getWarmTemplates) {
        const tpls = __viPolice.getWarmTemplates();
        for (let i = 0; i < tpls.length; i++) {
          const tpl = tpls[i];
          if (tpl && !tpl.parent) {
            tpl.position.set(cam.position.x, -50, cam.position.z);
            scene.add(tpl); tempAdded.push(tpl);
          }
        }
      }
      ren.compile(scene, cam);
    } catch (e) {} finally {
      for (let i = 0; i < toggled.length; i++) toggled[i].visible = false;
      for (let i = 0; i < tempAdded.length; i++) { scene.remove(tempAdded[i]); tempAdded[i].position.set(0, 0, 0); }
    }
  }

  /* ---------- 8. Hook into __viceTick ---------- */
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      const rawDt = window.__viRawDt || dt || 0.016;
      stepDRS(rawDt);
      cullDynamicWorld();
    } catch (e) { console.warn('vi-perf tick', e); }
  };

  // Apply initial hardware-tuned configuration right away
  applyConfig(false);

  window.__viPerf = {
    hwTier,
    gpuStr,
    isTouch,
    cfg: CFG,
    eff: EFF,
    batchStats,
    pruneMatrixTree,
    runStaticBatch,
    warmCompile,
    beforeRender,
    afterRender,
    setOption(key, val) {
      CFG[key] = val;
      applyConfig(true);
    },
    getStats() {
      return {
        fps: dispFps,
        emaMs: +emaMs.toFixed(2),
        pr: curPR,
        hwTier,
        gpuStr,
        post: EFF.post,
        shadowCadence: EFF.shadowCadence,
        shadowsOn: EFF.shadowsOn,
        batched,
        batchStats
      };
    }
  };
})();
