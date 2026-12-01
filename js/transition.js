/* transition.js — pixelate page transition for YEN NEETHI 2K2VI
   Add inside <head> of EVERY page (home, events, event, registration):
       <script src="js/transition.js"></script>
   Click a link -> screen breaks into big pixels -> new page loads -> pixels dissolve to reveal it.
   Tweak the SETTINGS block below. */
(() => {
  // ---------------- SETTINGS ----------------
  const SETTINGS = {
    cell: 56,            // pixel block size on desktop (px)
    cellMobile: 40,      // pixel block size on small screens
    coverMs: 900,        // time to cover the page with pixels
    revealMs: 1000,      // time for pixels to dissolve on the new page
    base: ["#17122e", "#1b1438", "#211a46"],   // dark tones (almost the same, so it looks calm)
    accent: "#ff4fa3",   // the one highlight colour
    accentChance: 0.07,  // 7% of the pixels are pink
    maxWaitMs: 1500      // longest we wait for the new page to load before revealing
  };
  // ------------------------------------------

  const FLAG = "yn-pixel-transition";
  const root = document.documentElement;

  // Don't run inside iframes (loading.html loads home.html behind the doors), on the #hold preload, or with reduced motion.
  if (window.top !== window) return;
  if (location.hash === "#hold") return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;   // smooth in-out

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483000;pointer-events:none;display:none;";
  const ctx = canvas.getContext("2d");

  let W = 0, H = 0, size = 64, cells = [], busy = false;

  function build() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = W < 700 ? SETTINGS.cellMobile : SETTINGS.cell;
    const cols = Math.ceil(W / size), rows = Math.ceil(H / size);
    const maxD = cols + rows - 2 || 1;
    cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const diag = (c + r) / maxD;
        cells.push({
          x: c * size, y: r * size,
          d: clamp(diag * 0.8 + Math.random() * 0.2),   // when this pixel starts (0..1)
          col: Math.random() < SETTINGS.accentChance ? SETTINGS.accent : SETTINGS.base[Math.random() * SETTINGS.base.length | 0]
        });
      }
    }
  }

  // mode "in": pixels grow to cover the page. mode "out": pixels shrink away.
  function draw(p, mode) {
    ctx.clearRect(0, 0, W, H);
    const dur = 0.5;   // bigger = more overlap between pixels = smoother wave
    for (const k of cells) {
      const local = clamp((p - k.d * (1 - dur)) / dur);
      const s = mode === "in" ? ease(local) : 1 - ease(local);
      if (s <= 0.001) continue;
      ctx.fillStyle = k.col;
      if (s >= 0.999) {
        ctx.fillRect(k.x - 0.5, k.y - 0.5, size + 1, size + 1);   // slight overdraw = no seams
      } else {
        const sz = size * s, off = (size - sz) / 2;
        ctx.fillRect(k.x + off, k.y + off, sz, sz);
      }
    }
  }

  function run(mode, ms) {
    return new Promise(resolve => {
      const t0 = performance.now();
      (function tick(now) {
        const p = clamp((now - t0) / ms);
        draw(p, mode);
        if (p < 1) requestAnimationFrame(tick); else resolve();
      })(t0);
    });
  }

  function mount() {
    if (!canvas.isConnected) root.appendChild(canvas);
    build();
    canvas.style.display = "block";
  }
  function unmount() {
    canvas.style.display = "none";
    canvas.style.pointerEvents = "none";
    ctx.clearRect(0, 0, W, H);
    busy = false;
  }

  // ---------- leaving a page ----------
  async function leave(url) {
    if (busy) return;
    busy = true;
    mount();
    canvas.style.pointerEvents = "auto";   // block clicks while covering
    await run("in", SETTINGS.coverMs);
    try { sessionStorage.setItem(FLAG, String(Date.now())); } catch (e) {}
    location.href = url;
    // safety: if the browser keeps us here (bfcache / blocked navigation), uncover again
    setTimeout(() => { if (busy) { draw(1, "in"); run("out", SETTINGS.revealMs).then(unmount); } }, 4000);
  }

  function shouldHandle(a, e) {
    if (!a || !a.href) return false;
    if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    if (a.target && a.target !== "_self") return false;
    if (a.hasAttribute("download")) return false;
    const u = new URL(a.href, location.href);
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "file:") return false;   // mailto:, tel:, etc.
    if (u.origin !== location.origin && u.protocol !== "file:") return false;                       // external sites
    const samePage = u.pathname === location.pathname && u.search === location.search;
    if (samePage) return false;                                                                       // #section jumps stay smooth-scroll
    return true;
  }

  // bubble phase on purpose: other handlers (like the events carousel swipe) can cancel the click first
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a");
    if (!shouldHandle(a, e)) return;
    e.preventDefault();
    leave(a.href);
  });

  // ---------- arriving on a page ----------
  let fresh = false;
  try {
    const t = +sessionStorage.getItem(FLAG);
    sessionStorage.removeItem(FLAG);
    fresh = t && Date.now() - t < 6000;
  } catch (e) {}

  if (fresh) {
    busy = true;
    mount();
    draw(1, "in");                         // start fully covered, so there is no flash of the new page
    let revealed = false;
    const reveal = () => {
      if (revealed) return; revealed = true;
      requestAnimationFrame(() => run("out", SETTINGS.revealMs).then(unmount));
    };
    if (document.readyState === "complete") setTimeout(reveal, 80);
    else addEventListener("load", () => setTimeout(reveal, 80));
    setTimeout(reveal, SETTINGS.maxWaitMs);
  }

  // back/forward cache: never leave a stuck overlay
  addEventListener("pageshow", e => { if (e.persisted) unmount(); });
  addEventListener("resize", () => { if (!busy) return; build(); });

  // manual use: YNTransition.go("events.html")
  window.YNTransition = { go: url => leave(new URL(url, location.href).href) };
})();