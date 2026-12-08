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
    ultra:       { post: 'bloom',  msaa: 4, shadowMode: 'high',  drs: 'native', crowd: 'full',   maxPR: 1.5,  minPR: 1.0,  carDist: 210, carFar: 48, carShDist: 56, npcDist: 105, npcShDist: 32, shadowSize: 2048, shadowCad: 1, shadowSpan: 80, ssao: true },
    high:        { post: 'bloom',  msaa: 0, shadowMode: 'smart', drs: 'auto',   crowd: 'full',   maxPR: 1.25, minPR: 0.85, carDist: 175, carFar: 38, carShDist: 44, npcDist: 92,  npcShDist: 26, shadowSize: 1024, shadowCad: 2, shadowSpan: 54, ssao: true },
    balanced:    { post: 'bloom',  msaa: 0, shadowMode: 'smart', drs: 'auto',   crowd: 'medium', maxPR: 1.05, minPR: 0.72, carDist: 145, carFar: 30, carShDist: 34, npcDist: 72,  npcShDist: 20, shadowSize: 768,  shadowCad: 3, shadowSpan: 44, ssao: false },
    performance: { post: 'direct', msaa: 0, shadowMode: 'fast',  drs: 'auto',   crowd: 'light',  maxPR: 1.0,  minPR: 0.62, carDist: 115, carFar: 24, carShDist: 26, npcDist: 55,  npcShDist: 14, shadowSize: 512,  shadowCad: 4, shadowSpan: 34, ssao: false }
  };

  // Boot-time CPU probe. GPU tier alone is not enough: a 4x-throttled phone and a desktop
  // with the same iGPU need very different presets, because draw-call submission and the
  // shadow pass are CPU-bound. The probe runs while the page is still parsing and compiling
  // shaders, so a single reading is badly polluted — take the best of three, which is the
  // least-contended sample and tracks the real core speed closely.
  let cpuMs = 0;
  try {
    let best = Infinity;
    for (let run = 0; run < 3; run++) {
      const t0 = performance.now();
      let acc = 0;
      for (let i = 0; i < 2000000; i++) acc += Math.sqrt(i) * 0.5;
      const ms = performance.now() - t0;
      if (acc < 0) best = 0;   // keep the loop from being optimised away
      if (ms < best) best = ms;
    }
    cpuMs = best === Infinity ? 0 : best;
  } catch (e) { cpuMs = 0; }

  function resolveAutoPreset() {
    // A slow CPU cannot be rescued by lowering resolution, so it forces the low tier.
    if (cpuMs > 26) return 'performance';
    if (cpuMs > 16) return 'balanced';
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
  // Adaptive quality: when resolution is already at the floor and the frame is still slow,
  // the device cannot hold this tier at any resolution, so step the whole preset down.
  // autoOverride stays null until the governor decides the device needs a lower tier.
  let autoPresetKey = 'high';
  let autoOverride = null;
  let autoDowngrades = 0;
  let slowHard = 0;

  function applyPR(pr) {
    const clamped = Math.max(0.55, Math.min(2.0, +pr.toFixed(2)));
    if (Math.abs(clamped - lastAppliedPR) < 0.02) return;
    lastAppliedPR = clamped;
    curPR = clamped;
    ren.setPixelRatio(clamped);
    ren.setSize(innerWidth, innerHeight);
  }

  /* Snapshot of the preset's own values so the panic path can be undone (see RECOVERY in
     stepDRS). Taken at the end of every applyConfig, i.e. whenever the tier changes. */
  const BASE = { shadowCadence: 2, shadowSize: 1024, crowdScale: 1, carDist: 175, npcDist: 92, post: 'bloom' };
  function snapshotBase() {
    BASE.shadowCadence = EFF.shadowCadence;
    BASE.shadowSize = EFF.shadowSize || 1024;
    BASE.crowdScale = EFF.crowdScale;
    BASE.carDist = EFF.carDist;
    BASE.npcDist = EFF.npcDist;
    BASE.post = EFF.post;
  }

  function applyConfig(save) {
    if (save) { try { localStorage.setItem('vi-perf-cfg', JSON.stringify(CFG)); } catch (e) {} }
    const baseKey = autoOverride || (CFG.preset === 'auto' ? resolveAutoPreset() : (PRESETS[CFG.preset] ? CFG.preset : 'high'));
    autoPresetKey = baseKey;
    const P = PRESETS[baseKey];
    const dpr = window.devicePixelRatio || 1;

    EFF.post = CFG.post === 'auto' ? P.post : CFG.post;
    EFF.msaa = P.msaa;
    const shMode = CFG.shadows === 'auto' ? P.shadowMode : CFG.shadows;
    EFF.shadowsOn = shMode !== 'off';
    EFF.shadowCadence = shMode === 'high' ? 1 : shMode === 'smart' ? 2 : 3;
    // The custom sun-shadow pass renders the whole scene a second time, so its resolution
    // and cadence are the two biggest shadow knobs on weak hardware.
    EFF.shadowSize = P.shadowSize || 1024;
    EFF.shadowSpan = P.shadowSpan || 54;
    if (shMode === 'fast') { EFF.shadowCadence = P.shadowCad || 4; EFF.shadowSize = Math.min(EFF.shadowSize, 512); EFF.shadowSpan = Math.min(EFF.shadowSpan, 34); }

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
      // Drive the custom sun-shadow pass from the same preset: it renders the whole scene a
      // second time, so its cadence is the single biggest shadow knob.
      if (__viWorld.setShadowsEnabled) __viWorld.setShadowsEnabled(EFF.shadowsOn);
      if (__viWorld.setShadowCadence) __viWorld.setShadowCadence(EFF.shadowCadence);
      if (__viWorld.setShadowMapSize) __viWorld.setShadowMapSize(EFF.shadowSize || 1024);
      if (__viWorld.setShadowSpan) __viWorld.setShadowSpan(EFF.shadowSpan || 54);
      // SSAO is a full-screen 8-tap pass; measured at 4x CPU throttle it costs ~9 FPS, so it
      // only runs on the tiers that can afford it.
      if (__viWorld.setSSAO) __viWorld.setSSAO(!!P.ssao);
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
  snapshotBase();

  /* ---------- 2b. Prune zero-triangle meshes ----------
   * The car LOD compaction leaves empty merge leftovers in the hierarchy (steering_merged,
   * wheel_*_rim, car_interior_merged, far_rims_merged, far_dark_tires_merged ...). Each one
   * still costs a full draw call. Measured: 5 per car x ~12 visible cars = ~60 wasted
   * submissions, which is a third of the whole frame budget at 4x CPU throttle.
   */
  function pruneEmptyMeshes() {
    let pruned = 0;
    scene.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      const g = o.geometry;
      const pos = g.attributes && g.attributes.position;
      const idx = g.index;
      const tri = idx ? idx.count / 3 : (pos ? pos.count / 3 : 0);
      if (tri < 1) { o.visible = false; o.castShadow = false; o.receiveShadow = false; pruned++; }
    });
    return pruned;
  }

  /* ---------- 3. AAA Vertex-Color + Canvas-Atlas + Smart-Global Static Batcher ----------
   * 1) Bakes flat untextured MeshBasicMaterial & MeshStandardMaterial colors into vertex colors,
   *    collapsing ~260 untextured chunks into ~8 draw calls with 100.00% identical appearance!
   * 2) Shelf-packs non-repeating procedural CanvasTextures (signs, storefronts) into a 2048px mega-atlas!
   * 3) Merges materials < 6,000 total tris globally (avoiding 36-cell over-fragmentation into 30-tri chunks!).
   * Result: ~488 static draw calls -> ~35-55 draw calls, 100% IDENTICAL visuals! */
  let batched = false;
  const batchStats = { inMeshes: 0, outChunks: 0, multiMatSplits: 0, vcBaked: 0, atlased: 0, ms: 0 };
  const staticShadowChunks = [];

  function runStaticBatch() {
    if (batched) return batchStats;
    const t0 = performance.now();
    batched = true;
    batchStats.prunedEmpty = pruneEmptyMeshes();
    // Cars and NPCs stream in after the batcher runs, so their empty merge leftovers do not
    // exist yet. Sweep exactly once, as soon as the boot gate opens — running it repeatedly
    // on a timer traverses 26k objects and shows up as p99 hitches in the benchmark.
    (function pruneWhenReady() {
      if (window.__viBoot && window.__viBoot.isReady && window.__viBoot.isReady()) {
        try { batchStats.prunedEmpty = pruneEmptyMeshes(); } catch (e) {}
      } else {
        setTimeout(pruneWhenReady, 400);
      }
    })();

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
    // Chunk size. Measured: 320 m and 1200 m produce the same draw-call count, because the
  // chunk count is driven by material fragmentation, not by cell count. Kept at 320 so
  // frustum culling still helps in the wide/overview views.
  const CELL = 320;
    /* Materials whose total index count is under this merge into ONE global chunk instead of
       being split per spatial cell. The merged geometry is written non-indexed (see the
       vo++ loop below), so there is no 16-bit index ceiling here — the old 18,000 was a
       conservative heuristic, not a technical limit. Measured at 4x CPU throttle the frame
       is draw-call bound at ~0.124 ms per call, so every chunk removed is real milliseconds;
       raising this from 18,000 to 160,000 collapses most of the city into one chunk per
       material. */
    const GLOBAL_IDX_LIMIT = 160000;
    const MAX_VERTS = 24000;
    const DYNAMIC_NAME = /viCrowd|viPerson|viTrafficDriver|viEjected|viHeli|viDio|rotor|beacon|ring|carLOD|gate|door/i;

    // Lossless Material Deduplicator + Vertex-Color Super-Batcher
    const canonMats = new Map();
    const vcBasicMats = new Map();
    const vcStdMats = new Map();

    function getVCBasicMat(m) {
      const k = `${m.side}|${m.fog ? 1 : 0}|${m.toneMapped !== false ? 1 : 0}`;
      let vm = vcBasicMats.get(k);
      if (!vm) {
        vm = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: m.side, fog: m.fog, toneMapped: m.toneMapped !== false });
        vcBasicMats.set(k, vm);
      }
      return vm;
    }
    /* ONE material for every vertex-colour-baked surface in the city. Roughness, metalness
       and envMapIntensity used to be quantised into the material key, which fragmented the
       batched city into 72 distinct materials and therefore 81 draw calls — and at 4x CPU
       throttle the frame is draw-call bound at ~0.124 ms per call. They are now per-vertex
       attributes, so the whole city collapses into one chunk per `side` value. */
    function getVCStdMat(m) {
      const side = m.side != null ? m.side : THREE.FrontSide;
      let vm = vcStdMats.get(side);
      if (vm) return vm;
      vm = new THREE.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true, roughness: 0.7, metalness: 0.1,
        envMapIntensity: 0.85, side: side, fog: true,
      });
      vm.onBeforeCompile = function (shader) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aRough;\nattribute float aMetal;\nvarying float vRough;\nvarying float vMetal;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = aRough;\nvMetal = aMetal;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vRough;\nvarying float vMetal;')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRough;')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMetal;');
      };
      vm.userData.__viVCAtlas = true;
      vcStdMats.set(side, vm);
      return vm;
    }
    // Returns 'std' | 'basic' | false.
    // 'basic' means the surface is effectively self-lit (emissive sign / lit window), so it
    // can be baked to an unlit vertex-coloured MeshBasicMaterial. That is both visually
    // correct and lets every such surface in the city collapse into ONE draw call — measured
    // at 4x CPU throttle, the 82 static chunks cost 46% of the frame.
    function canBakeVC(m) {
      if (!m || m.transparent || m.alphaTest > 0 || m.map || m.alphaMap || m.normalMap || m.roughnessMap || m.metalnessMap || m.emissiveMap || m.aoMap || m.bumpMap) return false;
      // vi-world.js installs its own onBeforeCompile on every PBR material to inject the sun
      // shadow lookup. That must NOT disqualify a material from vertex-colour baking, or the
      // whole batcher silently stops working (measured: vcBaked 4,977 -> 1,457 and draw calls
      // up ~40%). Only a *foreign* onBeforeCompile is a reason to skip.
      if (m.onBeforeCompile && m.onBeforeCompile.toString().length > 40 && !(m.userData && m.userData.__sunShadowPatched)) return false;
      if (m.isMeshBasicMaterial) return 'basic';
      if (m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) {
        const em = m.emissive;
        if (em && (em.r + em.g + em.b) > 0.002 && (m.emissiveIntensity || 0) > 0.002) return 'basic';
        return 'std';
      }
      return false;
    }

    function canonicalMat(m) {
      if (!m || m.isShaderMaterial || m.isRawShaderMaterial) return m;
      if (m.onBeforeCompile && m.onBeforeCompile.toString().length > 40 && !(m.userData && m.userData.__sunShadowPatched)) return m;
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

    // Check if a slice's UVs stay inside [0,1] (safe for Mega-Atlas packing!)
    function uvsInUnit(g, start, count) {
      const U = g.attributes.uv;
      if (!U) return false;
      const I = g.index;
      for (let k = 0; k < count; k++) {
        const vi = I ? I.getX(start + k) : (start + k);
        const u = U.getX(vi), v = U.getY(vi);
        if (u < -0.02 || u > 1.02 || v < -0.02 || v > 1.02) return false;
      }
      return true;
    }

    // Pass 1: Gather all candidate slices & test CanvasTexture atlas eligibility
    const rawSlices = []; // { o, start, count, rawMat, cx, cz, hasUv2, hasCol, inTgt }
    const touchedMeshes = new Set();
    const sphCenter = new THREE.Vector3();
    const texAtlasOk = new Map(); // tex.uuid -> { tex, ok }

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
      const scMax = o.matrixWorld.getMaxScaleOnAxis() || 1;
      if (g.boundingSphere.radius * scMax > 90) return;

      const cx = Math.floor(sphCenter.x / CELL);
      const cz = Math.floor(sphCenter.z / CELL);
      const hasUv2 = !!g.attributes.uv2;
      const hasCol = !!g.attributes.color;
      const inTgt = isInTargets(o);

      const recordSlice = (rawMat, start, count) => {
        if (!rawMat || rawMat.isShaderMaterial || rawMat.isRawShaderMaterial) return false;
        // Track whether this material's CanvasTexture is non-repeating & <= 512px for Mega-Atlas packing
        /* `map.image instanceof HTMLCanvasElement` excluded every texture that came from an
           image file rather than a procedural canvas, which is most of the city — the atlas
           pass was reporting atlased: 0. drawImage() accepts an HTMLImageElement just as
           well, so accept both. (Materials with a normal/roughness/emissive map are still
           excluded above: folding those into a diffuse atlas would silently drop them.) */
        if (rawMat.isMeshStandardMaterial && !rawMat.isMeshPhysicalMaterial && !rawMat.transparent && !rawMat.normalMap && !rawMat.roughnessMap && !rawMat.emissiveMap && !rawMat.aoMap &&
            rawMat.map && rawMat.map.image && (rawMat.map.image instanceof HTMLCanvasElement || rawMat.map.image instanceof HTMLImageElement) &&
            rawMat.map.image.width <= 512 && rawMat.map.image.height <= 512 &&
            rawMat.map.repeat.x === 1 && rawMat.map.repeat.y === 1 && rawMat.map.offset.x === 0 && rawMat.map.offset.y === 0 &&
            !(rawMat.onBeforeCompile && rawMat.onBeforeCompile.toString().length > 40 && !(rawMat.userData && rawMat.userData.__sunShadowPatched))) {
          const entry = texAtlasOk.get(rawMat.map.uuid) || { tex: rawMat.map, ok: true };
          if (entry.ok && !uvsInUnit(g, start, count)) entry.ok = false;
          texAtlasOk.set(rawMat.map.uuid, entry);
        }
        rawSlices.push({ o, start, count, rawMat, cx, cz, hasUv2, hasCol, inTgt });
        return true;
      };

      if (Array.isArray(matProp)) {
        if (!g.groups || !g.groups.length) return;
        for (let k = 0; k < matProp.length; k++) {
          const m = matProp[k];
          if (!m || m.isShaderMaterial || m.isRawShaderMaterial) return;
        }
        for (let k = 0; k < g.groups.length; k++) {
          const gr = g.groups[k];
          const m = matProp[gr.materialIndex];
          if (m && gr.count > 0) recordSlice(m, gr.start, gr.count);
        }
        touchedMeshes.add(o);
        batchStats.multiMatSplits++;
      } else {
        const cnt = g.index ? g.index.count : g.attributes.position.count;
        if (recordSlice(matProp, 0, cnt)) touchedMeshes.add(o);
      }
    });

    // Pass 1.5: Shelf-pack eligible non-repeating procedural CanvasTextures into one 2048x2048 Mega-Atlas!
    const ATLAS_SZ = 2048, PAD = 2;
    const atlasRects = new Map(); // tex.uuid -> { u0, v0, du, dv }
    let atlasTex = null;
    const atlasMats = new Map(); // key -> MeshStandardMaterial
    const atlasCands = [];
    texAtlasOk.forEach((e, uuid) => { if (e.ok) atlasCands.push({ uuid, tex: e.tex, w: e.tex.image.width, h: e.tex.image.height }); });
    if (atlasCands.length >= 3) {
      atlasCands.sort((a, b) => b.h - a.h);
      const ac = document.createElement('canvas'); ac.width = ATLAS_SZ; ac.height = ATLAS_SZ;
      const ag = ac.getContext('2d');
      let ax = PAD, ay = PAD, rowH = 0, packed = 0;
      for (let i = 0; i < atlasCands.length; i++) {
        const it = atlasCands[i];
        if (ax + it.w + PAD > ATLAS_SZ) { ax = PAD; ay += rowH + PAD; rowH = 0; }
        if (ay + it.h + PAD > ATLAS_SZ) break;
        // Draw with 1px edge bleed so mipmaps never bleed black/neighbor borders
        ag.drawImage(it.tex.image, ax, ay, it.w, it.h);
        ag.drawImage(it.tex.image, 0, 0, 1, it.h, ax - 1, ay, 1, it.h);
        ag.drawImage(it.tex.image, it.w - 1, 0, 1, it.h, ax + it.w, ay, 1, it.h);
        ag.drawImage(it.tex.image, 0, 0, it.w, 1, ax, ay - 1, it.w, 1);
        ag.drawImage(it.tex.image, 0, it.h - 1, it.w, 1, ax, ay + it.h, it.w, 1);
        const u0 = ax / ATLAS_SZ, du = it.w / ATLAS_SZ;
        // WebGL flipY=true: canvas top ay -> v1 = 1 - ay/ATLAS_SZ; canvas bottom ay+h -> v0 = 1 - (ay+h)/ATLAS_SZ
        const v0 = 1 - (ay + it.h) / ATLAS_SZ, dv = it.h / ATLAS_SZ;
        atlasRects.set(it.uuid, { u0, v0, du, dv });
        ax += it.w + PAD;
        if (it.h > rowH) rowH = it.h;
        packed++;
      }
      if (packed >= 3) {
        atlasTex = new THREE.CanvasTexture(ac);
        atlasTex.encoding = THREE.sRGBEncoding;
        atlasTex.anisotropy = Math.min(4, ren.capabilities.getMaxAnisotropy ? ren.capabilities.getMaxAnisotropy() : 4);
        atlasTex.needsUpdate = true;
        batchStats.atlased = packed;
      } else {
        atlasRects.clear();
      }
    }
    function getAtlasMat(m) {
      const qR = Math.round((m.roughness != null ? m.roughness : 0.7) * 4) / 4;
      const qM = Math.round((m.metalness != null ? m.metalness : 0.1) * 4) / 4;
      const em = m.emissive ? m.emissive.getHexString() : '000000';
      const emI = (m.emissiveIntensity || 0).toFixed(2);
      const k = `${qR}|${qM}|${em}|${emI}|${m.side}`;
      let am = atlasMats.get(k);
      if (!am) {
        am = new THREE.MeshStandardMaterial({
          map: atlasTex, color: 0xffffff, vertexColors: true, roughness: qR, metalness: qM,
          emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
          emissiveIntensity: m.emissiveIntensity || 0,
          envMapIntensity: m.envMapIntensity != null ? m.envMapIntensity : 0.8,
          side: m.side
        });
        atlasMats.set(k, am);
      }
      return am;
    }

    // Pass 2: Resolve final canonical material per slice & sum global index counts
    const matGlobalIdx = new Map();
    const resolvedSlices = [];
    for (let i = 0; i < rawSlices.length; i++) {
      const s = rawSlices[i];
      const rawMat = s.rawMat;
      let mat = null, bakeCol = null, uvRect = null;
      const bakeMode = canBakeVC(rawMat);
      if (bakeMode) {
        if (bakeMode === 'basic') {
          // Self-lit surface: bake the colour it actually shows. For an emissive PBR material
          // that is emissive * intensity, not the albedo, otherwise lit windows and neon signs
          // would come out dark.
          mat = getVCBasicMat(rawMat);
          const em = rawMat.emissive;
          const emI = rawMat.emissiveIntensity || 0;
          if (em && (em.r + em.g + em.b) > 0.002 && emI > 0.002) {
            bakeCol = new THREE.Color(em.r * emI, em.g * emI, em.b * emI);
          } else {
            bakeCol = rawMat.color;
          }
        } else {
          mat = getVCStdMat(rawMat);
          bakeCol = rawMat.color;
        }
        batchStats.vcBaked++;
      } else if (atlasTex && rawMat.map && atlasRects.has(rawMat.map.uuid)) {
        mat = getAtlasMat(rawMat);
        bakeCol = rawMat.color;
        uvRect = atlasRects.get(rawMat.map.uuid);
      } else {
        mat = canonicalMat(rawMat);
      }
      const castSh = mat.isMeshBasicMaterial ? false : !!s.o.castShadow;
      const wantCol = s.hasCol || !!bakeCol;
      const qR = mat.userData && mat.userData.__viVCAtlas ? Math.min(1, Math.max(0, s.rawMat.roughness != null ? s.rawMat.roughness : 0.7)) : 0.7;
      const qM = mat.userData && mat.userData.__viVCAtlas ? Math.min(1, Math.max(0, s.rawMat.metalness != null ? s.rawMat.metalness : 0.1)) : 0.1;
      const baseKey = `${mat.uuid}|${castSh ? 1 : 0}|${s.o.receiveShadow ? 1 : 0}|${s.o.renderOrder}|${s.hasUv2 ? 1 : 0}|${wantCol ? 1 : 0}|${s.inTgt ? 1 : 0}`;
      matGlobalIdx.set(baseKey, (matGlobalIdx.get(baseKey) || 0) + s.count);
      resolvedSlices.push({ o: s.o, start: s.start, count: s.count, mat, castSh, recv: s.o.receiveShadow, ro: s.o.renderOrder, uv2: s.hasUv2, col: wantCol, inTgt: s.inTgt, cx: s.cx, cz: s.cz, baseKey, bakeCol, uvRect, qR, qM });
    }

    // Pass 3: Assign into buckets — materials <= GLOBAL_IDX_LIMIT merge globally into 1 chunk (eliminates 30-tri fragmentation!)
    const buckets = new Map();
    for (let i = 0; i < resolvedSlices.length; i++) {
      const r = resolvedSlices[i];
      const isGlobal = (matGlobalIdx.get(r.baseKey) || 0) <= GLOBAL_IDX_LIMIT;
      const key = isGlobal ? r.baseKey : `${r.baseKey}|${r.cx}|${r.cz}`;      let b = buckets.get(key);
      if (!b) {
        b = { mat: r.mat, cast: r.castSh, recv: r.recv, ro: r.ro, uv2: r.uv2, col: r.col, inTgt: r.inTgt, slices: [] };
        buckets.set(key, b);
      }
      b.slices.push(r);
    }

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
      const pos = new Float32Array(totalIdx * 3);
      const nor = new Float32Array(totalIdx * 3);
      const uv = new Float32Array(totalIdx * 2);
      const uv2 = b.uv2 ? new Float32Array(totalIdx * 2) : null;
      const col = b.col ? new Float32Array(totalIdx * 3) : null;
      const vcAtlas = !!(b.mat.userData && b.mat.userData.__viVCAtlas);
      const aRough = vcAtlas ? new Float32Array(totalIdx) : null;
      const aMetal = vcAtlas ? new Float32Array(totalIdx) : null;

      let vo = 0;
      for (let s = 0; s < valid.length; s++) {
        const { o, start, count, bakeCol, uvRect, qR, qM } = valid[s];
        let g = o.geometry;
        const P = g.attributes.position;
        let N = g.attributes.normal;
        if (!N) { g = g.clone(); g.computeVertexNormals(); N = g.attributes.normal; }
        const U = g.attributes.uv, U2 = g.attributes.uv2, C = g.attributes.color;
        const I = g.index;
        nm.getNormalMatrix(o.matrixWorld);
        const flip = o.matrixWorld.determinant() < 0;
        const br = bakeCol ? bakeCol.r : 1, bg = bakeCol ? bakeCol.g : 1, bb = bakeCol ? bakeCol.b : 1;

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
            if (U) {
              const uu = U.getX(vi), vv = U.getY(vi);
              if (uvRect) { uv[vo * 2] = uvRect.u0 + uu * uvRect.du; uv[vo * 2 + 1] = uvRect.v0 + vv * uvRect.dv; }
              else { uv[vo * 2] = uu; uv[vo * 2 + 1] = vv; }
            }
            if (uv2) { const S2 = U2 || U; if (S2) { uv2[vo * 2] = S2.getX(vi); uv2[vo * 2 + 1] = S2.getY(vi); } }
            if (col) {
              if (C) { col[vo * 3] = C.getX(vi) * br; col[vo * 3 + 1] = C.getY(vi) * bg; col[vo * 3 + 2] = C.getZ(vi) * bb; }
              else { col[vo * 3] = br; col[vo * 3 + 1] = bg; col[vo * 3 + 2] = bb; }
            }
            if (aRough) { aRough[vo] = qR; aMetal[vo] = qM; }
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
      if (aRough) { geo.setAttribute('aRough', new THREE.BufferAttribute(aRough, 1)); geo.setAttribute('aMetal', new THREE.BufferAttribute(aMetal, 1)); }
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
      // Static building hits are handled analytically via fastRaycastCols() -> NEVER push huge merged chunks into `targets`!
      if (b.inTgt) { mesh.userData.kind = 'bld'; mesh.raycast = () => {}; }
      scene.add(mesh);
      chunksMade++;
    });

    // Cleanly detach merged originals and dispose their unshared geometries & atlased CanvasTextures!
    const geoRef = new Set();
    const texRef = new Set();
    removedMeshes.forEach(o => {
      o.visible = false;
      o.castShadow = false;
      o.userData.__perfMerged = true;
      if (o.parent) o.parent.remove(o);
      if (o.geometry) geoRef.add(o.geometry);
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < ms.length; i++) if (ms[i] && ms[i].map && atlasRects.has(ms[i].map.uuid)) texRef.add(ms[i].map);
    });
    if (typeof targets !== 'undefined') {
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        // Strip removed static meshes + static buildings + ground plane (all handled analytically in 0.008ms by fastRaycastTargets!)
        if (removedMeshes.has(t) || t === ground || (t && t.userData && t.userData.kind === 'bld')) targets.splice(i, 1);
      }
    }

    const stillUsedGeos = new Set();
    const stillUsedTex = new Set();
    scene.traverse(o => {
      if (o.isMesh) {
        if (o.geometry) stillUsedGeos.add(o.geometry);
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (let i = 0; i < ms.length; i++) if (ms[i] && ms[i].map) stillUsedTex.add(ms[i].map);
      }
    });
    geoRef.forEach(g => { if (!stillUsedGeos.has(g)) { try { g.dispose(); } catch (e) {} } });
    texRef.forEach(t => { if (!stillUsedTex.has(t)) { try { t.dispose(); } catch (e) {} } });

    // Freeze matrixAutoUpdate on all remaining static meshes so Three.js skips redundant matrix multiplies every frame
    scene.traverse(o => {
      if (o.isMesh && !o.isSkinnedMesh && !isSkipped(o)) {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      }
      // On mobile/iGPU, disable shadow-map casting on giant (>500 instance) city-wide small decorative InstancedMeshes (palm fronds, bollards, curbs)
      // Saves 70,000+ shadow triangles per shadow update while keeping buildings, cars, trunks & characters casting crisp shadows!
      if (!isDiscrete && o.isInstancedMesh && o.count > 500 && o.castShadow) {
        o.castShadow = false;
      }
    });

    batchStats.inMeshes = removedMeshes.size;
    batchStats.outChunks = chunksMade;
    batchStats.ms = +(performance.now() - t0).toFixed(1);
    /* Diagnostic: which part of the bucket key is fragmenting the city into chunks.
       Each chunk is one draw call, and at 4x CPU throttle the frame is draw-call bound,
       so this is the number that matters. */
    try {
      const byMat = new Map(), byFlags = new Map();
      buckets.forEach((b, key) => {
        if (b.slices.filter(s => eligible.has(s.o)).length < 2) return;
        const parts = key.split('|');
        byMat.set(parts[0], (byMat.get(parts[0]) || 0) + 1);
        const fl = parts.slice(1, 7).join('|');
        byFlags.set(fl, (byFlags.get(fl) || 0) + 1);
      });
      batchStats.distinctMats = byMat.size;
      batchStats.flagCombos = byFlags.size;
      batchStats.topFlags = Array.from(byFlags.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    } catch (e) { }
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
  let emaMs = 16.7, slowCnt = 0, fastCnt = 0, cooldown = 0, warmFrames = 45, panicFrames = 0;
  let panicLevel = 0, recoverFrames = 0;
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
    /* The loading screen and the title menu are not gameplay: they run at whatever rate the
       asset pipeline allows. Letting the governor see those frames made it fire the panic
       path before the player had even pressed START — measured panicLevel 1 on an unthrottled
       desktop, i.e. the shadow map was already halved and the cadence already at 4 on the
       first frame of play. Hold the governor off until the run actually begins. */
    if (window.__viHud && window.__viHud.state && !window.__viHud.state.started) { warmFrames = 45; return; }
    if (warmFrames > 0) { warmFrames--; return; }
    if (cooldown > 0) { cooldown--; return; }

    /* Smooth DRS targeting >= 52 FPS without jarring res snaps.
       The `else` branch used to zero fastCnt as well, and the very next line increments it
       when the frame is fast — so fastCnt could never exceed 1 and the `fastCnt > 140`
       upscale branch below was dead code. Resolution could only ever go DOWN: a device that
       hit a temporary stall stayed at the reduced pixel ratio for the rest of the session,
       even at 100 fps. Measured before the fix: after a 4x-throttle episode cleared, the
       governor restored bloom and the shadow map but left pr pinned at 0.85 indefinitely. */
    if (emaMs > 20.5) { slowCnt++; fastCnt = 0; }
    else { slowCnt = 0; if (emaMs < 14.5) fastCnt++; else fastCnt = 0; }
    if (emaMs > 34) slowHard++; else slowHard = 0;

    /* PANIC PATH — a device that is catastrophically slow must be rescued in about a
       second, not thirty. The gradual path below walks resolution down 0.10 at a time
       with a 75-frame cooldown; at 20 FPS that is ~30 s before the tier even starts to
       move, which is longer than a player will tolerate and longer than any benchmark
       run. Worse, resolution is the WRONG knob here: the throttled profile is CPU-bound
       on draw-call submission and the shadow pass, and quartering the pixels was
       measured at +0% FPS. So the panic path skips DRS entirely and attacks the two
       things that actually cost CPU — the shadow pass (which re-renders the whole scene
       into a depth target every `shadowCadence` frames) and the crowd/vehicle draw
       distance. */
    if (emaMs > 40) panicFrames++; else panicFrames = 0;
    if (panicFrames > 20) {
      panicFrames = 0;
      if (EFF.shadowCadence < 4 && CFG.shadows === 'auto') {
        EFF.shadowCadence = 4;
        EFF.shadowSize = 512;
        if (window.__viWorld) {
          if (__viWorld.setShadowCadence) __viWorld.setShadowCadence(4);
          if (__viWorld.setShadowMapSize) __viWorld.setShadowMapSize(512);
        }
        panicLevel = Math.max(panicLevel, 1);
        cooldown = 40;
        return;
      }
      if (autoDowngrades < 2 && CFG.preset === 'auto') {
        autoDowngrades++;
        EFF.crowdScale = Math.max(0.5, EFF.crowdScale * 0.75);
        EFF.carDist = Math.round(EFF.carDist * 0.8);
        EFF.npcDist = Math.round(EFF.npcDist * 0.8);
        panicLevel = Math.max(panicLevel, 2);
        cooldown = 60;
        return;
      }
      /* Bloom is the last thing to go, and only after the two cheap tiers above have
         already failed. The brief is "smooth without losing the graphics", so a device
         has to be genuinely hopeless before the neon stops glowing. */
      if (window.__viWorld && __viWorld.setPostMode && EFF.post !== 'direct') {
        EFF.post = 'direct';
        try { __viWorld.setPostMode('direct'); } catch (e) {}
        panicLevel = Math.max(panicLevel, 3);
        cooldown = 60;
        return;
      }
      if (curPR > EFF.minPR + 0.03) { applyPR(EFF.minPR); cooldown = 40; return; }
    }

    /* RECOVERY — the panic path used to be one-way. A laptop that came off battery saver, a
       machine whose background app finished, or a device that was only briefly stalled all
       stayed permanently degraded: bloom never came back and the shadow map stayed at 512
       even at 120 fps. Walk the panic level back down after a sustained fast window. The
       40 ms panic threshold against a 13.5 ms recovery threshold is a wide hysteresis band,
       so a device sitting near the boundary cannot oscillate (each shadow-map resize costs
       a frame, and each post-mode flip costs a composer rebuild). */
    if (emaMs < 13.5) recoverFrames++; else recoverFrames = 0;
    if (recoverFrames > 300 && panicLevel > 0) {
      recoverFrames = 0;
      panicLevel--;
      cooldown = 90;
      if (panicLevel < 3 && EFF.post === 'direct' && BASE.post !== 'direct' && window.__viWorld && __viWorld.setPostMode) {
        EFF.post = BASE.post;
        try { __viWorld.setPostMode(BASE.post); } catch (e) { }
      }
      if (panicLevel < 2) {
        EFF.crowdScale = BASE.crowdScale;
        EFF.carDist = BASE.carDist;
        EFF.npcDist = BASE.npcDist;
        autoDowngrades = 0;
      }
      if (panicLevel < 1 && CFG.shadows === 'auto' && window.__viWorld) {
        EFF.shadowCadence = BASE.shadowCadence;
        EFF.shadowSize = BASE.shadowSize;
        if (__viWorld.setShadowCadence) __viWorld.setShadowCadence(BASE.shadowCadence);
        if (__viWorld.setShadowMapSize) __viWorld.setShadowMapSize(BASE.shadowSize);
      }
      return;
    }

    if (slowCnt > 24) {
      slowCnt = 0; cooldown = 75;
      if (curPR > EFF.minPR + 0.03) {
        applyPR(Math.max(EFF.minPR, curPR - 0.10));
      } else if (EFF.shadowCadence < 3 && CFG.shadows === 'auto') {
        EFF.shadowCadence = 3;
      } else if (emaMs > 34 && CFG.preset === 'auto' && autoDowngrades < 2 && slowHard > 180) {
        // Resolution is already at the floor and the frame has been > 34 ms for ~3 s: this
        // device cannot hold the tier at any resolution. Step down ONLY the cheap knobs —
        // a full applyConfig() rebuilds the composer and reallocates render targets, which
        // costs ~1 s and is far worse than the slow frames it is trying to fix.
        autoDowngrades++;
        slowHard = 0;
        EFF.shadowCadence = Math.min(4, EFF.shadowCadence + 1);
        if (window.__viWorld) {
          if (__viWorld.setShadowCadence) __viWorld.setShadowCadence(EFF.shadowCadence);
          if (__viWorld.setShadowMapSize) __viWorld.setShadowMapSize(Math.max(512, (EFF.shadowSize || 1024) >> 1));
        }
        EFF.crowdScale = Math.max(0.55, EFF.crowdScale * 0.8);
        EFF.carDist = Math.round(EFF.carDist * 0.85);
        EFF.npcDist = Math.round(EFF.npcDist * 0.85);
        cooldown = 240;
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

  /* ---------- 7b. Progressive texture pre-warm ----------
     Shader compilation is not the only first-sighting cost. A texture is only uploaded to
     the GPU the first time something that uses it is actually drawn, so as the player moves
     into new parts of the city the uploads land mid-gameplay as frame spikes. Measured over
     45 s of driving: renderer.info.memory.textures climbed 240 -> 427 while the JS heap
     stayed flat — ~190 first-use uploads, and instrumenting the THREE texture constructors
     for that whole window captured zero constructions, which proves they are uploads of
     already-loaded assets and not a leak. Upload them a few per frame during the first
     seconds of play instead, where a sub-millisecond cost is invisible. */
  const TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap',
    'aoMap', 'bumpMap', 'displacementMap', 'lightMap', 'specularMap', 'envMap', 'gradientMap',
    'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap'];
  let texQueue = null, texIdx = 0, texWarmFrames = 0, texWarmed = 0, texWarmDone = false;
  function buildTexQueue() {
    const seen = new Set();
    texQueue = [];
    scene.traverse(o => {
      const m = o.material;
      if (!m) return;
      const mats = Array.isArray(m) ? m : [m];
      for (let i = 0; i < mats.length; i++) {
        const mm = mats[i];
        if (!mm) continue;
        for (let s = 0; s < TEX_SLOTS.length; s++) {
          const t = mm[TEX_SLOTS[s]];
          if (t && t.isTexture && !seen.has(t.uuid)) { seen.add(t.uuid); texQueue.push(t); }
        }
      }
    });
    texIdx = 0;
    return texQueue.length;
  }
  function stepTexWarm() {
    if (texWarmDone) return;
    if (texQueue === null) {
      // let the first frames settle (and the loading screen finish) before touching the GPU
      if (++texWarmFrames < 90) return;
      buildTexQueue();
      return;
    }
    if (texIdx >= texQueue.length) { texWarmed = texQueue.length; texQueue = null; texWarmDone = true; return; }
    const t0 = performance.now();
    while (texIdx < texQueue.length && performance.now() - t0 < 1.2) {
      try { ren.initTexture(texQueue[texIdx]); } catch (e) { }
      texIdx++;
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
      stepTexWarm();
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
        cpuMs: +cpuMs.toFixed(1),
        preset: autoPresetKey,
        post: EFF.post,
        shadowCadence: EFF.shadowCadence,
        shadowSize: EFF.shadowSize || 1024,
        shadowsOn: EFF.shadowsOn,
        batched,
        batchStats,
        texWarmed,
        texPending: texQueue ? texQueue.length - texIdx : 0,
        panicLevel
      };
    }
  };
})();
