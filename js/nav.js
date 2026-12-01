/* nav.js — self-contained navigation bar for YEN NEETHI 2K2
   Add to any page:  <script src="js/nav.js" defer></script>
   Change the links in ITEMS below. Styles and markup are injected automatically. */
(() => {
  const HOME_HREF = "loading.html";
  const SOUND_STORAGE_KEY = "yn-sound-enabled";
  const soundOn = localStorage.getItem(SOUND_STORAGE_KEY) !== "false";
  const page = location.pathname.split("/").pop();
  const eventId = new URLSearchParams(location.search).get("e");
  const isEventPage = page === "event.html";
  const isEventsPage = page === "events.html";
  const isRegistrationPage = page === "registration.html";
  const isDetailPage = isEventPage || isEventsPage || isRegistrationPage;
  const REG_HREF = isEventPage && eventId
    ? `registration.html?e=${encodeURIComponent(eventId)}`
    : "registration.html";
  const ITEMS = isDetailPage
    ? [
        {
          label: "← BACK",
          href: isRegistrationPage && eventId
            ? `event.html?e=${encodeURIComponent(eventId)}`
            : isEventPage ? "events.html" : "home.html#events",
        },
        { label: "HOME", href: HOME_HREF },
      ]
    : [
        { label: "Home",    href: HOME_HREF },
        { label: "About",   href: "#about" },
        { label: "Rules",   href: "#rules" },
        { label: "Events",  href: "#events" },
        { label: "Sponsors",href: "#sponsors" },
        { label: "Contact", href: "#contact" },
        { label: "Venue",   href: "#venue" },
      ];

  const root = document.documentElement;
  const css = `
  #yn-nav{position:fixed;top:18px;left:50%;z-index:100;width:min(1080px,94vw);height:58px;display:flex;align-items:center;justify-content:space-between;
    padding:0 34px;font-family:"Bebas Neue",Impact,"Arial Narrow",sans-serif;color:#fff;transform:translate(-50%,-170%);opacity:0;
    transition:transform .9s cubic-bezier(.2,.9,.2,1),opacity .6s;user-select:none}
  #yn-nav.yn-visible{transform:translate(-50%,0);opacity:1}
  #yn-nav::before,#yn-nav::after{content:"";position:absolute;z-index:-1;clip-path:polygon(18px 0,100% 0,calc(100% - 18px) 100%,0 100%)}
  #yn-nav::before{inset:0;background:linear-gradient(90deg,#ff4fa3,#ff9a6e,#ffc48a)}
  #yn-nav::after{inset:1.5px;background:linear-gradient(180deg,rgba(46,28,84,.74),rgba(24,15,48,.64));backdrop-filter:blur(14px) saturate(1.5);-webkit-backdrop-filter:blur(14px) saturate(1.5)}
  #yn-nav a{text-decoration:none}

  .yn-brand{display:flex;align-items:center;color:#fff}
  .yn-brand img{display:block;width:58px;height:40px;object-fit:contain;filter:drop-shadow(0 0 8px rgba(255,255,255,.22))}

  .yn-links{position:relative;display:flex;gap:2px}
  .yn-links a{position:relative;z-index:1;padding:8px 13px;font-size:20px;letter-spacing:.14em;color:rgba(255,255,255,.78);text-align:center;
    opacity:0;transform:translateY(-10px);transition:color .25s}
  #yn-nav.yn-visible .yn-links a{opacity:1;transform:none;transition:color .25s,opacity .5s calc(.35s + var(--i)*.07s),transform .6s calc(.35s + var(--i)*.07s) cubic-bezier(.2,.9,.2,1)}
  .yn-links a.under{color:#1b0f2e}
  .yn-links a span{display:inline-block;transition:transform .2s ease-out}
  .yn-hl{position:absolute;top:50%;left:0;height:38px;margin-top:-19px;width:0;opacity:0;transform:skewX(-18deg);
    background:linear-gradient(90deg,#ff4fa3,#ff9a6e,#ffc48a);box-shadow:0 0 24px rgba(255,79,163,.55);
    transition:left .45s cubic-bezier(.2,.9,.2,1),width .45s cubic-bezier(.2,.9,.2,1),opacity .3s}

  .yn-tools{display:flex;align-items:center;gap:18px}
  .yn-clock{display:flex;align-items:center;gap:9px;font-size:21px;letter-spacing:.14em;color:rgba(255,255,255,.82)}
  .yn-clock em{width:7px;height:7px;border-radius:50%;background:#ff4fa3;box-shadow:0 0 10px #ff4fa3;animation:ynb 1.4s ease-in-out infinite}
  @keyframes ynb{50%{opacity:.25}}
  .yn-snd,.yn-burger{background:none;border:0;color:#fff;cursor:pointer;padding:4px;display:grid;place-items:center}
  .yn-snd svg{width:24px;height:20px;overflow:visible}
  .yn-snd rect{fill:#ffc48a;transform-box:fill-box;transform-origin:bottom;transform:scaleY(.22);transition:transform .3s}
  .yn-snd[aria-pressed="true"] rect{animation:ynbar .9s ease-in-out infinite alternate}
  .yn-snd[aria-pressed="true"] rect:nth-child(2){animation-delay:-.3s}.yn-snd[aria-pressed="true"] rect:nth-child(3){animation-delay:-.6s}.yn-snd[aria-pressed="true"] rect:nth-child(4){animation-delay:-.15s}
  @keyframes ynbar{from{transform:scaleY(.25)}to{transform:scaleY(1)}}
  .yn-burger{display:none;width:34px;height:30px;gap:6px;align-content:center}
  .yn-burger span{display:block;width:26px;height:2px;background:#fff;transition:transform .4s,opacity .3s}
  .yn-burger.open span:nth-child(1){transform:translateY(4px) rotate(45deg)}.yn-burger.open span:nth-child(2){transform:translateY(-4px) rotate(-45deg)}

  #yn-menu{position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;justify-content:center;padding:0 10vw;
    font-family:"Bebas Neue",Impact,"Arial Narrow",sans-serif;background:linear-gradient(135deg,rgba(26,16,52,.95),rgba(110,40,120,.92));
    backdrop-filter:blur(18px);clip-path:circle(0 at calc(100% - 44px) 44px);transition:clip-path .7s cubic-bezier(.7,0,.2,1);pointer-events:none}
  #yn-menu.open{clip-path:circle(150% at calc(100% - 44px) 44px);pointer-events:auto}
  #yn-menu a{font-size:clamp(40px,min(15vw,9vh),100px);line-height:1.02;letter-spacing:.05em;color:#fff;text-decoration:none;opacity:0;
    transform:skewX(-10deg) translateX(-50px);transition:opacity .5s,transform .7s cubic-bezier(.2,.9,.2,1)}
  #yn-menu.open a{opacity:1;transform:skewX(-10deg);transition-delay:calc(.25s + var(--i)*.08s)}
  #yn-menu a:hover{background:linear-gradient(90deg,#ff4fa3,#ffc48a);-webkit-background-clip:text;background-clip:text;color:transparent}

  #yn-reg{position:fixed;top:18px;left:calc(50% + min(1080px,94vw)/2 + 12px);z-index:100;height:58px;display:flex;align-items:center;
    padding:0 28px;font-family:"Bebas Neue",Impact,"Arial Narrow",sans-serif;font-size:20px;letter-spacing:.14em;color:#fff;text-decoration:none;white-space:nowrap;
    transform:translateY(-170%);opacity:0;transition:transform .9s cubic-bezier(.2,.9,.2,1),opacity .6s;user-select:none;
    clip-path:polygon(14px 0,100% 0,calc(100% - 14px) 100%,0 100%)}
  #yn-reg.yn-visible{transform:none;opacity:1}
  #yn-reg::before,#yn-reg::after{content:"";position:absolute;z-index:-1;clip-path:polygon(14px 0,100% 0,calc(100% - 14px) 100%,0 100%)}
  #yn-reg::before{inset:0;background:linear-gradient(90deg,#ff4fa3,#ff9a6e,#ffc48a)}
  #yn-reg::after{inset:1.5px;background:linear-gradient(180deg,rgba(46,28,84,.74),rgba(24,15,48,.64));backdrop-filter:blur(14px) saturate(1.5);-webkit-backdrop-filter:blur(14px) saturate(1.5)}
  #yn-reg span{position:relative;z-index:1;transition:transform .2s ease-out}
  #yn-reg:hover span{transform:translateY(-2px)}
  #yn-reg:hover::after{background:linear-gradient(90deg,#ff4fa3,#ff9a6e,#ffc48a)}
  #yn-reg:hover{color:#1b0f2e}

  @media (max-width:1380px){
    #yn-reg{left:auto;right:3vw;top:88px;height:48px;padding:0 22px;font-size:18px}
  }
  @media (max-width:1000px){
    #yn-reg{top:84px;height:44px;padding:0 20px;font-size:18px}
  }

  @media (max-width:1180px){.yn-clock{display:none}}
  @media (max-width:1000px){
    #yn-nav{padding:0 24px}.yn-links{display:none}.yn-burger{display:grid}
  }
  @media (prefers-reduced-motion:reduce){#yn-nav,#yn-nav *,#yn-reg{transition-duration:.01s!important;animation:none!important}}`;

  const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);
  const font = document.createElement("link"); font.rel = "stylesheet";
  font.href = "https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap"; document.head.appendChild(font);

  // ---------- markup ----------
  const nav = document.createElement("header"); nav.id = "yn-nav"; nav.setAttribute("data-nofire", "");
  nav.innerHTML = `
    <a class="yn-brand" href="${HOME_HREF}" aria-label="YEN NEETHI 2K2VI"><img src="/assets/images/yn-icon.svg" alt=""></a>
    <nav class="yn-links" aria-label="Main"><span class="yn-hl"></span>${ITEMS.map((it, i) =>
      `<a href="${it.href}" style="--i:${i}"><span>${it.label}</span></a>`).join("")}</nav>
    <div class="yn-tools">
      <span class="yn-clock"><em></em><b class="yn-time">--:--</b></span>
      <button class="yn-snd" aria-label="Toggle sound" aria-pressed="${soundOn}">
        <svg viewBox="0 0 24 20"><rect x="1" y="2" width="4" height="16" rx="1"/><rect x="7.5" y="2" width="4" height="16" rx="1"/><rect x="14" y="2" width="4" height="16" rx="1"/><rect x="20.5" y="2" width="3" height="16" rx="1"/></svg>
      </button>
      <button class="yn-burger" aria-label="Menu"><span></span><span></span></button>
    </div>`;
  const menu = document.createElement("div"); menu.id = "yn-menu"; menu.setAttribute("data-nofire", "");
  const MENU_ITEMS = isRegistrationPage ? ITEMS : [...ITEMS, { label: "REGISTER", href: REG_HREF }];
  menu.innerHTML = MENU_ITEMS.map((it, i) => `<a href="${it.href}" style="--i:${i}">${it.label}</a>`).join("");
  document.body.append(nav, menu);
  let reg = null;
  if (!isRegistrationPage) {
    reg = document.createElement("a"); reg.id = "yn-reg"; reg.setAttribute("data-nofire", "");
    reg.href = REG_HREF; reg.innerHTML = `<span>REGISTER</span>`;
    document.body.append(reg);
  }

  // ---------- behaviour ----------
  const links = [...nav.querySelectorAll(".yn-links a")], hl = nav.querySelector(".yn-hl");
  const here = decodeURIComponent(location.pathname.split("/").pop() || ITEMS[0].href);
  let active = Math.max(0, ITEMS.findIndex(it => it.href === here));
  const setActive = i => { active = i; links.forEach((l, j) => l.toggleAttribute("aria-current", j === i)); place(links[i]); };
  function place(a) {
    if (!a) return; hl.style.left = a.offsetLeft + "px"; hl.style.width = a.offsetWidth + "px"; hl.style.opacity = 1;
    links.forEach(l => l.classList.toggle("under", l === a));
  }

  const CH = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
  function scramble(span) {                       // letters flicker, then lock in, like a game menu
    const txt = span.dataset.t || (span.dataset.t = span.textContent); let f = 0; clearInterval(span._t);
    span._t = setInterval(() => {
      const done = Math.floor(++f / 2.2);
      span.textContent = [...txt].map((c, i) => i < done ? c : CH[Math.random() * CH.length | 0]).join("");
      if (done >= txt.length) { clearInterval(span._t); span.textContent = txt; }
    }, 28);
  }

  links.forEach((a, i) => {
    const span = a.firstElementChild;
    a.addEventListener("mouseenter", () => { place(a); scramble(span); });
    a.addEventListener("mousemove", e => {         // text leans toward the cursor
      const r = a.getBoundingClientRect(); span.style.transform = `translate(${((e.clientX - r.left) / r.width - .5) * 8}px,${((e.clientY - r.top) / r.height - .5) * 5}px)`;
    });
    a.addEventListener("mouseleave", () => { span.style.transform = ""; place(links[active]); });
    a.addEventListener("click", () => setActive(i));
  });
  addEventListener("resize", () => place(links[active]));

  // scroll-spy: the nav highlight follows whichever section you're in
  const spy = () => {
    let idx = 0;
    ITEMS.forEach((it, i) => {
      if (it.href[0] !== "#") return;
      const s = document.querySelector(it.href);
      if (s && s.getBoundingClientRect().top < innerHeight * 0.5) idx = i;
    });
    if (idx !== active) setActive(idx);
  };
  addEventListener("scroll", spy, { passive: true });

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    links.forEach(a => { a.style.minWidth = a.offsetWidth + 12 + "px"; });
    setActive(active);
  });

  // live clock
  const tEl = nav.querySelector(".yn-time");
  const tick = () => { tEl.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
  tick(); setInterval(tick, 15000);

  // sound switch -> other pages listen for the "yn-sound" event
  const snd = nav.querySelector(".yn-snd");
  snd.addEventListener("click", () => {
    const on = snd.getAttribute("aria-pressed") !== "true"; snd.setAttribute("aria-pressed", on);
    snd.setAttribute("aria-label", on ? "Turn sound off" : "Turn sound on");
    localStorage.setItem(SOUND_STORAGE_KEY, on);
    window.dispatchEvent(new CustomEvent("yn-sound", { detail: { on, userInitiated: true } }));
  });
  window.dispatchEvent(new CustomEvent("yn-sound", { detail: { on: soundOn, userInitiated: false } }));

  // mobile menu
  const burger = nav.querySelector(".yn-burger");
  const toggle = open => { burger.classList.toggle("open", open); menu.classList.toggle("open", open); };
  burger.addEventListener("click", () => toggle(!menu.classList.contains("open")));
  menu.querySelectorAll("a").forEach((a, i) => a.addEventListener("click", () => { if (i < links.length) setActive(i); toggle(false); }));

  // slide in once the home screen is revealed (waits while the garage doors are still closed)
  const enter = () => setTimeout(() => { nav.classList.add("yn-visible"); if (reg) reg.classList.add("yn-visible"); }, 1100);
  if (!root.classList.contains("hold")) enter();
  else new MutationObserver((_, ob) => { if (!root.classList.contains("hold")) { ob.disconnect(); enter(); } })
    .observe(root, { attributes: true, attributeFilter: ["class"] });
})();