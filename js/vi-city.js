/* ============================================================================
   VI CITY · architecture + map expansion for game.html
   Loaded after js/vi-world.js, before js/vi-hud.js. Shares the game's globals.
   - Real-scale facade materials (glass curtain wall, Art Deco, residential,
     precast office) with colour / emissive / roughness-metalness / normal maps,
     metre-true UVs, parapets, crowns, deco spires, storefront podiums.
   - Ocean Drive: Art Deco hotels with vertical neon blade signs facing the beach.
   - South Beach: YEN NEETHI main stage (LED wall, truss, light beams, crowd),
     lifeguard towers, umbrellas, loungers.
   - Palm Grove (west): single-family homes, lawns, hedges, palms, local streets.
   - Leonida Expressway (east): divided boulevard, barriers, overhead sign
     gantries, its own fast traffic.
   - Port of Vice (east): warehouses, container stacks, gantry cranes, harbour.
   - Bayfront Park (north): lawns, lake, paths, Ferris wheel, YEN NEETHI sign.
   - Exposes window.VI_MAPX so the minimap / full map draw all of it.
   ========================================================================== */
(() => {
  'use strict';
  if (typeof scene === 'undefined' || typeof THREE === 'undefined') return;
  const OFF = (new URLSearchParams(location.search).get('vi-off') || '').split(',');
  if (OFF.includes('city')) return;
  const lin = hex => { const c = new THREE.Color(hex); if (c.convertSRGBToLinear) c.convertSRGBToLinear(); return c; };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pickR = a => a[(Math.random() * a.length) | 0];
  const aniso = Math.min(8, ren.capabilities.getMaxAnisotropy ? ren.capabilities.getMaxAnisotropy() : 4);
  const TL = new THREE.TextureLoader();
  const RLx = []; for (let k = -N - 1; k <= N; k++) RLx.push((k + 0.5) * P);
  const GRID = (N + 0.5) * P + 8; // outer edge of the grid ring road (266 + 8 = 274)
  const craneBeacons = [];
  const MAPX = { lawn: [], water: [], apron: [], sand: [], roads: [], blds: [], labels: [], paths: [], circles: [] };
  window.VI_MAPX = MAPX;
  const d3 = new THREE.Object3D();
  const canvasTex = (c, srgb = true, rep) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.encoding = THREE.sRGBEncoding; if (rep) t.repeat.set(rep[0], rep[1]); return t; };
  const mk = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; };
  function heightToNormal(hc, strength = 2.2) {
    const W = hc.width, H = hc.height, src = hc.getContext('2d').getImageData(0, 0, W, H).data;
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const og = out.getContext('2d'), img = og.createImageData(W, H), d = img.data;
    const hAt = (x, y) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength, dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * W + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    og.putImageData(img, 0, 0); return out;
  }
  const noiseFill = (g, W, H, n, a, cols) => { for (let i = 0; i < n; i++) { g.fillStyle = cols ? pickR(cols) : `rgba(0,0,0,${rnd(0, a)})`; g.fillRect(rnd(0, W), rnd(0, H), rnd(1, 3), rnd(1, 3)); } };

  /* ---------- 1. Facade library ---------- */
  // Each style paints 4 canvases of one tile: colour, height (→ normal), ORM (G rough, B metal), emissive.
  function facade(spec) {
    const S2 = 512, bays = spec.bays, floors = spec.floors, bw = S2 / bays, fh = S2 / floors;
    const col = mk(S2, S2, () => {}), hgt = mk(S2, S2, () => {}), orm = mk(S2, S2, () => {}), emi = mk(S2, S2, () => {});
    const C = col.getContext('2d'), Hh = hgt.getContext('2d'), O = orm.getContext('2d'), E = emi.getContext('2d');
    C.fillStyle = spec.wall; C.fillRect(0, 0, S2, S2); noiseFill(C, S2, S2, 2600, 0.06);
    Hh.fillStyle = '#808080'; Hh.fillRect(0, 0, S2, S2);
    O.fillStyle = `rgb(0,${spec.wallRough},${spec.wallMetal})`; O.fillRect(0, 0, S2, S2);
    E.fillStyle = '#000'; E.fillRect(0, 0, S2, S2);
    for (let f = 0; f < floors; f++) {
      const officeLit = Math.random() < spec.floorLit;
      for (let b = 0; b < bays; b++) {
        const x0 = b * bw, y0 = f * fh, r = spec.win; // window rect inside the bay
        const wx = x0 + bw * r[0], wy = y0 + fh * r[1], ww = bw * r[2], wh = fh * r[3];
        // glass with sky gradient + per-pane variation
        const gr = C.createLinearGradient(0, wy, 0, wy + wh);
        const tint = spec.glass[(Math.random() * spec.glass.length) | 0];
        gr.addColorStop(0, tint[0]); gr.addColorStop(1, tint[1]);
        C.fillStyle = gr; C.fillRect(wx, wy, ww, wh);
        if (spec.mull) { C.fillStyle = spec.mull; for (let m = 1; m < spec.mullN; m++) C.fillRect(wx + ww * m / spec.mullN - 1, wy, 2, wh); C.fillRect(wx, wy + wh * 0.62, ww, 2); }
        // recess depth
        Hh.fillStyle = spec.recess; Hh.fillRect(wx, wy, ww, wh);
        if (spec.sill) { Hh.fillStyle = '#c8c8c8'; Hh.fillRect(wx - 2, wy + wh, ww + 4, 4); C.fillStyle = spec.sill; C.fillRect(wx - 2, wy + wh, ww + 4, 4); }
        O.fillStyle = `rgb(0,${spec.glassRough},${spec.glassMetal})`; O.fillRect(wx, wy, ww, wh);
        const lit = officeLit ? Math.random() < 0.85 : Math.random() < spec.lit;
        if (lit) {
          const warm = Math.random() < spec.warm;
          const eg = E.createLinearGradient(0, wy, 0, wy + wh);
          const c1 = officeLit ? '#e9f2ff' : warm ? '#ffcf8a' : '#bfe6ff', c2 = officeLit ? '#9fb8d8' : warm ? '#d98a3a' : '#6aa6d8';
          eg.addColorStop(0, c1); eg.addColorStop(1, c2);
          E.globalAlpha = rnd(0.55, 1); E.fillStyle = eg; E.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
          // blinds / silhouettes
          E.globalAlpha = 1; E.fillStyle = 'rgba(0,0,0,.35)';
          if (Math.random() < 0.4) E.fillRect(wx, wy, ww, wh * rnd(0.15, 0.5));
          if (Math.random() < 0.25) E.fillRect(wx + rnd(0, ww * 0.7), wy + wh * 0.3, ww * 0.18, wh * 0.7);
          E.globalAlpha = 1;
        }
      }
      if (spec.band) { // floor slab band / spandrel / eyebrow
        const by = f * fh + fh * spec.band[0], bh = fh * spec.band[1];
        C.fillStyle = spec.bandCol; C.fillRect(0, by, S2, bh);
        Hh.fillStyle = spec.bandH; Hh.fillRect(0, by, S2, bh);
        O.fillStyle = `rgb(0,${spec.bandRough},${spec.bandMetal})`; O.fillRect(0, by, S2, bh);
        if (spec.eyebrow) { C.fillStyle = 'rgba(0,0,0,.28)'; C.fillRect(0, by + bh, S2, fh * 0.06); }
      }
    }
    if (spec.fins) { for (let b = 0; b <= bays; b++) { const x = b * bw - spec.fins / 2; C.fillStyle = spec.finCol; C.fillRect(x, 0, spec.fins, S2); Hh.fillStyle = '#e0e0e0'; Hh.fillRect(x, 0, spec.fins, S2); O.fillStyle = `rgb(0,${spec.bandRough},${spec.bandMetal})`; O.fillRect(x, 0, spec.fins, S2); } }
    if (spec.grime) { const gg = C.createLinearGradient(0, 0, 0, S2); gg.addColorStop(0, 'rgba(0,0,0,0)'); gg.addColorStop(1, `rgba(40,30,30,${spec.grime})`); C.fillStyle = gg; C.fillRect(0, 0, S2, S2); }
    const m = new THREE.MeshStandardMaterial({
      map: canvasTex(col), normalMap: canvasTex(heightToNormal(hgt, spec.nStr || 2.4), false), roughnessMap: canvasTex(orm, false), metalnessMap: null,
      emissiveMap: canvasTex(emi), emissive: new THREE.Color(1, 1, 1), emissiveIntensity: spec.emI || 1.6, roughness: 1, metalness: spec.metal != null ? spec.metal : 0.05, envMapIntensity: spec.env || 1
    });
    m.userData.tile = [bays * spec.bayM, floors * spec.floorM];
    return m;
  }
  const STY = {
    glass: () => facade({ bays: 6, floors: 8, bayM: 3.0, floorM: 3.7, wall: '#46586a', wallRough: 115, wallMetal: 185, win: [0.04, 0.0, 0.92, 0.78], glass: [['#4d7590', '#182d42'], ['#5a86a2', '#1f3950'], ['#3f6a85', '#152738']],
      glassRough: 42, glassMetal: 205, mull: 'rgba(200,215,230,.58)', mullN: 2, recess: '#7a7a7a', band: [0.78, 0.22], bandCol: '#2e3b48', bandH: '#848484', bandRough: 95, bandMetal: 195,
      lit: 0.22, floorLit: 0.20, warm: 0.45, emI: 1.65, env: 1.15, nStr: 1.2, metal: 0.52 }),
    glass2: () => facade({ bays: 6, floors: 8, bayM: 3.0, floorM: 3.7, wall: '#667480', wallRough: 105, wallMetal: 185, win: [0.05, 0.02, 0.9, 0.8], glass: [['#7d8f9a', '#2e4152'], ['#8a9ba6', '#354858']],
      glassRough: 38, glassMetal: 210, mull: 'rgba(34,42,52,.72)', mullN: 3, recess: '#787878', band: [0.82, 0.18], bandCol: '#9aa4ad', bandH: '#8a8a8a', bandRough: 105, bandMetal: 170,
      lit: 0.24, floorLit: 0.14, warm: 0.5, emI: 1.55, env: 1.1, nStr: 1.2, metal: 0.48 }),
    deco: () => facade({ bays: 4, floors: 4, bayM: 3.4, floorM: 3.4, wall: '#f4efe8', wallRough: 215, wallMetal: 0, win: [0.2, 0.22, 0.6, 0.5], glass: [['#4a6f86', '#1a2c3a'], ['#3e5f75', '#16242f']],
      glassRough: 30, glassMetal: 120, mull: 'rgba(255,255,255,.85)', mullN: 3, recess: '#5c5c5c', sill: '#ffffff', band: [0.06, 0.07], bandCol: '#ffffff', bandH: '#b4b4b4', bandRough: 200, bandMetal: 0,
      eyebrow: true, fins: 6, finCol: '#ffffff', lit: 0.42, floorLit: 0, warm: 0.85, emI: 1.5, env: 0.55, grime: 0.12, nStr: 3.2 }),
    resi: () => facade({ bays: 4, floors: 6, bayM: 3.6, floorM: 3.1, wall: '#e9e6e1', wallRough: 220, wallMetal: 0, win: [0.08, 0.12, 0.84, 0.74], glass: [['#40596b', '#162430'], ['#5a6b78', '#1d2a35']],
      glassRough: 25, glassMetal: 140, mull: 'rgba(240,240,240,.75)', mullN: 2, recess: '#606060', band: [0.86, 0.14], bandCol: '#f6f5f2', bandH: '#c8c8c8', bandRough: 210, bandMetal: 0,
      eyebrow: true, lit: 0.36, floorLit: 0, warm: 0.8, emI: 1.45, env: 0.6, grime: 0.16, nStr: 3.0 }),
    office: () => facade({ bays: 5, floors: 6, bayM: 3.0, floorM: 3.8, wall: '#cdbfa8', wallRough: 225, wallMetal: 0, win: [0.16, 0.14, 0.68, 0.62], glass: [['#3b5568', '#121e28'], ['#46606f', '#16232c']],
      glassRough: 30, glassMetal: 150, mull: 'rgba(30,30,30,.6)', mullN: 2, recess: '#4a4a4a', band: [0.82, 0.18], bandCol: '#bfb09a', bandH: '#b0b0b0', bandRough: 220, bandMetal: 0,
      fins: 5, finCol: '#d8cbb6', lit: 0.3, floorLit: 0.1, warm: 0.55, emI: 1.55, env: 0.6, grime: 0.2, nStr: 3.4 })
  };
  const MATS = {}; Object.keys(STY).forEach(k => MATS[k] = STY[k]());
  const DECO_TINT = [0xf6b9c9, 0xa7e3d3, 0xf6e2b8, 0xcdb9ef, 0xa9d6ee, 0xffc9a6, 0xffffff].map(lin);
  const decoMats = DECO_TINT.map(c => { const m = MATS.deco.clone(); m.color = c; m.userData.tile = MATS.deco.userData.tile; return m; });
  const resiTint = [0xffffff, 0xf2ebe1, 0xe5ecef].map(lin);
  const resiMats = resiTint.map(c => { const m = MATS.resi.clone(); m.color = c; m.userData.tile = MATS.resi.userData.tile; return m; });
  const roofMat = new THREE.MeshStandardMaterial({ color: lin(0x55525a), roughness: 0.9, metalness: 0.05 });

  function remapBoxUV(geo, w, h, d, tile) {
    const uv = geo.attributes.uv, ou = Math.floor(Math.random() * 3), ov = 0;
    for (let f = 0; f < 6; f++) {
      if (f === 2 || f === 3) continue; // roof / floor
      const fw = (f < 2 ? d : w);
      for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * fw / tile[0] + ou, uv.getY(i) * h / tile[1] + ov); }
    }
    uv.needsUpdate = true;
  }

  /* ---------- 2. Restyle every generic downtown building ---------- */
  // Group stepped tiers sharing the same (x, z) footprint so EVERY skyscraper gets ONE cohesive
  // architectural style & tint, and parapets/crowns/spires/rooftop clutter sit at the TRUE topY!
  const towers = [];
  scene.children.forEach(o => { if (o.isMesh && o.userData.kind === 'bld' && o.geometry && o.geometry.parameters && o.geometry.type === 'BoxGeometry') towers.push(o); });
  const bldGroups = new Map();
  towers.forEach(m => {
    const gk = Math.round(m.position.x * 10) + '|' + Math.round(m.position.z * 10);
    let arr = bldGroups.get(gk);
    if (!arr) { arr = []; bldGroups.set(gk, arr); }
    arr.push(m);
  });
  const parapets = [], crowns = [], spires = [], blades = [];
  const topTiers = [];
  bldGroups.forEach(group => {
    group.sort((a, b) => (a.position.y + a.geometry.parameters.height * 0.5) - (b.position.y + b.geometry.parameters.height * 0.5));
    const baseM = group[0];
    const topM = group[group.length - 1];
    const baseW = baseM.geometry.parameters.width, baseD = baseM.geometry.parameters.depth;
    const tw = topM.geometry.parameters.width, td = topM.geometry.parameters.depth;
    const topH = topM.position.y + topM.geometry.parameters.height * 0.5;
    const x = topM.position.x, z = topM.position.z;
    const core = Math.abs(x) < 120 && Math.abs(z) < 120;
    let sty;
    if (z > 190) sty = 'deco';
    else if (core && topH > 55) sty = Math.random() < 0.6 ? 'glass' : 'glass2';
    else if (x < -150) sty = Math.random() < 0.7 ? 'resi' : 'deco';
    else sty = pickR(['office', 'office', 'resi', 'glass2', 'deco', 'glass']);
    const mat = sty === 'deco' ? pickR(decoMats) : sty === 'resi' ? pickR(resiMats) : MATS[sty];
    for (let gi = 0; gi < group.length; gi++) {
      const m = group[gi];
      const { width: w, height: h, depth: d } = m.geometry.parameters;
      const tierTop = m.position.y + h * 0.5;
      const geo = m.geometry.clone(); remapBoxUV(geo, w, h, d, mat.userData.tile);
      m.geometry = geo; m.material = [mat, mat, roofMat, roofMat, mat, mat];
      m.userData.viStyle = sty;
      // Clean ledge parapet at EVERY tier's true roof elevation (no mid-wall floating!)
      parapets.push([m.position.x, tierTop, m.position.z, w + 0.48, (gi === group.length - 1 && sty === 'deco') ? 1.5 : 0.95, d + 0.48, sty]);
    }
    if (sty === 'glass' || sty === 'glass2') crowns.push([x, topH, z, tw, td]);
    if (sty === 'deco') {
      spires.push([x, topH, z, tw, td]);
      if (z > 190) {
        blades.push([x, topH, z, baseW, baseD]);
      }
    }
    topTiers.push({ x, topH, z, w: tw, d: td });
  });
  // parapets + art deco spires merged into ONE InstancedMesh (-1 draw call!)
  const parMat = new THREE.MeshStandardMaterial({ color: lin(0xffffff), roughness: 0.76 });
  const parI = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), parMat, parapets.length + spires.length * 2);
  const colParGlass = lin(0x404a56).multiply(lin(0xe9e4dc));
  const colParOff = lin(0xcfc2ad).multiply(lin(0xe9e4dc));
  const colParDef = lin(0xe9e4dc);
  const colSpire = lin(0xffffff);
  parapets.forEach((p, i) => {
    d3.position.set(p[0], p[1] + p[4] / 2, p[2]); d3.rotation.set(0, 0, 0); d3.scale.set(p[3], p[4], p[5]); d3.updateMatrix();
    parI.setMatrixAt(i, d3.matrix);
    parI.setColorAt(i, p[6] === 'glass' || p[6] === 'glass2' ? colParGlass : p[6] === 'office' ? colParOff : colParDef);
  });
  // glass tower crowns: lit corner fins at the TRUE roof top
  const crownMat = new THREE.MeshStandardMaterial({ color: lin(0x1a2430), emissive: lin(0xcfe8ff), emissiveIntensity: 3.2, roughness: 0.3, metalness: 0.6 });
  const crI = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), crownMat, crowns.length * 4);
  let ci = 0; crowns.forEach(c => { for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { d3.position.set(c[0] + sx * (c[3] / 2 + 0.1), c[1] - 3.5, c[2] + sz * (c[4] / 2 + 0.1)); d3.scale.set(0.45, 7.5, 0.45); d3.updateMatrix(); crI.setMatrixAt(ci++, d3.matrix); } });
  crI.frustumCulled = false; scene.add(crI);
  // art deco spires (stepped fin merged into parI + neon edge) at the TRUE roof top
  const neonSp = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), spires.length);
  const NEONC = [0xff4fa3, 0x4fe0e6, 0xffd23d, 0xb46bff, 0xff7a3d].map(c => lin(c).multiplyScalar(5));
  let spOff = parapets.length;
  spires.forEach((s, i) => {
    const fz = s[2] + s[4] / 2 - 1.2;
    d3.position.set(s[0], s[1] + 3.2, fz); d3.scale.set(3.2, 6.4, 1.2); d3.updateMatrix(); parI.setMatrixAt(spOff, d3.matrix); parI.setColorAt(spOff++, colSpire);
    d3.position.set(s[0], s[1] + 7.4, fz); d3.scale.set(1.6, 2.2, 1.0); d3.updateMatrix(); parI.setMatrixAt(spOff, d3.matrix); parI.setColorAt(spOff++, colSpire);
    d3.position.set(s[0], s[1] + 3.2, fz + 0.62); d3.scale.set(3.3, 0.16, 0.08); d3.updateMatrix(); neonSp.setMatrixAt(i, d3.matrix); neonSp.setColorAt(i, pickR(NEONC));
  });
  parI.castShadow = true; parI.frustumCulled = neonSp.frustumCulled = false; scene.add(parI, neonSp);

  /* ---------- Rooftop clutter ----------
   * Placed ONLY on each building's true topmost roof elevation so AC units, water tanks,
   * and antennas NEVER float inside lower tiers! */
  {
    const acUnits = [], tanks = [], antennas = [];
    topTiers.forEach(t => {
      const { x, topH: h, z, w, d } = t;
      const seed = Math.abs((x * 7 + z * 13) | 0);
      const n = 2 + (seed % 3);
      for (let k = 0; k < n; k++) {
        const ox = (((seed + k * 37) % 100) / 100 - 0.5) * 0.65;
        const oz = (((seed + k * 53) % 100) / 100 - 0.5) * 0.65;
        acUnits.push([x + ox * Math.max(2, w - 3), h, z + oz * Math.max(2, d - 3), 1.6 + (seed + k) % 3 * 0.5]);
      }
      if (w > 11 && d > 11) tanks.push([x + w * 0.22, h, z - d * 0.22]);
      if (h > 38) antennas.push([x - w * 0.28, h, z + d * 0.28, 4 + (seed % 5)]);
    });
    const acMat = new THREE.MeshStandardMaterial({ color: lin(0x9aa0a8), roughness: 0.72, metalness: 0.35 });
    const tankMat = new THREE.MeshStandardMaterial({ color: lin(0x6b5a48), roughness: 0.88, metalness: 0.05 });
    const antMat = new THREE.MeshStandardMaterial({ color: lin(0x2a2a30), roughness: 0.5, metalness: 0.7 });
    const mk = (geo, mat, list, yOff, scaleFn) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((p, i) => {
        d3.position.set(p[0], p[1] + yOff, p[2]);
        d3.rotation.set(0, 0, 0);
        const s = scaleFn ? scaleFn(p, i) : [1, 1, 1];
        d3.scale.set(s[0], s[1], s[2]);
        d3.updateMatrix();
        im.setMatrixAt(i, d3.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true; im.receiveShadow = true;
      im.frustumCulled = false;
      scene.add(im);
      return im;
    };
    mk(new THREE.BoxGeometry(1, 1, 1), acMat, acUnits, 0.55, (p) => [p[3], 1.1, p[3] * 0.8]);
    mk(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 10), tankMat, tanks, 1.2, () => [1, 1, 1]);
    mk(new THREE.BoxGeometry(0.12, 1, 0.12), antMat, antennas, 0, (p) => [1, p[3], 1]);
  }

  // storefront podiums (pods use the shared column material at 3.8 m)
  const SHOPS = ['VICE PHARMACY', 'LIBERTY PAWN', 'CAFE CUBANO', 'MOJITO BAR', 'NEETHI LAW BOOKS', 'PALM NAILS', 'NEON COAST BANK', '24/7 MART', 'SUNSET TATTOO', 'BURGER BAY', 'OCEAN SURF CO', 'CASA DE CAMBIO'];
  function storefront(names) {
    const W = 1024, H = 160;
    const col = mk(W, H, (g) => {
      g.fillStyle = '#2a2a30'; g.fillRect(0, 0, W, H);
      const n = names.length, sw = W / n;
      names.forEach((nm, i) => {
        const x = i * sw;
        g.fillStyle = pickR(['#e9e2d6', '#d6e6e8', '#f0d9df', '#ddd6ef']); g.fillRect(x, 0, sw, 46);           // sign fascia
        const gr = g.createLinearGradient(0, 52, 0, H); gr.addColorStop(0, '#5a6c78'); gr.addColorStop(1, '#1a232a');
        g.fillStyle = gr; g.fillRect(x + 8, 54, sw - 16, H - 60);                                                  // shop glass
        g.fillStyle = '#18181c'; for (let k = 1; k < 3; k++) g.fillRect(x + 8 + (sw - 16) * k / 3 - 2, 54, 4, H - 60);
        g.fillStyle = '#111'; g.fillRect(x, 0, 4, H);
        // awning stripes
        if (Math.random() < 0.5) { const ac = pickR(['#d23b4a', '#1f8a7a', '#2c5aa8', '#e8a23a']); for (let s = 0; s < sw; s += 16) { g.fillStyle = (s / 16) % 2 ? '#f6f2ea' : ac; g.fillRect(x + s, 46, 16, 10); } }
      });
    });
    const emi = mk(W, H, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      const n = names.length, sw = W / n;
      names.forEach((nm, i) => {
        const x = i * sw;
        const gx = x + 10, gw = sw - 20, gy = 56, gh = H - 64;
        // Dim interior base. The old version filled the whole bay with a bright
        // orange gradient, which read as a glowing wall rather than a shop window.
        // A shopfront is mostly dark glass with a few bright sources inside.
        const gr = g.createLinearGradient(0, gy, 0, gy + gh);
        gr.addColorStop(0, 'rgba(255,196,132,.50)');
        gr.addColorStop(0.35, 'rgba(206,146,92,.26)');
        gr.addColorStop(1, 'rgba(52,34,26,.14)');
        g.fillStyle = gr; g.fillRect(gx, gy, gw, gh);
        // ceiling light strip
        g.fillStyle = 'rgba(255,238,204,.88)';
        g.fillRect(gx + 6, gy + 6, gw - 12, 7);
        // back-wall shelving with product blocks
        for (let s = 0; s < 3; s++) {
          const sy = gy + 40 + s * 26;
          g.fillStyle = 'rgba(255,190,120,.20)';
          g.fillRect(gx + 10, sy, gw - 20, 3);
          for (let k = 0; k < 7; k++) {
            g.fillStyle = `rgba(${rnd(150, 255) | 0},${rnd(120, 220) | 0},${rnd(80, 180) | 0},${(rnd(30, 80) / 100).toFixed(2)})`;
            g.fillRect(gx + 12 + k * ((gw - 24) / 7), sy - rnd(8, 16), rnd(4, 9), rnd(6, 14));
          }
        }
        // human silhouettes inside
        const pn = rnd(1, 3) | 0;
        for (let p = 0; p < pn; p++) {
          const px2 = gx + rnd(20, gw - 30), ph = rnd(34, 52);
          g.fillStyle = 'rgba(0,0,0,.72)';
          g.beginPath(); g.arc(px2, gy + gh - ph, 6, 0, Math.PI * 2); g.fill();
          g.fillRect(px2 - 7, gy + gh - ph + 6, 14, ph - 6);
        }
        // vertical mullions + transom read as dark bars over the glass
        g.fillStyle = 'rgba(0,0,0,.85)';
        for (let k = 1; k < 3; k++) g.fillRect(x + 8 + (sw - 16) * k / 3 - 3, gy, 6, gh);
        g.fillRect(gx, gy + 26, gw, 4);
        // sign text
        g.font = `700 26px "Barlow Condensed", Oswald, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = pickR(['#ff4fa3', '#4fe0e6', '#ffd23d', '#ffffff', '#ff7a3d']);
        g.fillText(nm, x + sw / 2, 24);
      });
    });
    const m = new THREE.MeshStandardMaterial({ map: canvasTex(col), emissiveMap: canvasTex(emi), emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.15, roughness: 0.28, metalness: 0.25, envMapIntensity: 1.0 });
    m.userData.tile = [names.length * 7, 3.8];
    return m;
  }
  const shopMats = [0, 1, 2, 3].map(() => { const s = SHOPS.slice().sort(() => Math.random() - 0.5).slice(0, 4); return storefront(s); });
  // Storefront podiums are 3.8 m tall boxes. A projecting canopy band at the top of each one
  // gives the shopfront a real edge instead of a flat panel meeting the facade, and a second
  // thinner band at transom height breaks up the glass. Both are one InstancedMesh each.
  const canopyRects = [];
  scene.children.forEach(o => {
    if (!o.isMesh || o.material !== entColMat || !o.geometry.parameters || Math.abs(o.geometry.parameters.height - 3.8) > 0.01) return;
    const { width: w, height: h, depth: d } = o.geometry.parameters, mat = pickR(shopMats);
    const g = o.geometry.clone(); remapBoxUV(g, w, h, d, mat.userData.tile); o.geometry = g;
    o.material = [mat, mat, roofMat, roofMat, mat, mat];
    canopyRects.push([o.position.x, o.position.y, o.position.z, w, d]);
  });
  if (canopyRects.length) {
    // Merge storefront canopies + transom trims into ONE InstancedMesh with instanceColor (-1 draw call!)
    const canopyMat = new THREE.MeshStandardMaterial({ color: lin(0xffffff), roughness: 0.66, metalness: 0.25, envMapIntensity: 0.9 });
    const canopyGeo = new THREE.BoxGeometry(1, 1, 1);
    const canopy = new THREE.InstancedMesh(canopyGeo, canopyMat, canopyRects.length * 2);
    const colCanopy = lin(0x2a2a33), colTrim = lin(0x8a8378);
    const d3 = new THREE.Object3D();
    canopyRects.forEach((r, i) => {
      // canopy: a 0.9 m deep slab projecting past the facade at the top of the podium
      d3.position.set(r[0], r[1] + 1.9 - 0.28, r[2]);
      d3.rotation.set(0, 0, 0);
      d3.scale.set(r[3] + 1.0, 0.16, r[4] + 1.0);
      d3.updateMatrix(); canopy.setMatrixAt(i * 2, d3.matrix); canopy.setColorAt(i * 2, colCanopy);
      // transom trim: thin band at 2.6 m
      d3.position.set(r[0], r[1] + 1.9 - 1.2, r[2]);
      d3.scale.set(r[3] + 0.35, 0.10, r[4] + 0.35);
      d3.updateMatrix(); canopy.setMatrixAt(i * 2 + 1, d3.matrix); canopy.setColorAt(i * 2 + 1, colTrim);
    });
    canopy.instanceMatrix.needsUpdate = true;
    canopy.castShadow = true; canopy.receiveShadow = true;
    canopy.name = 'shopCanopies';
    scene.add(canopy);
  }

  /* ---------- 3. Ocean Drive neon blade signs ---------- */
  const HOTELS = ['MERIDIAN', 'FLAMINGO', 'THE NEETHI', 'OCEAN GRAND', 'VICE BEACH', 'BREAKWATER', 'CORAL', 'PARADISE', 'STARLITE', 'SUNSET', 'TROPICANA', '2K2VI'];
  blades.sort((a, b) => a[0] - b[0]).forEach((b, i) => {
    if (i % 2) return;
    const name = HOTELS[(i / 2) % HOTELS.length], neonHex = pickR(['#ff4fa3', '#4fe0e6', '#ffd23d', '#c08bff', '#ff8a4c']);
    const tex = canvasTex(mk(128, 640, (g, W, H) => {
      g.fillStyle = '#101018'; g.fillRect(0, 0, W, H);
      g.strokeStyle = neonHex; g.lineWidth = 5; g.shadowColor = neonHex; g.shadowBlur = 14; g.strokeRect(8, 8, W - 16, H - 16);
      const letters = name.replace(/\s/g, '').split(''); const step = (H - 40) / letters.length;
      g.font = `700 ${Math.min(78, step * 0.92)}px "Barlow Condensed", Oswald, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
      letters.forEach((ch, k) => g.fillText(ch, W / 2, 20 + step * (k + 0.5)));
    }));
    const signM = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: lin(neonHex).multiplyScalar(2.6), roughness: 0.5, metalness: 0.2 });
    const frameM = new THREE.MeshStandardMaterial({ color: lin(0x1a1a22), roughness: 0.5, metalness: 0.6 });
    const sh = Math.min(16, b[1] - 6), sign = new THREE.Mesh(new THREE.BoxGeometry(0.5, sh, 2.6), [frameM, frameM, frameM, frameM, signM, signM]);
    // face the beach: thin side toward +z, letters readable from the coast road (rotate so ±x faces carry letters)
    sign.geometry = new THREE.BoxGeometry(2.6, sh, 0.5);
    sign.material = [frameM, frameM, frameM, frameM, signM, signM];
    sign.rotation.y = Math.PI / 2;
    sign.position.set(b[0] + rnd(-b[3] * 0.25, b[3] * 0.25), 4.6 + sh / 2, b[2] + b[4] / 2 + 1.35);
    sign.castShadow = true; scene.add(sign);
  });

  /* ---------- shared helpers for new districts ---------- */
  const grassTex = canvasTex(mk(256, 256, (g, W, H) => { g.fillStyle = '#4a6a34'; g.fillRect(0, 0, W, H); noiseFill(g, W, H, 9000, 0, ['#3d5c2b', '#56793c', '#5f8443', '#40612e', '#6b8a4a']); }), true, [1, 1]);
  const lawnMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, metalness: 0, color: lin(0xd8e0c4) });
  const curbMat = new THREE.MeshStandardMaterial({ color: lin(0xb9b4ad), roughness: 0.85 });
  const curbs = [];
  function lawn(x0, z0, x1, z1, label) {
    const w = x1 - x0, d = z1 - z0;
    // Bake the tiling into the UVs instead of cloning the material per lawn. Cloning gave
    // every lawn its own material (and its own GPU texture), so a view with many lawns in
    // it cost one draw call each — the beach view measured 447 draw calls. With a shared
    // material the static batcher merges all of them into one.
    const geo = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 10), uv.getY(i) * (d / 10));
    uv.needsUpdate = true;
    const m = new THREE.Mesh(geo, lawnMat);
    m.material.polygonOffset = true; m.material.polygonOffsetFactor = -1;
    m.position.set((x0 + x1) / 2, 0.035, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m);
    curbs.push([x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]);
    MAPX.lawn.push([x0, z0, x1, z1]);
  }
  function addCol(x0, x1, z0, z1, map, kind) { const r = [x0, x1, z0, z1]; cols.push(r); if (map) MAPX.blds.push([x0, x1, z0, z1, kind || 'bld']); return r; }
  const dashI = []; // [x, z, rotY]
  function centerLine(x0, z0, x1, z1) { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / 7); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; dashI.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, Math.atan2(x1 - x0, z1 - z0)]); } }
  function road(x0, z0, x1, z1, w) { MAPX.roads.push([x0, z0, x1, z1, w]); centerLine(x0, z0, x1, z1); }
  const palmsExtra = [];
  // extend every grid E-W street west & east, every N-S street north
  for (const r of RLx) { road(-606, r, -GRID, r, 16); road(GRID, r, 606, r, 16); road(r, -606, r, -GRID, 16); }

  /* ---------- 4. Palm Grove (west): homes ---------- */
  const AVE = [-330, -450, -570];
  AVE.forEach(x => road(x, -606, x, GRID - 6, 12));
  const houseWall = canvasTex(mk(512, 256, (g, W, H) => {
    g.fillStyle = '#f3f0ea'; g.fillRect(0, 0, W, H); noiseFill(g, W, H, 3000, 0.05);
    const win = (x, y, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(x - 5, y - 5, w + 10, h + 10); const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#5d7688'); gr.addColorStop(1, '#1d2a33'); g.fillStyle = gr; g.fillRect(x, y, w, h); g.fillStyle = '#fff'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x, y + h / 2 - 2, w, 4); };
    win(40, 70, 90, 100); win(380, 70, 90, 100);
    g.fillStyle = '#7a4a32'; g.fillRect(226, 96, 60, 160); g.fillStyle = '#ffffff'; g.fillRect(220, 90, 72, 8);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 244, W, 12);
  }));
  const houseEmi = canvasTex(mk(512, 256, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#ffc781'; if (Math.random() < 0.8) g.fillRect(44, 74, 82, 92); g.fillRect(384, 74, 82, 92); g.fillStyle = '#ffdcaa'; g.fillRect(250, 130, 12, 12); }));
  const houseMat = new THREE.MeshStandardMaterial({ map: houseWall, emissiveMap: houseEmi, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.1, roughness: 0.85, metalness: 0 });
  const roofTileTex = canvasTex(mk(256, 256, (g, W, H) => { g.fillStyle = '#9a4a32'; g.fillRect(0, 0, W, H); for (let y = 0; y < H; y += 16) for (let x = (y / 16) % 2 * 12; x < W; x += 24) { g.fillStyle = pickR(['#a5533a', '#8e432d', '#b25e40', '#7f3b28']); g.fillRect(x, y, 22, 14); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x, y + 12, 22, 3); } }), true, [3, 3]);
  const roofTileMat = new THREE.MeshStandardMaterial({ map: roofTileTex, roughness: 0.8, metalness: 0 });
  const houses = [];
  const HOUSE_C = [0xf7d9de, 0xd9efe8, 0xfff1d0, 0xe6dcf5, 0xd8ecf7, 0xffffff, 0xf9e0c8].map(lin);
  const xBlocks = [[-324, -GRID - 6], [-444, -336], [-564, -456], [-606, -576]];
  for (let j = 0; j < RLx.length - 1; j++) {
    const z0 = RLx[j] + 8, z1 = RLx[j + 1] - 8;
    xBlocks.forEach(([x0, x1]) => {
      if (x1 - x0 < 24) return;
      lawn(x0 + 1, z0 + 1, x1 - 1, z1 - 1);
      const n = Math.max(1, Math.floor((x1 - x0) / 21));
      for (const side of [0, 1]) for (let k = 0; k < n; k++) {
        if (Math.random() < 0.08) continue;
        const two = Math.random() < 0.4, hw = two ? 12 : 11, hd = two ? 10 : 9, hh = two ? 6.6 : 3.8;
        const cx = x0 + (x1 - x0) * (k + 0.5) / n, cz = side ? z1 - 9 - hd / 2 : z0 + 9 + hd / 2;
        houses.push({ cx, cz, hw, hd, hh, rot: side ? 0 : Math.PI, col: pickR(HOUSE_C) });
        addCol(cx - hw / 2, cx + hw / 2, cz - hd / 2, cz + hd / 2, true, 'house');
        palmsExtra.push([cx + rnd(-hw / 2 - 3, hw / 2 + 3), side ? z1 - 3 : z0 + 3]);
      }
    });
  }
  const hBody = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), houseMat, houses.length);
  const roofGeo = new THREE.ConeGeometry(0.72, 1, 4, 1).rotateY(Math.PI / 4);
  const hRoof = new THREE.InstancedMesh(roofGeo, roofTileMat, houses.length);
  const hedge = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: lin(0x2f5a2a), roughness: 0.95 }), houses.length);
  houses.forEach((h, i) => {
    d3.position.set(h.cx, h.hh / 2, h.cz); d3.rotation.set(0, h.rot, 0); d3.scale.set(h.hw, h.hh, h.hd); d3.updateMatrix(); hBody.setMatrixAt(i, d3.matrix); hBody.setColorAt(i, h.col);
    d3.position.set(h.cx, h.hh + 1.4, h.cz); d3.scale.set(h.hw * 1.0, 2.8, h.hd * 1.0); d3.updateMatrix(); hRoof.setMatrixAt(i, d3.matrix);
    const fz = h.rot ? h.cz - h.hd / 2 - 5.5 : h.cz + h.hd / 2 + 5.5;
    d3.position.set(h.cx, 0.55, fz); d3.rotation.set(0, 0, 0); d3.scale.set(h.hw + 6, 1.1, 0.9); d3.updateMatrix(); hedge.setMatrixAt(i, d3.matrix);
  });
  // Tight district bounding spheres so off-screen Palm Grove / Port / Expressway / Beach props cull to 0 downtown!
  const setInstBounds = (im, cx, cy, cz, rad) => {
    im.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), rad);
    im.frustumCulled = true;
  };
  [hBody, hRoof, hedge].forEach(m => { m.castShadow = m.receiveShadow = true; setInstBounds(m, -460, 6, -150, 480); scene.add(m); });
  MAPX.labels.push(['PALM GROVE', -460, -40]);

  /* ---------- 5. Leonida Expressway (east boulevard) + Port of Vice ---------- */
  const EX = 316; // boulevard centre line x
  road(EX - 7, -606, EX - 7, 300, 13); road(EX + 7, -606, EX + 7, 300, 13);
  const barrierMat = new THREE.MeshStandardMaterial({ color: lin(0xc9c5bd), roughness: 0.9 });
  const barGeo = new THREE.BoxGeometry(0.6, 0.85, 1).translate(0, 0.42, 0);
  const segs = [];
  for (let z = -600; z < 296; z += 0) {
    let next = z + 40;
    for (const r of RLx) if (r - 9 > z && r - 9 < next) next = r - 9;
    if (next > 296) next = 296;
    if (!RLx.some(r => z >= r - 9 && z < r + 9)) segs.push([z, next]);
    z = next; for (const r of RLx) if (z >= r - 9 && z < r + 9) z = r + 9;
  }
  const bar = new THREE.InstancedMesh(barGeo, barrierMat, segs.length * 3);
  let bi = 0;
  segs.forEach(([a, b]) => { for (const x of [EX, EX - 14.5, EX + 14.5]) { d3.position.set(x, 0, (a + b) / 2); d3.rotation.set(0, 0, 0); d3.scale.set(1, 1, b - a); d3.updateMatrix(); bar.setMatrixAt(bi++, d3.matrix); addCol(x - 0.3, x + 0.3, a, b, false); } });
  bar.castShadow = bar.receiveShadow = true; setInstBounds(bar, EX, 1, -152, 470); scene.add(bar);
  // overhead sign gantries
  const GANTRY = [
    [-140, ['US-26 SOUTH', 'South Beach · YEN NEETHI Stage', 'EXIT 26 ›'], ['US-26 NORTH', 'Bayfront Park · Uptown', '1 MI']],
    [100, ['La Perle', 'Crosstown · Bayside', '↑'], ['PORT OF VICE', 'Containers · East Bay', 'EXIT 2K ›']]
  ];
  const signTex = lines => canvasTex(mk(512, 256, (g, W, H) => {
    g.fillStyle = '#0b6b3a'; g.fillRect(0, 0, W, H); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(10, 10, W - 20, H - 20);
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = '700 58px "Barlow Condensed", Oswald, sans-serif'; g.fillText(lines[0], 34, 72);
    g.font = '600 38px "Barlow Condensed", Oswald, sans-serif'; g.fillText(lines[1], 34, 140);
    g.textAlign = 'right'; g.font = '700 42px "Barlow Condensed", Oswald, sans-serif'; g.fillText(lines[2], W - 34, 202);
  }));
  const steel = new THREE.MeshStandardMaterial({ color: lin(0x8d9198), roughness: 0.45, metalness: 0.8 });
  GANTRY.forEach(([z, a, b]) => {
    const grp = new THREE.Group();
    for (const x of [EX - 15.5, EX + 15.5]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 8.4, 10), steel); p.position.set(x, 4.2, z); p.castShadow = true; grp.add(p); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(31.5, 0.9, 0.9), steel); beam.position.set(EX, 7.9, z); beam.castShadow = true; grp.add(beam);
    [[EX - 7, a], [EX + 7, b]].forEach(([x, lines]) => {
      const t = signTex(lines), sm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0.1, emissiveMap: t, emissive: lin(0xffffff).multiplyScalar(0.35) });
      const s = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), sm); s.position.set(x, 6.2, z - 0.5); s.rotation.y = Math.PI; grp.add(s);
      const s2 = s.clone(); s2.position.z = z + 0.5; s2.rotation.y = 0; grp.add(s2);
    });
    scene.add(grp);
  });
  // Port of Vice: apron, warehouses, containers, cranes, harbour water
  const PX0 = 336, PX1 = 606, HARB = 560;
  const conc = (() => {
    const capC = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || !/NVIDIA|GeForce|RTX|GTX|Radeon RX|Radeon Pro|Intel Arc|Apple M[1-9]/i.test((window.__viPerf && __viPerf.gpuStr) || '');
    const ld = (s, srgb) => {
      const t = TL.load(`assets/textures/pbr/concrete_floor_02_${s}.jpg`, tex => {
        if (capC && tex.image && (tex.image.width > 512 || tex.image.height > 512)) {
          try { const c2 = document.createElement('canvas'); c2.width = 512; c2.height = 512; const g2 = c2.getContext('2d'); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high'; g2.drawImage(tex.image, 0, 0, 512, 512); tex.image = c2; tex.needsUpdate = true; } catch (e) {}
        }
      });
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set((PX1 - PX0) / 8, 900 / 8); t.anisotropy = aniso; if (srgb) t.encoding = THREE.sRGBEncoding; return t;
    };
    return { map: ld('Diffuse', true), normalMap: ld('nor_gl'), roughnessMap: ld('Rough') };
  })();
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(HARB - PX0, 900).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial(Object.assign({ roughness: 1, metalness: 0, color: lin(0xa6a29c), polygonOffset: true, polygonOffsetFactor: -1 }, conc)));
  apron.position.set((PX0 + HARB) / 2, 0.03, -150); apron.receiveShadow = true; scene.add(apron);
  MAPX.apron.push([PX0, -600, HARB, 300]);
  const harbour = new THREE.Mesh(new THREE.PlaneGeometry(300, 1000).rotateX(-Math.PI / 2), sea.material);
  harbour.position.set(HARB + 150, 0.06, -150); scene.add(harbour);
  MAPX.water.push([HARB, -650, 760, 355]);
  addCol(HARB - 1, HARB + 200, -650, 350, false);
  const quay = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 900), new THREE.MeshStandardMaterial({ color: lin(0x8a8680), roughness: 0.9 }));
  quay.position.set(HARB, 0.3, -150); quay.receiveShadow = true; scene.add(quay);
  const corr = canvasTex(mk(64, 256, (g, W, H) => { for (let x = 0; x < W; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#bbb'); gr.addColorStop(0.5, '#fff'); gr.addColorStop(1, '#999'); g.fillStyle = gr; g.fillRect(x, 0, 8, H); } noiseFill(g, W, H, 600, 0.12); }), true, [6, 1]);
  const contMat = new THREE.MeshStandardMaterial({ map: corr, roughness: 0.6, metalness: 0.45 });
  const CONT_C = [0xc0392b, 0x2471a3, 0x1e8449, 0xd68910, 0x7d3c98, 0xe5e7e9, 0x5d6d7e, 0xa04000, 0x117864].map(lin);
  const conts = [];
  for (let x = 372; x < 470; x += 14) for (let z = -560; z < 240; z += 3.2) {
    if (RLx.some(r => Math.abs(z - r) < 12)) continue;
    if (Math.random() < 0.18) continue;
    const st = 1 + ((Math.random() * 4) | 0);
    for (let s = 0; s < st; s++) conts.push([x, 1.3 + s * 2.6, z]);
  }
  const contI = new THREE.InstancedMesh(new THREE.BoxGeometry(12.2, 2.6, 2.44), contMat, conts.length);
  conts.forEach((c, i) => { d3.position.set(c[0], c[1], c[2]); d3.rotation.set(0, 0, 0); d3.scale.set(1, 1, 1); d3.updateMatrix(); contI.setMatrixAt(i, d3.matrix); contI.setColorAt(i, pickR(CONT_C)); });
  contI.castShadow = contI.receiveShadow = true; setInstBounds(contI, 421, 6, -160, 430); scene.add(contI);
  for (let x = 372; x < 470; x += 14) for (let j = 0; j < RLx.length - 1; j++) { const z0 = RLx[j] + 12, z1 = RLx[j + 1] - 12; addCol(x - 6.1, x + 6.1, z0, z1, true, 'cont'); }
  addCol(365, 477, -606, RLx[0] - 12, true, 'cont');
  // warehouses
  const whWall = new THREE.MeshStandardMaterial({ map: corr.clone(), color: lin(0xd8d2c6), roughness: 0.65, metalness: 0.35 }); whWall.map.repeat.set(30, 1); whWall.map.needsUpdate = true;
  for (let j = 0; j < RLx.length - 1; j++) {
    const z0 = RLx[j] + 10, z1 = RLx[j + 1] - 10, wx = 505, w = 60, d = z1 - z0, h = rnd(10, 14);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [whWall, whWall, roofMat, roofMat, whWall, whWall]);
    m.position.set(wx, h / 2, (z0 + z1) / 2); m.castShadow = m.receiveShadow = true; scene.add(m);
    addCol(wx - w / 2, wx + w / 2, z0, z1, true, 'warehouse');
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.25, 0.3), new THREE.MeshBasicMaterial({ color: lin(0xffc070).multiplyScalar(4) }));
    strip.position.set(wx, h - 1.5, z1 + 0.2); scene.add(strip);
  }
  // gantry cranes along the quay
  const craneMat = new THREE.MeshStandardMaterial({ color: lin(0xc9302c), roughness: 0.55, metalness: 0.5 });
  const craneW = new THREE.MeshStandardMaterial({ color: lin(0xeeeeee), roughness: 0.55, metalness: 0.5 });
  [-420, -200, 40].forEach(z => {
    const g = new THREE.Group(); g.position.set(HARB - 14, 0, z);
    for (const [x, zz] of [[0, -9], [0, 9], [24, -9], [24, 9]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(1.4, 36, 1.4), craneMat); l.position.set(x, 18, zz); l.castShadow = true; g.add(l); }
    for (const zz of [-9, 9]) { const t = new THREE.Mesh(new THREE.BoxGeometry(26, 1.6, 1.6), craneW); t.position.set(12, 34, zz); g.add(t); }
    const boom = new THREE.Mesh(new THREE.BoxGeometry(70, 2.2, 3), craneMat); boom.position.set(30, 38, 0); boom.castShadow = true; g.add(boom);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), craneW); cab.position.set(26, 35, 0); g.add(cab);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: lin(0xff2020).multiplyScalar(8) })); beacon.position.set(64, 39.6, 0); g.add(beacon); g.userData.beacon = beacon;
    scene.add(g); addCol(HARB - 15, HARB + 11, z - 10, z + 10, true, 'crane'); craneBeacons.push(beacon);
  });
  MAPX.labels.push(['PORT OF VICE', 450, -40], ['COASTAL EXPWY', EX, -470]);

  /* ---------- 6. Bayfront Park (north) ---------- */
  for (let i = 0; i < RLx.length - 1; i++) lawn(RLx[i] + 8, -604, RLx[i + 1] - 8, -GRID - 2);
  const lake = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), sea.material);
  lake.scale.set(58, 1, 40); lake.position.set(-80, 0.07, -470); scene.add(lake);
  MAPX.circles.push([-80, -470, 58, 40]);
  addCol(-80 - 50, -80 + 50, -470 - 32, -470 + 32, false);
  for (let k = 0; k < 60; k++) { const a = Math.random() * 6.283; palmsExtra.push([-80 + Math.cos(a) * rnd(66, 80), -470 + Math.sin(a) * rnd(46, 56)]); }
  for (let k = 0; k < 90; k++) { const x = rnd(-260, 260), z = rnd(-596, -290); if (((x + 80) / 66) ** 2 + ((z + 470) / 48) ** 2 < 1 || Math.hypot(x - 150, z + 450) < 30 || RLx.some(r => Math.abs(x - r) < 11)) continue; palmsExtra.push([x, z]); }
  // Ferris wheel
  const FW = new THREE.Group(); FW.position.set(150, 0, -450);
  const wheel = new THREE.Group(); wheel.position.y = 27; FW.add(wheel);
  const rimMat = new THREE.MeshStandardMaterial({ color: lin(0xf2f2f2), roughness: 0.4, metalness: 0.7 });
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(22, 0.35, 8, 72), rimMat));
  const rim2 = new THREE.Mesh(new THREE.TorusGeometry(22, 0.35, 8, 72), rimMat); rim2.position.z = 2.2; wheel.add(rim2);
  const rimLights = new THREE.Mesh(new THREE.TorusGeometry(22.4, 0.14, 6, 96), new THREE.MeshBasicMaterial({ color: lin(0xff4fa3).multiplyScalar(5) })); rimLights.position.z = 1.1; wheel.add(rimLights);
  for (let s = 0; s < 16; s++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 44, 0.25), rimMat); sp.rotation.z = s * Math.PI / 16; sp.position.z = 1.1; wheel.add(sp); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3.2, 16).rotateX(Math.PI / 2), rimMat); hub.position.z = 1.1; wheel.add(hub);
  const cabins = [];
  const CAB_C = [0xff4fa3, 0x4fe0e6, 0xffd23d, 0xb46bff, 0xff7a3d, 0x6fdc6a].map(lin);
  for (let c = 0; c < 18; c++) { const cb = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.6, 2.4), new THREE.MeshStandardMaterial({ color: CAB_C[c % CAB_C.length], roughness: 0.45, metalness: 0.3, emissive: CAB_C[c % CAB_C.length], emissiveIntensity: 0.25 })); cb.userData.a = c / 18 * Math.PI * 2; FW.add(cb); cabins.push(cb); }
  for (const sx of [-1, 1]) for (const sz of [-1.6, 3.8]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 30, 0.9), rimMat); leg.position.set(sx * 9, 13.5, sz); leg.rotation.z = -sx * 0.33; leg.rotation.x = sz < 0 ? 0.06 : -0.06; leg.castShadow = true; FW.add(leg); }
  scene.add(FW); addCol(150 - 12, 150 + 12, -450 - 5, -450 + 8, true, 'landmark');
  // YEN NEETHI letters sign on the lawn
  const ynTex = canvasTex(mk(1024, 256, (g, W, H) => {
    g.clearRect(0, 0, W, H); g.font = '700 200px "Barlow Condensed", Oswald, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, '#ff4fa3'); gr.addColorStop(0.5, '#ff8a4c'); gr.addColorStop(1, '#ffd23d');
    g.shadowColor = '#ff4fa3'; g.shadowBlur = 24; g.fillStyle = gr; g.fillText('YEN NEETHI', W / 2, H / 2 + 8);
  }));
  const yn = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshBasicMaterial({ map: ynTex, transparent: true, color: lin(0xffffff).multiplyScalar(2.4), side: THREE.DoubleSide, depthWrite: false }));
  yn.position.set(-80, 7.5, -405); scene.add(yn);
  MAPX.labels.push(['BAYFRONT PARK', 40, -520]);

  /* ---------- 7. South Beach: YEN NEETHI stage + beach life ---------- */
  const SG = new THREE.Group(); SG.position.set(0, 0, 330); scene.add(SG);
  const stageDark = new THREE.MeshStandardMaterial({ color: lin(0x141418), roughness: 0.6, metalness: 0.3 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(34, 1.6, 14), stageDark); deck.position.set(0, 0.8, 3); deck.castShadow = deck.receiveShadow = true; SG.add(deck);
  const truss = new THREE.MeshStandardMaterial({ color: lin(0xb8bcc4), roughness: 0.35, metalness: 0.9 });
  for (const x of [-17, 17]) for (const z of [-3.5, 9.5]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.6, 16, 0.6), truss); t.position.set(x, 8, z); t.castShadow = true; SG.add(t); }
  for (const z of [-3.5, 9.5]) { const t = new THREE.Mesh(new THREE.BoxGeometry(34.6, 0.6, 0.6), truss); t.position.set(0, 16, z); SG.add(t); }
  for (const x of [-17, 17]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 13.6), truss); t.position.set(x, 16, 3); SG.add(t); }
  const roofS = new THREE.Mesh(new THREE.BoxGeometry(35, 0.4, 14.4), stageDark); roofS.position.set(0, 16.5, 3); SG.add(roofS);
  const ledC = document.createElement('canvas'); ledC.width = 512; ledC.height = 210; const lg = ledC.getContext('2d');
  const ledTex = new THREE.CanvasTexture(ledC); ledTex.encoding = THREE.sRGBEncoding;
  ledTex.userData = ledTex.userData || {}; ledTex.userData.__viDynamic = true; // Round-16: redrawn forever by drawLED — exempt from static-image freeing in vi-perf (r128 Texture has no userData by default!)
  const led = new THREE.Mesh(new THREE.PlaneGeometry(26, 10.6), new THREE.MeshBasicMaterial({ map: ledTex, color: lin(0xffffff).multiplyScalar(2.2) }));
  led.position.set(0, 8.4, -2.9); led.rotation.y = Math.PI; SG.add(led);
  const ledBack = new THREE.Mesh(new THREE.BoxGeometry(27, 11.4, 0.6), stageDark); ledBack.position.set(0, 8.4, -2.4); SG.add(ledBack);
  // Pre-build static background + gradients once (4x smaller texImage2D upload + 5x faster canvas draw!)
  const ledBgGr = lg.createLinearGradient(0, 0, 512, 210);
  ledBgGr.addColorStop(0, '#2a0f4a'); ledBgGr.addColorStop(0.5, '#7a1f6e'); ledBgGr.addColorStop(1, '#ff6a3d');
  const ledSubGr = lg.createLinearGradient(512 / 2 - 70, 0, 512 / 2 + 70, 0);
  ledSubGr.addColorStop(0, '#ff4fa3'); ledSubGr.addColorStop(1, '#ffd23d');
  function drawLED(t) {
    const W = 512, H = 210;
    lg.fillStyle = ledBgGr; lg.fillRect(0, 0, W, H);
    for (let i = 0; i < 48; i++) {
      const hgt = (Math.sin(t * 6 + i * 0.7) * 0.5 + 0.5) * (Math.sin(t * 2.3 + i * 0.21) * 0.5 + 0.5) * 75 + 5;
      lg.fillStyle = `rgba(255,255,255,${(0.12 + 0.1 * Math.sin(t * 3 + i)).toFixed(2)})`;
      lg.fillRect(i * (W / 48) + 1.5, H - hgt, W / 48 - 3, hgt);
    }
    lg.font = '700 75px "Barlow Condensed", Oswald, sans-serif'; lg.textAlign = 'center'; lg.textBaseline = 'middle';
    lg.fillStyle = 'rgba(255,79,163,0.45)'; lg.fillText('YEN NEETHI', W / 2, 77);
    lg.fillStyle = '#ffffff'; lg.fillText('YEN NEETHI', W / 2, 75);
    lg.font = '700 45px "Barlow Condensed", Oswald, sans-serif';
    lg.fillStyle = ledSubGr; lg.fillText('2K2VI', W / 2, 131);
    lg.fillStyle = 'rgba(0,0,0,.16)';
    for (let y = 0; y < H; y += 3) lg.fillRect(0, y, W, 1);
    ledTex.needsUpdate = true;
  }
  drawLED(0);
  // speaker stacks
  for (const x of [-21, 21]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(4, 9, 3.4), stageDark); sp.position.set(x, 4.5, 0); sp.castShadow = true; SG.add(sp); }
  // light beams sweeping the sky
  const beamGeo = new THREE.ConeGeometry(1.8, 60, 18, 1, true).translate(0, -30, 0).rotateX(Math.PI);
  const beamM = new THREE.MeshBasicMaterial({ color: lin(0xb46bff).multiplyScalar(0.18), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const beams = [];
  for (let b = 0; b < 6; b++) { const m = new THREE.Mesh(beamGeo, beamM.clone()); m.material.color = lin([0xff4fa3, 0x4fe0e6, 0xb46bff][b % 3]).multiplyScalar(0.2); m.position.set(-15 + b * 6, 16.6, 3); SG.add(m); beams.push(m); }
  addCol(-23, 23, 330 - 4.2, 330 + 10.2, true, 'stage');
  // crowd
  const NCROWD = 280;
  const crowdBody = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.26, 1.25, 7).translate(0, 0.625, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), NCROWD);
  const crowdHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.6 }), NCROWD);
  const crowd = [];
  const CLOTH = [0xff4fa3, 0x4fe0e6, 0xffffff, 0x222222, 0xffd23d, 0x3a6fd8, 0xe85a3a, 0x7bd17b].map(lin), SKIN = [0x8d5524, 0xc68642, 0xe0ac69, 0xf1c27d, 0x5c3a21].map(lin);
  for (let i = 0; i < NCROWD; i++) { const x = rnd(-19, 19), z = 330 - rnd(6, 26); crowd.push({ x, z, ph: Math.random() * 6.28, sp: rnd(4, 7), s: rnd(0.92, 1.12) }); crowdBody.setColorAt(i, pickR(CLOTH)); crowdHead.setColorAt(i, pickR(SKIN)); }
  crowdBody.frustumCulled = crowdHead.frustumCulled = false; crowdBody.castShadow = true;
  crowdBody.userData.__noMerge = crowdHead.userData.__noMerge = true;
  scene.add(crowdBody, crowdHead);
  window.__viStageCrowd = { body: crowdBody, head: crowdHead }; // vi-crowd.js hides these once the real crowd is loaded
  function updCrowd(t) {
    if (!crowdBody.visible) return;
    for (let i = 0; i < NCROWD; i++) {
      const c = crowd[i], jump = Math.max(0, Math.sin(t * c.sp + c.ph)) * 0.22;
      d3.position.set(c.x, 0.04 + jump, c.z); d3.rotation.set(0, 0, Math.sin(t * 2 + c.ph) * 0.05); d3.scale.set(c.s, c.s, c.s); d3.updateMatrix(); crowdBody.setMatrixAt(i, d3.matrix);
      d3.position.set(c.x, 0.04 + jump + 1.42 * c.s, c.z); d3.updateMatrix(); crowdHead.setMatrixAt(i, d3.matrix);
    }
    crowdBody.instanceMatrix.needsUpdate = crowdHead.instanceMatrix.needsUpdate = true;
  }
  updCrowd(0);
  // lifeguard towers (pastel Miami huts)
  const LG_C = [0xff7aa8, 0x6fd6c8, 0xffd36b, 0xb48cff].map(lin);
  [-180, -95, 95, 185].forEach((x, k) => {
    const g = new THREE.Group(); g.position.set(x, 0, 318);
    const hut = new THREE.Mesh(new THREE.BoxGeometry(4, 2.6, 3.4), new THREE.MeshStandardMaterial({ color: LG_C[k], roughness: 0.7 })); hut.position.y = 3.6; hut.castShadow = true; g.add(hut);
    const rf = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.2, 4).rotateY(Math.PI / 4), new THREE.MeshStandardMaterial({ color: lin(0xffffff), roughness: 0.6 })); rf.position.y = 5.5; g.add(rf);
    for (const [sx, sz] of [[-1.6, -1.3], [1.6, -1.3], [-1.6, 1.3], [1.6, 1.3]]) { const lg2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.4, 0.22), curbMat); lg2.position.set(sx, 1.2, sz); g.add(lg2); }
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.15, 5), curbMat); ramp.position.set(0, 1.3, -4.1); ramp.rotation.x = -0.45; g.add(ramp);
    scene.add(g); addCol(x - 2.2, x + 2.2, 316, 320, true, 'lifeguard');
  });
  // umbrellas + loungers
  const UMB_C = [0xff4fa3, 0x4fe0e6, 0xffd23d, 0xffffff, 0xff7a3d, 0x3a6fd8].map(lin);
  const umbs = []; for (let i = 0; i < 70; i++) { const x = rnd(-300, 300); if (Math.abs(x) < 30) continue; umbs.push([x, rnd(304, 344)]); }
  const umbTop = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 0.55, 10, 1, true), new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }), umbs.length);
  const umbPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 5), curbMat, umbs.length);
  const lounger = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.3, 1.9), new THREE.MeshStandardMaterial({ color: lin(0xf6f2ea), roughness: 0.8 }), umbs.length * 2);
  umbs.forEach(([x, z], i) => {
    d3.rotation.set(0, 0, rnd(-0.12, 0.12)); d3.scale.set(1, 1, 1);
    d3.position.set(x, 2.4, z); d3.updateMatrix(); umbTop.setMatrixAt(i, d3.matrix); umbTop.setColorAt(i, pickR(UMB_C));
    d3.position.set(x, 1.15, z); d3.updateMatrix(); umbPole.setMatrixAt(i, d3.matrix);
    for (const s of [0, 1]) { d3.rotation.set(0, rnd(-0.3, 0.3), 0); d3.position.set(x + (s ? 1.1 : -1.1), 0.2, z + 0.6); d3.updateMatrix(); lounger.setMatrixAt(i * 2 + s, d3.matrix); }
  });
  [umbTop, umbPole, lounger].forEach(m => { m.castShadow = m === umbTop; setInstBounds(m, 0, 2, 324, 315); scene.add(m); });
  MAPX.labels.push(['YEN NEETHI STAGE', 0, 318]);

  /* ---------- 8. Shared props for new districts ---------- */
  /* Extra palms for the newer districts. These used to clone the world's procedural
     palm geometry; palms are now authored meshes instanced by js/vi-nature.js, so this
     just hands over the positions and lets that module draw them. */
  window.__viPalmExtra = palmsExtra;
  window.__viPalmExtraH = palmsExtra.map(() => rnd(6, 10));
  window.__viPalmExtraYaw = palmsExtra.map(() => rnd(0, Math.PI * 2));
  // curbs around lawns
  const curbI = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.16, 0.35), curbMat, curbs.length);
  curbs.forEach(([x0, z0, x1, z1], i) => { const L = Math.hypot(x1 - x0, z1 - z0); d3.position.set((x0 + x1) / 2, 0.08, (z0 + z1) / 2); d3.rotation.set(0, Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2, 0); d3.scale.set(L, 1, 1); d3.updateMatrix(); curbI.setMatrixAt(i, d3.matrix); });
  curbI.receiveShadow = true; scene.add(curbI);
  // centre-line dashes on all new roads
  const dashMat = new THREE.MeshBasicMaterial({ color: lin(0xf3c93a).multiplyScalar(0.8), polygonOffset: true, polygonOffsetFactor: -3 });
  const dashMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 3.2).rotateX(-Math.PI / 2), dashMat, dashI.length);
  dashI.forEach(([x, z, r], i) => { d3.position.set(x, 0.05, z); d3.rotation.set(0, r, 0); d3.scale.set(1, 1, 1); d3.updateMatrix(); dashMesh.setMatrixAt(i, d3.matrix); });
  dashMesh.frustumCulled = false; scene.add(dashMesh);
  // street lights along the new roads (cheap: emissive heads + pools reuse)
  // district names
  const prevName = getDistrictName;
  try {
    getDistrictName = function (x, z) {
      if (z > 296) return 'SOUTH BEACH // ' + (Math.abs(x) < 30 ? 'YEN NEETHI STAGE' : 'OCEAN DRIVE');
      if (x < -GRID + 4) return 'PALM GROVE // ' + (x > -390 ? 'COCONUT AVE' : x > -510 ? 'HIBISCUS AVE' : 'MANGROVE AVE');
      if (x > EX + 16) return 'PORT OF VICE // ' + (x > 480 ? 'HARBOUR QUAY' : 'CONTAINER TERMINAL');
      if (x > GRID - 4) return 'COASTAL EXPRESSWAY // US-26';
      if (z < -GRID + 4) return 'BAYFRONT PARK // ' + (Math.hypot(x - 150, z + 450) < 60 ? 'VICE WHEEL' : 'LAKESIDE');
      return prevName(x, z);
    };
  } catch (e) {}


  /* ---------- 10. Correct culling for every instanced mesh in the world ---------- */
  // InstancedMesh culls by its base geometry's bounds (at the origin), so fit a sphere around all instances.
  (() => {
    const v = new THREE.Vector3(), m4 = new THREE.Matrix4(), box = new THREE.Box3(), sc = new THREE.Vector3(), q = new THREE.Quaternion();
    scene.traverse(o => {
      if (!o.isInstancedMesh || o.userData.viFit) return;
      const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
      box.makeEmpty(); let maxS = 1;
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); m4.decompose(v, q, sc); box.expandByPoint(v); maxS = Math.max(maxS, sc.x, sc.y, sc.z); }
      if (box.isEmpty()) return;
      const ng = g.clone(); ng.boundingSphere = new THREE.Sphere(); box.getBoundingSphere(ng.boundingSphere); ng.boundingSphere.radius += g.boundingSphere.radius * maxS + 1;
      o.geometry = ng; o.frustumCulled = true; o.userData.viFit = true;
    });
  })();
  /* ---------- 9. Expressway traffic + per-frame animation ---------- */
  let hwSpawned = false, t = 0, ledT = 0;
  function spawnHighway() {
    if (hwSpawned || typeof makeGLBCar !== 'function' || !CAR_TEMPLATE) return; hwSpawned = true;
    for (let n = 0; n < 10; n++) {
      const car = makeGLBCar(); const dir = n % 2 ? 1 : -1;
      car.g.userData.kind = 'traffic'; car.isTraffic = true; car._hw = true;
      car.ax = 1; car.dir = dir; car.off = EX + (dir > 0 ? -4.5 : 4.5) + (n % 4 < 2 ? 0 : (dir > 0 ? -4 : 4));
      car.baseSpd = rnd(15, 21); car._b = car.baseSpd; car.pos = rnd(-320, 320);
      car.g.rotation.y = dir > 0 ? 0 : Math.PI; car.g.position.set(car.off, 0, car.pos);
      traffic.push(car);
    }
  }
  const prev = window.__viceTick;
  /* ---------- Instanced grass tufts on every lawn ----------
   * The lawns were flat textured planes, which is why they read as green paint rather than
   * grass. Crossed alpha-cut tufts give them real volume and break up the tiling. One
   * InstancedMesh for the whole city. */
  {
    const tuftTex = canvasTex(mk(64, 64, (g, W, H) => {
      g.clearRect(0, 0, W, H);
      for (let i = 0; i < 30; i++) {
        const x = R(4, W - 4), h = R(16, 58);
        g.strokeStyle = `rgba(${R(58, 112) | 0},${R(108, 172) | 0},${R(48, 92) | 0},${R(0.55, 1).toFixed(2)})`;
        g.lineWidth = R(1.4, 3.0);
        g.beginPath(); g.moveTo(x, H);
        g.quadraticCurveTo(x + R(-6, 6), H - h * 0.6, x + R(-11, 11), H - h);
        g.stroke();
      }
    }), true, [1, 1]);
    const tuftMat = new THREE.MeshStandardMaterial({
      map: tuftTex, alphaTest: 0.42, side: THREE.DoubleSide,
      roughness: 0.92, metalness: 0, color: lin(0xa8c088),
      emissive: lin(0x1a2a10), emissiveIntensity: 0.35,
    });
    // two crossed quads per tuft, merged by hand (no merge helper in this module)
    const tuftGeo = (() => {
      const a = new THREE.PlaneGeometry(1, 1); a.translate(0, 0.5, 0);
      const b = a.clone(); b.rotateY(Math.PI / 2);
      const pa = a.attributes.position.array, pb = b.attributes.position.array;
      const ua = a.attributes.uv.array, ub = b.attributes.uv.array;
      const na = a.attributes.normal.array, nb = b.attributes.normal.array;
      const ia = a.index.array, ib = b.index.array;
      const pos = new Float32Array(pa.length + pb.length); pos.set(pa); pos.set(pb, pa.length);
      const uv = new Float32Array(ua.length + ub.length); uv.set(ua); uv.set(ub, ua.length);
      const nor = new Float32Array(na.length + nb.length); nor.set(na); nor.set(nb, na.length);
      const idx = new Uint16Array(ia.length + ib.length); idx.set(ia);
      const base = pa.length / 3;
      for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + base;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      return g;
    })();
    const spots = [];
    for (const L of MAPX.lawn) {
      const [x0, z0, x1, z1] = L;
      const area = (x1 - x0) * (z1 - z0);
      const n = Math.min(420, Math.max(10, Math.round(area / 20)));
      for (let k = 0; k < n; k++) {
        spots.push([R(x0 + 1, x1 - 1), R(z0 + 1, z1 - 1), R(0.55, 1.25), R(0, Math.PI)]);
      }
    }
    if (spots.length) {
      // Spatially chunk grass tufts into a 2x2 grid with tight bounding spheres so off-screen lawns cull cleanly!
      const buckets = [[], [], [], []];
      for (let i = 0; i < spots.length; i++) {
        const p = spots[i];
        const bi = (p[0] >= 0 ? 1 : 0) + (p[1] >= -150 ? 2 : 0);
        buckets[bi].push(p);
      }
      const o3 = new THREE.Object3D();
      for (let bi = 0; bi < 4; bi++) {
        const list = buckets[bi];
        if (!list.length) continue;
        let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
          if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
        }
        const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
        const rad = Math.hypot((maxX - minX) * 0.5, (maxZ - minZ) * 0.5) + 2.0;
        const gWrap = new THREE.BufferGeometry();
        gWrap.attributes = tuftGeo.attributes;
        gWrap.index = tuftGeo.index;
        gWrap.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 0.8, cz), rad);
        const im = new THREE.InstancedMesh(gWrap, tuftMat, list.length);
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          o3.position.set(p[0], 0.035, p[1]);
          o3.rotation.set(0, p[3], 0);
          o3.scale.set(p[2], p[2] * R(0.8, 1.3), p[2]);
          o3.updateMatrix();
          im.setMatrixAt(i, o3.matrix);
        }
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = false; im.receiveShadow = true;
        im.frustumCulled = true;
        im.userData.__noMerge = true;
        scene.add(im);
      }
    }
  }

  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      t += dt; spawnHighway();
      const nearFW = Math.hypot(S.pos.x - 150, S.pos.z + 450) < 280;
      if (nearFW) {
        wheel.rotation.z = t * 0.06;
        for (let ci = 0; ci < cabins.length; ci++) {
          const cb = cabins[ci], a = cb.userData.a + t * 0.06;
          cb.position.set(Math.cos(a) * 22, 27 + Math.sin(a) * 22 - 1.6, 1.1);
        }
      }
      const nearStage = Math.hypot(S.pos.x, S.pos.z - 320) < 150;
      if (nearStage) {
        // Only redraw/upload stage LED texture when camera is roughly facing the stage (saves 1.1% texImage2D CPU!)
        const camDirZ = -Math.cos(S.yaw);
        const stageInFront = (327 - cam.position.z) * camDirZ > -40;
        if (stageInFront) {
          ledT += dt; if (ledT > 0.16) { ledT = 0; drawLED(t); }
        }
        updCrowd(t);
        for (let i = 0; i < beams.length; i++) {
          const b = beams[i];
          b.rotation.z = Math.sin(t * 0.7 + i) * 0.6;
          b.rotation.x = Math.cos(t * 0.5 + i * 1.3) * 0.35 - 0.15;
        }
      }
      const bl = (Math.sin(t * 3) > 0.6);
      craneBeacons.forEach(b => b.visible = bl);
      // cars ride up onto sidewalk blocks instead of sinking into them
      for (let i = 0; i < allCars.length; i++) {
        const g = allCars[i].g, y = gY(g.position.x, g.position.z);
        g.position.y += (y - g.position.y) * Math.min(1, dt * 12);
      }
    } catch (e) { console.warn('vi city', e); }
  };
})();
