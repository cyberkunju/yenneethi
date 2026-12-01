/* site-audio.js — background music for YEN NEETHI 2K2VI
   Keep this file as the FIRST script on every page (loading.html, home.html, events.html, ...).

   - Sound is ON by default every time the site is opened.
   - Browsers block sound until the visitor touches the page, so the music starts on the very first
     click / tap / key press, and a small "TAP ANYWHERE FOR SOUND" hint shows until then.
   - If the visitor turns sound off with the nav button, it stays off for that browser tab only.
   - loading.html owns the music. home.html (which loads inside loading.html) does NOT start a second
     copy, it just talks to the loading page, so the song never restarts or doubles. */
(() => {
  const KEY = "yn-sound-enabled";      // "false" only while the visitor has sound switched off
  const TIME_KEY = "yn-audio-time";
  const SESSION_KEY = "yn-session";
  const VOLUME = 0.65, FADE_MS = 1200;
  // pages with their own "press any key" gate (3d-event.html) set window.YN_NO_SOUND_HINT
  const SHOW_HINT = !window.YN_NO_SOUND_HINT, HINT_TEXT = "TAP ANYWHERE FOR SOUND";
  const GESTURES = ["pointerdown", "pointerup", "mousedown", "click", "touchstart", "touchend", "keydown"];
  const framed = window.top !== window;
  const isSndBtn = e => !!(e.target && e.target.closest && e.target.closest(".yn-snd"));

  // a new browser session always starts with sound ON (forget an old "off" from last time)
  try {
    if (!sessionStorage.getItem(SESSION_KEY)) { sessionStorage.setItem(SESSION_KEY, "1"); localStorage.removeItem(KEY); }
  } catch (e) {}

  /* ============ inside an iframe (home.html behind the garage doors) ============ */
  if (framed) {
    let blocked = false;
    const send = m => { try { parent.postMessage(Object.assign({ yn: 1 }, m), "*"); } catch (e) {} };
    addEventListener("message", e => {
      if (e.source === parent && e.data && e.data.yn && e.data.type === "state") blocked = !!e.data.blocked;
    });
    const onGesture = e => { if (blocked && !isSndBtn(e)) send({ type: "gesture" }); };
    GESTURES.forEach(ev => addEventListener(ev, onGesture, { capture: true, passive: true }));
    // sound button pressed while the music is still blocked: start it instead of switching "off"
    addEventListener("click", e => {
      if (blocked && isSndBtn(e)) { e.stopPropagation(); e.preventDefault(); send({ type: "gesture" }); }
    }, true);
    addEventListener("yn-sound", e => send({ type: "sound", on: !!e.detail.on }));
    send({ type: "hello" });
    return;
  }

  /* ============ top page: owns the one and only audio element ============ */
  const audio = new Audio("assets/audio/gta6.mp3");
  audio.id = "yn-site-audio";
  audio.loop = true;
  audio.preload = "auto";
  audio.volume = 0;
  audio.setAttribute("aria-hidden", "true");

  let enabled = localStorage.getItem(KEY) !== "false";
  let blocked = false, fadeTimer = null, hintEl = null;
  const peers = new Set();

  // continue the song where the last page stopped
  const saved = parseFloat(sessionStorage.getItem(TIME_KEY));
  if (saved > 0) {
    const seek = () => { try { audio.currentTime = saved % (audio.duration || saved + 1); } catch (e) {} };
    if (audio.readyState > 0) seek(); else audio.addEventListener("loadedmetadata", seek, { once: true });
  }

  function hint(show) {
    if (!SHOW_HINT) return;
    if (show && !hintEl) {
      const st = document.createElement("style");
      st.textContent = "@keyframes ynhint{50%{opacity:.35}}";
      document.head.appendChild(st);
      hintEl = document.createElement("div");
      hintEl.textContent = HINT_TEXT;
      hintEl.setAttribute("aria-hidden", "true");
      hintEl.style.cssText = "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483000;pointer-events:none;" +
        "font:600 13px/1 system-ui,sans-serif;letter-spacing:.3em;white-space:nowrap;color:#fff;" +
        "text-shadow:0 0 12px #ff4fa3,0 0 2px #000;opacity:.9;animation:ynhint 1.6s ease-in-out infinite";
      (document.body || document.documentElement).appendChild(hintEl);
    }
    if (hintEl) hintEl.style.display = show ? "block" : "none";
  }

  function tellPeers(only) {
    const msg = { yn: 1, type: "state", blocked };
    (only ? [only] : [...peers]).forEach(w => { try { w.postMessage(msg, "*"); } catch (e) {} });
  }
  function setBlocked(b) {
    blocked = b; hint(b && enabled); tellPeers();
  }

  function fadeIn() {
    clearInterval(fadeTimer);
    const t0 = performance.now();
    fadeTimer = setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / FADE_MS);
      audio.volume = VOLUME * p;
      if (p >= 1) clearInterval(fadeTimer);
    }, 40);
  }

  const onGesture = e => { if (!isSndBtn(e)) start(); };
  const listen = () => GESTURES.forEach(ev => addEventListener(ev, onGesture, { capture: true, passive: true }));
  const unlisten = () => GESTURES.forEach(ev => removeEventListener(ev, onGesture, true));

  // try to play WITH sound. If the browser says no, keep the track running silently and wait for a touch.
  function start() {
    if (!enabled) return;
    audio.volume = 0; audio.muted = false;
    audio.play().then(() => {
      if (audio.muted || audio.paused) return;
      fadeIn(); setBlocked(false); unlisten();
    }).catch(err => {
      if (err && err.name === "AbortError") return;
      audio.muted = true; audio.play().catch(() => {});
      setBlocked(true); listen();
    });
  }

  function setEnabled(on) {
    enabled = on;
    if (on) start();
    else { clearInterval(fadeTimer); audio.pause(); unlisten(); setBlocked(false); }
  }

  // the browser (or a phone call) stopped the music: wait for the next touch and resume
  audio.addEventListener("pause", () => {
    if (!enabled || document.hidden) return;
    setBlocked(true); listen();
    audio.muted = true; audio.play().catch(() => {});
  });

  // sound button pressed in the nav while the music is blocked: start it instead of switching "off"
  addEventListener("click", e => {
    if (enabled && blocked && isSndBtn(e)) { e.stopPropagation(); e.preventDefault(); start(); }
  }, true);

  // same-page nav button (home.html opened directly)
  addEventListener("yn-sound", e => setEnabled(!!e.detail.on));

  // messages from home.html when it runs inside this page
  addEventListener("message", e => {
    const d = e.data;
    if (!d || !d.yn || !e.source) return;
    peers.add(e.source);
    if (d.type === "hello") tellPeers(e.source);
    else if (d.type === "gesture") start();
    else if (d.type === "sound") setEnabled(!!d.on);
  });

  const save = () => { if (audio.currentTime > 0) { try { sessionStorage.setItem(TIME_KEY, String(audio.currentTime)); } catch (e) {} } };
  setInterval(save, 500);
  addEventListener("pagehide", save);
  addEventListener("pageshow", () => { if (enabled && (audio.paused || audio.muted)) start(); });

  (document.body || document.documentElement).append(audio);
  if (enabled) start();
})();