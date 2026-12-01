/* footer.js — self-contained footer for YEN NEETHI 2K2VI
   Add to any page:  <script src="js/footer.js" defer></script>
   Edit the FOOTER block below (links, contact, socials). Styles and markup are injected automatically. */
(() => {
  const FOOTER = {
    tagline: "Play fair. Give everything. Leave your mark.",
    uniAbout: "Yenepoya (Deemed to be University), Mangaluru is a multidisciplinary institution built on the belief that education should serve the community. Its YIASCM campus at Kulur brings arts, science, commerce and management together as one campus family.",
    links: [
      { label: "Home",     href: "loading.html" },
      { label: "About",    href: "home.html#about" },
      { label: "Rules",    href: "home.html#rules" },
      { label: "Events",   href: "events.html" },
      { label: "Sponsors", href: "home.html#sponsors" },
      { label: "Contact",  href: "home.html#contact" },
      { label: "Venue",    href: "home.html#venue" },
    ],
    contact: {
      email: "yenneethi2k2@example.com",
      address: ["The Yenepoya Institute of Arts, Science, Commerce & Management (YIASCM)", "Kulur, Mangaluru, Karnataka"],
    },
    socials: [
      { label: "Instagram", href: "#" },
    ],
  };

  const css = `
  #yn-footer{position:relative;z-index:5;overflow:hidden;padding:90px 0 0;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
    background:radial-gradient(60% 70% at 85% 0%,rgba(255,79,163,.22),transparent 70%),radial-gradient(50% 60% at 5% 100%,rgba(122,92,201,.3),transparent 70%),linear-gradient(180deg,#150e30,#0d0820)}
  #yn-footer::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,#ff4fa3,#ff9a6e,#ffc48a);box-shadow:0 0 18px rgba(255,79,163,.7)}
  #yn-footer a{text-decoration:none;color:inherit}
  .ynf-big{margin-bottom:64px;text-align:center;white-space:nowrap;font:400 clamp(64px,15.5vw,230px)/.9 "Bebas Neue",Impact,"Arial Narrow",sans-serif;letter-spacing:.04em;
    color:transparent;-webkit-text-stroke:1.5px rgba(255,255,255,.22);transform:skewX(-8deg);user-select:none}
  .ynf-year-suffix{color:#ff4fa3}
  .ynf-big .ynf-year-suffix{color:transparent;-webkit-text-stroke-color:rgba(255,79,163,.75)}
  .ynf-grid{width:min(1180px,92vw);margin:0 auto;display:grid;grid-template-columns:1.7fr .9fr 1.1fr;gap:40px}
  .ynf-brand{display:flex;align-items:center}
  .ynf-brand img{display:block;width:auto;height:72px;max-width:100%;object-fit:contain}
  .ynf-logos{display:flex;align-items:center;gap:22px;width:fit-content;max-width:100%}
  .ynf-logos img{display:block;object-fit:contain;filter:drop-shadow(0 0 12px rgba(255,255,255,.35))}
  .ynf-logos .ynf-yen{height:100px;width:auto;max-width:300px}
  .ynf-logos .ynf-aplus{height:110px;width:auto}
  .ynf-uni{margin-top:18px;max-width:400px;font-size:16px;line-height:1.75;color:rgba(255,255,255,.85)}
  .ynf-tag{margin-top:16px;max-width:300px;font-size:16px;line-height:1.7;color:rgba(255,255,255,.75)}
  #yn-footer h5{margin-bottom:18px;font:400 22px/1 "Bebas Neue",Impact,sans-serif;letter-spacing:.32em;color:#ff4fa3}
  .ynf-links{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:10px 18px}
  .ynf-links a{display:inline-block;font-size:16px;color:rgba(255,255,255,.8);transition:color .2s,transform .2s}
  .ynf-links a:hover{color:#ffc48a;transform:translateX(5px)}
  .ynf-contact p{font-size:16px;line-height:1.75;color:rgba(255,255,255,.8)}
  .ynf-contact a:hover{color:#ffc48a}
  .ynf-addr{margin-top:14px}
  .ynf-soc{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
  .ynf-soc a{padding:8px 22px;font:400 19px/1 "Bebas Neue",Impact,sans-serif;letter-spacing:.14em;color:#1b0f2e;
    background:linear-gradient(90deg,#ff4fa3,#ff9a6e,#ffc48a);clip-path:polygon(10px 0,100% 0,calc(100% - 10px) 100%,0 100%);transition:filter .2s,transform .2s}
  .ynf-soc a:hover{filter:brightness(1.12) drop-shadow(0 0 8px rgba(255,79,163,.8));transform:translateY(-3px)}
  .ynf-bar{width:min(1180px,92vw);margin:70px auto 0;padding:24px 0 28px;border-top:1px solid rgba(255,255,255,.12);
    display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;font-size:14px;color:rgba(255,255,255,.6)}
  .ynf-top{display:flex;align-items:center;gap:10px;padding:8px 18px;background:none;border:1px solid rgba(255,255,255,.35);border-radius:2px;cursor:pointer;
    font:400 18px/1 "Bebas Neue",Impact,sans-serif;letter-spacing:.2em;color:#fff;transition:border-color .2s,color .2s,background .2s}
  .ynf-top:hover{border-color:#ff4fa3;color:#ffc48a;background:rgba(255,79,163,.12)}
  .ynf-top svg{width:14px;height:14px}
  @media (max-width:780px){
    #yn-footer{padding-top:70px}
    .ynf-grid{grid-template-columns:1fr;gap:38px}
    .ynf-logos .ynf-yen{height:76px;max-width:220px}
    .ynf-logos .ynf-aplus{height:84px}
    .ynf-bar{flex-direction:column;align-items:flex-start}
  }`;

  const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);
  if (!document.querySelector('link[href*="Bebas"]')) {
    const font = document.createElement("link"); font.rel = "stylesheet";
    font.href = "https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap"; document.head.appendChild(font);
  }

  const f = document.createElement("footer"); f.id = "yn-footer"; f.setAttribute("data-nofire", "");
  f.innerHTML = `
    <div class="ynf-big" aria-hidden="true">YEN NEETHI 2K2<span class="ynf-year-suffix">VI</span></div>
    <div class="ynf-grid">
      <div>
        <div class="ynf-logos"><img class="ynf-yen" src="/assets/images/yenepoya_logo_V.svg" alt="Yenepoya"><img class="ynf-aplus" src="/assets/images/A+.svg" alt="A+"></div>
        <p class="ynf-uni">${FOOTER.uniAbout}</p>
      </div>
      <nav aria-label="Footer">
        <h5>EXPLORE</h5>
        <ul class="ynf-links">${FOOTER.links.map(l => `<li><a href="${l.href}">${l.label}</a></li>`).join("")}</ul>
      </nav>
      <div class="ynf-contact">
        <h5>REACH US</h5>
        <p><a href="mailto:${FOOTER.contact.email}">${FOOTER.contact.email}</a></p>
        <p class="ynf-addr">${FOOTER.contact.address.join("<br>")}</p>
        <div class="ynf-soc">${FOOTER.socials.map(s => `<a href="${s.href}" target="_blank" rel="noopener">${s.label}</a>`).join("")}</div>
      </div>
    </div>
    <div class="ynf-bar">
      <span>&copy; YEN NEETHI 2K2<span class="ynf-year-suffix">VI</span> &middot; Yenepoya, Mangaluru. All rights reserved.</span>
      <button class="ynf-top" type="button" aria-label="Back to top">TOP
        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 9l5-5 5 5"/></svg>
      </button>
    </div>`;
  document.body.appendChild(f);

  f.querySelector(".ynf-top").addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));
})();