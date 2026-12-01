/* events-data.js — ONE place to edit every event. Used by event.html and registration.html.
   Row format: [track, name, theme, minTeam, maxTeam, "Round 1|Round 2", "about", "rule 1|rule 2|rule 3"] */
(() => {
  const FEE = 150, CHAMPION_CORE = 4, CHAMPION_GENERAL = 3, MAX_PEOPLE = 12;
  const DATE = "15 Dec 2026 · Time TBA";
  const HERO = { n: "BIZ BYTE", t: "WHERE BUSINESS MEETS TECHNOLOGY" };
  const CONTACTS = [{ n: "EVENT COORDINATOR", p: "+91 00000 00000" }, { n: "STUDENT COORDINATOR", p: "+91 00000 00000" }];
  const tracks = {
    M: { name: "MANAGEMENT", code: "M", c: ["#ff4fa3", "#ff9a6e"] },
    T: { name: "TECHNICAL",  code: "T", c: ["#7a5cc9", "#ff4fa3"] },
    G: { name: "GENERAL",    code: "G", c: ["#ffa46e", "#ff4fa3"] },
  };
  const D = [
    ["T","IT MANAGER","MAFIA KING",1,1,"To be announced","One chair, one crown. Outthink every rival across rapid-fire tech rounds and prove you run this town.","Think fast and answer clean|No phones or AI tools during the rounds|Ties are broken by response time|The judges' decision is final"],
    ["T","CODING","CODE CITY",2,2,"To be announced","Two coders, one city to conquer. Crack timed programming challenges where speed and accuracy rule the streets.","C, C++, Java and Python are allowed|No internet or AI tools during the rounds|Ties are broken by submission time|The judges' decision is final"],
    ["T","PRODUCT LAUNGE","GRAND THEFT INOVATION",3,3,"To be announced","Steal the spotlight with an original product idea. Pitch the concept, the numbers and the lounge launch plan that takes over the market.","Ideas must be original and not already launched|Each team gets 4 minutes to pitch plus 2 minutes of questions|Slides are optional, 8 slides at most|Going over time costs marks"],
    ["T","Digital Art","Mission: Canvas",1,1,"To be announced","One artist, one blank canvas. Create a digital artwork on a theme revealed on the spot and let the screen do the talking.","Create only with the tools provided on the day|The theme is revealed on the spot|AI-generated images are not allowed|Submit before the deadline announced"],
    ["T","WEB DESIGNING","PIXEL PERFECT",2,2,"To be announced","Design a pixel-perfect web page from a theme revealed on the day. Layout, code quality and creativity are all on the scoreboard.","Only HTML, CSS and JavaScript are allowed|Ready-made templates are not allowed|The page must work on mobile and desktop|The judges' decision is final"],
    ["M","BMT","The Business Syndicate",2,2,"To be announced","Run your crew like a syndicate. Strategy, negotiation and street-smart business calls decide who controls the market.","The case is handed out on the day|Presentations are 5 minutes plus 3 minutes of questions|Plans are judged on logic, feasibility and clarity|The judges' decision is final"],
    ["M","Best Manager","The boss Mode",1,1,"To be announced","Step into the boss mode. Handle pressure tests, people problems and on-the-spot decisions like a true manager.","This is a solo event|Tasks are revealed round by round on the day|Mobile phones are not allowed during the rounds|The judges' decision is final"],
    ["M","Finance","Mission Millions",2,2,"To be announced","Chase the millions. Crack finance cases, read the numbers right and make every rupee work for your crew.","The case is handed out on the day|Calculators are allowed, phones are not|Presentations are 5 minutes plus 3 minutes of questions|The judges' decision is final"],
    ["M","HR & Marketing","People & Profits",3,3,"To be announced","Hire smart, sell smarter. Handle people challenges and marketing tasks that test both heart and hustle.","The brief is revealed on the spot with 20 minutes to prepare|Acts and pitches must stay within the announced time|All members must take part on stage|The judges' decision is final"],
    ["M","Business pitch","The big deal",2,2,"To be announced","Close the big deal. Pitch an original business idea to a panel of judges and defend your numbers under fire.","Ideas must be original and not already launched|Each team gets 3 minutes to pitch and 2 minutes for questions|Slides are optional, 8 slides at most|Going over time costs marks"],
    ["G","BRAND RANGOLI","BRAND MOSSAIC",4,4,"To be announced","Turn brands into art. Build a rangoli-style mosaic around a brand theme handed to you on the spot.","The theme is allotted on the day|Bring your own colours and material|Teams get the announced time to finish|No vulgar or offensive content"],
    ["G","TREASURE HUNT","THE LOST HEIST",4,4,"To be announced","The city hides a treasure and every crew wants it. Solve the riddles, chase the trail and claim the heist.","Teams must stay together at every checkpoint|Follow only the official clue trail|Damaging campus property means disqualification|The fastest crew to finish wins"],
    ["G","E-Sports","Vice City Clash",4,4,"To be announced","Squad up for the Vice City Clash. Battle through knockouts and fight your way to the final showdown.","Bring your own devices and chargers|Cheating or hacks mean instant disqualification|Match schedule is shared on the day|The referee's decision is final"],
    ["G","Quiz","Mind Mafiya",2,2,"To be announced","The Mind Mafiya runs this town's trivia. Answer across rounds of general, tech and business questions.","Teams of 2 only|No mobile phones during the rounds|Quizmaster's decision is final|Ties are broken by a sudden-death round"],
    ["G","Corporate Walk","Vice vogue",6,6,"To be announced","Own the runway in Vice vogue. A themed corporate walk judged on concept, styling and stage presence.","The theme is announced before the event|The walk must stay within 6 minutes|Costumes must be decent and safe to walk in|The judges' decision is final"],
    ["G","Reels Making","Wanted Frames",3,3,"To be announced","Shoot the most wanted frames. Create a short reel on a theme revealed on the day and let the views roll in.","Reels must be 90 seconds or shorter|Content must be original and shot during the event|Submit before the deadline announced|No vulgar or offensive content"],
  ];
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const count = {};
  const events = D.map(([tr, n, t, min, max, rounds, about, rules]) => {
    count[tr] = (count[tr] || 0) + 1;
    return { id: slug(n), track: tr, code: tr + "-" + String(count[tr]).padStart(2, "0"), n, t, min, max,
      type: max === 1 ? "Individual" : min === 1 ? "Individual or Group" : "Group",
      cap: min === max ? String(max) : min + " to " + max,
      rounds: rounds.split("|"), about, rules: rules.split("|"), date: DATE, contacts: CONTACTS, c: tracks[tr].c };
  });
  function eventScene(event) {
    let seed = [...event.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7);
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const [accent, warm] = tracks[event.track].c;
    const sunX = Math.round(100 + random() * 440), sunY = Math.round(70 + random() * 70);
    const sunR = Math.round(35 + random() * 32);
    const buildings = [];
    for (let x = -8; x < 650;) {
      const width = Math.round(28 + random() * 52), height = Math.round(55 + random() * 115);
      const top = 260 - height, shade = random() > .5 ? "#17102d" : "#211333";
      buildings.push(`<path d="M${x} 260V${top}h${width}v${height}Z" fill="${shade}"/>`);
      for (let wy = top + 12; wy < 248; wy += 17) {
        for (let wx = x + 7; wx < x + width - 5; wx += 13) {
          if (random() > .48) buildings.push(`<rect x="${wx}" y="${wy}" width="4" height="7" fill="${random() > .55 ? warm : accent}" opacity=".72"/>`);
        }
      }
      x += width - 2;
    }
    const palm = (x, y, scale) => `<g transform="translate(${x} ${y}) scale(${scale})" fill="#100c24" stroke="#100c24" stroke-linecap="round" stroke-width="5"><path d="M0 0Q-2-26 3-51"/><path d="M2-49Q-17-64-31-59Q-18-49-2-44M2-49Q-9-72-23-76Q-14-61 1-46M3-51Q3-76 15-84Q15-66 5-48M3-50Q23-68 38-64Q27-52 5-46M2-49Q26-53 34-42Q19-42 2-45"/></g>`;
    const palms = [palm(70, 312, .9), palm(566, 310, 1.05)].join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#21102f"/><stop offset=".46" stop-color="${accent}"/><stop offset=".72" stop-color="${warm}"/><stop offset="1" stop-color="#402044"/></linearGradient><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#100c24" stop-opacity=".08"/><stop offset="1" stop-color="#100c24" stop-opacity=".9"/></linearGradient></defs><rect width="640" height="360" fill="url(#sky)"/><circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="#ffc48a" opacity=".8"/><path d="M0 210Q160 168 320 214T640 204V300H0Z" fill="#361638" opacity=".5"/>${buildings.join("")}<path d="M0 260H640V360H0Z" fill="#100c24"/><path d="M250 260L390 260 555 360H85Z" fill="#21152d"/><path d="M311 270L318 270 296 360 282 360ZM326 270L333 270 360 360 346 360Z" fill="${warm}" opacity=".72"/><path d="M0 315H640" stroke="${accent}" stroke-opacity=".45" stroke-width="2"/>${palms}<rect width="640" height="360" fill="url(#shade)"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
  window.YN = { fee: FEE, championCore: CHAMPION_CORE, championGeneral: CHAMPION_GENERAL, maxPeople: MAX_PEOPLE, tracks, events, slug, eventScene, hero: HERO,
    organiserEmail: "yenneethi2k2@example.com" };
})();