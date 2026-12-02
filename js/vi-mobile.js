/* ============================================================================
   VI MOBILE · GTA VI Pink Portrait-to-Landscape Rotation Gate + AAA Contextual
               Touch Controls (On-Foot Analog + Drag-Fire + Weapon Wheel +
               Ergonomic Driving Pedals + Landscape Responsive HUD).
   Exposes window.__viMobile.
   ============================================================================ */
(() => {
  'use strict';
  if (typeof S === 'undefined') return;

  const isTouchDevice = () =>
    ('ontouchstart' in window) ||
    (navigator.maxTouchPoints > 0) ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    /[?&]touch=1/.test(location.search) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  const isPortraitNow = () => window.innerHeight > window.innerWidth;
  const shouldGatePortrait = () => isPortraitNow() && (isTouchDevice() || window.innerWidth <= 700);

  /* ---------- 1. Styles (GTA VI Pink Gate + Translucent Contextual Touch HUD + Mobile Landscape Polish) ---------- */
  const css = document.createElement('style');
  css.textContent = `
  /* Hide ALL legacy cramped touch HUD elements whenever vi-mobile is active */
  #touch-ui, #touch-hud, #touch-joy, #joy-zone, #joy-knob, #touch-btns, #look-zone, .tbtn, #vi-pausebtn { display: none !important; }
  html, body { width: 100%; height: 100%; height: 100dvh; overflow: hidden; overscroll-behavior: none; }
  canvas#gl { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; height: 100dvh !important; z-index: 0 !important; }

  /* ===== iOS SAFARI FULLSCREEN GUIDE MODAL (when WebKit blocks requestFullscreen on iPhone) ===== */
  #vi-ios-fs {
    position: fixed; inset: 0; z-index: 10080; display: none; align-items: center; justify-content: center;
    padding: 16px; background: rgba(10,8,20,.78); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    font-family: Inter,system-ui,sans-serif; color: #fff;
  }
  #vi-ios-fs.show { display: flex; }
  #vi-ios-fs .ios-card {
    position: relative; width: min(460px, 92vw); max-height: 88dvh; overflow-y: auto;
    background: linear-gradient(155deg, rgba(32,18,46,.97), rgba(18,16,32,.98));
    border: 1.5px solid rgba(255,92,168,.55); border-radius: 16px; padding: 16px 18px 14px;
    box-shadow: 0 18px 50px rgba(0,0,0,.65), 0 0 30px rgba(255,60,140,.22);
  }
  #vi-ios-fs .ios-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  #vi-ios-fs h3 { margin: 0; font: 800 18px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.6px; text-transform: uppercase; color: #ff7eb6; }
  #vi-ios-fs .ios-x {
    padding: 5px 11px; border-radius: 999px; border: 1px solid rgba(255,255,255,.28);
    background: rgba(255,255,255,.12); color: #fff; font: 700 11px/1 "Barlow Condensed",Oswald,sans-serif;
    letter-spacing: 1.2px; text-transform: uppercase; cursor: pointer;
  }
  #vi-ios-fs .ios-note { margin: 0 0 10px; font-size: 12px; line-height: 1.4; color: rgba(240,242,250,.82); }
  #vi-ios-fs .ios-steps { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  @media (max-width: 520px) { #vi-ios-fs .ios-steps { grid-template-columns: 1fr; } }
  #vi-ios-fs .ios-box {
    background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12);
    border-radius: 10px; padding: 10px 12px;
  }
  #vi-ios-fs .ios-badge {
    display: inline-block; margin-bottom: 5px; padding: 2px 7px; border-radius: 999px;
    background: linear-gradient(90deg, #ff3a88, #ff8a4c); color: #12081c;
    font: 800 9.5px/1.2 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.2px; text-transform: uppercase;
  }
  #vi-ios-fs .ios-box > b { display: block; font-size: 12.5px; margin-bottom: 4px; color: #fff; }
  #vi-ios-fs .ios-box p { margin: 0; font-size: 11.5px; line-height: 1.42; color: rgba(236,240,250,.8); }
  #vi-ios-fs .ios-box p b { color: #fff; font-weight: 700; }

  /* ===== GTA VI PINK PORTRAIT-TO-LANDSCAPE ROTATION GATE ===== */
  #vi-orient-gate {
    position: fixed; inset: 0; z-index: 10060;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 28px 24px; text-align: center;
    background:
      radial-gradient(ellipse at 50% 18%, rgba(255,255,255,.22) 0%, transparent 55%),
      radial-gradient(ellipse at 50% 92%, rgba(92,8,64,.55) 0%, transparent 62%),
      linear-gradient(155deg, #ff1f7a 0%, #ff4e9b 44%, #ff7c6e 80%, #ffae66 100%);
    color: #fff; opacity: 0; pointer-events: none; visibility: hidden;
    transition: opacity .42s cubic-bezier(.22,1,.36,1), visibility .42s;
    user-select: none; -webkit-user-select: none; overflow: hidden;
  }
  #vi-orient-gate::before {
    content: ""; position: absolute; inset: 0; pointer-events: none; opacity: .14;
    background-image:
      linear-gradient(rgba(255,255,255,.25) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,.25) 1px, transparent 1px);
    background-size: 38px 38px;
    mask-image: linear-gradient(180deg, transparent 25%, #000 100%);
    -webkit-mask-image: linear-gradient(180deg, transparent 25%, #000 100%);
  }
  #vi-orient-gate.show { opacity: 1; pointer-events: auto; visibility: visible; }
  #vi-orient-gate .og-brand {
    position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; gap: 6px;
    margin-bottom: 24px;
  }
  #vi-orient-gate .og-brand img {
    width: min(210px, 58vw); height: auto;
    filter: drop-shadow(0 10px 28px rgba(70,0,42,.45));
  }
  #vi-orient-gate .og-pill {
    display: inline-block; padding: 5px 14px; border-radius: 999px;
    background: rgba(24,8,30,.34); border: 1px solid rgba(255,255,255,.35);
    font: 800 11px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 3px; text-transform: uppercase;
    backdrop-filter: blur(8px);
  }
  #vi-orient-gate .og-stage {
    position: relative; z-index: 2; width: 146px; height: 146px; margin: 4px 0 22px;
    display: flex; align-items: center; justify-content: center;
  }
  #vi-orient-gate .og-ring {
    position: absolute; inset: 6px; border-radius: 50%;
    border: 2px dashed rgba(255,255,255,.45);
    animation: viOgSpin 12s linear infinite;
  }
  #vi-orient-gate .og-glow {
    position: absolute; inset: 18px; border-radius: 50%;
    background: radial-gradient(circle, rgba(255,255,255,.36), transparent 70%);
    animation: viOgPulse 2.2s ease-in-out infinite;
  }
  #vi-orient-gate .og-phone {
    position: relative; z-index: 2; width: 78px; height: 78px;
    animation: viOgRotate 2.4s cubic-bezier(.65,0,.35,1) infinite;
    filter: drop-shadow(0 8px 22px rgba(70,0,42,.38));
  }
  #vi-orient-gate h2 {
    position: relative; z-index: 2; margin: 0 0 8px;
    font: 900 clamp(28px, 8vw, 40px)/1 "Barlow Condensed",Oswald,sans-serif;
    letter-spacing: 2px; text-transform: uppercase;
    text-shadow: 0 4px 20px rgba(76,0,46,.42);
  }
  #vi-orient-gate p {
    position: relative; z-index: 2; margin: 0; max-width: 320px;
    font: 600 14px/1.45 Inter,system-ui,sans-serif; color: rgba(255,255,255,.94);
    text-shadow: 0 2px 10px rgba(76,0,46,.3);
  }
  #vi-orient-gate .og-foot {
    position: absolute; bottom: max(22px, env(safe-area-inset-bottom)); left: 0; right: 0;
    font: 700 11px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 2.6px;
    text-transform: uppercase; opacity: .78;
  }
  @keyframes viOgRotate {
    0%, 18% { transform: rotate(0deg); }
    46%, 72% { transform: rotate(-90deg); }
    92%, 100% { transform: rotate(0deg); }
  }
  @keyframes viOgSpin { to { transform: rotate(360deg); } }
  @keyframes viOgPulse { 0%,100% { transform: scale(.92); opacity: .65; } 50% { transform: scale(1.12); opacity: 1; } }

  /* ===== FULLSCREEN BUTTONS (Title / Menu / Portrait Gate) & PANE CLOSE BUTTONS ===== */
  .vi-pane-x, .vi-map-x {
    position: absolute; top: 10px; right: 12px; z-index: 8;
    padding: 5px 11px; border-radius: 999px; cursor: pointer;
    background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.28);
    color: #fff; font: 700 11px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.4px; text-transform: uppercase;
  }
  .vi-pane-x:active, .vi-map-x:active { background: #ff4fa3; color: #12081c; border-color: #fff; }
  .vi-map-x { top: 8px; right: 10px; }

  #vi-fs-float {
    position: fixed; top: max(12px, env(safe-area-inset-top)); right: max(14px, env(safe-area-inset-right));
    z-index: 48; display: none; align-items: center; gap: 6px;
    padding: 7px 14px; border-radius: 999px; cursor: pointer;
    background: linear-gradient(90deg, rgba(255,58,136,.9), rgba(255,138,76,.9));
    border: 1.5px solid rgba(255,255,255,.72); color: #12081c;
    font: 800 12px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.6px; text-transform: uppercase;
    box-shadow: 0 8px 24px rgba(255,68,140,.45); backdrop-filter: blur(8px);
    -webkit-tap-highlight-color: transparent; transition: transform .12s, opacity .2s;
  }
  #vi-fs-float.show { display: inline-flex; }
  #vi-fs-float:active { transform: scale(.94); }
  #vi-fs-float svg { width: 15px; height: 15px; }

  #vi-orient-gate .og-fs-btn {
    position: relative; z-index: 2; margin-top: 20px; padding: 11px 22px; border-radius: 999px;
    background: rgba(16,8,26,.55); border: 1.5px solid rgba(255,255,255,.78); color: #fff;
    font: 800 13px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 2px; text-transform: uppercase;
    display: inline-flex; align-items: center; gap: 8px; cursor: pointer; backdrop-filter: blur(8px);
    box-shadow: 0 8px 26px rgba(60,0,40,.4);
  }
  #vi-orient-gate .og-fs-btn:active { background: #fff; color: #14081c; }

  /* ===== AAA CONTEXTUAL MOBILE TOUCH HUD (STRICT ZERO-OVERLAP GEOMETRY) ===== */
  #vi-touch {
    position: fixed; inset: 0; z-index: 42; pointer-events: none;
    display: none; user-select: none; -webkit-user-select: none; touch-action: none;
  }
  #vi-touch.active { display: block; }
  #vi-touch.hidden-ui { opacity: 0; pointer-events: none; visibility: hidden; }

  /* Open camera look surface on center-right open canvas */
  #vt-look {
    position: absolute; top: 0; right: 0; bottom: 0; left: 32%;
    pointer-events: auto; touch-action: none;
  }

  /* Compact top-center micro utility strip (FULL, CAM, CHAR, MAP, PAUSE) */
  #vt-top {
    position: absolute; top: max(6px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
    display: flex; align-items: center; gap: 5px; pointer-events: auto; z-index: 5;
  }
  .vt-pill {
    height: 27px; padding: 0 9px; border-radius: 999px;
    background: rgba(14,16,28,.68); border: 1px solid rgba(255,255,255,.24);
    color: rgba(255,255,255,.94); font: 800 10px/1 "Barlow Condensed",Oswald,sans-serif;
    letter-spacing: 1.2px; text-transform: uppercase; backdrop-filter: blur(8px);
    display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    touch-action: none; -webkit-tap-highlight-color: transparent;
    transition: transform .1s, background .12s, border-color .12s;
  }
  .vt-pill:active, .vt-pill.on { background: rgba(255,79,163,.9); border-color: #fff; color: #12081c; transform: scale(.94); }
  #vt-full { border-color: rgba(255,126,178,.7); color: #ffd4e8; }
  #vt-full.fs-on { background: rgba(74,222,128,.24); border-color: #4ade80; color: #bbf7d0; }

  /* Left Control Zone: compact bottom-left joystick (104px) OR driving steering pads */
  #vt-left {
    position: absolute; left: max(12px, env(safe-area-inset-left)); bottom: max(14px, env(safe-area-inset-bottom));
    z-index: 4; pointer-events: none;
  }
  #vt-joy {
    width: 104px; height: 104px; border-radius: 50%; position: relative;
    background: radial-gradient(circle, rgba(255,255,255,.06) 0%, rgba(12,14,26,.48) 100%);
    border: 2px solid rgba(255,255,255,.26); backdrop-filter: blur(6px);
    pointer-events: auto; touch-action: none; transition: border-color .15s, box-shadow .15s;
  }
  #vt-joy.sprint { border-color: #ff62a5; box-shadow: 0 0 20px rgba(255,79,163,.55); }
  #vt-joy-knob {
    position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px;
    border-radius: 50%; background: radial-gradient(circle at 35% 30%, rgba(255,255,255,.92), rgba(210,220,245,.55));
    border: 2px solid rgba(255,255,255,.85); box-shadow: 0 5px 14px rgba(0,0,0,.45);
    pointer-events: none; will-change: transform;
  }
  #vt-joy-lbl {
    position: absolute; bottom: -13px; left: 0; right: 0; text-align: center;
    font: 800 8.5px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.5px; color: rgba(255,255,255,.62);
    text-transform: uppercase; pointer-events: none;
  }

  #vt-steer { display: none; gap: 10px; pointer-events: auto; }
  #vi-touch.mode-car #vt-joy { display: none; }
  #vi-touch.mode-car #vt-steer { display: flex; }

  .vt-pad {
    width: 62px; height: 52px; border-radius: 14px;
    background: rgba(14,16,28,.64); border: 1.5px solid rgba(255,255,255,.28);
    color: #fff; font: 800 18px/1 Inter,sans-serif; backdrop-filter: blur(8px);
    display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 2px;
    touch-action: none; transition: transform .08s, background .1s, border-color .1s;
  }
  .vt-pad small { font: 800 8.5px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.2px; opacity: .78; }
  .vt-pad.on { background: rgba(255,154,74,.86); border-color: #fff; color: #12081c; transform: scale(.93); }

  /* Right-Bottom Ergonomic Action Arc (strictly <= 148px tall so >= 85px gap below Top-Right HUD!) */
  #vt-right {
    position: absolute; right: max(12px, env(safe-area-inset-right)); bottom: max(10px, env(safe-area-inset-bottom));
    z-index: 4; pointer-events: none;
  }
  .vt-arc { position: relative; width: 188px; height: 146px; pointer-events: none; }
  #vi-touch.mode-car #vt-foot-arc { display: none; }
  #vi-touch.mode-foot #vt-car-arc { display: none; }

  .vt-btn {
    position: absolute; border-radius: 50%; pointer-events: auto; touch-action: none;
    background: rgba(14,16,28,.66); border: 1.5px solid rgba(255,255,255,.28);
    color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px;
    font: 800 9.5px/1 "Barlow Condensed",Oswald,sans-serif; letter-spacing: 1.1px; text-transform: uppercase;
    backdrop-filter: blur(8px); box-shadow: 0 5px 16px rgba(0,0,0,.38);
    transition: transform .08s, background .12s, border-color .12s, opacity .18s;
    -webkit-tap-highlight-color: transparent;
  }
  .vt-btn svg { width: 18px; height: 18px; pointer-events: none; }
  .vt-btn.on { transform: scale(.92); background: rgba(255,255,255,.9); color: #12081c; border-color: #fff; }

  /* On-Foot ergonomic arc positions (clean spacing, fits 320px–430px phone heights with zero overlap!) */
  #vt-fire  { right: 2px;   bottom: 4px;  width: 68px; height: 68px; border-color: rgba(255,95,148,.88); background: linear-gradient(145deg, rgba(255,58,136,.82), rgba(255,126,74,.78)); }
  #vt-fire.on { background: #ff4fa3; color: #fff; box-shadow: 0 0 22px rgba(255,79,163,.75); }
  #vt-aim   { right: 80px;  bottom: 4px;  width: 46px; height: 46px; }
  #vt-aim.on { background: rgba(56,220,255,.88); color: #09131d; border-color: #fff; }
  #vt-jump  { right: 8px;   bottom: 82px; width: 46px; height: 46px; }
  #vt-rel   { right: 66px;  bottom: 64px; width: 44px; height: 44px; }
  #vt-wpn   { right: 136px; bottom: 8px;  width: 46px; height: 46px; border-color: rgba(255,196,105,.68); }
  #vt-enter { right: 122px; bottom: 64px; width: 48px; height: 48px; border-color: #ff9a4a; background: rgba(255,112,74,.84); opacity: 0; pointer-events: none; }
  #vt-enter.near { opacity: 1; pointer-events: auto; animation: viCarPulse 1.5s ease-in-out infinite; }
  @keyframes viCarPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(255,154,74,.65); } 50% { box-shadow: 0 0 0 9px rgba(255,154,74,0); } }

  /* Driving ergonomic pedals + nitro/drift/exit (compact 188x146 footprint, zero HUD collision) */
  #vt-gas   { right: 2px;   bottom: 4px;   width: 58px; height: 74px; border-radius: 16px; border-color: rgba(74,222,128,.75); background: rgba(22,82,54,.72); }
  #vt-gas.on { background: #4ade80; color: #091d12; }
  #vt-brk   { right: 70px;  bottom: 4px;   width: 52px; height: 60px; border-radius: 14px; border-color: rgba(255,95,120,.75); background: rgba(98,22,36,.72); }
  #vt-brk.on { background: #ff4d6d; color: #fff; }
  #vt-nitro { right: 4px;   bottom: 86px;  width: 48px; height: 48px; border-color: rgba(255,160,72,.85); background: rgba(255,104,58,.72); }
  #vt-nitro.on { background: #ff9a4a; color: #160a10; box-shadow: 0 0 18px rgba(255,154,74,.75); }
  #vt-drift { right: 64px;  bottom: 74px;  width: 46px; height: 46px; }
  #vt-exit  { right: 132px; bottom: 8px;   width: 46px; height: 46px; border-color: rgba(255,255,255,.45); }
  #vt-horn  { right: 132px; bottom: 62px;  width: 40px; height: 40px; }
  #vt-radio { right: 120px; bottom: 108px; width: 38px; height: 38px; }

  /* Mobile banner / radio / vehicle name positions: strictly stacked with zero overlap! */
  @media (max-height: 540px), (pointer: coarse) {
    #vx-radio { top: 38px !important; transform: translateX(-50%) scale(.74) !important; transform-origin: top center !important; }
    #vx-veh   { right: auto !important; left: 50% !important; bottom: auto !important; top: 76px !important; transform: translateX(-50%) scale(.70) !important; transform-origin: top center !important; text-align: center !important; }
    #vi-fps-badge { top: 38px !important; left: 50% !important; transform: translateX(-50%) scale(.82) !important; }
    #vi-savetoast { right: 14px !important; bottom: auto !important; top: 82px !important; transform: scale(.82) !important; transform-origin: top right !important; }
  }`;
  document.head.appendChild(css);

  /* ---------- 2. GTA VI Pink Portrait Gate DOM ---------- */
  const gate = document.createElement('div');
  gate.id = 'vi-orient-gate';
  gate.innerHTML = `
    <div class="og-brand">
      <img src="assets/images/yn-logo.png" alt="YEN NEETHI 2K2VI" onerror="this.style.display='none'">
      <span class="og-pill">NEON COAST · MOBILE</span>
    </div>
    <div class="og-stage">
      <div class="og-ring"></div>
      <div class="og-glow"></div>
      <svg class="og-phone" viewBox="0 0 80 80" fill="none">
        <rect x="22" y="10" width="36" height="60" rx="7" stroke="#fff" stroke-width="3.5" fill="rgba(255,255,255,.16)"/>
        <line x1="34" y1="16" x2="46" y2="16" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="40" cy="62" r="2.6" fill="#fff"/>
        <path d="M12 36 A28 28 0 0 1 28 13" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="4 4"/>
        <path d="M68 44 A28 28 0 0 1 52 67" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="4 4"/>
      </svg>
    </div>
    <h2>Rotate to Landscape</h2>
    <p>Turn your device sideways to enter Neon Coast in full-screen widescreen.</p>
    <button class="og-fs-btn" id="vi-og-fs" type="button">⛶ Enter Fullscreen Landscape</button>
    <div class="og-foot">YEN NEETHI 2K2VI · LANDSCAPE WIDESCREEN</div>`;
  document.body.appendChild(gate);

  /* ---------- 2b. Floating Browser Fullscreen Toggle + iOS Safari Fullscreen Support ---------- */
  const fsFloat = document.createElement('button');
  fsFloat.id = 'vi-fs-float';
  fsFloat.type = 'button';
  fsFloat.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg><span>Fullscreen</span>`;
  document.body.appendChild(fsFloat);

  const isIOSChrome = () => /CriOS/i.test(navigator.userAgent);
  const iosFsModal = document.createElement('div');
  iosFsModal.id = 'vi-ios-fs';
  iosFsModal.innerHTML = `
    <div class="ios-card">
      <div class="ios-top">
        <h3>iPhone Fullscreen Mode</h3>
        <button class="ios-x" id="vi-ios-fs-x" type="button">✕ Got It</button>
      </div>
      <p class="ios-note">Apple iOS disables browser fullscreen APIs in <b>all iPhone browsers</b> (Safari, Chrome, Edge, Firefox). For 100% true fullscreen with zero address bars:</p>
      <div class="ios-steps">
        <div class="ios-box">
          <span class="ios-badge">Best · True 100% Fullscreen</span>
          <b>Add to Home Screen</b>
          <p>${isIOSChrome()
            ? 'Tap the <b>Share (↑)</b> icon in Chrome’s top-right bar → <b>Add to Home Screen</b>, then launch <b>YEN NEETHI VI</b> from your Home Screen.'
            : 'Tap Safari’s <b>Share (↑)</b> button → <b>Add to Home Screen</b>, then launch <b>YEN NEETHI VI</b> from your Home Screen.'}</p>
        </div>
        <div class="ios-box">
          <span class="ios-badge">Quick · In Browser Now</span>
          <b>${isIOSChrome() ? 'Collapse Address Bar' : 'Hide Safari Toolbar'}</b>
          <p>${isIOSChrome()
            ? 'Open in <b>Safari</b> → tap <b>aA / ⋯</b> in the address bar → <b>Hide Toolbar</b> for instant widescreen without installing.'
            : 'Tap <b>aA</b> (or the page icon) in Safari’s address bar, then tap <b>Hide Toolbar</b> for instant widescreen.'}</p>
        </div>
      </div>
    </div>`;
  document.body.appendChild(iosFsModal);
  const closeIosFs = () => iosFsModal.classList.remove('show');
  iosFsModal.addEventListener('click', e => { if (e.target === iosFsModal || e.target.closest('#vi-ios-fs-x')) closeIosFs(); });

  const isIOS = () => /iPhone|iPod|CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent) || (/iPad|Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && !document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen);
  const isStandalonePWA = () => !!(window.navigator.standalone === true || (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches)));
  const canNativeFullscreen = () => {
    const el = document.documentElement;
    return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled) && !!(el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen);
  };

  function isFullscreenNow() {
    return isStandalonePWA() || !!(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
  }
  async function toggleFullscreen(forceEnter) {
    if (isStandalonePWA()) return; // already running edge-to-edge native fullscreen!
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
    if (!canNativeFullscreen() || !req) {
      // iPhone Safari: WebKit blocks requestFullscreen on non-video elements -> nudge toolbar & show 2-option iOS guide!
      window.scrollTo(0, 1);
      iosFsModal.classList.add('show');
      return;
    }
    try {
      if (!forceEnter && (document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement)) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      } else {
        await req.call(el, { navigationUI: 'hide' }).catch(() => req.call(el));
        if (screen.orientation && screen.orientation.lock) {
          await screen.orientation.lock('landscape').catch(() => {});
        }
      }
    } catch (e) {
      if (isIOS()) iosFsModal.classList.add('show');
    }
    setTimeout(() => {
      syncFullscreenUI();
      updateOrientation();
      window.scrollTo(0, 0);
    }, 120);
  }
  function syncFullscreenUI() {
    const standalone = isStandalonePWA();
    const onFs = isFullscreenNow();
    const sp = fsFloat.querySelector('span');
    if (sp) sp.textContent = (!canNativeFullscreen() && isIOS()) ? 'iOS Fullscreen' : (onFs ? 'Exit Full' : 'Fullscreen');
    const vtFull = document.getElementById('vt-full');
    if (vtFull) {
      vtFull.style.display = standalone ? 'none' : '';
      vtFull.classList.toggle('fs-on', onFs);
      vtFull.textContent = onFs ? 'EXIT FS' : 'FULL';
    }
  }
  fsFloat.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggleFullscreen(false); });
  const ogFsBtn = document.getElementById('vi-og-fs');
  if (ogFsBtn) {
    if (!canNativeFullscreen() && isIOS()) ogFsBtn.textContent = '⛶ How to Fullscreen on iPhone';
    ogFsBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggleFullscreen(true); });
  }
  document.addEventListener('fullscreenchange', syncFullscreenUI);
  document.addEventListener('webkitfullscreenchange', syncFullscreenUI);
  syncFullscreenUI();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      const vw = Math.round(window.visualViewport.width), vh = Math.round(window.visualViewport.height);
      if (vw > 0 && vh > 0 && typeof ren !== 'undefined') {
        if (typeof cam !== 'undefined' && cam) { cam.aspect = vw / vh; cam.updateProjectionMatrix(); }
        ren.setSize(vw, vh);
        if (window.__viWorld && __viWorld.sizeComposer) __viWorld.sizeComposer();
      }
      updateOrientation();
    });
  }

  /* ---------- 3. Contextual Mobile Touch HUD DOM ---------- */
  const touchRoot = document.createElement('div');
  touchRoot.id = 'vi-touch';
  touchRoot.className = 'mode-foot';
  touchRoot.innerHTML = `
    <div id="vt-look"></div>
    <div id="vt-top">
      <button class="vt-pill" id="vt-full" type="button">FULL</button>
      <button class="vt-pill" id="vt-cam" type="button">CAM</button>
      <button class="vt-pill" id="vt-char" type="button">CHAR</button>
      <button class="vt-pill" id="vt-map" type="button">MAP</button>
      <button class="vt-pill" id="vt-pause" type="button">PAUSE</button>
    </div>
    <div id="vt-left">
      <div id="vt-joy"><div id="vt-joy-knob"></div><div id="vt-joy-lbl">MOVE / SPRINT</div></div>
      <div id="vt-steer">
        <button class="vt-pad" id="vt-sl" type="button">◀<small>LEFT</small></button>
        <button class="vt-pad" id="vt-sr" type="button">▶<small>RIGHT</small></button>
      </div>
    </div>
    <div id="vt-right">
      <div class="vt-arc" id="vt-foot-arc">
        <button class="vt-btn" id="vt-fire" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>
          <span>FIRE</span>
        </button>
        <button class="vt-btn" id="vt-aim" type="button">AIM</button>
        <button class="vt-btn" id="vt-jump" type="button">JUMP</button>
        <button class="vt-btn" id="vt-rel" type="button">RLD</button>
        <button class="vt-btn" id="vt-wpn" type="button">GUNS</button>
        <button class="vt-btn" id="vt-enter" type="button">CAR</button>
      </div>
      <div class="vt-arc" id="vt-car-arc">
        <button class="vt-btn" id="vt-gas" type="button">GAS</button>
        <button class="vt-btn" id="vt-brk" type="button">BRK</button>
        <button class="vt-btn" id="vt-nitro" type="button">NOS</button>
        <button class="vt-btn" id="vt-drift" type="button">DRFT</button>
        <button class="vt-btn" id="vt-exit" type="button">EXIT</button>
        <button class="vt-btn" id="vt-horn" type="button">HRN</button>
        <button class="vt-btn" id="vt-radio" type="button">FM</button>
      </div>
    </div>`;
  document.body.appendChild(touchRoot);

  /* ---------- 4. Portrait → Landscape State Machine (Auto-Launch / Auto-Resume!) ---------- */
  let gated = false;
  let wasPlayingBeforePortrait = false;
  let wasGatedBeforeStart = false;

  function updateOrientation() {
    const needGate = shouldGatePortrait();
    const touchOn = isTouchDevice();
    touchRoot.classList.toggle('active', touchOn && !needGate);
    document.body.classList.toggle('vi-mobile', touchOn);
    if (touchOn) document.body.classList.add('touch-enabled');

    if (needGate && !gated) {
      gated = true;
      gate.classList.add('show');
      const hs = window.__viHud ? __viHud.state : { started: false, menuOpen: true };
      if (hs.started && !hs.menuOpen) {
        wasPlayingBeforePortrait = true;
        if (typeof on !== 'undefined') on = false;
      } else if (!hs.started) {
        wasGatedBeforeStart = true;
      }
      // Release any held touch inputs safely
      releaseAllInputs();
    } else if (!needGate && gated) {
      gated = false;
      gate.classList.remove('show');
      window.scrollTo(0, 0);
      if (typeof cam !== 'undefined' && cam) { cam.aspect = window.innerWidth / Math.max(1, window.innerHeight); cam.updateProjectionMatrix(); }
      if (typeof ren !== 'undefined') {
        ren.setSize(window.innerWidth, window.innerHeight);
        if (window.__viWorld && __viWorld.sizeComposer) __viWorld.sizeComposer();
      }
      // Auto-resume ONLY if player was already playing mid-game before rotating to portrait.
      // If on the starting/title screen, keep the Title Starting Screen visible so mobile users can pick Lucy/Jason, open Settings, Load Game, or tap Play!
      if (wasPlayingBeforePortrait) {
        wasPlayingBeforePortrait = false;
        if (typeof on !== 'undefined') on = true;
        const menuEl = document.getElementById('vi-menu');
        if (menuEl) menuEl.classList.remove('open');
      }
      wasGatedBeforeStart = false;
    }
  }

  function releaseAllInputs() {
    if (typeof touchInput !== 'undefined') { touchInput.active = false; touchInput.joyX = 0; touchInput.joyY = 0; touchInput.joyMag = 0; }
    if (typeof keys !== 'undefined') {
      keys.KeyW = keys.KeyS = keys.KeyA = keys.KeyD = keys.ShiftLeft = keys.Space = false;
    }
    S.fire = false; S.rmb = false;
    touchRoot.querySelectorAll('.on').forEach(b => b.classList.remove('on'));
  }

  // Try locking landscape orientation gently on first user gesture on mobile
  document.addEventListener('touchstart', () => {
    if (!isTouchDevice() || isPortraitNow()) return;
    try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) {}
  }, { once: true, passive: true });

  window.addEventListener('resize', updateOrientation);
  window.addEventListener('orientationchange', () => setTimeout(updateOrientation, 120));
  if (window.matchMedia) {
    const mq = window.matchMedia('(orientation: landscape)');
    if (mq.addEventListener) mq.addEventListener('change', updateOrientation);
  }
  updateOrientation();

  /* ---------- 5. Touch Analog Thumbstick + Drag-Look + Contextual Buttons ---------- */
  const joyEl = document.getElementById('vt-joy');
  const joyKnob = document.getElementById('vt-joy-knob');
  const lookEl = document.getElementById('vt-look');
  let joyId = null, lookId = null, lookX = 0, lookY = 0;
  let fireId = null, fireX = 0, fireY = 0;

  function moveJoy(tx, ty) {
    const r = joyEl.getBoundingClientRect();
    const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5, maxR = r.width * 0.39;
    let dx = tx - cx, dy = ty - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0)`;
    const nx = dx / maxR, ny = dy / maxR, mag = Math.min(1, dist / maxR);
    if (typeof touchInput !== 'undefined') { touchInput.active = true; touchInput.joyX = nx; touchInput.joyY = ny; touchInput.joyMag = mag; }
    const sprinting = mag > 0.78 && ny < -0.25;
    joyEl.classList.toggle('sprint', sprinting);
    if (typeof keys !== 'undefined') keys.ShiftLeft = sprinting;
  }

  joyEl.addEventListener('touchstart', e => {
    e.preventDefault(); e.stopPropagation();
    const t = e.changedTouches[0];
    joyId = t.identifier;
    moveJoy(t.clientX, t.clientY);
  }, { passive: false });
  joyEl.addEventListener('touchmove', e => {
    e.preventDefault(); e.stopPropagation();
    for (const t of e.changedTouches) if (t.identifier === joyId) moveJoy(t.clientX, t.clientY);
  }, { passive: false });
  const endJoy = e => {
    for (const t of e.changedTouches) {
      if (t.identifier !== joyId) continue;
      joyId = null;
      joyKnob.style.transform = 'translate3d(0,0,0)';
      joyEl.classList.remove('sprint');
      if (typeof touchInput !== 'undefined') { touchInput.active = false; touchInput.joyX = 0; touchInput.joyY = 0; touchInput.joyMag = 0; }
      if (typeof keys !== 'undefined') keys.ShiftLeft = false;
    }
  };
  joyEl.addEventListener('touchend', endJoy, { passive: false });
  joyEl.addEventListener('touchcancel', endJoy, { passive: false });

  // Smooth 360° Touch-Drag Camera Look on right 60% of canvas
  lookEl.addEventListener('touchstart', e => {
    e.preventDefault();
    if (lookId !== null) return;
    const t = e.changedTouches[0];
    lookId = t.identifier; lookX = t.clientX; lookY = t.clientY;
  }, { passive: false });
  lookEl.addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== lookId) continue;
      const dx = t.clientX - lookX, dy = t.clientY - lookY;
      lookX = t.clientX; lookY = t.clientY;
      S.yaw -= dx * 0.0052;
      S.pitch = Math.max(-0.55, Math.min(0.68, S.pitch - dy * 0.0042));
    }
  }, { passive: false });
  const endLook = e => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
  lookEl.addEventListener('touchend', endLook, { passive: false });
  lookEl.addEventListener('touchcancel', endLook, { passive: false });

  // Ergonomic Hold-Button binder (supports both touch & pointer click for testing)
  function holdBtn(id, onDown, onUp) {
    const b = document.getElementById(id);
    if (!b) return;
    const dn = e => { e.preventDefault(); e.stopPropagation(); b.classList.add('on'); onDown(); };
    const up = e => { e.preventDefault(); e.stopPropagation(); b.classList.remove('on'); onUp(); };
    b.addEventListener('touchstart', dn, { passive: false });
    b.addEventListener('touchend', up, { passive: false });
    b.addEventListener('touchcancel', up, { passive: false });
    b.addEventListener('mousedown', dn);
    b.addEventListener('mouseup', up);
    b.addEventListener('mouseleave', () => { if (b.classList.contains('on')) { b.classList.remove('on'); onUp(); } });
  }
  function tapBtn(id, fn) {
    const b = document.getElementById(id);
    if (!b) return;
    b.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); b.classList.add('on'); fn(); setTimeout(() => b.classList.remove('on'), 130); }, { passive: false });
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
  }

  // Primary FIRE button with press-and-drag-to-aim!
  const fireBtn = document.getElementById('vt-fire');
  fireBtn.addEventListener('touchstart', e => {
    e.preventDefault(); e.stopPropagation();
    const t = e.changedTouches[0];
    fireId = t.identifier; fireX = t.clientX; fireY = t.clientY;
    fireBtn.classList.add('on');
    S.fire = true;
    if (window.__viWeapons && __viWeapons.fire && S.cd <= 0) __viWeapons.fire();
  }, { passive: false });
  fireBtn.addEventListener('touchmove', e => {
    e.preventDefault(); e.stopPropagation();
    for (const t of e.changedTouches) {
      if (t.identifier !== fireId) continue;
      const dx = t.clientX - fireX, dy = t.clientY - fireY;
      fireX = t.clientX; fireY = t.clientY;
      S.yaw -= dx * 0.0044;
      S.pitch = Math.max(-0.55, Math.min(0.68, S.pitch - dy * 0.0036));
    }
  }, { passive: false });
  const endFire = e => {
    for (const t of e.changedTouches) {
      if (t.identifier !== fireId) continue;
      fireId = null; fireBtn.classList.remove('on'); S.fire = false;
    }
  };
  fireBtn.addEventListener('touchend', endFire, { passive: false });
  fireBtn.addEventListener('touchcancel', endFire, { passive: false });

  // On-foot buttons
  const aimBtn = document.getElementById('vt-aim');
  tapBtn('vt-aim', () => { S.rmb = !S.rmb; aimBtn.classList.toggle('on', !!S.rmb); });
  holdBtn('vt-jump', () => { keys.Space = true; }, () => { keys.Space = false; });
  tapBtn('vt-rel', () => { if (window.__viWeapons && __viWeapons.reload) __viWeapons.reload(); else if (typeof reload === 'function') reload(); });
  tapBtn('vt-enter', () => { if (typeof tryToggleVehicle === 'function') tryToggleVehicle(); });

  // Touch-friendly 8-slot Weapon Wheel toggle + direct slice tap
  tapBtn('vt-wpn', () => {
    if (!window.__viWeapons) return;
    if (__viWeapons.isWheelOpen && __viWeapons.isWheelOpen()) __viWeapons.closeWheel(true);
    else if (__viWeapons.openWheel) __viWeapons.openWheel();
  });
  // Direct tap on weapon wheel SVG slices selects & closes cleanly on touch devices
  document.addEventListener('touchstart', e => {
    const wh = document.getElementById('vi-wheel');
    if (!wh || !wh.classList.contains('open') || !window.__viWeapons) return;
    if (e.target.closest('#vt-wpn')) return;
    const t = e.changedTouches[0];
    const r = wh.getBoundingClientRect();
    const dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > 34 && dist < r.width * 0.52) {
      e.preventDefault();
      let ang = Math.atan2(dy, dx) + Math.PI / 2;
      if (ang < 0) ang += Math.PI * 2;
      const idx = Math.floor(((ang + Math.PI / 8) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
      __viWeapons.selectWheelSlot(idx);
      __viWeapons.closeWheel(true);
    }
  }, { passive: false });

  // Driving controls
  holdBtn('vt-sl', () => { keys.KeyA = true; }, () => { keys.KeyA = false; });
  holdBtn('vt-sr', () => { keys.KeyD = true; }, () => { keys.KeyD = false; });
  holdBtn('vt-gas', () => { keys.KeyW = true; }, () => { keys.KeyW = false; });
  holdBtn('vt-brk', () => { keys.KeyS = true; }, () => { keys.KeyS = false; });
  holdBtn('vt-drift', () => { keys.Space = true; }, () => { keys.Space = false; });
  holdBtn('vt-nitro', () => { keys.ShiftLeft = true; }, () => { keys.ShiftLeft = false; });
  tapBtn('vt-exit', () => { if (typeof tryToggleVehicle === 'function') tryToggleVehicle(); });
  tapBtn('vt-horn', () => { try { if (typeof SFX !== 'undefined' && SFX.horn) SFX.horn(); } catch (e) {} });
  tapBtn('vt-radio', () => { try { if (window.__viceGame && __viceGame.tuneRadio) __viceGame.tuneRadio(1); } catch (e) {} });

  // Top micro utility bar
  tapBtn('vt-full', () => { toggleFullscreen(false); });
  tapBtn('vt-cam', () => { try { if (typeof toggleCameraMode === 'function') toggleCameraMode(); } catch (e) {} });
  tapBtn('vt-char', () => {
    if (!window.__viChar || S.inCar) return;
    const next = __viChar.state.active === 'lucy' ? 'jason' : 'lucy';
    __viChar.setActive(next, true);
  });
  tapBtn('vt-map', () => { if (window.__viHud && __viHud.openMap) __viHud.openMap('game'); });
  tapBtn('vt-pause', () => { if (typeof on !== 'undefined') on = false; if (window.__viHud && __viHud.openMenu) __viHud.openMenu('pause'); });

  /* ---------- 6. Per-frame Context Sync (Foot vs Driving + Near-Car Pulse + Menu Hide) ---------- */
  const enterBtn = document.getElementById('vt-enter');
  const charBtn = document.getElementById('vt-char');
  let nearCarHoldT = 0, lastNearCar = null;
  const prev = window.__viceTick;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      const hs = window.__viHud ? __viHud.state : { started: true, menuOpen: false, mapOpen: false };
      const bootReady = !window.__viBoot || __viBoot.isReady();
      const menuEl = document.getElementById('vi-menu');
      const paneOpen = !!(menuEl && menuEl.querySelector('.pane.show'));
      // Show floating Fullscreen pill on Title Screen / Pause menu (hidden when already in iOS Home Screen standalone fullscreen!)
      fsFloat.classList.toggle('show', !isStandalonePWA() && bootReady && !gated && hs.menuOpen && !paneOpen && !hs.mapOpen);
      const hideHud = gated || !hs.started || hs.menuOpen || hs.mapOpen || !!window.__viFateActive;
      touchRoot.classList.toggle('hidden-ui', hideHud);
      if (hideHud) return;

      const inCar = !!S.inCar;
      touchRoot.classList.toggle('mode-car', inCar);
      touchRoot.classList.toggle('mode-foot', !inCar);
      if (!inCar && enterBtn) {
        if (S.nearCar) { lastNearCar = S.nearCar; nearCarHoldT = 0.45; }
        else if (nearCarHoldT > 0) nearCarHoldT -= (dt || 0.016);
        const near = !!S.nearCar || nearCarHoldT > 0;
        enterBtn.classList.toggle('near', near);
        const refCar = S.nearCar || lastNearCar;
        enterBtn.textContent = (refCar && refCar.isTraffic && !refCar.hijacked) ? 'STEAL' : 'CAR';
      }
      if (charBtn) charBtn.style.display = inCar ? 'none' : 'inline-flex';
      if (aimBtn && !S.rmb) aimBtn.classList.remove('on');
    } catch (e) {}
  };

  window.__viMobile = {
    isTouchDevice,
    isPortrait: isPortraitNow,
    isGated: () => gated,
    isFullscreen: isFullscreenNow,
    toggleFullscreen,
    updateOrientation
  };
})();
