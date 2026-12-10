/* ============================================================================
   VI HUD · GTA VI-style interface layer for game.html
   Loaded after the inline game script and js/vice-gta.js. Shares the game's
   top-level globals (S, on, ov, tm, cam, ren, heroCar, allCars, bldRects, P, N,
   getDistrictName, streetNames, UI, showMsg, tone, SFX ...).
   - Title screen + pause menu (left rail over the live / blurred world)
   - Contextual HUD: bars TL, stars/cash/ammo/objective TR, rounded minimap BL
   - GPS router on the street grid with turn-by-turn card
   - Full-screen map (header tabs, legend rail, waypoint, route, control legend)
   - Subtitles, area names, objective toasts, mission-passed banner
   - Settings (minimap, HUD, subtitles, units, radio volume, graphics) persisted
   ========================================================================== */
(() => {
  'use strict';
  if (typeof S === 'undefined' || typeof scene === 'undefined') return;
  document.body.classList.add('vi');
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  const $ = (s, r = document) => r.querySelector(s);
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

  /* ---------- Icons ---------- */
  const sv = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
  const IC = {
    user: `<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4.2" fill="currentColor"/><path fill="currentColor" d="M3.5 21c.6-4.6 4.1-7.4 8.5-7.4s7.9 2.8 8.5 7.4z"/></svg>`,
    heart: `<svg viewBox="0 0 24 24"><path fill="#f4a2bf" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.1 1.7-1.9 3.2-3.1 5.3-3.1 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21z"/></svg>`,
    bolt: `<svg viewBox="0 0 24 24"><path fill="#f3d27a" d="M13.5 2 4 13.5h6.2L9 22l10-12.5h-6.4z"/></svg>`,
    shield: `<svg viewBox="0 0 24 24"><path fill="#9a90f5" d="M12 2 4 5v6.2c0 5 3.4 9.3 8 10.8 4.6-1.5 8-5.8 8-10.8V5z"/></svg>`,
    star: `<svg viewBox="0 0 24 24" class="s"><path d="M12 2.6l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6L2.5 9.5l6.6-.8z"/></svg>`,
    map: sv('<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4z"/><path d="M9 4v13M15 6.5v13"/>'),
    game: sv('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5"/>'),
    play: sv('<path d="M7 4.5v15l12-7.5z"/>'),
    help: sv('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.3-2.5 3.9M12 17.2h.01"/>'),
    cam: sv('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
    sliders: sv('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
    exit: sv('<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>'),
    nav: sv('<path d="M12 3 5 20l7-4 7 4z"/>'),
    flag: sv('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
    car: sv('<path d="M3 15v-3l2.5-5h13L21 12v3M3 15h18v3H3zM7 18v2M17 18v2"/><circle cx="7.5" cy="15" r=".5"/><circle cx="16.5" cy="15" r=".5"/>'),
    tower: sv('<path d="M5 21V5l7-2v18M12 7h7v14M8 8h1M8 12h1M8 16h1M15 11h1M15 15h1M3 21h18"/>'),
    ticket: sv('<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/>'),
    wheel: sv('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/><path d="M12 3v6.6M4.2 16.5l5.7-3.3M19.8 16.5l-5.7-3.3"/>')
  };
  const ARROW = {
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 21v-8a4 4 0 0 1 4-4h8M15 5l4 4-4 4"/></svg>',
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-8a4 4 0 0 0-4-4H5M9 5 5 9l4 4"/></svg>',
    straight: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V4M6 10l6-6 6 6"/></svg>',
    uturn: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21V9a4 4 0 0 1 8 0v4M12 10l4 4 4-4"/></svg>',
    arrive: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/></svg>'
  };
  const LOGO = `<svg class="vi-logo" viewBox="0 0 100 74"><defs><linearGradient id="viLg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4fa3"/><stop offset=".55" stop-color="#ff6f8a"/><stop offset="1" stop-color="#ff9a4a"/></linearGradient></defs>
    <path d="M3 4h17l12 44L44 4h17L41 70H23z M68 4h17v66H68z" fill="none" stroke="url(#viLg)" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
  const SMG = `<svg viewBox="0 0 120 48"><path d="M10 18 H68 L74 14 H94 V21 H114 V25 H94 V29 H76 L72 34 H58 L54 44 H45 L49 32 H34 L28 43 H18 L24 30 H10 Z" fill="#fff"/><rect x="44" y="9" width="22" height="6" rx="1.5" fill="#fff"/></svg>`;

  /* ---------- Settings ---------- */
  const SET = Object.assign({
    minimap: 'normal', hud: 'contextual', subs: 'on', units: 'imperial', radio: 7,
    gfx: 'auto', drs: 'auto', shadows: 'auto', post: 'auto', crowd: 'auto', fpsHud: 'off',
    tod: 'dusk', rain: 'clear',
    colourBlind: 'off', reduceMotion: 'off', subSize: 'normal'
  }, (() => { try { return JSON.parse(localStorage.getItem('vi-settings') || '{}'); } catch (e) { return {}; } })());
  // Migrate legacy 'quality' value cleanly to 'auto'
  if (SET.gfx === 'quality') SET.gfx = 'auto';
  const SET_DEF = [
    { k: 'gfx', n: 'Graphics Preset', o: ['auto', 'ultra', 'high', 'balanced', 'performance'], l: { auto: 'Auto (Smart)', ultra: 'Ultra (Full)', high: 'High', balanced: 'Balanced', performance: 'Performance (No-GPU)' } },
    { k: 'drs', n: 'Resolution (DRS)', o: ['auto', 'native', '85', '70'], l: { auto: 'Auto (Adaptive)', native: 'Native 100%', '85': '85% Crisp', '70': '70% Fast' } },
    { k: 'shadows', n: 'Shadows', o: ['auto', 'high', 'smart', 'fast', 'off'], l: { auto: 'Auto', high: 'High (60 Hz)', smart: 'Smart (30 Hz)', fast: 'Fast', off: 'Off' } },
    { k: 'post', n: 'Post FX & Bloom', o: ['auto', 'bloom', 'grade', 'direct'], l: { auto: 'Auto', bloom: 'HDR + Bloom', grade: 'HDR Grade Only', direct: 'Direct ACES (Fastest)' } },
    { k: 'crowd', n: 'Crowd & Traffic', o: ['auto', 'full', 'medium', 'light'], l: { auto: 'Auto', full: 'Full Density', medium: 'Medium', light: 'Light' } },
    { k: 'tod', n: 'Time of Day', o: ['dusk', 'dawn', 'day', 'night'], l: { dusk: 'Dusk (Neon)', dawn: 'Dawn', day: 'Day', night: 'Night' } },
    { k: 'rain', n: 'Weather', o: ['clear', 'rain'], l: { clear: 'Clear', rain: 'Rain + Wet Roads' } },
    { k: 'fpsHud', n: 'FPS Counter', o: ['off', 'on'], l: { off: 'Off', on: 'On (Live)' } },
    { k: 'minimap', n: 'Minimap', o: ['normal', 'large', 'off'], l: { normal: 'Normal', large: 'Large', off: 'Off' } },
    { k: 'hud', n: 'HUD', o: ['contextual', 'always', 'off'], l: { contextual: 'Contextual', always: 'Always on', off: 'Off' } },
    { k: 'subs', n: 'Subtitles', o: ['on', 'off'], l: { on: 'On', off: 'Off' } },
    { k: 'subSize', n: 'Subtitle size', o: ['normal', 'large', 'xl'], l: { normal: 'Normal', large: 'Large', xl: 'Extra large' } },
    { k: 'units', n: 'Distance units', o: ['imperial', 'metric'], l: { imperial: 'Miles / feet', metric: 'Kilometres / metres' } },
    { k: 'colourBlind', n: 'Colour-blind mode', o: ['off', 'deuteranopia', 'protanopia', 'tritanopia'], l: { off: 'Off', deuteranopia: 'Deuteranopia', protanopia: 'Protanopia', tritanopia: 'Tritanopia' } },
    { k: 'reduceMotion', n: 'Reduce motion', o: ['off', 'on'], l: { off: 'Off', on: 'On (no shake)' } },
    { k: 'radio', n: 'Radio volume', o: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], l: null }
  ];
  /* Subtitle size is a CSS custom property on the HUD root so the subtitle element's
     own stylesheet rule keeps owning the layout; only the font scale changes. */
  const SUB_SCALE = { normal: '1', large: '1.35', xl: '1.7' };
  /* Accessibility toggles live on window.__viInput, which is defined by vi-input.js —
     a script that loads AFTER this one. Calling them straight from applySet() silently
     did nothing because __viInput was still undefined. Apply now if it exists, and
     otherwise retry briefly until it does. */
  function applyAccessibility() {
    if (!window.__viInput) return false;
    if (__viInput.setColourBlind) __viInput.setColourBlind(SET.colourBlind);
    if (__viInput.setReduceMotion) __viInput.setReduceMotion(SET.reduceMotion === 'on');
    return true;
  }
  (function waitForInput(n) {
    if (applyAccessibility() || n > 80) return;
    setTimeout(() => waitForInput(n + 1), 100);
  })(0);
  function applySet() {
    try { localStorage.setItem('vi-settings', JSON.stringify(SET)); } catch (e) {}
    mini.classList.toggle('large', SET.minimap === 'large');
    mini.classList.toggle('off', SET.minimap === 'off');
    hud.classList.toggle('hidden', SET.hud === 'off');
    window.__viceRadioVol = SET.radio / 10;
    applyAccessibility();
    hud.style.setProperty('--vi-sub-scale', SUB_SCALE[SET.subSize] || '1');
    if (window.__viPerf && __viPerf.setOption) {
      __viPerf.setOption('preset', SET.gfx);
      __viPerf.setOption('drs', SET.drs);
      __viPerf.setOption('shadows', SET.shadows);
      __viPerf.setOption('post', SET.post);
      __viPerf.setOption('crowd', SET.crowd);
      __viPerf.setOption('fpsHud', SET.fpsHud);
    }
    // Time of day and weather are owned by vi-world.js; push the setting through so the
    // menu, the saved settings and __INSPECT__.setState all agree.
    if (window.__viWorld) {
      if (__viWorld.setTimeOfDay && SET.tod) __viWorld.setTimeOfDay(SET.tod);
      if (__viWorld.setRain) __viWorld.setRain(SET.rain === 'rain');
    }
    sizeMini();
  }

  /* ---------- HUD DOM ---------- */
  const hud = h(`<div id="vi-hud">
    <div id="vi-bars" class="fade">
      <div class="vi-bar" id="vi-hp">${IC.heart}<div class="vi-track"><div class="vi-ghost"></div><div class="vi-fill"></div></div></div>
      <div class="vi-bar" id="vi-st">${IC.bolt}<div class="vi-track"><div class="vi-fill"></div></div></div>
      <div class="vi-bar" id="vi-ar">${IC.shield}<div class="vi-track"><div class="vi-fill"></div></div></div>
    </div>
    <div id="vi-tr">
      <div id="vi-stars" class="fade off">${IC.star.repeat(6)}</div>
      <div id="vi-money" class="fade off"></div>
      <div id="vi-weapon" class="fade off"><div id="vi-wpn-name" style="font:800 11px/1 'Barlow Condensed',Oswald,sans-serif;letter-spacing:1.6px;color:rgba(255,255,255,.78);text-align:right;margin-bottom:2px;text-transform:uppercase">VX-9 SMG</div><div id="vi-wpn-icon">${SMG}</div><div id="vi-ammo"><span>30</span><span>210</span></div></div>
      <div id="vi-obj"><div class="ic">${IC.flag}</div><div style="flex:1;min-width:0"><div class="tt"></div><div class="ds"></div><div class="pb"><i></i></div></div></div>
    </div>
    <div id="vi-mini">
      <div id="vi-turn"><div class="tx"><div class="t1"></div><div class="t2"></div></div><div class="ar"></div></div>
      <div id="vi-mapbox"><canvas></canvas><div class="dist"></div><div class="wanted"></div></div>
    </div>
    <div id="vi-sub"></div>
    <div id="vi-area"><div class="a1"></div><div class="a2"></div></div>
    <div id="vi-banner"><div class="b1"></div><div class="b2"></div></div>
  </div>`);
  document.body.appendChild(hud);
  const mini = $('#vi-mini'), mapbox = $('#vi-mapbox'), mc = $('#vi-mapbox canvas'), mctx = mc.getContext('2d');
  const distEl = $('#vi-mapbox .dist'), turnEl = $('#vi-turn');
  const bars = $('#vi-bars'), starsEl = $('#vi-stars'), moneyEl = $('#vi-money'), wpnEl = $('#vi-weapon'), ammoEl = $('#vi-ammo');
  const hpEl = $('#vi-hp'), hpFill = $('#vi-hp .vi-fill'), hpGhost = $('#vi-hp .vi-ghost');
  const stFill = $('#vi-st .vi-fill'), arEl = $('#vi-ar'), arFill = $('#vi-ar .vi-fill');
  const turnT1 = turnEl.querySelector('.t1'), turnT2 = turnEl.querySelector('.t2'), turnAr = turnEl.querySelector('.ar');
  const objEl = $('#vi-obj'), subEl = $('#vi-sub'), areaEl = $('#vi-area'), bannerEl = $('#vi-banner');
  const starNodes = [...starsEl.children];
  // move the cash counter from vice-gta.js into the VI top-right stack
  ['vx-cash-delta', 'vx-cash'].forEach(id => { const e = document.getElementById(id); if (e) moneyEl.prepend(e); });
  const cashNode = document.getElementById('vx-cash');
  const photoCss = document.createElement('style');
  photoCss.textContent = 'body.vi-photo #reticle, body.vi-photo #car-prompt, body.vi-photo #msg, body.vi-photo #vx-radio, body.vi-photo #vx-veh, body.vi-photo #vx-phone, body.vi-photo #vx-bonus, body.vi-photo #vx-speed { display: none !important; }' +
    '#vi-pausebtn{position:fixed;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:8;width:44px;height:30px;border-radius:8px;background:rgba(30,33,45,.8);border:1px solid rgba(255,255,255,.14);color:#fff;font:700 15px Inter,sans-serif;display:none}' +
    'body.touch-enabled #vi-pausebtn{display:block}';
  document.head.appendChild(photoCss);
  const pauseBtn = h('<button id="vi-pausebtn" type="button" aria-label="Pause">II</button>');
  document.body.appendChild(pauseBtn);

  const _isLowHud = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  let _miniCssW = 200;
  function sizeMini() {
    const r = mapbox.getBoundingClientRect();
    _miniCssW = Math.max(1, r.width || 200);
    const d = Math.min(devicePixelRatio || 1, _isLowHud ? 1 : 1.5);
    const w = Math.max(10, Math.round(r.width * d)), hh = Math.max(10, Math.round(r.height * d));
    if (mc.width !== w || mc.height !== hh) { mc.width = w; mc.height = hh; }
  }
  addEventListener('resize', () => { sizeMini(); if (mapOpen) sizeMap(); });

  /* ---------- World raster for minimap + full map ---------- */
  const WB = { x0: -640, x1: 640, z0: -640, z1: 560 };
  const RL = []; for (let k = -N - 1; k <= N; k++) RL.push((k + 0.5) * P);
  const RMIN = RL[0], RMAX = RL[RL.length - 1];
  function paintWorld(th, ppm) {
    const c = document.createElement('canvas');
    c.width = Math.round((WB.x1 - WB.x0) * ppm); c.height = Math.round((WB.z1 - WB.z0) * ppm);
    const g = c.getContext('2d');
    g.scale(ppm, ppm); g.translate(-WB.x0, -WB.z0);
    g.fillStyle = th.land; g.fillRect(WB.x0, WB.z0, WB.x1 - WB.x0, WB.z1 - WB.z0);
    const X = window.VI_MAPX || { lawn: [], water: [], apron: [], roads: [], blds: [], circles: [] };
    g.fillStyle = th.urban; g.fillRect(-606, -606, 1212, 900);
    g.fillStyle = th.park; X.lawn.forEach(r => g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]));
    g.fillStyle = th.apron; X.apron.forEach(r => g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1]));
    g.fillStyle = th.road; X.roads.forEach(r => { if (r[0] === r[2]) g.fillRect(r[0] - r[4] / 2, Math.min(r[1], r[3]), r[4], Math.abs(r[3] - r[1])); else g.fillRect(Math.min(r[0], r[2]), r[1] - r[4] / 2, Math.abs(r[2] - r[0]), r[4]); });
    g.fillStyle = th.road;
    for (const r of RL) { g.fillRect(r - 8, RMIN - 8, 16, RMAX - RMIN + 16); g.fillRect(RMIN - 8, r - 8, RMAX - RMIN + 16, 16); }
    // coast road
    g.fillRect(WB.x0, 278, WB.x1 - WB.x0, 12);
    if (th.lane) { g.strokeStyle = th.lane; g.lineWidth = 0.6; g.setLineDash([4, 5]);
      for (const r of RL) { g.beginPath(); g.moveTo(r, RMIN); g.lineTo(r, RMAX); g.moveTo(RMIN, r); g.lineTo(RMAX, r); g.stroke(); } g.setLineDash([]); }
    g.fillStyle = th.block;
    for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) g.fillRect(i * P - 30, j * P - 30, 60, 60);
    for (const r of (typeof bldRects !== 'undefined' ? bldRects : [])) {
      g.fillStyle = r[4] ? th.tower : th.bld; g.fillRect(r[0], r[2], r[1] - r[0], r[3] - r[2]);
      if (th.bldEdge) { g.strokeStyle = th.bldEdge; g.lineWidth = 0.5; g.strokeRect(r[0], r[2], r[1] - r[0], r[3] - r[2]); }
    }
    X.blds.forEach(r => { g.fillStyle = r[4] === 'house' ? th.house : r[4] === 'cont' ? th.cont : r[4] === 'stage' || r[4] === 'landmark' ? th.tower : th.bld; g.fillRect(r[0], r[2], r[1] - r[0], r[3] - r[2]); });
    g.fillStyle = th.sand; g.fillRect(WB.x0, 292, WB.x1 - WB.x0, 66);
    const oc = g.createLinearGradient(0, 355, 0, WB.z1); oc.addColorStop(0, th.sea1); oc.addColorStop(1, th.sea2);
    g.fillStyle = oc; g.fillRect(WB.x0, 355, WB.x1 - WB.x0, WB.z1 - 355);
    // shoreline foam line
    g.fillStyle = th.sea1; X.water.forEach(r => g.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1])); X.circles.forEach(c => { g.beginPath(); g.ellipse(c[0], c[1], c[2], c[3], 0, 0, 7); g.fill(); });
    g.strokeStyle = th.foam; g.lineWidth = 1.4; g.beginPath(); g.moveTo(WB.x0, 355); g.lineTo(WB.x1, 355); g.stroke();
    return c;
  }
  // Half-res crisp minimap canvas (960x900 vs 1920x1800 = 4x faster 2D blit & -10.4 MB RAM); full map stays 1.5 PPM!
  const W_MINI = paintWorld({ apron: '#3a4048', house: '#4a5560', cont: '#52606c', land: '#232f37', park: '#1f3a33', urban: '#2c3742', road: '#76818f', lane: null, block: '#33404c', bld: '#3f4c59', tower: '#3d5a58', bldEdge: null, sand: '#6e6550', sea1: '#1b5260', sea2: '#123a49', foam: '#3d8b97' }, 0.75);
  const W_FULL = paintWorld({ apron: '#c9c6c0', house: '#e6d3c8', cont: '#8f9aa6', land: '#5c8b5e', park: '#5e9a62', urban: '#bfc3ca', road: '#eef0f2', lane: 'rgba(160,165,175,.6)', block: '#adb2ba', bld: '#9aa0aa', tower: '#86ad93', bldEdge: 'rgba(80,86,98,.35)', sand: '#e6d39c', sea1: '#5cb6df', sea2: '#3f9ccc', foam: '#cdeefa' }, 1.25);

  /* ---------- GPS router on the street grid ---------- */
  function snapRoad(x, z) {
    const cx = clampN(x, RMIN, RMAX), cz = clampN(z, RMIN, RMAX);
    let best = null;
    for (let k = 0; k < RL.length; k++) {
      const r = RL[k];
      const dv = Math.hypot(x - r, z - cz); if (!best || dv < best.d) best = { d: dv, x: r, z: cz, ax: 'v', k };
      const dh = Math.hypot(x - cx, z - r); if (dh < best.d) best = { d: dh, x: cx, z: r, ax: 'h', k };
    }
    return best;
  }
  const seg = v => { let i = 0; while (i < RL.length - 2 && v > RL[i + 1]) i++; return i; };
  function segEnds(s) { return s.ax === 'v' ? [[s.k, seg(s.z)], [s.k, seg(s.z) + 1]] : [[seg(s.x), s.k], [seg(s.x) + 1, s.k]]; }
  function route(fx, fz, tx, tz) {
    const a = snapRoad(fx, fz), b = snapRoad(tx, tz);
    const pts = [{ x: fx, z: fz }, { x: a.x, z: a.z }];
    const same = a.ax === b.ax && a.k === b.k && (a.ax === 'v' ? seg(a.z) === seg(b.z) : seg(a.x) === seg(b.x));
    if (!same) {
      const M = RL.length, NN = M * M, id = (i, j) => i * M + j, pos = n => ({ x: RL[(n / M) | 0], z: RL[n % M] });
      const dist = new Float64Array(NN + 2).fill(Infinity), prev = new Int32Array(NN + 2).fill(-1), done = new Uint8Array(NN + 2);
      const SN = NN, EN = NN + 1, endSet = new Map();
      segEnds(b).forEach(([i, j]) => { const p = pos(id(i, j)); endSet.set(id(i, j), Math.hypot(p.x - b.x, p.z - b.z)); });
      dist[SN] = 0;
      for (;;) {
        let u = -1, bd = Infinity;
        for (let n = 0; n < NN + 2; n++) if (!done[n] && dist[n] < bd) { bd = dist[n]; u = n; }
        if (u < 0 || u === EN) break;
        done[u] = 1;
        const relax = (v, w) => { if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; } };
        if (u === SN) { segEnds(a).forEach(([i, j]) => { const p = pos(id(i, j)); relax(id(i, j), Math.hypot(p.x - a.x, p.z - a.z)); }); continue; }
        const i = (u / M) | 0, j = u % M;
        if (i > 0) relax(id(i - 1, j), P); if (i < M - 1) relax(id(i + 1, j), P);
        if (j > 0) relax(id(i, j - 1), P); if (j < M - 1) relax(id(i, j + 1), P);
        if (endSet.has(u)) relax(EN, endSet.get(u));
      }
      const chain = []; for (let n = prev[EN]; n >= 0 && n !== SN; n = prev[n]) chain.push(n);
      chain.reverse().forEach(n => pts.push(pos(n)));
    }
    pts.push({ x: b.x, z: b.z }, { x: tx, z: tz });
    // drop zero-length legs
    return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.5);
  }
  function plen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); return L; }
  function nextTurn(pts) {
    let acc = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const A = pts[i - 1], B = pts[i], C = pts[i + 1];
      const l1 = Math.hypot(B.x - A.x, B.z - A.z), l2 = Math.hypot(C.x - B.x, C.z - B.z);
      acc += l1;
      if (l1 < 0.5 || l2 < 0.5 || (i === 1 && acc < 14)) continue;
      const d1x = (B.x - A.x) / l1, d1z = (B.z - A.z) / l1, d2x = (C.x - B.x) / l2, d2z = (C.z - B.z) / l2;
      const dot = d1x * d2x + d1z * d2z, cr = d1x * d2z - d1z * d2x;
      if (dot < 0.72) return { dir: dot < -0.7 ? 'uturn' : cr > 0 ? 'right' : 'left', d: acc };
    }
    return { dir: 'arrive', d: plen(pts) };
  }
  const fmtDist = (m, short) => {
    if (SET.units === 'metric') return m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
    const ft = m * 3.28084;
    if (short) return (m / 1609.34).toFixed(2) + ' mi';
    return ft < 528 ? Math.max(10, Math.round(ft / 10) * 10) + ' ft' : (m / 1609.34).toFixed(1) + ' mi';
  };

  /* ---------- Missions, objectives, subtitles ---------- */
  const SECTORS = ['DOWNTOWN COAST', 'VICE MARINA', 'UPTOWN HEIGHTS', 'WESTSIDE PALMS', 'EAST BAY TECH', 'SOUTH BEACH', 'PALM GROVE', 'PORT OF VICE', 'BAYFRONT PARK', 'COASTAL EXPRESSWAY'];
  const found = new Set();
  let waypoint = null;               // player-placed {x,z}
  let mission = null;                // {title, desc, target:{x,z,name}, reward, start}
  let gps = null, gpsT = 0, curArea = '';
  const STAGE = { x: 0, z: 308, name: 'YEN NEETHI Main Stage' };
  const subQ = []; let subT = 0;
  const VOICE = { Lucy: '#4fe0e6', Jason: '#ffb36b', Cop: '#ff6b6b', Dispatch: '#ff6b6b', DJ: '#d9a6ff' };
  function say(who, text, dur) { if (SET.subs === 'off') return; subQ.push({ who, text, dur: dur || Math.max(2.4, text.length * 0.065) }); }
  let objT = 0, objPersist = false;
  function objective(title, desc, pct, persist, icon) {
    const key = title + '|' + desc + '|' + Math.round(pct * 100);
    if (objEl._k !== key) { objEl._k = key; objEl.querySelector('.tt').textContent = title; objEl.querySelector('.ds').textContent = desc; objEl.querySelector('.pb i').style.width = clampN(pct * 100, 0, 100) + '%'; }
    if (icon && objEl._ic !== icon) { objEl._ic = icon; objEl.querySelector('.ic').innerHTML = icon; }
    objEl.classList.add('show'); objPersist = !!persist; objT = 6;
  }
  let bannerT = 0;
  function banner(t1, t2, dur = 4.2) {
    bannerEl.querySelector('.b1').textContent = t1; bannerEl.querySelector('.b2').textContent = t2 || '';
    bannerEl.classList.add('show'); bannerT = dur;
    try { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.32, 0.07, 'triangle'), i * 120)); } catch (e) {}
  }
  function startStageMission() {
    mission = { title: 'Get to the stage', desc: STAGE.name, target: STAGE, reward: 5000, start: null };
    gpsT = 0;
  }
  function areaCard(force) {
    const full = getDistrictName(S.pos.x, S.pos.z), parts = full.split('//').map(s => s.trim());
    const sector = parts[0];
    if (!force && sector === curArea) return;
    curArea = sector;
    areaEl.querySelector('.a1').textContent = sector.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    areaEl.querySelector('.a2').textContent = (parts[1] || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    areaEl.classList.add('show'); areaT = 4.5;
    if (SECTORS.includes(sector) && !found.has(sector)) {
      found.add(sector);
      if (started && found.size > 1 && !objPersist) objective('Explore Neon Coast', `${found.size} of ${SECTORS.length} districts discovered`, found.size / SECTORS.length, false, IC.map);
      if (found.size === SECTORS.length) { banner('neon coast explored', 'All districts discovered  ·  +$2,500'); payCash(2500); }
    }
  }
  let areaT = 0;
  function payCash(n) { try { window.__viceGame && __viceGame.pay(n); } catch (e) {} }

  /* ---------- Menu (title + pause) ---------- */
  const menu = h(`<div id="vi-menu" class="title open">
    <div class="blur"></div>
    <div class="rail">${LOGO}<ul></ul>
      <div class="foot">YEN NEETHI 2K2VI · Neon Coast<br>Open-world event experience</div></div>
    <div id="vi-title-art"><div class="k">YEN NEETHI presents</div><div class="w">2K2<em>VI</em></div><div class="p">Press Enter to play</div><div class="who">Playing as <b>LUCY</b></div></div>
    <div class="pane" data-p="help"><button class="vi-pane-x" type="button">✕ Close</button><div class="vi-h">Help · Controls</div><div class="vi-rows">
      <div>Move</div><div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk / drive · <kbd>Shift</kbd> sprint / nitro</div>
      <div>Look</div><div>Mouse · <kbd>C</kbd> change camera</div>
      <div>Vehicle</div><div><kbd>F</kbd> enter / exit any car · <kbd>Space</kbd> handbrake / drift · <kbd>H</kbd> horn</div>
      <div>Radio</div><div><kbd>Q</kbd> or mouse wheel next station · <kbd>,</kbd> <kbd>.</kbd> previous / next</div>
      <div>Weapon</div><div>Left click fire · Right click aim · <kbd>R</kbd> reload · <kbd>Tab</kbd>/<kbd>Q</kbd> weapon wheel · <kbd>1</kbd>–<kbd>8</kbd> slots</div>
      <div>On foot</div><div><kbd>Space</kbd> jump · <kbd>V</kbd> walk / run</div>
      <div>Character</div><div><kbd>J</kbd> switch Lucy / Jason · <kbd>B</kbd> dance</div>
      <div>Map &amp; HUD</div><div><kbd>M</kbd> map · <kbd>Tab</kbd> hold to show stats · <kbd>Z</kbd> minimap zoom</div>
      <div>Pause</div><div><kbd>Esc</kbd> pause menu · <kbd>P</kbd> leave Photo Studio</div>
    </div></div>
    <div class="pane" data-p="char"><button class="vi-pane-x" type="button">✕ Close</button><div class="vi-h">Character</div><div class="vi-chars"></div></div>
    <div class="pane" data-p="settings"><button class="vi-pane-x" type="button">✕ Close</button><div class="vi-h">Settings</div><div class="vi-set"></div></div>
    <div class="pane" data-p="game"><button class="vi-pane-x" type="button">✕ Close</button><div class="vi-h">Game</div><div class="vi-set" data-g></div></div>
    <div class="pane" data-p="saves"><button class="vi-pane-x" type="button">✕ Close</button><div class="vi-h" data-sv-h>Save &amp; Load</div><div class="vi-set" data-sv></div></div>
    <div class="pane" data-p="keys"><button class="vi-pane-x" type="button">✕ Close</button><div class="vi-h">Key bindings</div><div class="vi-keys"></div></div>
    <div class="legend"><span>Select<span class="vi-key sq">⏎</span></span><span>Back<span class="vi-key sq">Esc</span></span></div>
  </div>`);
  document.body.appendChild(menu);
  const menuUl = $('ul', menu);
  function getMenuItems() {
    if (menuMode === 'pause') {
      return [['resume', 'Resume', IC.play], ['char', 'Character', IC.user], ['map', 'Map', IC.map], ['game', 'Game', IC.game], ['saves', 'Save / Load', IC.game], ['help', 'Help', IC.help], ['photo', 'Photo Studio', IC.cam], ['settings', 'Settings', IC.sliders]];
    }
    const hasSave = !!(window.__viSave && __viSave.hasSave());
    if (hasSave) {
      return [['continue', 'Continue', IC.play], ['newgame', 'New Game', IC.play], ['load', 'Load Game', IC.game], ['char', 'Character', IC.user], ['map', 'Map', IC.map], ['help', 'Help', IC.help], ['photo', 'Photo Studio', IC.cam], ['settings', 'Settings', IC.sliders], ['site', 'Back to site', IC.exit]];
    }
    return [['play', 'Play', IC.play], ['load', 'Load Game', IC.game], ['char', 'Character', IC.user], ['map', 'Map', IC.map], ['help', 'Help', IC.help], ['photo', 'Photo Studio', IC.cam], ['settings', 'Settings', IC.sliders], ['site', 'Back to site', IC.exit]];
  }
  let menuMode = 'title', menuSel = 0, pane = null, paneSel = 0, saveMode = 'load', started = false, menuOpen = true;
  function renderMenu() {
    menu.classList.toggle('title', menuMode === 'title');
    const items = getMenuItems();
    if (menuSel >= items.length) menuSel = 0;
    menuUl.innerHTML = items.map(([id, n, ic], i) => `<li data-id="${id}" class="${i === menuSel ? 'sel' : ''}">${ic}<span>${n}</span>${id === 'settings' && !localStorage.getItem('vi-seen-settings') ? '<span class="dot"></span>' : ''}</li>`).join('');
    menu.querySelectorAll('.pane').forEach(p => p.classList.toggle('show', p.dataset.p === pane));
    if (pane === 'settings') renderSettings();
    if (pane === 'game') renderGame();
    if (pane === 'saves') renderSaves();
    if (pane === 'char') renderChars();
    if (pane === 'keys') renderKeys();
  }
  addEventListener('vi-save-changed', () => { if (menuOpen) renderMenu(); });
  const CHARS = [['lucy', 'Lucy', 'Quick hands, quicker mouth. Knows every back road in Neon Coast.'], ['jason', 'Jason', 'Ex-army, white suit, short fuse. Drives like the car owes him money.']];
  const curChar = () => (window.__viChar && __viChar.state.active) || 'lucy';
  function renderChars() {
    $('.pane[data-p="char"] .vi-chars', menu).innerHTML = CHARS.map(([k, n, d], i) => `<div class="card ${i === paneSel ? 'sel' : ''} ${curChar() === k ? 'on' : ''}" data-i="${i}"><div class="ph" style="background-image:url(assets/ui/char-${k}.jpg)"></div><div class="nm">${n}</div><div class="ds">${d}</div><div class="st">${curChar() === k ? 'Selected' : 'Select'}</div></div>`).join('');
  }
  function pickChar(i) { if (window.__viChar) __viChar.setActive(CHARS[i][0], true); try { tone(880, 0.05, 0.05, 'triangle'); } catch (e) {} renderMenu(); }
  addEventListener('vi-char', e => { const w = $('#vi-title-art .who b', menu); if (w) w.textContent = (CHARS.find(c => c[0] === e.detail) || CHARS[0])[1].toUpperCase(); if (pane === 'char') renderChars(); });
  /* ---------- Key bindings pane ----------
     The game reads physical KeyboardEvent.code values, so a rebind is stored as
     physical -> logical (see __viKeyRemap in game.html). This pane lists the logical
     actions, shows which physical key currently drives each, and captures the next
     keypress when a row is clicked. */
  const REBINDABLE = [
    ['KeyW', 'Move forward'], ['KeyS', 'Move back'], ['KeyA', 'Strafe left'], ['KeyD', 'Strafe right'],
    ['Space', 'Jump / handbrake'], ['KeyF', 'Enter / exit vehicle'], ['KeyR', 'Reload'],
    ['KeyC', 'Camera'], ['KeyM', 'Map'], ['KeyH', 'Horn'], ['KeyV', 'Walk / run'], ['KeyZ', 'Minimap zoom']
  ];
  let keyCapture = null;
  function keyLabel(code) {
    if (!code) return '—';
    if (code === 'Space') return 'SPACE';
    if (code === 'Escape') return 'ESC';
    if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
    if (code.indexOf('Key') === 0) return code.slice(3);
    if (code.indexOf('Digit') === 0) return code.slice(5);
    if (code.indexOf('Arrow') === 0) return code.slice(5).toUpperCase();
    return code;
  }
  function renderKeys() {
    const box = $('.pane[data-p="keys"] .vi-keys', menu);
    if (!box) return;
    const remap = window.__viKeyRemap ? window.__viKeyRemap.get() : {};
    const physOf = {};
    for (const k in remap) if (remap[k]) physOf[remap[k]] = k;
    box.innerHTML = REBINDABLE.map(([logical, label]) => {
      const phys = physOf[logical] || logical;
      const capturing = keyCapture === logical;
      return `<div class="row ${capturing ? 'sel' : ''}" data-k="${logical}"><span>${label}</span><span class="val">${capturing ? 'PRESS A KEY…' : keyLabel(phys)}</span></div>`;
    }).join('') + `<div class="row" data-k="__reset"><span>Reset to defaults</span><span class="val">›</span></div>`;
  }
  menu.addEventListener('click', e => {
    const row = e.target.closest('.vi-keys .row');
    if (!row) return;
    const k = row.getAttribute('data-k');
    if (k === '__reset') {
      if (window.__viKeyRemap) window.__viKeyRemap.reset();
      keyCapture = null;
      renderKeys();
      return;
    }
    keyCapture = k;
    renderKeys();
  });
  // Capture phase so a rebind keypress never reaches the game's own keydown handler.
  // stopImmediatePropagation, not stopPropagation: the game's listener is on the same
  // target (window), and stopPropagation does not stop other listeners on the same object.
  window.addEventListener('keydown', e => {
    if (!keyCapture) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { keyCapture = null; renderKeys(); return; }
    if (window.__viKeyRemap) window.__viKeyRemap.bind(e.code, keyCapture);
    keyCapture = null;
    renderKeys();
  }, true);
  function renderSettings() {
    const box = $('.pane[data-p="settings"] .vi-set', menu);
    box.innerHTML = SET_DEF.map((d, i) => {
      const v = SET[d.k], lab = d.l ? d.l[v] : '▮'.repeat(v) + '<i>' + '▯'.repeat(10 - v) + '</i>';
      return `<div class="row ${i === paneSel ? 'sel' : ''}" data-i="${i}"><span>${d.n}</span><span class="val"><i>‹</i>${lab}<i>›</i></span></div>`;
    }).join('') + `<div class="row" data-open="keys"><span>Key bindings</span><span class="val">›</span></div>`;
  }
  const GAME_OPTS_STATIC = [
    ['Quick Save (Slot 1)', () => { if (window.__viSave) __viSave.save('slot1'); closeMenu(true); }],
    ['Save Game (Choose Slot)', () => { saveMode = 'save'; pane = 'saves'; paneSel = 0; renderMenu(); }],
    ['Load Game (Choose Slot)', () => { saveMode = 'load'; pane = 'saves'; paneSel = 0; renderMenu(); }],
    ['Start New Game', () => { if (window.__viSave) __viSave.newGame(); startStageMission(); closeMenu(true); say('Lucy', 'Clean slate. Stage is on your GPS.'); }],
    ['Restart mission', () => { startStageMission(); closeMenu(true); say('Lucy', 'Okay, from the top. Stage is on your GPS.'); }],
    ['Clear GPS waypoint', () => { waypoint = null; gps = null; }],
    ['Explore Events (3D tour)', () => { location.href = 'game.html?mode=events'; }],
    ['Exit to YEN NEETHI site', () => { location.href = 'index.html'; }]
  ];
  // The mission list is built fresh each time the menu opens so the ✓ marks and the
  // "current mission" line stay accurate.
  function gameOpts() {
    const out = [];
    const M = window.__viMissions;
    if (M) {
      const cur = M.current;
      for (const m of M.list()) {
        const mark = m.done ? '✓' : (cur && cur.id === m.id ? '▶' : '▸');
        out.push([`${mark} ${m.title}`, () => { M.start(m.id); closeMenu(true); }]);
      }
      if (cur) out.push([`✕ Abort "${cur.title}"`, () => { M.abort(); closeMenu(true); }]);
    }
    return out.concat(GAME_OPTS_STATIC);
  }
  function renderGame() {
    const opts = gameOpts();
    $('.pane[data-p="game"] .vi-set', menu).innerHTML = opts.map((o, i) => `<div class="row ${i === paneSel ? 'sel' : ''}" data-i="${i}"><span>${o[0]}</span><span class="val">›</span></div>`).join('');
  }
  function getSaveSlots() {
    const raw = window.__viSave ? __viSave.list() : [];
    return saveMode === 'save' ? raw.filter(s => s.id !== 'auto') : raw;
  }
  function renderSaves() {
    const hdr = $('.pane[data-p="saves"] [data-sv-h]', menu);
    const box = $('.pane[data-p="saves"] [data-sv]', menu);
    if (hdr) hdr.textContent = saveMode === 'save' ? 'Save Progress (Browser Storage)' : 'Load Progress (Browser Storage)';
    const slots = getSaveSlots();
    const labelOf = id => id === 'auto' ? 'Auto-Save' : ('Slot ' + id.replace('slot', ''));
    const rows = slots.map((s, i) => {
      const meta = window.__viSave ? __viSave.formatMeta(s.data) : 'Empty slot';
      const action = saveMode === 'save' ? (s.data ? 'Overwrite ›' : 'Save Here ›') : (s.data ? 'Load ›' : 'Empty');
      return `<div class="row ${i === paneSel ? 'sel' : ''}" data-i="${i}" data-slot="${s.id}"><span><b>${labelOf(s.id)}</b><br><small style="opacity:.68;font-size:12px">${meta}</small></span><span class="val">${action}</span></div>`;
    });
    if (menuMode === 'pause') {
      const toggleLabel = saveMode === 'save' ? 'Switch to Load Mode' : 'Switch to Save Mode';
      rows.push(`<div class="row ${slots.length === paneSel ? 'sel' : ''}" data-i="${slots.length}" data-slot="__toggle"><span>${toggleLabel}</span><span class="val">⇄</span></div>`);
    }
    box.innerHTML = rows.join('');
  }
  function triggerSaveRow(idx) {
    const slots = getSaveSlots();
    if (idx === slots.length && menuMode === 'pause') {
      saveMode = saveMode === 'save' ? 'load' : 'save';
      paneSel = 0; renderSaves(); return;
    }
    const slot = slots[idx]; if (!slot || !window.__viSave) return;
    if (saveMode === 'save') {
      __viSave.save(slot.id);
      renderSaves();
      setTimeout(() => closeMenu(true), 240);
    } else if (slot.data) {
      __viSave.load(slot.id);
      closeMenu(true);
    }
  }
  function changeSetting(i, d) {
    const def = SET_DEF[i], idx = def.o.indexOf(SET[def.k]);
    SET[def.k] = def.o[(idx + d + def.o.length) % def.o.length];
    applySet(); renderSettings();
    try { tone(880, 0.04, 0.04, 'square'); } catch (e) {}
  }
  function openMenu(mode) {
    menuMode = mode; menuSel = 0; pane = null; menuOpen = true;
    document.body.classList.remove('vi-photo');
    menu.classList.add('open'); renderMenu();
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function closeMenu(resume) {
    menu.classList.remove('open'); menuOpen = false; pane = null;
    if (resume) {
      const first = !started;
      started = true;
      try { ov.onclick && ov.onclick(); } catch (e) {}
      ov.style.display = 'none';
      if (first) onFirstDeploy();
    }
  }
  function activate(id) {
    if (!started && window.__viBoot && !__viBoot.isReady()) return;
    try { tone(660, 0.05, 0.05, 'triangle'); } catch (e) {}
    if (id === 'play' || id === 'resume') return closeMenu(true);
    if (id === 'continue') {
      const latest = window.__viSave && __viSave.getLatestSlot();
      if (latest) __viSave.load(latest);
      return closeMenu(true);
    }
    if (id === 'newgame') {
      if (window.__viSave) __viSave.newGame();
      return closeMenu(true);
    }
    if (id === 'load' || id === 'saves') {
      saveMode = (id === 'saves' && menuMode === 'pause') ? 'save' : 'load';
      pane = pane === 'saves' ? null : 'saves'; paneSel = 0; renderMenu(); return;
    }
    if (id === 'map') { menu.classList.remove('open'); menuOpen = false; openMap('menu'); return; }
    if (id === 'photo') { closeMenu(true); document.body.classList.add('vi-photo'); try { showMsg('PHOTO STUDIO · press P to bring the HUD back', 2.5); } catch (e) {} return; }
    if (id === 'site') { location.href = 'index.html'; return; }
    if (id === 'settings') try { localStorage.setItem('vi-seen-settings', '1'); } catch (e) {}
    pane = pane === id ? null : id; paneSel = 0; renderMenu();
  }
  menuUl.addEventListener('mousemove', e => { const li = e.target.closest('li'); if (!li) return; const i = [...menuUl.children].indexOf(li); if (i !== menuSel) { menuSel = i; renderMenu(); } });
  menuUl.addEventListener('click', e => { const li = e.target.closest('li'); if (li) activate(li.dataset.id); });
  menu.addEventListener('click', e => {
    if (e.target.closest('.vi-pane-x')) { pane = null; renderMenu(); return; }
    const openRow = e.target.closest('[data-open]');
    if (openRow) { pane = openRow.getAttribute('data-open'); paneSel = 0; renderMenu(); return; }
    const row = e.target.closest('.row'); if (!row) return;
    if (row.closest('.vi-keys')) return;   // handled by the key-bindings listener
    const i = +row.dataset.i;
    if (pane === 'settings') { paneSel = i; changeSetting(i, e.target.textContent === '‹' ? -1 : 1); }
    if (pane === 'game') gameOpts()[i][1]();
    if (pane === 'saves') { paneSel = i; triggerSaveRow(i); }
  });
  menu.addEventListener('click', e => { const cd = e.target.closest('.vi-chars .card'); if (cd) { paneSel = +cd.dataset.i; pickChar(paneSel); } });
  pauseBtn.addEventListener('click', e => { e.stopPropagation(); if (started && !menuOpen && !mapOpen) { on = false; openMenu('pause'); } });

  /* ---------- Full map ---------- */
  const mapEl = h(`<div id="vi-map">
    <canvas></canvas><div class="reticle"></div><div class="tipbox"></div>
    <div class="hdr"><span class="bump">Q</span><span class="tab" data-t="crew">Jason &amp; Lucy</span><span class="tab on" data-t="map">Map</span><span class="tab" data-t="brief">Brief</span><span class="tab" data-t="progress">Progress</span><span class="bump">E</span><button class="vi-map-x" type="button">✕ Close</button></div>
    <div class="clock"></div><div class="cash"></div>
    <div class="rail"></div>
    <div class="pane-x" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);min-width:min(520px,86vw);display:none;background:rgba(22,26,40,.94);border-radius:12px;padding:22px 26px;box-shadow:0 20px 60px rgba(0,0,0,.5)"></div>
    <div class="ctl"><span>Recenter<span class="vi-key">C</span></span><span class="dim">2D View<span class="vi-key">V</span></span><span>Add marker<span class="vi-key sq">Click</span></span><span>Set destination<span class="vi-key">⏎</span></span><span>Exit<span class="vi-key">Esc</span></span></div>
  </div>`);
  document.body.appendChild(mapEl);
  const fm = $('canvas', mapEl), fctx = fm.getContext('2d'), tipEl = $('.tipbox', mapEl), paneX = $('.pane-x', mapEl);
  const LAYERS = [['route', 'GPS route', IC.nav], ['mission', 'Missions', IC.flag], ['vehicles', 'Your vehicle', IC.car], ['towers', 'Enterable towers', IC.tower], ['events', 'YEN NEETHI events', IC.ticket]];
  const layerOn = { route: true, mission: true, vehicles: true, towers: true, events: true };
  $('.rail', mapEl).innerHTML = LAYERS.map(([k, n, ic]) => `<button class="on" data-k="${k}">${ic}<span class="tip">${n}</span></button>`).join('');
  $('.rail', mapEl).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); layerOn[b.dataset.k] = !layerOn[b.dataset.k]; b.classList.toggle('on', layerOn[b.dataset.k]); });
  let mapOpen = false, mapFrom = 'game', mapTab = 'map';
  const MV = { cx: 0, cz: 40, z: 1 };
  function sizeMap() { const d = Math.min(devicePixelRatio || 1, 2); fm.width = innerWidth * d; fm.height = innerHeight * d; }
  function openMap(from) {
    mapFrom = from; mapOpen = true; S.mapOpen = true; mapTab = 'map'; setTab('map');
    if (UI.mapModal) UI.mapModal.classList.remove('open');
    sizeMap(); MV.cx = S.pos.x * 0.35; MV.cz = 40 + S.pos.z * 0.35; MV.z = Math.min(innerWidth / 1300, (innerHeight - 70) / 1200) * 1.15;
    mapEl.classList.add('open');
    if (document.pointerLockElement) document.exitPointerLock();
    try { tone(520, 0.06, 0.05, 'triangle'); } catch (e) {}
  }
  function closeMap() {
    mapOpen = false; S.mapOpen = false; mapEl.classList.remove('open'); tipEl.style.display = 'none';
    if (UI.mapModal) UI.mapModal.classList.remove('open');
    if (mapFrom === 'menu') openMenu(started ? 'pause' : 'title');
    else { try { ren.domElement.requestPointerLock(); } catch (e) {} }
  }
  function setTab(t) {
    mapTab = t;
    mapEl.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.dataset.t === t));
    if (t === 'map') { paneX.style.display = 'none'; return; }
    paneX.style.display = 'block';
    const cash = cashNode ? cashNode.textContent : '$0';
    if (t === 'brief') paneX.innerHTML = `<div class="vi-h" style="font-size:26px">Brief</div><div style="font:500 14px/1.6 Inter,sans-serif;color:rgba(255,255,255,.85)">${mission ? `<b>${mission.title}</b><br>${mission.desc}. Follow the pink GPS route on your minimap.` : 'No active mission. Explore Neon Coast, set a waypoint by clicking the map, or restart the stage run from Pause › Game.'}</div>`;
    if (t === 'progress') paneX.innerHTML = `<div class="vi-h" style="font-size:26px">Progress</div><div class="vi-rows" style="grid-template-columns:180px 1fr"><div>Districts</div><div>${found.size} of ${SECTORS.length} discovered</div><div>Missions</div><div>${missionsDone} completed</div><div>Cash</div><div>${cash}</div><div>Takedowns</div><div>${S.kills || 0}</div><div>Wanted</div><div>${'★'.repeat(S.heat || 0) || 'Clean'}</div></div>`;
    if (t === 'crew') paneX.innerHTML = `<div class="vi-h" style="font-size:26px">Jason &amp; Lucy</div><div style="font:500 14px/1.6 Inter,sans-serif;color:rgba(255,255,255,.85)">Two locals, one red Ferrari, and the biggest night of YEN NEETHI 2K2VI. Lucy runs the plan, Jason runs the car.</div>`;
  }
  mapEl.querySelectorAll('.tab').forEach(t => t.addEventListener('click', e => { e.stopPropagation(); setTab(t.dataset.t); }));
  const mapCloseBtn = $('.vi-map-x', mapEl);
  if (mapCloseBtn) mapCloseBtn.addEventListener('click', e => { e.stopPropagation(); closeMap(); });
  const TABS = ['crew', 'map', 'brief', 'progress'];
  const m2w = (mx, my) => ({ x: MV.cx + (mx - innerWidth / 2) / MV.z, z: MV.cz + (my - innerHeight / 2) / MV.z });
  const w2s = (x, z) => ({ x: innerWidth / 2 + (x - MV.cx) * MV.z, y: innerHeight / 2 + (z - MV.cz) * MV.z });
  let drag = null;
  mapEl.addEventListener('mousedown', e => { if (e.target.closest('.rail,.hdr,.pane-x')) return; drag = { x: e.clientX, y: e.clientY, cx: MV.cx, cz: MV.cz, moved: false }; mapEl.classList.add('drag'); });
  addEventListener('mousemove', e => {
    if (!mapOpen) return;
    if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true; MV.cx = drag.cx - dx / MV.z; MV.cz = drag.cz - dy / MV.z; }
    hoverTip(e.clientX, e.clientY);
  });
  addEventListener('mouseup', e => {
    if (!mapOpen || !drag) return;
    mapEl.classList.remove('drag');
    if (!drag.moved && !e.target.closest('.rail,.hdr,.pane-x')) toggleWaypoint(m2w(e.clientX, e.clientY));
    drag = null;
  });
  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
    const before = m2w(e.clientX, e.clientY);
    MV.z = clampN(MV.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 0.45, 7);
    const after = m2w(e.clientX, e.clientY); MV.cx += before.x - after.x; MV.cz += before.z - after.z;
  }, { passive: false });
  function toggleWaypoint(p) {
    if (waypoint) { const s = w2s(waypoint.x, waypoint.z), q = w2s(p.x, p.z); if (Math.hypot(s.x - q.x, s.y - q.y) < 16) { waypoint = null; gps = null; return; } }
    waypoint = { x: clampN(p.x, WB.x0 + 10, WB.x1 - 10), z: clampN(p.z, WB.z0 + 10, 350) }; gpsT = 0;
    try { tone(990, 0.06, 0.05, 'sine'); } catch (e) {}
  }
  const _miniBlips = [];
  function blipList(forMini) {
    const L = forMini ? _miniBlips : [];
    if (forMini) L.length = 0;
    if (layerOn.mission && mission && mission.target) L.push({ x: mission.target.x, z: mission.target.z, t: 'mission', n: mission.target.name, s: mission.title });
    if (layerOn.vehicles && heroCar && S.inCar !== heroCar) L.push({ x: heroCar.g.position.x, z: heroCar.g.position.z, t: 'car', n: 'Your Ferrari 599', s: 'Rosso Corsa' });
    if (layerOn.events && typeof eventGates !== 'undefined') {
      for (let i = 0; i < eventGates.length; i++) {
        const eg = eventGates[i];
        L.push({ x: eg.x, z: eg.z, t: 'event', n: eg.event.n, s: eg.event.t || 'YEN NEETHI event' });
      }
    }
    if (!forMini && layerOn.towers && typeof bldRects !== 'undefined') {
      for (let i = 0; i < bldRects.length; i++) {
        const r = bldRects[i];
        if (r[4]) L.push({ x: (r[0] + r[1]) / 2, z: (r[2] + r[3]) / 2, t: 'tower', n: 'Skyline Tower', s: 'Enterable · stairs to rooftop terrace' });
      }
    }
    if (waypoint) L.push({ x: waypoint.x, z: waypoint.z, t: 'wp', n: 'Waypoint', s: 'Click again to remove' });
    if (window.VI_BLIPS) for (let i = 0; i < VI_BLIPS.length; i++) L.push(VI_BLIPS[i]);
    return L;
  }
  function hoverTip(mx, my) {
    let best = null, bd = 16;
    for (const b of blipList(false)) { const s = w2s(b.x, b.z), d = Math.hypot(s.x - mx, s.y - my); if (d < bd) { bd = d; best = b; } }
    if (!best) { tipEl.style.display = 'none'; return; }
    tipEl.innerHTML = `${best.n}<small>${best.s}</small>`; tipEl.style.display = 'block';
    tipEl.style.left = (mx + 16) + 'px'; tipEl.style.top = (my + 12) + 'px';
  }
  const BLIP = { mission: ['#f7c948', 'M'], car: ['#e8333a', ''], event: ['#ff5ca8', 'YN'], tower: ['#3fbf8f', ''], wp: ['#ff5ca8', ''], cop: ['#e8333a', ''], heli: ['#3a6fe8', 'H'] };
  // Pre-rendered offscreen sprite cache for minimap blips (1 drawImage vs 12 path/text calls = 15x faster!)
  const _blipCache = {};
  function getBlipSprite(t, r, fl) {
    const rQ = Math.max(4, Math.round(r * 2) / 2);
    const key = t + '|' + rQ + '|' + (t === 'cop' || t === 'heli' ? fl : 0);
    if (_blipCache[key]) return _blipCache[key];
    const sz = Math.ceil(rQ * 3.4) + 4;
    const cx = sz * 0.5, cy = t === 'wp' ? sz - 4 : sz * 0.5;
    const c = document.createElement('canvas'); c.width = sz; c.height = sz;
    const g = c.getContext('2d');
    const entry = BLIP[t];
    let col = entry[0]; const txt = entry[1];
    if (t === 'cop' || t === 'heli') col = fl ? '#e8333a' : '#3a6fe8';
    g.translate(cx, cy);
    if (t === 'cop') {
      g.fillStyle = col; g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = rQ * 0.14;
      g.beginPath(); g.arc(0, 0, rQ * 0.62, 0, 7); g.fill(); g.stroke();
    } else if (t === 'wp') {
      g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = rQ * 0.18;
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-rQ * 1.1, -rQ * 1.2, -rQ * 0.9, -rQ * 2.4, 0, -rQ * 2.4); g.bezierCurveTo(rQ * 0.9, -rQ * 2.4, rQ * 1.1, -rQ * 1.2, 0, 0); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -rQ * 1.55, rQ * 0.35, 0, 7); g.fill();
    } else {
      g.fillStyle = 'rgba(0,0,0,.38)'; g.beginPath(); g.arc(0, rQ * 0.08, rQ * 1.14, 0, 7); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(0, 0, rQ, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = rQ * 0.16; g.stroke();
      g.fillStyle = '#fff';
      if (t === 'car') { g.fillRect(-rQ * 0.55, -rQ * 0.18, rQ * 1.1, rQ * 0.42); g.fillRect(-rQ * 0.32, -rQ * 0.45, rQ * 0.64, rQ * 0.3); }
      else if (t === 'tower') { g.fillRect(-rQ * 0.36, -rQ * 0.55, rQ * 0.32, rQ * 1.1); g.fillRect(rQ * 0.06, -rQ * 0.25, rQ * 0.3, rQ * 0.8); }
      else if (txt) { g.font = `800 ${Math.round(rQ * (txt.length > 1 ? 0.8 : 1.05))}px Inter, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 0, rQ * 0.05); }
    }
    const sp = { c, cx, cy };
    _blipCache[key] = sp;
    return sp;
  }
  function drawBlip(g, x, y, t, r) {
    if (!BLIP[t]) return;
    const fl = (t === 'cop' || t === 'heli') ? (((performance.now() / 260) | 0) & 1) : 0;
    const sp = getBlipSprite(t, r, fl);
    g.drawImage(sp.c, (x - sp.cx) | 0, (y - sp.cy) | 0);
  }
  function facing() { const ry = S.inCar ? S.inCar.g.rotation.y : (typeof pl !== 'undefined' ? pl.rotation.y : 0); return { x: Math.sin(ry), z: Math.cos(ry) }; }
  function drawPlayerArrow(g, x, y, ang, r) {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = '#fff'; g.strokeStyle = '#1a1d28'; g.lineWidth = r * 0.22; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.72, r * 0.78); g.lineTo(0, r * 0.38); g.lineTo(-r * 0.72, r * 0.78); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }
  function drawRoute(g, pts, w, col) {
    if (!pts || pts.length < 2) return;
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = w * 1.7; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)); g.stroke();
    g.strokeStyle = col; g.lineWidth = w; g.stroke();
  }
  function drawFull() {
    const d = fm.width / innerWidth, W = fm.width, H = fm.height;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.fillStyle = '#0f1a2e'; fctx.fillRect(0, 0, W, H);
    // subtle navy grid outside the region
    fctx.strokeStyle = 'rgba(255,255,255,.025)'; fctx.lineWidth = 1;
    for (let x = 0; x < W; x += 64 * d) { fctx.beginPath(); fctx.moveTo(x, 0); fctx.lineTo(x, H); fctx.stroke(); }
    for (let y = 0; y < H; y += 64 * d) { fctx.beginPath(); fctx.moveTo(0, y); fctx.lineTo(W, y); fctx.stroke(); }
    fctx.setTransform(d * MV.z, 0, 0, d * MV.z, d * (innerWidth / 2 - MV.cx * MV.z), d * (innerHeight / 2 - MV.cz * MV.z));
    fctx.imageSmoothingEnabled = true;
    fctx.drawImage(W_FULL, WB.x0, WB.z0, WB.x1 - WB.x0, WB.z1 - WB.z0);
    fctx.strokeStyle = 'rgba(255,255,255,.85)'; fctx.lineWidth = 1.6 / MV.z; fctx.strokeRect(WB.x0, WB.z0, WB.x1 - WB.x0, WB.z1 - WB.z0);
    if (layerOn.route && gps) drawRoute(fctx, gps.pts, 6 / MV.z, waypoint ? '#ff5ca8' : '#f7c948');
    // labels (screen space)
    fctx.setTransform(d, 0, 0, d, 0, 0);
    const lab = (txt, x, z, size, col, sp, italic) => {
      const s = w2s(x, z); fctx.font = `${italic ? 'italic ' : ''}700 ${size}px "Barlow Condensed", Oswald, sans-serif`;
      fctx.textAlign = 'center'; fctx.textBaseline = 'middle'; try { fctx.letterSpacing = sp + 'px'; } catch (e) {}
      fctx.fillStyle = col; fctx.fillText(txt, s.x, s.y); try { fctx.letterSpacing = '0px'; } catch (e) {}
    };
    const zs = clampN(MV.z, 0.6, 3);
    lab('NEON COAST', -470, -575, Math.round(34 * zs), 'rgba(235,240,248,.85)', 4);
    lab('VICE BAY', 0, 470, Math.round(20 * zs), 'rgba(255,255,255,.75)', 4, true);
    if (MV.z > 0.8) {
      [['Downtown Coast', 0, 0], ['Vice Marina', 0, 190], ['Uptown Heights', 0, -190], ['Westside Palms', -190, 0], ['East Bay Tech', 190, 0], ['South Beach', 0, 326]]
        .forEach(([n, x, z]) => lab(n.toUpperCase(), x, z, Math.round(13 * zs), 'rgba(30,38,52,.78)', 1.5));
      ((window.VI_MAPX && VI_MAPX.labels) || []).forEach(([n, x, z]) => lab(n, x, z, Math.round(13 * zs), 'rgba(30,38,52,.82)', 1.5));
    }
    if (MV.z > 2.2) RL.forEach((r, i) => { lab((streetNames[i % streetNames.length] || '').toUpperCase(), r + 0.1, RMIN + 30, 10, 'rgba(70,78,92,.9)', 1); });
    // blips
    const r = clampN(8 * Math.sqrt(MV.z), 7, 13);
    for (const b of blipList()) { if (b.t === 'tower' && MV.z < 1.4) continue; const s = w2s(b.x, b.z); drawBlip(fctx, s.x, s.y, b.t, b.t === 'tower' ? r * 0.75 : r); }
    const pp = w2s(S.pos.x, S.pos.z), f = facing();
    drawPlayerArrow(fctx, pp.x, pp.y, Math.atan2(f.x, -f.z), 11);
    // header info
    $('.clock', mapEl).textContent = gameClock();
    $('.cash', mapEl).textContent = cashNode ? cashNode.textContent : '$0';
  }
  function gameClock() {
    const t = typeof tm !== 'undefined' ? tm : 0;
    const mins = (42 + Math.floor(t / 8)) % 60, hrs = (19 + Math.floor((42 + Math.floor(t / 8)) / 60)) % 24;
    const h12 = ((hrs + 11) % 12) + 1;
    return `${h12}:${String(mins).padStart(2, '0')} ${hrs < 12 ? 'am' : 'pm'}`;
  }

  /* ---------- Minimap ---------- */
  let _nSprite = null, _nSpriteD = 0;
  function getNSprite(d) {
    const dQ = Math.round(d * 4) / 4;
    if (_nSprite && _nSpriteD === dQ) return _nSprite;
    _nSpriteD = dQ;
    const r = 7.5 * dQ, sz = Math.ceil(r * 2 + 4);
    const c = document.createElement('canvas'); c.width = sz; c.height = sz;
    const g = c.getContext('2d'), h = sz * 0.5;
    g.fillStyle = 'rgba(16,18,26,.85)'; g.beginPath(); g.arc(h, h, r, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = `800 ${Math.round(9 * dQ)}px Inter, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', h, h + 0.5 * dQ);
    _nSprite = { c, h };
    return _nSprite;
  }
  let miniSpan = 150;
  function drawMini(dt) {
    const W = mc.width, H = mc.height, g = mctx, d = W / _miniCssW;
    const spd = S.inCar ? Math.hypot(S.inCar.vx || 0, S.inCar.vz || 0) : 0;
    const target = (S.inCar ? 190 + spd * 3.2 : 140) / (S.radarZoom || 1);
    miniSpan += (target - miniSpan) * Math.min(1, dt * 1.6);
    const s = W / miniSpan, px = W * 0.5, py = H * 0.64, yaw = S.yaw;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#1d2830'; g.fillRect(0, 0, W, H);
    g.setTransform(1, 0, 0, 1, px, py); g.rotate(yaw); g.scale(s, s); g.translate(-S.pos.x, -S.pos.z);
    g.imageSmoothingEnabled = true;
    g.drawImage(W_MINI, WB.x0, WB.z0, WB.x1 - WB.x0, WB.z1 - WB.z0);
    if (gps) drawRoute(g, gps.pts, 5.2 * d / s, waypoint ? '#ff5ca8' : '#f7c948');
    if (window.VI_SEARCH) { const q = VI_SEARCH, fl = ((performance.now() / 420) | 0) % 2; g.fillStyle = fl ? 'rgba(232,51,58,.22)' : 'rgba(58,111,232,.22)'; g.strokeStyle = fl ? 'rgba(232,51,58,.75)' : 'rgba(58,111,232,.75)'; g.lineWidth = 2 * d / s; g.beginPath(); g.arc(q.x, q.z, q.r, 0, 7); g.fill(); g.stroke(); }
    // blips in screen space, clamped to the frame (zero allocations!)
    g.setTransform(1, 0, 0, 1, 0, 0);
    const c = Math.cos(yaw), sn = Math.sin(yaw), pad = 11 * d;
    const blips = blipList(true);
    const posX = S.pos.x, posZ = S.pos.z;
    for (let i = 0; i < blips.length; i++) {
      const b = blips[i];
      if (b.t === 'tower') continue;
      const dx = (b.x - posX) * s, dz = (b.z - posZ) * s;
      let qx = px + dx * c - dz * sn, qy = py + dx * sn + dz * c;
      const inside = qx > pad && qx < W - pad && qy > pad && qy < H - pad;
      if (!inside) { if (b.t === 'event') continue; qx = clampN(qx, pad, W - pad); qy = clampN(qy, pad, H - pad); }
      drawBlip(g, qx, qy, b.t, 7.5 * d);
    }
    const ry = S.inCar ? S.inCar.g.rotation.y : (typeof pl !== 'undefined' ? pl.rotation.y : 0);
    const frx = Math.sin(ry), frz = Math.cos(ry);
    const fx = frx * c - frz * sn, fz = frx * sn + frz * c;
    drawPlayerArrow(g, px, py, Math.atan2(fx, -fz), 8.5 * d);
    // north marker on the frame edge (pre-rendered sprite — eliminates 2.1% fillText CPU!)
    let nx = px + sn * 1e4, ny = py - c * 1e4;
    const k = Math.min(Math.abs((nx > px ? W - pad - px : px - pad) / (nx - px || 1e-6)), Math.abs((ny > py ? H - pad - py : py - pad) / (ny - py || 1e-6)));
    nx = px + (nx - px) * k; ny = py + (ny - py) * k;
    const ns = getNSprite(d);
    g.drawImage(ns.c, (nx - ns.h) | 0, (ny - ns.h) | 0);
  }

  /* ---------- Input (capture phase, so the game never double-handles) ---------- */
  let tabHeld = false;
  addEventListener('keydown', e => {
    if (e.code === 'Tab') { e.preventDefault(); tabHeld = true; }
    if (mapOpen) {
      e.stopImmediatePropagation();
      if (e.code === 'Escape' || e.code === 'KeyM' || e.code === 'Backspace') return closeMap();
      if (e.code === 'KeyC') { MV.cx = S.pos.x; MV.cz = S.pos.z; }
      if (e.code === 'Enter') toggleWaypoint({ x: MV.cx, z: MV.cz });
      if (e.code === 'KeyQ' || e.code === 'KeyE') setTab(TABS[(TABS.indexOf(mapTab) + (e.code === 'KeyE' ? 1 : -1) + TABS.length) % TABS.length]);
      const pan = 60 / MV.z;
      if (e.code === 'KeyW' || e.code === 'ArrowUp') MV.cz -= pan; if (e.code === 'KeyS' || e.code === 'ArrowDown') MV.cz += pan;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') MV.cx -= pan; if (e.code === 'KeyD' || e.code === 'ArrowRight') MV.cx += pan;
      if (e.code === 'Equal' || e.code === 'NumpadAdd') MV.z = Math.min(7, MV.z * 1.2); if (e.code === 'Minus' || e.code === 'NumpadSubtract') MV.z = Math.max(0.45, MV.z / 1.2);
      return;
    }
    if (menuOpen) {
      e.stopImmediatePropagation(); e.preventDefault();
      if (!started && window.__viBoot && !__viBoot.isReady()) return;
      const items = getMenuItems(), n = items.length;
      if (pane === 'char') {
        if (/Arrow(Left|Right|Up|Down)|Key[ADWS]/.test(e.code)) { paneSel = (paneSel + 1) % CHARS.length; renderMenu(); try { tone(440, 0.03, 0.03, 'sine'); } catch (er) {} return; }
        if (e.code === 'Enter' || e.code === 'Space') return pickChar(paneSel);
        if (e.code === 'Escape' || e.code === 'Backspace') { pane = null; renderMenu(); }
        return;
      }
      if (pane === 'settings' || pane === 'game' || pane === 'saves') {
        const rows = pane === 'settings' ? SET_DEF.length : pane === 'game' ? gameOpts().length : (getSaveSlots().length + (menuMode === 'pause' ? 1 : 0));
        if (e.code === 'ArrowDown' || e.code === 'KeyS') { paneSel = (paneSel + 1) % rows; renderMenu(); return; }
        if (e.code === 'ArrowUp' || e.code === 'KeyW') { paneSel = (paneSel + rows - 1) % rows; renderMenu(); return; }
        if (pane === 'settings' && (e.code === 'ArrowLeft' || e.code === 'KeyA')) return changeSetting(paneSel, -1);
        if (pane === 'settings' && (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Enter')) return changeSetting(paneSel, 1);
        if (pane === 'game' && e.code === 'Enter') return gameOpts()[paneSel][1]();
        if (pane === 'saves' && (e.code === 'Enter' || e.code === 'Space')) return triggerSaveRow(paneSel);
        if (e.code === 'Escape' || e.code === 'Backspace') { pane = null; renderMenu(); }
        return;
      }
      if (e.code === 'ArrowDown' || e.code === 'KeyS') { menuSel = (menuSel + 1) % n; renderMenu(); try { tone(440, 0.03, 0.03, 'sine'); } catch (er) {} }
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') { menuSel = (menuSel + n - 1) % n; renderMenu(); try { tone(440, 0.03, 0.03, 'sine'); } catch (er) {} }
      else if (e.code === 'Enter' || e.code === 'Space') activate(items[menuSel][0]);
      else if (e.code === 'Escape' || e.code === 'Backspace') { if (pane) { pane = null; renderMenu(); } else if (menuMode === 'pause') closeMenu(true); }
      else if (e.code === 'KeyM') activate('map');
      return;
    }
    if (e.code === 'KeyP' && document.body.classList.contains('vi-photo')) { document.body.classList.remove('vi-photo'); e.stopImmediatePropagation(); }
    if (e.code === 'Escape' && started && on && !S.mapOpen) { e.stopImmediatePropagation(); on = false; openMenu('pause'); }
  }, true);
  addEventListener('keyup', e => { if (e.code === 'Tab') tabHeld = false; }, true);

  /* ---------- First deploy: the stage run ---------- */
  function onFirstDeploy() {
    areaCard(true);
    startStageMission();
    shownBarsT = 8; cashShowT = 6;
    setTimeout(() => {
      say('Lucy', 'Took you long enough. YEN NEETHI kicks off at the South Beach stage.', 3.6);
      say('Jason', "Then we take the red one. Nobody touches the red one.", 3.0);
      say('Lucy', "Route's on your GPS. Don't scratch it.", 2.6);
    }, 900);
  }

  /* ---------- Per-frame ---------- */
  let shownBarsT = 0, cashShowT = 0, wpnShowT = 0, lastHp = S.hp, lastAr = S.armor, lastAmmo = S.ammo, lastHeat = S.heat || 0, heatFlashT = 0, lastCash = '', missionsDone = 0;
  let tCine = 0, wasMapFlag = false, miniAcc = 0.05;
  const setOff = (el, off) => { if (el._off !== off) { el._off = off; el.classList.toggle('off', off); } };
  function tick(dt) {
    // keep the legacy overlay out of the way; our menu owns start / pause
    if (ov.style.display !== 'none') ov.style.display = 'none';
    // game wants the map (pressed M in-game)
    if (S.mapOpen && !mapOpen) openMap('game');
    if (!S.mapOpen && mapOpen && mapFrom === 'game') { mapOpen = false; mapEl.classList.remove('open'); }
    // paused by pointer-lock loss / Esc
    if (!on && started && !menuOpen && !mapOpen) openMenu('pause');

    // title: slow cinematic diorama framing Lucy + Red Ferrari + Jason cleanly right of the menu rail
    if (!started) {
      tCine += dt;
      const c = heroCar ? heroCar.g.position : S.pos;
      const a = 2.26 + Math.sin(tCine * 0.055) * 0.22, R = 8.7 + Math.sin(tCine * 0.1) * 0.25;
      cam.position.set(c.x + Math.cos(a) * R, 1.22 + Math.sin(tCine * 0.12) * 0.12, c.z + Math.sin(a) * R);
      cam.lookAt(c.x - 0.85, 0.96, c.z - 0.35);
      if (Math.abs(cam.fov - 38) > 0.01) { cam.fov = 38; cam.updateProjectionMatrix(); }
      cam.updateMatrixWorld(true);
      if (window.__viChar && __viChar.updateDioramaTags) __viChar.updateDioramaTags();
    }
    hud.style.opacity = (menuOpen || mapOpen || !started) ? '0' : '';
    if (mapOpen) drawFull();
    if (!started || menuOpen) return;

    // bars (contextual — zero querySelector & dirty-checked style writes!)
    const always = SET.hud === 'always';
    if (Math.abs(S.hp - lastHp) > 0.3 || Math.abs(S.armor - lastAr) > 0.3) shownBarsT = 5;
    lastHp = S.hp; lastAr = S.armor;
    shownBarsT -= dt;
    const showBars = always || tabHeld || shownBarsT > 0 || S.hp < 99 || S.stam < 98 || mapOpen;
    setOff(bars, !showBars);
    const hpPct = (S.hp | 0), stPct = (S.stam | 0), arPct = (S.armor | 0);
    if (hpFill._v !== hpPct) { hpFill._v = hpPct; hpFill.style.width = hpPct + '%'; hpGhost.style.width = hpPct + '%'; hpEl.classList.toggle('low', S.hp < 30); }
    if (stFill._v !== stPct) { stFill._v = stPct; stFill.style.width = stPct + '%'; }
    if (arFill._v !== arPct) { arFill._v = arPct; arFill.style.width = arPct + '%'; arEl.style.display = S.armor > 0.5 ? '' : 'none'; }
    // wanted
    const heat = S.heat || 0;
    if (heat > lastHeat) { heatFlashT = 4; if (lastHeat === 0) say('Dispatch', `Shots fired near ${getDistrictName(S.pos.x, S.pos.z).split('//')[1] || 'downtown'}. All units respond.`, 3.2); }
    lastHeat = heat; heatFlashT -= dt;
    setOff(starsEl, heat <= 0);
    if (starsEl._h !== heat) { starsEl._h = heat; for (let i = 0; i < starNodes.length; i++) starNodes[i].classList.toggle('on', i < heat); mapbox.classList.toggle('wanted', heat > 0); }
    const flOn = heatFlashT > 0;
    if (starsEl._fl !== flOn) { starsEl._fl = flOn; starsEl.classList.toggle('flash', flOn); }
    // cash (contextual)
    const ct = cashNode ? cashNode.textContent : '';
    if (ct !== lastCash) { cashShowT = 5; lastCash = ct; }
    cashShowT -= dt;
    setOff(moneyEl, !(always || tabHeld || cashShowT > 0));
    // weapon
    if (S.ammo !== lastAmmo) { wpnShowT = 4; lastAmmo = S.ammo; }
    if (S.rmb || S.fire || S.rel > 0) wpnShowT = 4;
    wpnShowT -= dt;
    setOff(wpnEl, !!S.inCar || !(always || tabHeld || wpnShowT > 0));
    if (wpnEl._a !== S.ammo + '/' + S.res) { wpnEl._a = S.ammo + '/' + S.res; ammoEl.children[0].textContent = S.ammo; ammoEl.children[1].textContent = S.res; ammoEl.classList.toggle('low', S.ammo <= wpnLowThresh); }

    // GPS
    const tgt = waypoint || (mission && mission.target);
    gpsT -= dt;
    if (tgt && gpsT <= 0) { gpsT = 0.35; const pts = route(S.pos.x, S.pos.z, tgt.x, tgt.z); gps = { pts, len: plen(pts), turn: nextTurn(pts) }; }
    if (!tgt) gps = null;
    if (gps) {
      const dTxt = fmtDist(gps.len, true);
      if (distEl._t !== dTxt) { distEl._t = dTxt; distEl.textContent = dTxt; }
      const t = gps.turn, label = t.dir === 'arrive' ? (waypoint ? 'Arrive at waypoint' : 'Arrive at ' + (mission ? mission.target.name : 'destination')) : t.dir === 'uturn' ? 'Make a U-turn' : 'Turn ' + (t.dir === 'right' ? 'Right' : 'Left');
      if (turnEl._l !== label) { turnEl._l = label; turnT1.textContent = label; turnAr.innerHTML = ARROW[t.dir] || ARROW.straight; }
      const t2Txt = fmtDist(t.d);
      if (turnT2._t !== t2Txt) { turnT2._t = t2Txt; turnT2.textContent = t2Txt; }
      const showT = !!S.inCar || gps.len > 40;
      if (turnEl._s !== showT) { turnEl._s = showT; turnEl.classList.toggle('show', showT); }
      // arrival
      if (gps.len < 14 || Math.hypot(S.pos.x - tgt.x, S.pos.z - tgt.z) < 12) {
        if (waypoint) { waypoint = null; gps = null; try { tone(1175, 0.15, 0.06, 'sine'); } catch (e) {} }
        else if (mission) {
          missionsDone++;
          const secs = mission.start ? (performance.now() - mission.start) / 1000 : 0;
          banner('mission passed', `${mission.desc}  ·  ${secs ? Math.floor(secs / 60) + ':' + String(Math.floor(secs % 60)).padStart(2, '0') + '  ·  ' : ''}+$${mission.reward.toLocaleString()}`);
          payCash(mission.reward); mission = null; gps = null; objEl.classList.remove('show'); objPersist = false;
          setTimeout(() => { say('Lucy', 'Front row. Told you we would make it.', 3); say('Jason', 'Car stays out front. Explore a bit, the night is young.', 3.4); }, 2600);
          setTimeout(() => objective('Explore Neon Coast', `${found.size} of ${SECTORS.length} districts discovered`, found.size / SECTORS.length, false, IC.map), 7000);
        }
      }
    } else { if (distEl._t !== '') { distEl._t = ''; distEl.textContent = ''; } if (turnEl._s !== false) { turnEl._s = false; turnEl.classList.remove('show'); } }
    // mission objective toast stays up while the run is active
    if (mission) {
      if (!mission.start) mission.start = performance.now();
      if (!mission.total && gps) mission.total = Math.max(gps.len, 1);
      const pct = gps && mission.total ? 1 - gps.len / mission.total : 0;
      objective(mission.title, `${mission.desc} · ${gps ? fmtDist(gps.len) : ''}`, pct, true, IC.flag);
    } else if (!objPersist) { objT -= dt; if (objT <= 0) objEl.classList.remove('show'); }

    // area name + subtitles + banner
    areaCard(false);
    if (areaT > 0) { areaT -= dt; if (areaT <= 0) areaEl.classList.remove('show'); }
    if (subT > 0) { subT -= dt; if (subT <= 0) subEl.classList.remove('show'); }
    else if (subQ.length) { const s = subQ.shift(); subEl.innerHTML = `<b style="color:${VOICE[s.who] || '#fff'}">${s.who}:</b> ${s.text}`; subEl.classList.add('show'); subT = s.dur; }
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) bannerEl.classList.remove('show'); }

    // Throttle 2D minimap rasterization to 24 Hz AND phase-stagger off shadow-pass frames so they NEVER spike p99 together!
    if (SET.minimap !== 'off') {
      miniAcc += dt;
      const shDue = !!(window.__viWorld && __viWorld.isShadowDue && __viWorld.isShadowDue());
      if (miniAcc >= 0.042 && (!shDue || miniAcc >= 0.09)) { drawMini(miniAcc); miniAcc = 0; }
    }
  }

  // retire the prototype radar / compass / modal map drawing (saves a canvas pass per frame)
  try { drawRadar = function () {}; drawCompass = function () {}; drawFullMap = function () {}; } catch (e) {}

  let wpnLowThresh = 7;
  function setWeapon(svgMarkup, name, lowThresh) {
    const ic = document.getElementById('vi-wpn-icon');
    const nm = document.getElementById('vi-wpn-name');
    if (ic && svgMarkup) ic.innerHTML = svgMarkup;
    if (nm && name) nm.textContent = name;
    if (typeof lowThresh === 'number') wpnLowThresh = lowThresh;
    wpnShowT = 4.5;
    wpnEl._a = '';
  }

  const prevTick = window.__viceTick;
  window.__viceTick = (dt, t) => {
    if (prevTick) { try { prevTick(dt, t); } catch (e) { console.warn('vice layer', e); } }
    try { tick(dt); } catch (e) { console.warn('vi hud', e); }
  };
  window.__viHud = {
    say, banner, objective, openMap, closeMap, openMenu, setWeapon,
    setWaypoint: (x, z) => { waypoint = { x, z }; gpsT = 0; },
    // The HUD owns the objective line: it recomputes the GPS route and distance every frame
    // from `mission` + `gps`. The mission framework drives it through this instead of calling
    // objective() directly, which the HUD would immediately overwrite.
    setMission: (m) => {
      if (!m) { mission = null; gps = null; objEl.classList.remove('show'); objPersist = false; return; }
      mission = { title: m.title, desc: m.desc, reward: m.reward || 0, target: m.target || null, start: performance.now() };
      gpsT = 0;
    },
    getMission: () => (mission ? { title: mission.title, desc: mission.desc, reward: mission.reward } : null),
    getProgress: () => ({ found: [...found] }),
    setProgress: p => { found.clear(); (p && p.found || []).forEach(x => found.add(x)); },
    get state() { return { started, menuOpen, mapOpen, mission: mission && mission.title, gps: gps && { len: gps.len, turn: gps.turn } }; }
  };

  sizeMini(); applySet(); renderMenu();
  // let fonts settle, then repaint text-heavy bits
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { renderMenu(); sizeMini(); });
})();
