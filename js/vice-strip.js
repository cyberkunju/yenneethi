(function () {
  'use strict';

  var THREE_ = window.THREE;
  var EV = window.YN.events;
  var TRACKS = window.YN.tracks;
  var N = EV.length;

  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var damp = function (a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); };
  var pad = function (n) { return String(n).padStart(2, '0'); };

  // --- Loader UI ---
  var loaderEl = document.getElementById('loader');
  var lfillEl = document.getElementById('lfill');
  var lmsgEl = document.getElementById('lmsg');
  var loadPct = 8, loaderDone = false, bootT0 = performance.now();
  function setLoadProgress(pct) {
    loadPct = Math.min(100, Math.max(loadPct, Math.round(pct)));
    if (lfillEl) lfillEl.style.width = loadPct + '%';
    if (lmsgEl) lmsgEl.textContent = loadPct >= 100 ? 'READY' : 'LOADING  ' + loadPct + '%';
  }
  // Rotating loading-screen tips, Rockstar style
  (function bootTips() {
    var el = document.getElementById('bootTip');
    if (!el) return;
    var tips = [
      'Scroll or hold W to cruise. The Ferrari brakes on its own at every mission hub.',
      'Press N to jump to the next hub, or pick a number on the right-hand rail.',
      'Drag to look around. Press C to switch between chase, low, cockpit and chopper cams.',
      'Every hub carries the full brief: theme, team size and rules. Register straight from the card.',
      'Visit all 16 hubs before the finish line to earn the gold medal.'
    ];
    var k = 0;
    setInterval(function () {
      if (loaderEl.classList.contains('done')) return;
      el.style.opacity = '0';
      setTimeout(function () { k = (k + 1) % tips.length; el.textContent = tips[k]; el.style.opacity = '1'; }, 450);
    }, 5200);
  })();
  function bumpLoadProgress(delta) {
    setLoadProgress(Math.min(95, loadPct + delta));
  }

  var DISTRICTS = [
    'OCEAN DRIVE', 'VICE BEACH', 'WASHINGTON BEACH', 'STARFISH CAUSEWAY',
    'LITTLE CUBA', 'VICE PORT', 'DOWNTOWN VICE', 'CORAL GABLES',
    'NEON MILE', 'WYNWOOD STRIP', 'VICEWOOD PEAK', 'VICE MARINA',
    'PALM HEIGHTS', 'BAYSHORE MALL', 'STARLIGHT PLAZA', 'VICE PORT SOUTH'
  ].slice(0, N);

  // --- Spline Boulevard Route ---
  var WAYPOINTS = [
    [0, 0, 0], [0, 0, -78], [34, 0, -134], [106, 0, -148],
    [154, 0, -192], [146, 0, -276], [88, 0, -324], [14, 0, -334],
    [-42, 0, -378], [-46, 0, -456], [-12, 0, -520], [12, 0, -580]
  ].map(function (p) { return new THREE_.Vector3(p[0], p[1], p[2]); });

  var curve = new THREE_.CatmullRomCurve3(WAYPOINTS, false, 'catmullrom', 0.38);
  var LENGTH = curve.getLength();
  var SAMPLE_COUNT = 320;
  var ROAD_SAMPLES = [];
  for (var si = 0; si <= SAMPLE_COUNT; si++) {
    var stT = si / SAMPLE_COUNT;
    var sPos = curve.getPointAt(stT);
    var sTan = curve.getTangentAt(stT);
    sTan.y = 0;
    sTan.normalize();
    var sRight = new THREE_.Vector3(-sTan.z, 0, sTan.x).normalize();
    ROAD_SAMPLES.push({ t: stT, s: stT * LENGTH, pos: sPos, tan: sTan, right: sRight });
  }

  function nearestRoad(x, z) {
    var best = ROAD_SAMPLES[0], bd = Infinity;
    for (var i = 0; i < ROAD_SAMPLES.length; i++) {
      var s = ROAD_SAMPLES[i];
      var dx = x - s.pos.x, dz = z - s.pos.z;
      var d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; best = s; }
    }
    return { sample: best, dist: Math.sqrt(bd) };
  }

  function roadSideOffset(x, z) {
    var nr = nearestRoad(x, z);
    var dx = x - nr.sample.pos.x, dz = z - nr.sample.pos.z;
    return { dist: nr.dist, lat: dx * nr.sample.right.x + dz * nr.sample.right.z, sample: nr.sample };
  }

  // Event Hub Stations
  var stations = EV.map(function (_, i) {
    var tt = (i + 1) / (N + 1);
    var p = curve.getPointAt(tt);
    var tan = curve.getTangentAt(tt);
    tan.y = 0; tan.normalize();
    var right = new THREE_.Vector3(-tan.z, 0, tan.x).normalize();
    var side = i % 2 ? 1 : -1;
    var plazaDist = 16.5;
    var x = p.x + right.x * side * plazaDist;
    var z = p.z + right.z * side * plazaDist;
    var yaw = Math.atan2(-right.x * side, -right.z * side);
    var stopLat = side * 3.5;
    var stopCenter = new THREE_.Vector3(p.x + right.x * stopLat, 0, p.z + right.z * stopLat);
    return {
      idx: i,
      t: tt,
      stopS: tt * LENGTH,
      stopLat: stopLat,
      side: side,
      yaw: yaw,
      right: right,
      tan: tan,
      roadCenter: p.clone(),
      stopCenter: stopCenter,
      pos: new THREE_.Vector3(x, 0.16, z)
    };
  });

  // --- Renderer, Scene & Post-Processing ---
  var holder = document.getElementById('scene');
  var wantsComposer = !!(THREE_.EffectComposer && THREE_.RenderPass && THREE_.UnrealBloomPass && THREE_.ShaderPass);
  var ren = new THREE_.WebGLRenderer({ antialias: !wantsComposer, powerPreference: 'high-performance', stencil: false });
  ren.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  ren.setSize(window.innerWidth, window.innerHeight);
  ren.shadowMap.enabled = true;
  ren.shadowMap.type = THREE_.PCFShadowMap;
  ren.outputEncoding = THREE_.sRGBEncoding;
  ren.toneMapping = THREE_.ACESFilmicToneMapping;
  ren.toneMappingExposure = 1.05;
  holder.appendChild(ren.domElement);

  var maxAniso = Math.min(4, ren.capabilities.getMaxAnisotropy ? ren.capabilities.getMaxAnisotropy() : 4);
  var scene = new THREE_.Scene();
  scene.background = new THREE_.Color(0x180e24);
  scene.fog = new THREE_.FogExp2(0x1f142c, 0.0024);

  var cam3 = new THREE_.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 1100);

  // Post-processing Composer with HDR RenderTarget + ACES Output Pass
  var useComposer = !!(THREE_.EffectComposer && THREE_.RenderPass && THREE_.UnrealBloomPass && THREE_.ShaderPass);
  var composer = null, bloomPass = null, outputPass = null;
  // Final pass: exposure -> fitted ACES (RRT+ODT, keeps saturated reds from skewing pink) ->
  // trailer grade (split tone, contrast, saturation) -> gentle lens CA, vignette and film grain.
  var ACESOutputShader = {
    uniforms: {
      tDiffuse: { value: null },
      exposure: { value: 1.0 },
      resolution: { value: new THREE_.Vector2(1280, 720) },
      time: { value: 0 },
      grade: { value: 1.0 },
      dusk: { value: 0 },
      vignette: { value: 0.32 }
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tDiffuse;',
      'uniform float exposure;',
      'uniform vec2 resolution;',
      'uniform float time;',
      'uniform float grade;',
      'uniform float dusk;',
      'uniform float vignette;',
      'varying vec2 vUv;',
      'const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);',
      'const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);',
      'vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }',
      'vec3 aces(vec3 c){ c = ACESIn * c; c = RRTAndODTFit(c); c = ACESOut * c; return clamp(c, 0.0, 1.0); }',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
      // NaN/Inf guard that survives ANGLE/D3D optimisation (x == x can be folded to true there)
      'vec3 safe(vec3 c){ c = clamp(c, vec3(0.0), vec3(6.0e4)); float s = c.r + c.g + c.b; return (s >= 0.0 && s < 1.8e5) ? c : vec3(0.0); }',
      'void main(){',
      '  vec2 cuv = vUv - 0.5;',
      '  float r2 = dot(cuv, cuv);',
      '  vec2 ca = cuv * r2 * 0.0065;',
      '  vec3 hdr = vec3(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b);',
      '  hdr = safe(hdr) * exposure;',
      '  vec3 col = aces(hdr);',
      '  col = pow(col, vec3(1.0 / 2.2));',
      // Leonida trailer grade: teal-violet shadows, peach highlights, lifted saturation, soft S-curve
      '  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));',
      '  vec3 sh = mix(vec3(0.93, 0.97, 1.10), vec3(0.90, 0.92, 1.16), dusk);',
      '  vec3 hi = mix(vec3(1.06, 1.00, 0.92), vec3(1.04, 0.97, 0.98), dusk);',
      '  vec3 g = col * mix(sh, hi, smoothstep(0.05, 0.75, l));',
      '  g = mix(vec3(l), g, 1.14);',
      '  g = mix(g, g * g * (3.0 - 2.0 * g), 0.28);',
      '  col = mix(col, clamp(g, 0.0, 1.0), grade);',
      '  float vig = smoothstep(0.85, 0.18, r2 * 1.55);',
      '  col *= mix(1.0 - vignette, 1.0, vig);',
      '  col += (hash(vUv * resolution + fract(time) * 91.7) - 0.5) * 0.026;',
      '  gl_FragColor = vec4(col, 1.0);',
      '}'
    ].join('\n')
  };

  if (useComposer) {
    try {
      var canHalf = ren.capabilities.isWebGL2 || ren.extensions.get('EXT_color_buffer_half_float');
      var rtSize = ren.getDrawingBufferSize(new THREE_.Vector2());
      var rt = new THREE_.WebGLRenderTarget(rtSize.x, rtSize.y, {
        minFilter: THREE_.LinearFilter,
        magFilter: THREE_.LinearFilter,
        format: THREE_.RGBAFormat,
        type: canHalf ? THREE_.HalfFloatType : THREE_.UnsignedByteType
      });
      composer = new THREE_.EffectComposer(ren, rt);
      composer.setSize(window.innerWidth, window.innerHeight);
      composer.setPixelRatio(ren.getPixelRatio());
      composer.addPass(new THREE_.RenderPass(scene, cam3));
      bloomPass = new THREE_.UnrealBloomPass(
        new THREE_.Vector2(window.innerWidth, window.innerHeight),
        0.34, // subtle cinematic halation
        0.55,
        0.92  // only true bright emissives / specular highlights bloom
      );
      composer.addPass(bloomPass);
      outputPass = new THREE_.ShaderPass(ACESOutputShader);
      outputPass.renderToScreen = true;
      composer.addPass(outputPass);
      // RenderPass handles linear scene; OutputPass performs ACES + sRGB gamma once at the end
      ren.toneMapping = THREE_.NoToneMapping;
      ren.outputEncoding = THREE_.LinearEncoding;
    } catch (e) {
      useComposer = false;
      composer = null;
    }
  }

  // --- Atmospheric Sky Dome + Real HDRI Environment Reflections ---
  var sunDir = new THREE_.Vector3(-0.62, 0.14, -0.77).normalize();
  // Golden-hour Leonida sky. Palette is authored in display (sRGB) space and converted to
  // linear when it feeds the HDR composer, so ACES + gamma in the output pass don't wash it out.
  // `dusk` (0..1) blends sunset -> blue hour for the finale.
  var skyUniforms = {
    sunDir: { value: sunDir.clone() },
    time: { value: 0 },
    dusk: { value: 0 },
    linearOut: { value: useComposer ? 1 : 0 }
  };
  var skyMat = new THREE_.ShaderMaterial({
    side: THREE_.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec3 vDir;',
      'uniform vec3 sunDir;',
      'uniform float time;',
      'uniform float dusk;',
      'uniform float linearOut;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }',
      'float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }',
      'float fbm(vec2 p){ float v = 0.0; float a = 0.5; for(int i=0;i<5;i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }',
      'void main(){',
      '  vec3 d = normalize(vDir);',
      '  float h = clamp(d.y, -0.2, 1.0);',
      '  float hp = max(h, 0.0);',
      '  vec3 sd = normalize(sunDir);',
      '  float sunDot = max(dot(d, sd), 0.0);',
      '  float az = pow(max(dot(normalize(vec2(d.x, d.z) + 1e-4), normalize(vec2(sd.x, sd.z))), 0.0), 2.0);',
      // sunset palette (GTA VI numeral: dusk blue -> orchid -> flamingo -> coral -> tangerine -> amber)
      '  vec3 zen = mix(vec3(0.17, 0.20, 0.45), vec3(0.04, 0.06, 0.16), dusk);',
      '  vec3 upper = mix(vec3(0.42, 0.27, 0.62), vec3(0.12, 0.12, 0.30), dusk);',
      '  vec3 mid = mix(vec3(0.80, 0.33, 0.58), vec3(0.36, 0.20, 0.42), dusk);',
      '  vec3 low = mix(vec3(0.99, 0.52, 0.42), vec3(0.78, 0.36, 0.36), dusk);',
      '  vec3 hor = mix(vec3(1.00, 0.70, 0.40), vec3(0.95, 0.52, 0.34), dusk);',
      '  vec3 col = mix(hor, low, smoothstep(0.0, 0.05, hp));',
      '  col = mix(col, mid, smoothstep(0.04, 0.16, hp));',
      '  col = mix(col, upper, smoothstep(0.13, 0.36, hp));',
      '  col = mix(col, zen, smoothstep(0.32, 0.85, hp));',
      // the sunward half of the sky burns warmer, the opposite side cools to violet
      '  col = mix(col * vec3(0.78, 0.80, 1.05), col * vec3(1.08, 0.98, 0.9), az);',
      '  col += vec3(1.0, 0.50, 0.22) * pow(sunDot, 6.0) * (0.55 - 0.3 * dusk);',
      '  col += vec3(1.0, 0.72, 0.42) * pow(sunDot, 60.0) * (0.9 - 0.6 * dusk);',
      '  if(h > 0.005){',
      '    vec2 cuv = d.xz / (h + 0.12) * 1.6 + vec2(time * 0.003, time * 0.0015);',
      '    float cl = fbm(cuv);',
      '    float cl2 = fbm(cuv * 3.1 + 7.0);',
      '    float mask = smoothstep(0.48, 0.80, cl * 0.8 + cl2 * 0.3) * smoothstep(0.005, 0.09, h) * (1.0 - smoothstep(0.12, 0.62, h));',
      '    vec3 rim = mix(vec3(1.0, 0.62, 0.38), vec3(0.85, 0.42, 0.42), dusk);',
      '    vec3 cloudLit = mix(vec3(0.36, 0.20, 0.42) * (1.0 - 0.5 * dusk), rim, pow(sunDot, 3.0) * 0.9 + az * 0.25);',
      '    col = mix(col, cloudLit, mask * 0.78);',
      '  }',
      '  col = mix(col, hor * 0.55, 1.0 - smoothstep(-0.2, 0.0, h));',
      '  vec3 lin = pow(max(col, vec3(0.0)), vec3(2.2));',
      // HDR sun disk: only this (and real emissives) should cross the bloom threshold
      '  lin += vec3(6.0, 4.2, 2.6) * smoothstep(0.9993, 0.9998, sunDot) * (1.0 - 0.85 * dusk);',
      '  lin += vec3(1.2, 0.55, 0.22) * pow(sunDot, 700.0) * (1.0 - dusk);',
      '  gl_FragColor = vec4(linearOut > 0.5 ? lin : pow(lin, vec3(1.0 / 2.2)), 1.0);',
      '}'
    ].join('\n')
  });
  var skyMesh = new THREE_.Mesh(new THREE_.SphereGeometry(980, 48, 24), skyMat);
  scene.add(skyMesh);

  // PMREM Environment Map from Real Poly Haven HDRI (plus immediate procedural fallback)
  var pmrem = new THREE_.PMREMGenerator(ren);

  // Image-based lighting is baked from the SAME sky the player sees (plus a warm ground bounce),
  // so reflections, ambient and the visible sky always agree. The old sunset HDRI carried a
  // ~1000x sun that PMREM smeared into the diffuse mips and lifted every surface to grey.
  // The equirect is painted on the CPU with the sky shader's palette (r128's PMREM.fromScene
  // produced Inf texels on ANGLE/D3D11, which the bloom chain then smeared over the frame).
  var envCanvas = document.createElement('canvas');
  envCanvas.width = 256; envCanvas.height = 128;
  var envTex = new THREE_.CanvasTexture(envCanvas);
  envTex.mapping = THREE_.EquirectangularReflectionMapping;
  envTex.encoding = THREE_.sRGBEncoding;
  var envRT = null;
  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function sstep(e0, e1, x) { var t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function paintEnvironment(dusk) {
    var W = envCanvas.width, H = envCanvas.height, g = envCanvas.getContext('2d');
    var img = g.createImageData(W, H), px = img.data;
    var zen = mixc([0.17, 0.20, 0.45], [0.04, 0.06, 0.16], dusk), upper = mixc([0.42, 0.27, 0.62], [0.12, 0.12, 0.30], dusk);
    var mid = mixc([0.80, 0.33, 0.58], [0.36, 0.20, 0.42], dusk), low = mixc([0.99, 0.52, 0.42], [0.78, 0.36, 0.36], dusk);
    var hor = mixc([1.0, 0.70, 0.40], [0.95, 0.52, 0.34], dusk);
    var sdx = sunDir.x, sdy = sunDir.y, sdz = sunDir.z, sl = Math.hypot(sdx, sdz);
    for (var y = 0; y < H; y++) {
      var phi = (y + 0.5) / H * Math.PI, dy = Math.cos(phi), rr = Math.sin(phi);
      for (var x = 0; x < W; x++) {
        // three.js equirect convention: u = atan(dir.z, dir.x) / 2pi + 0.5
        var th = ((x + 0.5) / W - 0.5) * Math.PI * 2, dx = Math.cos(th) * rr, dz = Math.sin(th) * rr;
        var c;
        if (dy >= 0) {
          var hp = dy;
          c = mixc(hor, low, sstep(0.0, 0.05, hp)); c = mixc(c, mid, sstep(0.04, 0.16, hp));
          c = mixc(c, upper, sstep(0.13, 0.36, hp)); c = mixc(c, zen, sstep(0.32, 0.85, hp));
          var hl = Math.hypot(dx, dz) || 1, az = Math.max(0, (dx * sdx + dz * sdz) / (hl * sl)); az *= az;
          var k = [0.78 + 0.30 * az, 0.80 + 0.18 * az, 1.05 - 0.15 * az];
          c = [c[0] * k[0], c[1] * k[1], c[2] * k[2]];
          var sd = Math.max(0, dx * sdx + dy * sdy + dz * sdz);
          var s6 = Math.pow(sd, 6) * (0.55 - 0.3 * dusk), s60 = Math.pow(sd, 60) * (1.6 - 1.2 * dusk);
          c = [c[0] + s6 + s60, c[1] + s6 * 0.5 + s60 * 0.72, c[2] + s6 * 0.22 + s60 * 0.42];
        } else {
          // warm asphalt / sand bounce below the horizon
          var gk = sstep(0, -0.25, dy);
          c = mixc([hor[0] * 0.5, hor[1] * 0.42, hor[2] * 0.4], [0.16, 0.12, 0.12], gk);
        }
        var o = (y * W + x) * 4;
        px[o] = clamp(c[0], 0, 1) * 255; px[o + 1] = clamp(c[1], 0, 1) * 255; px[o + 2] = clamp(c[2], 0, 1) * 255; px[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    envTex.needsUpdate = true;
  }
  function rebuildEnvironment(dusk) {
    paintEnvironment(dusk || 0);
    var next = pmrem.fromEquirectangular(envTex);
    scene.environment = next.texture;
    if (envRT) envRT.dispose();
    envRT = next;
  }
  rebuildEnvironment(0);

  // --- Realistic Lighting Rig ---
  var hemiLight = new THREE_.HemisphereLight(0x9c86d0, 0x3a2626, 0.38);
  scene.add(hemiLight);

  var sunLight = new THREE_.DirectionalLight(0xffb582, 1.45);
  sunLight.position.set(-180, 72, -260);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 200;
  sunLight.shadow.camera.left = -55;
  sunLight.shadow.camera.right = 55;
  sunLight.shadow.camera.top = 55;
  sunLight.shadow.camera.bottom = -55;
  scene.add(sunLight);
  scene.add(sunLight.target);

  var fillRimLight = new THREE_.DirectionalLight(0x7ca2ff, 0.42);
  fillRimLight.position.set(160, 85, 140);
  scene.add(fillRimLight);

  // Dynamic pooled streetlamp PointLights that follow nearest lamps to camera
  var lampPoolLights = [];
  for (var lp = 0; lp < 2; lp++) {
    var pl = new THREE_.PointLight(0xffc98a, 1.4, 34, 1.6);
    scene.add(pl);
    lampPoolLights.push(pl);
  }
  var lampPositions = [];

  // --- PBR Texture Loader Helper ---
  var texLoader = new THREE_.TextureLoader();
  function loadPBR(name, rx, ry, opts) {
    opts = opts || {};
    function cfg(t, isColor) {
      t.wrapS = t.wrapT = THREE_.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = maxAniso;
      if (isColor) t.encoding = THREE_.sRGBEncoding;
      return t;
    }
    var diff = cfg(texLoader.load('assets/textures/pbr/' + name + '_Diffuse.jpg'), true);
    var norm = cfg(texLoader.load('assets/textures/pbr/' + name + '_nor_gl.jpg'), false);
    var rough = cfg(texLoader.load('assets/textures/pbr/' + name + '_Rough.jpg'), false);
    return new THREE_.MeshStandardMaterial(Object.assign({
      map: diff,
      normalMap: norm,
      normalScale: new THREE_.Vector2(opts.normScale || 0.9, opts.normScale || 0.9),
      roughnessMap: rough,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.9,
      metalness: opts.metalness !== undefined ? opts.metalness : 0.05,
      envMapIntensity: opts.envMapIntensity !== undefined ? opts.envMapIntensity : 0.85
    }, opts.extra || {}));
  }

  function softGlowTex(inner, mid) {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d');
    var r = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    r.addColorStop(0, inner);
    r.addColorStop(0.45, mid);
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    var t = new THREE_.CanvasTexture(c);
    t.encoding = THREE_.sRGBEncoding;
    return t;
  }
  var lampPoolDecalTex = softGlowTex('rgba(255,214,155,0.45)', 'rgba(255,176,95,0.14)');
  var contactShadowTex = softGlowTex('rgba(0,0,0,0.88)', 'rgba(0,0,0,0.42)');

  // PBR Materials
  var asphaltMat = loadPBR('asphalt_04', 2, 72, {
    roughness: 0.62,
    metalness: 0.12,
    normScale: 0.75,
    envMapIntensity: 1.25,
    extra: { color: new THREE_.Color(0x565762) }
  });
  var sidewalkMat = loadPBR('concrete_pavers', 2.2, 110, {
    roughness: 0.86,
    metalness: 0.05,
    normScale: 0.95,
    envMapIntensity: 0.75,
    extra: { color: new THREE_.Color(0x9a948c) }
  });
  var concreteTrimMat = loadPBR('concrete_wall_006', 2, 2, {
    roughness: 0.88,
    metalness: 0.04,
    extra: { color: new THREE_.Color(0x9e988e) }
  });
  var concretePlazaMat = loadPBR('concrete_floor_02', 3, 3, {
    roughness: 0.68,
    metalness: 0.08,
    envMapIntensity: 0.95,
    extra: { color: new THREE_.Color(0x88838c) }
  });
  var sandMat = loadPBR('coast_sand_01', 14, 48, {
    roughness: 0.95,
    metalness: 0.02,
    normScale: 1.1,
    extra: { color: new THREE_.Color(0xbda286) }
  });
  var palmBarkMat = loadPBR('palm_bark', 1, 3, {
    roughness: 0.96,
    metalness: 0.02,
    normScale: 1.25,
    extra: { color: new THREE_.Color(0x8c765c) }
  });
  var darkSteelMat = new THREE_.MeshStandardMaterial({
    color: 0x1e222e, roughness: 0.34, metalness: 0.85, envMapIntensity: 1.3
  });
  var brushedAluMat = new THREE_.MeshStandardMaterial({
    color: 0xbac4d4, roughness: 0.28, metalness: 0.88, envMapIntensity: 1.4
  });

  // --- Ribbon Geometry Helper ---
  function buildRibbonGeo(offA, offB, yA, yB, steps, uvScaleX, uvScaleY) {
    var pos = [], uv2 = [], ix = [];
    for (var i = 0; i <= steps; i++) {
      var tt = i / steps;
      var p = curve.getPointAt(tt);
      var tn = curve.getTangentAt(Math.min(tt, 0.999));
      tn.y = 0; tn.normalize();
      var rx = -tn.z, rz = tn.x;
      pos.push(p.x + rx * offA, yA, p.z + rz * offA, p.x + rx * offB, yB, p.z + rz * offB);
      uv2.push(0, tt * uvScaleY, uvScaleX, tt * uvScaleY);
      if (i < steps) {
        var a = i * 2;
        ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    var g = new THREE_.BufferGeometry();
    g.setAttribute('position', new THREE_.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE_.Float32BufferAttribute(uv2, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  }

  function addRibbon(offA, offB, yA, yB, mat, steps, uvX, uvY, receiveShadow) {
    var m = new THREE_.Mesh(buildRibbonGeo(offA, offB, yA, yB, steps || 260, uvX || 1, uvY || 1), mat);
    m.receiveShadow = receiveShadow !== false;
    scene.add(m);
    return m;
  }

  // --- Terrain, Beach, Seawall, Real THREE.Water Ocean ---
  var inlandGround = new THREE_.Mesh(
    new THREE_.PlaneGeometry(710, 1050), // x -40..670: stops at the beach so it never covers the surf and ocean
    loadPBR('concrete_floor_02', 150, 220, { normScale: 0.6, roughness: 1.0, envMapIntensity: 0.5, extra: { color: 0x5a5560 } })
  );
  inlandGround.rotation.x = -Math.PI / 2;
  inlandGround.position.set(315, -0.08, -290);
  inlandGround.receiveShadow = true;
  scene.add(inlandGround);

  // Sloped Sandy Beach along the Western Coastal Edge
  (function buildBeach() {
    var geo = new THREE_.PlaneGeometry(240, 1020, 24, 40);
    geo.rotateX(-Math.PI / 2);
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var lx = p.getX(i); // local -120..+120, centered at x = -130
      var wx = lx - 130;
      var tCoast = clamp((-58 - wx) / 110, 0, 1);
      var y = lerp(0.05, -2.6, Math.pow(tCoast, 1.15));
      p.setY(i, y);
    }
    geo.computeVertexNormals();
    var beach = new THREE_.Mesh(geo, sandMat);
    beach.position.set(-130, 0, -290);
    beach.receiveShadow = true;
    scene.add(beach);
  })();

  // Real Animated Reflective Ocean (THREE.Water)
  var water = null;
  (function buildOcean() {
    var waterNormals = texLoader.load('assets/textures/waternormals.jpg', function (tex) {
      tex.wrapS = tex.wrapT = THREE_.RepeatWrapping;
    });
    if (THREE_.Water) {
      water = new THREE_.Water(new THREE_.PlaneGeometry(780, 1200), {
        textureWidth: 256,
        textureHeight: 256,
        waterNormals: waterNormals,
        sunDirection: sunDir.clone(),
        sunColor: 0xffa86a,
        waterColor: 0x07243b,
        distortionScale: 2.8,
        fog: true
      });
      water.rotation.x = -Math.PI / 2;
      water.position.set(-455, -0.55, -290);
      scene.add(water);
    } else {
      var fallbackWater = new THREE_.Mesh(
        new THREE_.PlaneGeometry(780, 1200),
        new THREE_.MeshStandardMaterial({ color: 0x092b45, roughness: 0.14, metalness: 0.72, envMapIntensity: 1.5 })
      );
      fallbackWater.rotation.x = -Math.PI / 2;
      fallbackWater.position.set(-455, -0.55, -290);
      scene.add(fallbackWater);
    }
  })();

  // Offshore Moored Luxury Yachts & Sailboats
  var yachts = [];
  (function buildYachts() {
    var hullWhite = new THREE_.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.22, metalness: 0.15, envMapIntensity: 1.3 });
    var teakMat = new THREE_.MeshStandardMaterial({ color: 0x7a5233, roughness: 0.75 });
    var tintGlass = new THREE_.MeshStandardMaterial({ color: 0x0d1824, roughness: 0.08, metalness: 0.2, envMapIntensity: 1.7 });
    var warmCabin = new THREE_.MeshBasicMaterial({ color: 0xffd596 });
    var navRed = new THREE_.MeshBasicMaterial({ color: 0xff2b44 });
    var navGreen = new THREE_.MeshBasicMaterial({ color: 0x2cff92 });
    var spots = [[-138, -88, 0.25], [-164, -210, -0.15], [-152, -360, 0.32], [-185, -490, -0.22]];
    spots.forEach(function (sp, idx) {
      var y = new THREE_.Group();
      var hull = new THREE_.Mesh(new THREE_.BoxGeometry(4.2, 1.8, 14.5), hullWhite);
      hull.position.y = 0.6; y.add(hull);
      var bow = new THREE_.Mesh(new THREE_.ConeGeometry(2.2, 4.4, 4), hullWhite);
      bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 0.85, 0.6); bow.position.set(0, 0.7, -9.0); y.add(bow);
      var deck = new THREE_.Mesh(new THREE_.BoxGeometry(3.8, 0.2, 13.6), teakMat);
      deck.position.y = 1.55; y.add(deck);
      var cabin = new THREE_.Mesh(new THREE_.BoxGeometry(3.1, 1.45, 7.6), hullWhite);
      cabin.position.set(0, 2.35, 0.6); y.add(cabin);
      var bridge = new THREE_.Mesh(new THREE_.BoxGeometry(3.18, 0.7, 3.6), tintGlass);
      bridge.position.set(0, 2.55, -1.6); y.add(bridge);
      var fly = new THREE_.Mesh(new THREE_.BoxGeometry(2.6, 0.8, 4.4), hullWhite);
      fly.position.set(0, 3.4, 1.2); y.add(fly);
      var winStrip = new THREE_.Mesh(new THREE_.BoxGeometry(3.16, 0.35, 2.8), warmCabin);
      winStrip.position.set(0, 2.15, 2.2); y.add(winStrip);
      var mast = new THREE_.Mesh(new THREE_.CylinderGeometry(0.06, 0.1, 3.2, 8), brushedAluMat);
      mast.position.set(0, 5.0, 1.5); y.add(mast);
      var beacon = new THREE_.Mesh(new THREE_.SphereGeometry(0.14, 8, 8), idx % 2 ? navRed : navGreen);
      beacon.position.set(0, 6.6, 1.5); y.add(beacon);
      y.position.set(sp[0], -0.5, sp[1]);
      y.rotation.y = sp[2];
      y.userData.phase = idx * 1.4;
      scene.add(y);
      yachts.push(y);
    });
  })();

  // Lifeguard Tower on the Beach
  (function buildBeachProps() {
    var towerMat = new THREE_.MeshStandardMaterial({ color: 0xe6f0f5, roughness: 0.75 });
    var trimMat = new THREE_.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.55 });
    var woodMat = new THREE_.MeshStandardMaterial({ color: 0x8b6747, roughness: 0.85 });
    [-120, -295, -455].forEach(function (bz) {
      var bx = -76;
      var lg = new THREE_.Group();
      lg.position.set(bx, -0.45, bz);
      lg.rotation.y = Math.PI / 2;
      for (var px = -1.1; px <= 1.1; px += 2.2) {
        for (var pz = -1.1; pz <= 1.1; pz += 2.2) {
          var post = new THREE_.Mesh(new THREE_.BoxGeometry(0.18, 3.0, 0.18), woodMat);
          post.position.set(px, 1.5, pz); post.castShadow = true; lg.add(post);
        }
      }
      var deck = new THREE_.Mesh(new THREE_.BoxGeometry(3.2, 0.2, 3.2), woodMat);
      deck.position.y = 2.9; deck.castShadow = true; lg.add(deck);
      var hut = new THREE_.Mesh(new THREE_.BoxGeometry(2.2, 2.0, 2.2), towerMat);
      hut.position.y = 4.0; hut.castShadow = true; lg.add(hut);
      var roof = new THREE_.Mesh(new THREE_.ConeGeometry(2.1, 1.0, 4), trimMat);
      roof.position.y = 5.45; roof.rotation.y = Math.PI / 4; roof.castShadow = true; lg.add(roof);
      var bulb = new THREE_.Mesh(new THREE_.SphereGeometry(0.16, 8, 8), new THREE_.MeshBasicMaterial({ color: 0xffd596 }));
      bulb.position.set(0, 4.7, 1.25); lg.add(bulb);
      scene.add(lg);
    });
  })();

  // --- Boulevard Asphalt Road, Curbs, Gutters & Paver Sidewalks ---
  addRibbon(-7.6, 7.6, 0.02, 0.02, asphaltMat, 280, 1, 1, true);
  // Concrete gutters & vertical curb faces
  addRibbon(-7.95, -7.6, 0.02, 0.16, concreteTrimMat, 260, 1, 60, true);
  addRibbon(7.6, 7.95, 0.16, 0.02, concreteTrimMat, 260, 1, 60, true);
  // Wide Paver Sidewalks (left and right)
  addRibbon(-13.4, -7.95, 0.16, 0.16, sidewalkMat, 280, 1, 1, true);
  addRibbon(7.95, 13.4, 0.16, 0.16, sidewalkMat, 280, 1, 1, true);

  // Straight lead-in behind the start line so the chase camera and the intro cinematic never
  // see the bare ground plane where the spline begins. UVs continue the spline's mapping.
  var LEAD_IN = 110;
  function addLeadInRibbon(offA, offB, yA, yB, mat, uvX, uvY, receiveShadow) {
    var p0 = curve.getPointAt(0), t0 = curve.getTangentAt(0);
    t0.y = 0; t0.normalize();
    var rx = -t0.z, rz = t0.x, steps = 12, pos = [], uvs = [], ix = [];
    for (var i = 0; i <= steps; i++) {
      var s = -LEAD_IN + (LEAD_IN * i) / steps;
      var cx = p0.x + t0.x * s, cz = p0.z + t0.z * s;
      pos.push(cx + rx * offA, yA, cz + rz * offA, cx + rx * offB, yB, cz + rz * offB);
      var v = (s / LENGTH) * (uvY || 1);
      uvs.push(0, v, uvX || 1, v);
      if (i < steps) { var a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    var g = new THREE_.BufferGeometry();
    g.setAttribute('position', new THREE_.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE_.Float32BufferAttribute(uvs, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    var m = new THREE_.Mesh(g, mat);
    m.receiveShadow = receiveShadow !== false;
    scene.add(m);
    return m;
  }
  addLeadInRibbon(-7.6, 7.6, 0.02, 0.02, asphaltMat, 1, 1, true);
  addLeadInRibbon(-7.95, -7.6, 0.02, 0.16, concreteTrimMat, 1, 60, true);
  addLeadInRibbon(7.6, 7.95, 0.16, 0.02, concreteTrimMat, 1, 60, true);
  addLeadInRibbon(-13.4, -7.95, 0.16, 0.16, sidewalkMat, 1, 1, true);
  addLeadInRibbon(7.95, 13.4, 0.16, 0.16, sidewalkMat, 1, 1, true);

  // Subtle Realistic Painted Road Markings (Double Yellow Center + White Edge Lines + Cat's-Eye Studs)
  (function buildRoadMarkings() {
    var yellowLineMat = new THREE_.MeshStandardMaterial({
      color: 0xe3a830, roughness: 0.72, metalness: 0.05,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    var whiteLineMat = new THREE_.MeshStandardMaterial({
      color: 0xd8dce4, roughness: 0.72, metalness: 0.05,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    addRibbon(-0.22, -0.09, 0.032, 0.032, yellowLineMat, 220, 1, 1, false);
    addRibbon(0.09, 0.22, 0.032, 0.032, yellowLineMat, 220, 1, 1, false);
    addRibbon(-6.95, -6.78, 0.032, 0.032, whiteLineMat, 220, 1, 1, false);
    addRibbon(6.78, 6.95, 0.032, 0.032, whiteLineMat, 220, 1, 1, false);
    [[-0.22, -0.09, yellowLineMat], [0.09, 0.22, yellowLineMat], [-6.95, -6.78, whiteLineMat], [6.78, 6.95, whiteLineMat]].forEach(function (l) {
      addLeadInRibbon(l[0], l[1], 0.032, 0.032, l[2], 1, 1, false);
    });

    // Dashed Lane Dividers + Reflective Cat's-Eye Road Studs
    var studGeo = new THREE_.BoxGeometry(0.14, 0.04, 0.14);
    var studMatYellow = new THREE_.MeshBasicMaterial({ color: 0xffc65c });
    var studMatWhite = new THREE_.MeshBasicMaterial({ color: 0xd9f2ff });
    var studCenter = new THREE_.InstancedMesh(studGeo, studMatYellow, 130);
    var studEdge = new THREE_.InstancedMesh(studGeo, studMatWhite, 260);
    var dummy = new THREE_.Object3D();
    for (var i = 0; i < 130; i++) {
      var tt = i / 130;
      var p = curve.getPointAt(tt);
      var tn = curve.getTangentAt(Math.min(tt, 0.999)); tn.y = 0; tn.normalize();
      var rx = -tn.z, rz = tn.x;
      dummy.position.set(p.x, 0.035, p.z);
      dummy.rotation.y = Math.atan2(tn.x, tn.z);
      dummy.updateMatrix();
      studCenter.setMatrixAt(i, dummy.matrix);
      dummy.position.set(p.x - rx * 6.85, 0.035, p.z - rz * 6.85);
      dummy.updateMatrix();
      studEdge.setMatrixAt(i * 2, dummy.matrix);
      dummy.position.set(p.x + rx * 6.85, 0.035, p.z + rz * 6.85);
      dummy.updateMatrix();
      studEdge.setMatrixAt(i * 2 + 1, dummy.matrix);
    }
    scene.add(studCenter, studEdge);

    // Crosswalks ahead of each hub + Storm drain grates
    var crossCv = document.createElement('canvas'); crossCv.width = 256; crossCv.height = 128;
    var cg = crossCv.getContext('2d');
    cg.clearRect(0, 0, 256, 128);
    cg.fillStyle = 'rgba(225,226,232,0.82)';
    for (var b = 0; b < 7; b++) cg.fillRect(14 + b * 34, 14, 18, 100);
    var crossTex = new THREE_.CanvasTexture(crossCv); crossTex.encoding = THREE_.sRGBEncoding;
    var crossMat = new THREE_.MeshStandardMaterial({
      map: crossTex, transparent: true, roughness: 0.78,
      polygonOffset: true, polygonOffsetFactor: -3
    });
    stations.forEach(function (st) {
      var tt = clamp(st.t - 11.5 / LENGTH, 0, 1);
      var p = curve.getPointAt(tt), tn = curve.getTangentAt(Math.min(tt, 0.999));
      var cw = new THREE_.Mesh(new THREE_.PlaneGeometry(13.2, 3.8), crossMat);
      cw.rotation.x = -Math.PI / 2;
      cw.rotation.z = Math.atan2(tn.x, tn.z);
      cw.position.set(p.x, 0.036, p.z);
      cw.receiveShadow = true;
      scene.add(cw);
    });

    // Storm drain grates along curb gutters
    var grateGeo = new THREE_.BoxGeometry(0.65, 0.03, 1.15);
    var grateMat = new THREE_.MeshStandardMaterial({ color: 0x22262f, roughness: 0.55, metalness: 0.75 });
    var grates = new THREE_.InstancedMesh(grateGeo, grateMat, 48);
    for (var gi = 0; gi < 48; gi++) {
      var gtt = (gi + 0.5) / 48;
      var gp = curve.getPointAt(gtt), gtn = curve.getTangentAt(Math.min(gtt, 0.999));
      gtn.y = 0; gtn.normalize();
      var gSide = gi % 2 ? 1 : -1;
      dummy.position.set(gp.x + (-gtn.z) * gSide * 7.25, 0.03, gp.z + gtn.x * gSide * 7.25);
      dummy.rotation.y = Math.atan2(gtn.x, gtn.z);
      dummy.updateMatrix();
      grates.setMatrixAt(gi, dummy.matrix);
    }
    scene.add(grates);
  })();

  // --- High-Resolution Architectural Facade PBR Generator ---
  function makeFacadeSet(opts) {
    var W = 512, H = 1024;
    var cDiff = document.createElement('canvas'); cDiff.width = W; cDiff.height = H;
    var cRough = document.createElement('canvas'); cRough.width = W; cRough.height = H;
    var cMetal = document.createElement('canvas'); cMetal.width = W; cMetal.height = H;
    var cEmiss = document.createElement('canvas'); cEmiss.width = W; cEmiss.height = H;
    var gd = cDiff.getContext('2d');
    var gr = cRough.getContext('2d');
    var gm = cMetal.getContext('2d');
    var ge = cEmiss.getContext('2d');

    gd.fillStyle = opts.wall; gd.fillRect(0, 0, W, H);
    gr.fillStyle = '#d4d4d4'; gr.fillRect(0, 0, W, H); // matte masonry/stucco
    gm.fillStyle = '#0e0e0e'; gm.fillRect(0, 0, W, H);
    ge.fillStyle = '#000000'; ge.fillRect(0, 0, W, H);

    // Subtle stone/stucco variation + horizontal slab bands
    var cols = opts.cols, rows = opts.rows;
    var padX = 24, padY = 24;
    var cellW = (W - padX * 2) / cols, cellH = (H - padY * 2) / rows;
    var seed = opts.seed || 17;
    function rnd() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    for (var r = 0; r < rows; r++) {
      var fy = padY + r * cellH;
      // Floor slab horizontal ledge shadow
      gd.fillStyle = 'rgba(0,0,0,0.22)';
      gd.fillRect(0, fy - 4, W, 6);
      gd.fillStyle = 'rgba(255,255,255,0.08)';
      gd.fillRect(0, fy + 2, W, 3);

      for (var c = 0; c < cols; c++) {
        var wx = padX + c * cellW + 7;
        var wy = fy + 9;
        var ww = cellW - 14;
        var wh = cellH - 18;

        // Window frame recess
        gd.fillStyle = opts.frame || '#1c202a';
        gd.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
        gr.fillStyle = '#606060';
        gr.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
        gm.fillStyle = '#888888';
        gm.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

        // Glossy reflective glass pane
        var lit = rnd() < (opts.litProb || 0.36);
        var glassGrad = gd.createLinearGradient(wx, wy, wx, wy + wh);
        if (lit) {
          var warm = rnd() < 0.72;
          glassGrad.addColorStop(0, warm ? '#3b332c' : '#263848');
          glassGrad.addColorStop(0.55, warm ? '#e8b678' : '#8ecae6');
          glassGrad.addColorStop(1, warm ? '#785636' : '#3a586e');
          ge.fillStyle = warm ? 'rgba(255,200,130,0.68)' : 'rgba(130,210,245,0.52)';
          ge.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
          // Interior blinds hint
          ge.fillStyle = 'rgba(0,0,0,0.25)';
          for (var bl = 0; bl < wh; bl += 9) ge.fillRect(wx + 2, wy + bl, ww - 4, 2);
        } else {
          glassGrad.addColorStop(0, '#0e1726');
          glassGrad.addColorStop(1, '#1a2738');
        }
        gd.fillStyle = glassGrad;
        gd.fillRect(wx, wy, ww, wh);
        gr.fillStyle = '#141414'; // ultra-smooth reflective glass
        gr.fillRect(wx, wy, ww, wh);
        gm.fillStyle = '#404040';
        gm.fillRect(wx, wy, ww, wh);

        // Mullion divider
        gd.fillStyle = opts.frame || '#1a1e26';
        gd.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      }
    }

    function mkTex(cv, isColor) {
      var tx = new THREE_.CanvasTexture(cv);
      tx.anisotropy = maxAniso;
      if (isColor) tx.encoding = THREE_.sRGBEncoding;
      return tx;
    }

    return new THREE_.MeshStandardMaterial({
      map: mkTex(cDiff, true),
      roughnessMap: mkTex(cRough, false),
      metalnessMap: mkTex(cMetal, false),
      emissive: new THREE_.Color(0xffffff),
      emissiveMap: mkTex(cEmiss, true),
      emissiveIntensity: 0.95,
      roughness: 0.9,
      metalness: 0.55,
      envMapIntensity: 1.45
    });
  }

  var facadeMats = [
    makeFacadeSet({ wall: '#a89f92', frame: '#232833', cols: 5, rows: 12, litProb: 0.36, seed: 11 }), // Warm travertine Art Deco
    makeFacadeSet({ wall: '#787e8a', frame: '#161a24', cols: 6, rows: 14, litProb: 0.42, seed: 23 }), // Modern glass/steel tower
    makeFacadeSet({ wall: '#8f6956', frame: '#221c19', cols: 4, rows: 10, litProb: 0.34, seed: 37 }), // Brick & terracotta loft
    makeFacadeSet({ wall: '#b8b0a3', frame: '#29303c', cols: 5, rows: 11, litProb: 0.38, seed: 53 })  // Coastal cream hotel
  ];
  var lobbyGlassMat = new THREE_.MeshPhysicalMaterial({
    color: 0x1a2838, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.62,
    clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.7
  });
  var warmShopMat = new THREE_.MeshBasicMaterial({ color: 0xffdca8 });
  var coolShopMat = new THREE_.MeshBasicMaterial({ color: 0xbfe8ff });
  var plasterWallMat = loadPBR('painted_plaster_wall', 2, 2, {
    roughness: 0.9, extra: { color: new THREE_.Color(0xc6bfb2) }
  });
  var brickWallMat = loadPBR('brick_wall', 2, 2, {
    roughness: 0.92, extra: { color: new THREE_.Color(0xa67c6b) }
  });

  // --- Detailed Multi-Part Architectural Buildings along Vice Strip ---
  function rngSeed(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  (function buildCity() {
    var rnd = rngSeed(2026);
    var roofDark = new THREE_.MeshStandardMaterial({ color: 0x2c2f38, roughness: 0.88, metalness: 0.1 });
    var hvacMat = new THREE_.MeshStandardMaterial({ color: 0x6a707c, roughness: 0.55, metalness: 0.55 });
    var awningCols = [0x1c2838, 0x5c2034, 0x1e3832, 0x3b2a20];
    var accentColors = [0xff4fa3, 0xffc48a, 0x00f0ff];

    // Check clearance against ALL event hub plazas so buildings never intersect stations
    function clearOfStations(x, z, minClear) {
      for (var i = 0; i < stations.length; i++) {
        var s = stations[i];
        var dx = x - s.pos.x, dz = z - s.pos.z;
        if (dx * dx + dz * dz < minClear * minClear) return false;
      }
      return true;
    }

    var placedBuildings = [];
    function clearOfBuildings(x, z, rad) {
      for (var i = 0; i < placedBuildings.length; i++) {
        var b = placedBuildings[i];
        var dx = x - b.x, dz = z - b.z;
        if (dx * dx + dz * dz < (rad + b.r) * (rad + b.r)) return false;
      }
      return true;
    }

    for (var b = 0; b < 150; b++) {
      var tt = rnd();
      var p = curve.getPointAt(tt);
      var tn = curve.getTangentAt(Math.min(tt, 0.999));
      tn.y = 0; tn.normalize();
      var rx = -tn.z, rz = tn.x;
      var sd = rnd() < 0.44 ? -1 : 1; // more buildings inland (+1), scenic coastal hotels on -1
      var off = sd > 0 ? (24 + rnd() * 28) : (23 + rnd() * 14);
      var bx = p.x + rx * sd * off, bz = p.z + rz * sd * off;

      var rs = roadSideOffset(bx, bz);
      if (rs.dist < 21) continue;
      if (bx < -42 && rs.dist > 28) continue; // keep oceanfront clear of buildings
      if (!clearOfStations(bx, bz, 20)) continue;

      var bw = 9.5 + rnd() * 7.5;
      var bd = 9.0 + rnd() * 7.0;
      var br = Math.hypot(bw, bd) * 0.55;
      if (!clearOfBuildings(bx, bz, br)) continue;
      placedBuildings.push({ x: bx, z: bz, r: br });

      var bh = sd < 0 ? (11 + rnd() * 15) : (14 + rnd() * 34); // coastal side low/mid Art Deco hotels, inland taller towers
      var yaw = Math.atan2(tn.x, tn.z) + (sd > 0 ? Math.PI / 2 : -Math.PI / 2);
      var styleIdx = Math.floor(rnd() * 4);
      var facMat = facadeMats[styleIdx];
      var shellMat = styleIdx === 2 ? brickWallMat : (styleIdx === 1 ? concreteTrimMat : plasterWallMat);

      var grp = new THREE_.Group();
      grp.position.set(bx, 0, bz);
      grp.rotation.y = yaw;

      // 1. Stone / Concrete Ground Podium with Recessed Retail Storefront & Colonnade
      var podH = 4.4;
      var podCore = new THREE_.Mesh(new THREE_.BoxGeometry(bw + 0.6, podH, bd + 0.6), shellMat);
      podCore.position.y = podH / 2;
      podCore.castShadow = podCore.receiveShadow = true;
      grp.add(podCore);

      // Warm interior retail glow behind recessed glass storefront
      var shopGlow = new THREE_.Mesh(new THREE_.PlaneGeometry(bw - 1.2, 2.8), rnd() < 0.7 ? warmShopMat : coolShopMat);
      shopGlow.position.set(0, 1.85, (bd + 0.6) / 2 - 0.12);
      grp.add(shopGlow);
      var shopGlass = new THREE_.Mesh(new THREE_.PlaneGeometry(bw - 0.6, 3.1), lobbyGlassMat);
      shopGlass.position.set(0, 1.9, (bd + 0.6) / 2 + 0.04);
      grp.add(shopGlass);

      // Entrance structural pilasters + overhanging awning
      for (var px = -1; px <= 1; px += 2) {
        var pil = new THREE_.Mesh(new THREE_.BoxGeometry(0.65, podH, 0.75), concreteTrimMat);
        pil.position.set(px * (bw * 0.45), podH / 2, (bd + 0.6) / 2 + 0.25);
        pil.castShadow = true; grp.add(pil);
      }
      var awnMat = new THREE_.MeshStandardMaterial({ color: awningCols[styleIdx], roughness: 0.65, metalness: 0.15 });
      var awn = new THREE_.Mesh(new THREE_.BoxGeometry(bw * 0.85, 0.22, 1.9), awnMat);
      awn.position.set(0, 3.55, (bd + 0.6) / 2 + 0.9);
      awn.rotation.x = 0.08;
      awn.castShadow = true; grp.add(awn);

      // 2. Main Architectural Tower Shaft
      var shaft = new THREE_.Mesh(new THREE_.BoxGeometry(bw, bh, bd), facMat);
      shaft.position.y = podH + bh / 2;
      shaft.castShadow = shaft.receiveShadow = true;
      grp.add(shaft);

      // Corner structural vertical piers & horizontal floor cornices
      for (var cx = -1; cx <= 1; cx += 2) {
        for (var cz = -1; cz <= 1; cz += 2) {
          var pier = new THREE_.Mesh(new THREE_.BoxGeometry(0.55, bh + 0.4, 0.55), shellMat);
          pier.position.set(cx * (bw / 2 - 0.12), podH + bh / 2, cz * (bd / 2 - 0.12));
          pier.castShadow = true; grp.add(pier);
        }
      }
      var ledgeCount = Math.max(1, Math.floor(bh / 7.5));
      for (var li = 1; li <= ledgeCount; li++) {
        var ly = podH + li * (bh / (ledgeCount + 1));
        var ledge = new THREE_.Mesh(new THREE_.BoxGeometry(bw + 0.45, 0.24, bd + 0.45), concreteTrimMat);
        ledge.position.y = ly;
        ledge.castShadow = true; grp.add(ledge);
      }

      // 3D Cantilevered Balconies on Front Facade (Art Deco / Coastal Condo feel)
      if (styleIdx === 0 || styleIdx === 3) {
        var balLevels = Math.min(4, Math.floor(bh / 4.2));
        for (var bl = 1; bl <= balLevels; bl++) {
          var by = podH + bl * 3.8;
          if (by > podH + bh - 1.5) break;
          var balFloor = new THREE_.Mesh(new THREE_.BoxGeometry(bw * 0.58, 0.18, 1.35), concreteTrimMat);
          balFloor.position.set(0, by, bd / 2 + 0.62);
          balFloor.castShadow = true; grp.add(balFloor);
          var balRail = new THREE_.Mesh(new THREE_.BoxGeometry(bw * 0.58, 0.72, 0.06), lobbyGlassMat);
          balRail.position.set(0, by + 0.45, bd / 2 + 1.26);
          grp.add(balRail);
        }
      }

      // 3. Detailed Rooftop Parapet, Setback Penthouse, HVAC & Subtle Architectural Accent
      var topY = podH + bh;
      var parapet = new THREE_.Mesh(new THREE_.BoxGeometry(bw + 0.5, 0.75, bd + 0.5), concreteTrimMat);
      parapet.position.y = topY + 0.35; parapet.castShadow = true; grp.add(parapet);
      var roofDeck = new THREE_.Mesh(new THREE_.BoxGeometry(bw - 0.3, 0.15, bd - 0.3), roofDark);
      roofDeck.position.y = topY + 0.1; grp.add(roofDeck);

      var pentW = bw * 0.62, pentH = 2.6 + rnd() * 2.8, pentD = bd * 0.62;
      var pent = new THREE_.Mesh(new THREE_.BoxGeometry(pentW, pentH, pentD), shellMat);
      pent.position.y = topY + pentH / 2;
      pent.castShadow = pent.receiveShadow = true; grp.add(pent);

      // Subtle architectural parapet LED hairline on selected hotels/towers
      if (rnd() < 0.55) {
        var acCol = accentColors[Math.floor(rnd() * accentColors.length)];
        var trim = new THREE_.Mesh(
          new THREE_.BoxGeometry(bw + 0.56, 0.12, bd + 0.56),
          new THREE_.MeshBasicMaterial({ color: acCol })
        );
        trim.position.y = topY + 0.72;
        grp.add(trim);
      }

      // Rooftop HVAC chillers & antennas
      var hvac = new THREE_.Mesh(new THREE_.BoxGeometry(2.2, 1.1, 1.6), hvacMat);
      hvac.position.set((rnd() - 0.5) * pentW * 0.4, topY + pentH + 0.55, (rnd() - 0.5) * pentD * 0.3);
      hvac.castShadow = true; grp.add(hvac);
      if (bh > 28) {
        var spire = new THREE_.Mesh(new THREE_.CylinderGeometry(0.06, 0.14, 7.5, 8), darkSteelMat);
        spire.position.set(0, topY + pentH + 3.75, 0); grp.add(spire);
        var beacon = new THREE_.Mesh(new THREE_.SphereGeometry(0.18, 8, 8), new THREE_.MeshBasicMaterial({ color: 0xff2b44 }));
        beacon.position.set(0, topY + pentH + 7.5, 0); grp.add(beacon);
      }

      scene.add(grp);
    }

    // Distant Downtown Metropolis Skyline Towers (inland & northern horizon)
    var skyMatA = makeFacadeSet({ wall: '#141928', frame: '#0d101c', cols: 8, rows: 22, litProb: 0.45, seed: 81 });
    var skyMatB = makeFacadeSet({ wall: '#1d1c2e', frame: '#10121e', cols: 7, rows: 18, litProb: 0.38, seed: 97 });
    for (var st = 0; st < 34; st++) {
      var sw = 20 + rnd() * 24, sd2 = 18 + rnd() * 22, sh = 65 + rnd() * 135;
      var sx = st < 22 ? (-180 + rnd() * 480) : (165 + rnd() * 140);
      var sz = st < 22 ? (-650 - rnd() * 140) : (-80 - rnd() * 520);
      // keep the sight-line from the finish plaza to the hillside sign open
      var ep = curve.getPointAt(1), ed = curve.getTangentAt(1); ed.y = 0; ed.normalize();
      var ox = sx - ep.x, oz = sz - ep.z, along = ox * ed.x + oz * ed.z, across = Math.abs(ox * -ed.z + oz * ed.x);
      if (along > 0 && across < 95 + along * 0.18) continue;
      var tGrp = new THREE_.Group();
      tGrp.position.set(sx, 0, sz);
      var body = new THREE_.Mesh(new THREE_.BoxGeometry(sw, sh, sd2), st % 2 ? skyMatA : skyMatB);
      body.position.y = sh / 2; tGrp.add(body);
      var crown = new THREE_.Mesh(new THREE_.BoxGeometry(sw * 0.65, 14, sd2 * 0.65), roofDark);
      crown.position.y = sh + 7; tGrp.add(crown);
      if (sh > 120) {
        var ant = new THREE_.Mesh(new THREE_.CylinderGeometry(0.12, 0.25, 22, 6), darkSteelMat);
        ant.position.y = sh + 24; tGrp.add(ant);
      }
      scene.add(tGrp);
    }
  })();

  // --- Realistic Sculpted 3D Palm Trees (Curved Trunk + Real Bark PBR + Arched Pinnate Fronds) ---
  var palmCrowns = [];
  (function buildPalms() {
    // High-res pinnate palm frond texture (alpha cutout + realistic leaflet veins)
    var fCv = document.createElement('canvas'); fCv.width = 512; fCv.height = 256;
    var fg = fCv.getContext('2d');
    fg.clearRect(0, 0, 512, 256);
    // Central rachis stem
    fg.strokeStyle = '#4e6f2c'; fg.lineWidth = 7;
    fg.beginPath(); fg.moveTo(6, 128); fg.lineTo(504, 128); fg.stroke();
    // Tapered pinnate leaflets on both sides
    for (var i = 0; i < 38; i++) {
      var u = i / 38;
      var x = 22 + u * 474;
      var span = Math.sin(Math.pow(u, 0.72) * Math.PI) * 116 + 10;
      var sweep = 18 + u * 26;
      var greenTone = i % 3 === 0 ? '#2f5e24' : (i % 3 === 1 ? '#3d742b' : '#4a8030');
      fg.fillStyle = greenTone;
      // Top leaflet
      fg.beginPath();
      fg.moveTo(x - 4, 128);
      fg.quadraticCurveTo(x + sweep * 0.45, 128 - span * 0.65, x + sweep, 128 - span);
      fg.quadraticCurveTo(x + sweep * 0.35, 128 - span * 0.45, x + 5, 128);
      fg.fill();
      // Bottom leaflet
      fg.beginPath();
      fg.moveTo(x - 4, 128);
      fg.quadraticCurveTo(x + sweep * 0.45, 128 + span * 0.65, x + sweep, 128 + span);
      fg.quadraticCurveTo(x + sweep * 0.35, 128 + span * 0.45, x + 5, 128);
      fg.fill();
    }
    var frondTex = new THREE_.CanvasTexture(fCv);
    frondTex.encoding = THREE_.sRGBEncoding;
    frondTex.anisotropy = maxAniso;

    var frondMat = new THREE_.MeshStandardMaterial({
      map: frondTex,
      alphaTest: 0.35,
      side: THREE_.DoubleSide,
      roughness: 0.62,
      metalness: 0.04,
      envMapIntensity: 0.9
    });
    var crownMat = new THREE_.MeshStandardMaterial({ color: 0x3b632c, roughness: 0.78 });
    var coconutMat = new THREE_.MeshStandardMaterial({ color: 0x56391f, roughness: 0.85 });

    // Arched 3D curved frond geometry (length 4.4m, V-shaped cross section curving downward)
    function makeArchedFrondGeo() {
      var segX = 12, segZ = 2;
      var pos = [], uvs = [], idx = [];
      for (var ix = 0; ix <= segX; ix++) {
        var u = ix / segX;
        var x = u * 4.3;
        var archY = Math.sin(u * Math.PI * 0.65) * 0.85 - u * u * 1.65;
        for (var iz = 0; iz <= segZ; iz++) {
          var v = iz / segZ; // 0..1 across width
          var w = (v - 0.5) * 1.55;
          var droop = Math.abs(v - 0.5) * -0.28;
          pos.push(x, archY + droop, w);
          uvs.push(u, v);
        }
      }
      var stride = segZ + 1;
      for (var r = 0; r < segX; r++) {
        for (var c = 0; c < segZ; c++) {
          var a = r * stride + c, b = a + 1, d = a + stride, e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
      }
      var g = new THREE_.BufferGeometry();
      g.setAttribute('position', new THREE_.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE_.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }
    var frondGeo = makeArchedFrondGeo();
    var planterMat = new THREE_.MeshStandardMaterial({ color: 0x5d5a54, roughness: 0.9 });
    var soilMat = new THREE_.MeshStandardMaterial({ color: 0x2a1f16, roughness: 1.0 });

    var prng = rngSeed(404);
    for (var k = 0; k < 56; k++) {
      var tt = clamp((k + 0.5) / 56, 0.015, 0.985);
      var p = curve.getPointAt(tt), tn = curve.getTangentAt(tt);
      tn.y = 0; tn.normalize();
      var rx = -tn.z, rz = tn.x;
      var sd = k % 2 ? 1 : -1;
      var latOff = sd * (11.2 + (k % 3) * 0.45);
      var tx = p.x + rx * latOff, tz = p.z + rz * latOff;
      if (nearestRoad(tx, tz).dist < 9.2) continue;

      // Avoid blocking event station front entrances directly
      var nearHub = false;
      for (var hi = 0; hi < stations.length; hi++) {
        var dx = tx - stations[hi].pos.x, dz = tz - stations[hi].pos.z;
        if (dx * dx + dz * dz < 11.5 * 11.5) { nearHub = true; break; }
      }
      if (nearHub) continue;

      var tree = new THREE_.Group();
      tree.position.set(tx, 0.16, tz);

      // Concrete planter curb + dark mulch soil
      var rim = new THREE_.Mesh(new THREE_.CylinderGeometry(0.95, 1.02, 0.24, 12), planterMat);
      rim.position.y = 0.12; rim.castShadow = rim.receiveShadow = true; tree.add(rim);
      var soil = new THREE_.Mesh(new THREE_.CylinderGeometry(0.84, 0.84, 0.25, 12), soilMat);
      soil.position.y = 0.12; tree.add(soil);

      // Curved multi-segment palm trunk with real bark texture
      var h = 7.4 + prng() * 3.6;
      var leanDir = prng() * Math.PI * 2;
      var leanAmt = 0.7 + prng() * 1.1;
      var segs = 8;
      var prevPt = new THREE_.Vector3(0, 0.2, 0);
      for (var sg = 1; sg <= segs; sg++) {
        var su = sg / segs;
        var nextPt = new THREE_.Vector3(
          Math.cos(leanDir) * leanAmt * Math.pow(su, 1.6),
          su * h,
          Math.sin(leanDir) * leanAmt * Math.pow(su, 1.6)
        );
        var segLen = prevPt.distanceTo(nextPt);
        var rBot = lerp(0.30, 0.15, (sg - 1) / segs);
        var rTop = lerp(0.30, 0.15, su);
        var cyl = new THREE_.Mesh(new THREE_.CylinderGeometry(rTop, rBot, segLen + 0.06, 10), palmBarkMat);
        cyl.position.copy(prevPt).lerp(nextPt, 0.5);
        cyl.quaternion.setFromUnitVectors(new THREE_.Vector3(0, 1, 0), nextPt.clone().sub(prevPt).normalize());
        cyl.castShadow = cyl.receiveShadow = true;
        tree.add(cyl);
        prevPt = nextPt;
      }

      // Crownshaft + Coconuts + 14 Arched Fronds
      var crown = new THREE_.Group();
      crown.position.copy(prevPt);
      var shaft = new THREE_.Mesh(new THREE_.CylinderGeometry(0.18, 0.22, 0.65, 9), crownMat);
      shaft.position.y = 0.2; crown.add(shaft);
      for (var c = 0; c < 3; c++) {
        var nut = new THREE_.Mesh(new THREE_.SphereGeometry(0.16, 8, 8), coconutMat);
        var ca = c * 2.1;
        nut.position.set(Math.cos(ca) * 0.22, -0.05, Math.sin(ca) * 0.22);
        crown.add(nut);
      }
      for (var fi = 0; fi < 14; fi++) {
        var tier = fi < 6 ? 0 : 1;
        var fa = (fi / (tier ? 8 : 6)) * Math.PI * 2 + tier * 0.4 + k * 0.5;
        var fr = new THREE_.Mesh(frondGeo, frondMat);
        fr.rotation.order = 'YXZ';
        fr.rotation.y = fa;
        fr.rotation.z = tier === 0 ? 0.32 : -0.08;
        var sScale = tier === 0 ? 0.85 : 1.05;
        fr.scale.set(sScale, sScale, sScale);
        fr.position.y = tier === 0 ? 0.42 : 0.28;
        fr.castShadow = true;
        crown.add(fr);
      }
      crown.userData.phase = prng() * Math.PI * 2;
      tree.add(crown);
      palmCrowns.push(crown);
      scene.add(tree);
    }
  })();

  // --- Poly Haven CC0 3D Props (Street Lamps, Benches, Hydrants, Shrubs, Ferns, Barriers) ---
  var propLoader = new THREE_.GLTFLoader();
  function placePolyHavenProps() {
    // 1. Ornate Cast-Iron Street Lamps with Emissive Glass Lanterns & Ground Light Pools
    propLoader.load('assets/models/ph/street_lamp_01/street_lamp_01.gltf', function (gltf) {
      var proto = gltf.scene;
      proto.traverse(function (o) {
        if (!o.isMesh) return;
        o.castShadow = true;
        var mName = (o.material && o.material.name) || '';
        if (mName.indexOf('bulb') >= 0) {
          o.material = new THREE_.MeshBasicMaterial({ color: 0xffebb8 });
        } else if (mName.indexOf('glass') >= 0) {
          o.material = new THREE_.MeshStandardMaterial({
            color: 0xffdfad, emissive: 0xffb868, emissiveIntensity: 1.65,
            roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.88
          });
        }
      });
      var poolGeo = new THREE_.PlaneGeometry(9.5, 9.5);
      var poolMat = new THREE_.MeshBasicMaterial({
        map: lampPoolDecalTex, transparent: true, depthWrite: false, opacity: 0.65,
        blending: THREE_.AdditiveBlending
      });

      for (var k = 0; k <= 28; k++) {
        var tt = k / 28;
        var p = curve.getPointAt(tt), tn = curve.getTangentAt(Math.min(tt, 0.999));
        tn.y = 0; tn.normalize();
        var rx = -tn.z, rz = tn.x;
        for (var sd = -1; sd <= 1; sd += 2) {
          var lx = p.x + rx * sd * 9.0, lz = p.z + rz * sd * 9.0;
          if (nearestRoad(lx, lz).dist < 8.4) continue;
          var lamp = proto.clone(true);
          lamp.position.set(lx, 0.16, lz);
          lamp.scale.setScalar(1.48); // ~5.7m height
          lamp.rotation.y = Math.atan2(tn.x, tn.z) + (sd > 0 ? Math.PI : 0);
          scene.add(lamp);

          lampPositions.push(new THREE_.Vector3(lx - rx * sd * 1.8, 5.2, lz - rz * sd * 1.8));
          var decal = new THREE_.Mesh(poolGeo, poolMat);
          decal.rotation.x = -Math.PI / 2;
          decal.position.set(lx - rx * sd * 2.2, 0.04, lz - rz * sd * 2.2);
          scene.add(decal);
        }
      }
      bumpLoadProgress(10);
    }, undefined, function () {
      // Procedural sleek lamp fallback if GLTF unavailable
      for (var k = 0; k <= 24; k++) {
        var tt = k / 24, p = curve.getPointAt(tt), tn = curve.getTangentAt(Math.min(tt, 0.999));
        tn.y = 0; tn.normalize();
        var rx = -tn.z, rz = tn.x;
        for (var sd = -1; sd <= 1; sd += 2) {
          var lx = p.x + rx * sd * 9.0, lz = p.z + rz * sd * 9.0;
          if (nearestRoad(lx, lz).dist < 8.4) continue;
          var pole = new THREE_.Mesh(new THREE_.CylinderGeometry(0.1, 0.15, 6.2, 10), darkSteelMat);
          pole.position.set(lx, 3.25, lz); pole.castShadow = true; scene.add(pole);
          var bulb = new THREE_.Mesh(new THREE_.SphereGeometry(0.24, 10, 10), new THREE_.MeshBasicMaterial({ color: 0xffebb8 }));
          bulb.position.set(lx - rx * sd * 1.1, 6.1, lz - rz * sd * 1.1); scene.add(bulb);
          lampPositions.push(bulb.position.clone());
        }
      }
    });

    // 2. Promenade Benches along Oceanfront Sidewalk & Event Plazas
    propLoader.load('assets/models/ph/painted_wooden_bench/painted_wooden_bench.gltf', function (gltf) {
      var benchProto = gltf.scene;
      benchProto.traverse(function (o) { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      for (var i = 0; i < 16; i++) {
        var tt = (i + 0.5) / 16;
        var p = curve.getPointAt(tt), tn = curve.getTangentAt(Math.min(tt, 0.999));
        tn.y = 0; tn.normalize();
        var rx = -tn.z, rz = tn.x;
        var bx = p.x - rx * 12.2, bz = p.z - rz * 12.2;
        if (nearestRoad(bx, bz).dist < 11) continue;
        var b = benchProto.clone(true);
        b.position.set(bx, 0.16, bz);
        b.scale.setScalar(1.35);
        b.rotation.y = Math.atan2(-rx, -rz); // facing the ocean sunset
        scene.add(b);
      }
    });

    // 3. Fire Hydrants (clean variant only — hide *_aged nodes!)
    propLoader.load('assets/models/ph/fire_hydrant/fire_hydrant.gltf', function (gltf) {
      var hydProto = gltf.scene;
      hydProto.traverse(function (o) {
        if ((o.name || '').indexOf('_aged') >= 0) o.visible = false;
        if (o.isMesh) { o.castShadow = o.receiveShadow = true; }
      });
      for (var i = 0; i < 12; i++) {
        var tt = (i + 0.35) / 12;
        var p = curve.getPointAt(tt), tn = curve.getTangentAt(Math.min(tt, 0.999));
        tn.y = 0; tn.normalize();
        var rx = -tn.z, rz = tn.x;
        var hx = p.x + rx * 8.6, hz = p.z + rz * 8.6;
        if (nearestRoad(hx, hz).dist < 8.1) continue;
        var h = hydProto.clone(true);
        h.position.set(hx, 0.16, hz);
        h.scale.setScalar(1.1);
        scene.add(h);
      }
    });

    // 4. Shrubs & Ferns around Event Hub Plazas
    propLoader.load('assets/models/ph/fern_02/fern_02.gltf', function (gltf) {
      var fernProto = gltf.scene;
      fernProto.traverse(function (o) { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      stations.forEach(function (st) {
        for (var sd = -1; sd <= 1; sd += 2) {
          var f = fernProto.clone(true);
          var fx = st.pos.x - st.right.x * st.side * 6.8 + st.tan.x * sd * 6.4;
          var fz = st.pos.z - st.right.z * st.side * 6.8 + st.tan.z * sd * 6.4;
          f.position.set(fx, 0.32, fz);
          f.scale.setScalar(2.1);
          f.rotation.y = st.yaw + sd * 0.7;
          scene.add(f);
        }
      });
    });

    propLoader.load('assets/models/ph/shrub_04/shrub_04.gltf', function (gltf) {
      var shrubProto = gltf.scene;
      shrubProto.traverse(function (o) { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
      stations.forEach(function (st) {
        for (var sd = -1; sd <= 1; sd += 2) {
          var sh = shrubProto.clone(true);
          var sx = st.pos.x - st.right.x * st.side * 6.4 + st.tan.x * sd * 8.0;
          var sz = st.pos.z - st.right.z * st.side * 6.4 + st.tan.z * sd * 8.0;
          sh.position.set(sx, 0.25, sz);
          sh.scale.setScalar(2.8);
          sh.rotation.y = st.yaw + sd * 1.2;
          scene.add(sh);
        }
      });
    });
  }
  placePolyHavenProps();

  // --- Overhead Traffic Signal Gantries at Road Curves ---
  (function buildTrafficGantries() {
    var greenLED = new THREE_.MeshBasicMaterial({ color: 0x26ff8c });
    var redLED = new THREE_.MeshBasicMaterial({ color: 0xff2b44 });
    [0.18, 0.48, 0.78].forEach(function (tt) {
      var p = curve.getPointAt(tt), tn = curve.getTangentAt(tt);
      tn.y = 0; tn.normalize();
      var g = new THREE_.Group();
      g.position.copy(p);
      g.rotation.y = Math.atan2(tn.x, tn.z);
      var mast = new THREE_.Mesh(new THREE_.CylinderGeometry(0.18, 0.24, 7.6, 10), darkSteelMat);
      mast.position.set(8.6, 3.8, 0); mast.castShadow = true; g.add(mast);
      var arm = new THREE_.Mesh(new THREE_.CylinderGeometry(0.11, 0.15, 11.5, 8), darkSteelMat);
      arm.rotation.z = Math.PI / 2; arm.position.set(3.0, 7.3, 0); arm.castShadow = true; g.add(arm);
      [-1.8, 2.2].forEach(function (hx) {
        var box = new THREE_.Mesh(new THREE_.BoxGeometry(0.55, 1.35, 0.45), darkSteelMat);
        box.position.set(hx, 6.75, 0); g.add(box);
        var lens = new THREE_.Mesh(new THREE_.CircleGeometry(0.14, 12), hx < 0 ? greenLED : redLED);
        lens.position.set(hx, hx < 0 ? 6.4 : 7.1, 0.24); g.add(lens);
      });
      scene.add(g);
    });
  })();

  // --- Start & Finish Arches + End Plaza ---
  // Canvas text textures are redrawn once the web fonts land, otherwise they bake in Impact.
  var finaleProps = {};
  var fontRedraws = [];
  function fontTexture(canvas, draw) {
    draw();
    var tx = new THREE_.CanvasTexture(canvas);
    tx.encoding = THREE_.sRGBEncoding; tx.anisotropy = maxAniso;
    fontRedraws.push(function () { draw(); tx.needsUpdate = true; });
    return tx;
  }
  if (document.fonts && document.fonts.load) {
    Promise.all([
      document.fonts.load('400 80px "Bebas Neue"'), document.fonts.load('400 80px Pricedown'),
      document.fonts.load('600 30px Poppins'), document.fonts.ready
    ]).then(function () { fontRedraws.forEach(function (f) { f(); }); }).catch(function () {});
  }

  var START_ARCH_S = 30;
  var FINISH_ARCH_S = LENGTH - 26;
  var FINISH_S = LENGTH - 12;          // where the car rolls to a stop for the finale
  var END_PT = curve.getPointAt(1);
  var END_DIR = curve.getTangentAt(1); END_DIR.y = 0; END_DIR.normalize();
  var PLAZA_C = END_PT.clone().addScaledVector(END_DIR, 19);
  var SIGN_C = END_PT.clone().addScaledVector(END_DIR, 265);

  (function buildStartFinish() {
    // Steel portal gantry: slim posts, thin neon edge tubes (HDR so only they bloom), lit sign box.
    function buildArch(s, drawFace, accentHex, faceAspect) {
      var tt = s / LENGTH;
      var p = curve.getPointAt(tt), tn = curve.getTangentAt(Math.min(tt, 0.999));
      tn.y = 0; tn.normalize();
      var g = new THREE_.Group();
      g.position.copy(p);
      g.rotation.y = Math.atan2(tn.x, tn.z);
      var neon = new THREE_.MeshBasicMaterial({ color: new THREE_.Color(accentHex).multiplyScalar(2.6), toneMapped: false });
      for (var sd = -1; sd <= 1; sd += 2) {
        var post = new THREE_.Mesh(new THREE_.BoxGeometry(0.62, 10.6, 0.62), darkSteelMat);
        post.position.set(sd * 9.4, 5.3, 0); post.castShadow = true; g.add(post);
        var foot = new THREE_.Mesh(new THREE_.BoxGeometry(1.3, 0.5, 1.3), concreteTrimMat);
        foot.position.set(sd * 9.4, 0.25, 0); foot.castShadow = true; g.add(foot);
        [-0.33, 0.33].forEach(function (oz) {
          var tube = new THREE_.Mesh(new THREE_.BoxGeometry(0.05, 9.4, 0.05), neon);
          tube.position.set(sd * 9.4 - sd * 0.33, 5.4, oz); g.add(tube);
        });
      }
      var housing = new THREE_.Mesh(new THREE_.BoxGeometry(19.6, 2.9, 0.6), darkSteelMat);
      housing.position.set(0, 11.2, 0); housing.castShadow = true; g.add(housing);
      [-1, 1].forEach(function (oy) {
        var edge = new THREE_.Mesh(new THREE_.BoxGeometry(19.6, 0.05, 0.05), neon);
        edge.position.set(0, 11.2 + oy * 1.47, 0.31); g.add(edge);
        var edge2 = edge.clone(); edge2.position.z = -0.31; g.add(edge2);
      });
      var cv = document.createElement('canvas'); cv.width = 2048; cv.height = Math.round(2048 / faceAspect);
      var tx = fontTexture(cv, function () { drawFace(cv.getContext('2d'), cv.width, cv.height); });
      var faceMat = new THREE_.MeshBasicMaterial({ map: tx, color: new THREE_.Color(1.25, 1.25, 1.25) });
      var face = new THREE_.Mesh(new THREE_.PlaneGeometry(19.0, 19.0 / faceAspect), faceMat);
      face.position.set(0, 11.2, 0.31); g.add(face);
      var face2 = face.clone(); face2.rotation.y = Math.PI; face2.position.z = -0.31; g.add(face2);
      scene.add(g);
      return g;
    }
    function nightBg(q, w, h) {
      var bg = q.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#1f1f38'); bg.addColorStop(0.5, '#18182d'); bg.addColorStop(1, '#0c0d1b');
      q.fillStyle = bg; q.fillRect(0, 0, w, h);
    }
    function sunsetFill(q, y0, y1) {
      var gr = q.createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, '#4c5fca'); gr.addColorStop(0.22, '#813dbb'); gr.addColorStop(0.44, '#cc46a0');
      gr.addColorStop(0.62, '#f76685'); gr.addColorStop(0.8, '#ff885f'); gr.addColorStop(1, '#ffa948');
      return gr;
    }
    buildArch(START_ARCH_S, function (q, w, h) {
      nightBg(q, w, h);
      q.textAlign = 'center'; q.textBaseline = 'middle';
      q.font = '400 ' + Math.round(h * 0.62) + 'px Pricedown,"Bebas Neue",Impact,sans-serif';
      q.lineJoin = 'round'; q.lineWidth = h * 0.07; q.strokeStyle = '#120a1e';
      q.strokeText('VICE STRIP', w / 2, h * 0.47);
      q.fillStyle = sunsetFill(q, h * 0.18, h * 0.76); q.fillText('VICE STRIP', w / 2, h * 0.47);
      q.font = '600 ' + Math.round(h * 0.11) + 'px Poppins,sans-serif';
      q.fillStyle = 'rgba(255,241,220,0.9)';
      q.fillText('16 MISSION HUBS  ·  YEN NEETHI 2K2VI', w / 2, h * 0.86);
    }, '#ff4fa3', 6.8);

    var logoImg = new Image();
    var finishDraw = function (q, w, h) {
      nightBg(q, w, h);
      q.textAlign = 'center'; q.textBaseline = 'middle';
      if (logoImg.complete && logoImg.naturalWidth) {
        var lh = h * 0.86, lw = lh * (logoImg.naturalWidth / logoImg.naturalHeight);
        q.drawImage(logoImg, w * 0.27 - lw / 2, h * 0.5 - lh / 2, lw, lh);
      }
      q.font = '400 ' + Math.round(h * 0.36) + 'px Pricedown,"Bebas Neue",Impact,sans-serif';
      q.fillStyle = '#fff1dc'; q.fillText('MISSION COMPLETE', w * 0.68, h * 0.42);
      q.font = '600 ' + Math.round(h * 0.11) + 'px Poppins,sans-serif';
      q.fillStyle = '#ff9fc6'; q.fillText('15 DECEMBER 2026  ·  YIASCM KULUR', w * 0.68, h * 0.74);
    };
    var finishArch = buildArch(FINISH_ARCH_S, finishDraw, '#ffa948', 6.8);
    logoImg.onload = function () { fontRedraws.forEach(function (f) { f(); }); };
    logoImg.src = 'assets/images/yn-logo.png';

    // Finish plaza: raised paved roundabout where the strip ends, with a lit fountain basin.
    var plazaMat = loadPBR('concrete_floor_02', 7, 7, {
      roughness: 0.6, metalness: 0.06, envMapIntensity: 0.9, extra: { color: new THREE_.Color(0x9d958f) }
    });
    var plaza = new THREE_.Mesh(new THREE_.CircleGeometry(19, 48), plazaMat);
    plaza.rotation.x = -Math.PI / 2; plaza.position.set(PLAZA_C.x, 0.17, PLAZA_C.z);
    plaza.receiveShadow = true; scene.add(plaza);
    var curbRing = new THREE_.Mesh(new THREE_.CylinderGeometry(19.2, 19.2, 0.17, 48, 1, true), concreteTrimMat);
    curbRing.position.set(PLAZA_C.x, 0.085, PLAZA_C.z); scene.add(curbRing);
    var basin = new THREE_.Mesh(new THREE_.CylinderGeometry(5.2, 5.5, 0.75, 40), concreteTrimMat);
    basin.position.set(PLAZA_C.x, 0.55, PLAZA_C.z); basin.castShadow = basin.receiveShadow = true; scene.add(basin);
    var pool = new THREE_.Mesh(new THREE_.CircleGeometry(4.85, 40), new THREE_.MeshStandardMaterial({
      color: 0x0b3b4f, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.6
    }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(PLAZA_C.x, 0.86, PLAZA_C.z); scene.add(pool);
    var fountainRing = new THREE_.Mesh(new THREE_.TorusGeometry(5.0, 0.045, 6, 64),
      new THREE_.MeshBasicMaterial({ color: new THREE_.Color(0xff4fa3).multiplyScalar(2.2), toneMapped: false }));
    fountainRing.rotation.x = -Math.PI / 2; fountainRing.position.set(PLAZA_C.x, 0.93, PLAZA_C.z); scene.add(fountainRing);
    var plinth = new THREE_.Mesh(new THREE_.CylinderGeometry(0.9, 1.2, 2.6, 24), concreteTrimMat);
    plinth.position.set(PLAZA_C.x, 1.9, PLAZA_C.z); plinth.castShadow = true; scene.add(plinth);

    // Hillside "YEN NEETHI" letters on a ridge beyond the plaza (the Vinewood-sign homage).
    var ridgeGeo = new THREE_.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
    var rp = ridgeGeo.attributes.position, rnd = rngSeed(808);
    for (var i = 0; i < rp.count; i++) {
      var x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
      var n = 1 + (Math.sin(x * 9.1 + z * 4.3) * 0.05 + Math.sin(x * 23.0 - z * 17.0) * 0.022) * y + (rnd() - 0.5) * 0.02 * y;
      rp.setXYZ(i, x * n, y * n, z * n);
    }
    ridgeGeo.computeVertexNormals();
    var scrubMat = loadPBR('coast_sand_01', 30, 14, {
      roughness: 0.97, metalness: 0.0, normScale: 1.4, envMapIntensity: 0.6, extra: { color: new THREE_.Color(0x6f6450) }
    });
    var ridge = new THREE_.Mesh(ridgeGeo, scrubMat);
    ridge.scale.set(210, 62, 120);
    ridge.position.set(SIGN_C.x, -6, SIGN_C.z);
    ridge.rotation.y = Math.atan2(END_DIR.x, END_DIR.z);
    ridge.receiveShadow = true;
    scene.add(ridge);
    var ridge2 = new THREE_.Mesh(ridgeGeo, scrubMat);
    ridge2.scale.set(260, 44, 140);
    ridge2.position.copy(SIGN_C).addScaledVector(END_DIR, 120).add(new THREE_.Vector3(-END_DIR.z * 150, -6, END_DIR.x * 150));
    scene.add(ridge2);

    var letters = 'YEN NEETHI'.split('');
    var letterMats = [];
    var signGrp = new THREE_.Group();
    var SIGN_D = 95;
    signGrp.position.copy(SIGN_C).addScaledVector(END_DIR, -SIGN_D);
    signGrp.position.y = 0;
    signGrp.rotation.y = Math.atan2(-END_DIR.x, -END_DIR.z);
    var LH = 15, pitch = 11.2, x0 = -((letters.length - 1) * pitch) / 2;
    var poleMat = new THREE_.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.7, metalness: 0.6 });
    letters.forEach(function (ch, li) {
      if (ch === ' ') return;
      var cv = document.createElement('canvas'); cv.width = 256; cv.height = 384;
      var tx = fontTexture(cv, function () {
        var q = cv.getContext('2d');
        q.clearRect(0, 0, 256, 384);
        q.fillStyle = '#f4efe6'; q.textAlign = 'center'; q.textBaseline = 'middle';
        q.font = '400 400px "Bebas Neue",Impact,sans-serif';
        q.fillText(ch, 128, 206);
        q.globalCompositeOperation = 'source-atop';
        for (var k = 0; k < 220; k++) {
          q.fillStyle = 'rgba(70,60,50,' + (0.04 + Math.random() * 0.1) + ')';
          q.fillRect(Math.random() * 256, Math.random() * 384, 1 + Math.random() * 3, 2 + Math.random() * 14);
        }
        q.globalCompositeOperation = 'source-over';
      });
      var m = new THREE_.MeshStandardMaterial({
        map: tx, alphaTest: 0.5, side: THREE_.DoubleSide, roughness: 0.8, metalness: 0.05,
        emissive: new THREE_.Color(0xffe2bc), emissiveMap: tx, emissiveIntensity: 0.0, envMapIntensity: 0.8
      });
      letterMats.push(m);
      var lx = x0 + li * pitch;
      var ground = 62 * Math.sqrt(Math.max(0, 1 - Math.pow(lx / 210, 2) - Math.pow(SIGN_D / 120, 2))) - 6;
      var lift = ground + LH / 2 + 0.6 + Math.sin(li * 1.7) * 0.5;
      var letter = new THREE_.Mesh(new THREE_.PlaneGeometry(LH * 0.66, LH), m);
      letter.position.set(lx, lift, 0);
      letter.rotation.set(-0.12, (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.05);
      signGrp.add(letter);
      for (var pp = -1; pp <= 1; pp += 2) {
        var pole = new THREE_.Mesh(new THREE_.CylinderGeometry(0.16, 0.16, 16, 6), poleMat);
        pole.position.set(lx + pp * 2.4, lift - 5.5, -1.4); pole.rotation.x = -0.12; signGrp.add(pole);
      }
    });
    scene.add(signGrp);
    finaleProps.letterMats = letterMats;
    finaleProps.signPos = signGrp.position.clone().add(new THREE_.Vector3(0, 38, 0));
    finaleProps.fountainRing = fountainRing;
    finaleProps.finishArch = finishArch;
  })();


  // --- 16 Detailed Event Showcase Pavilions & Grounded Road Event Circles ---
  function signTexture(ev, i) {
    var c = document.createElement('canvas'); c.width = 1024; c.height = 420;
    var g = c.getContext('2d');
    var accent = TRACKS[ev.track].c[0];
    var bg = g.createLinearGradient(0, 0, 0, 420);
    bg.addColorStop(0, '#0a0714'); bg.addColorStop(1, '#18102b');
    g.fillStyle = bg; g.fillRect(0, 0, 1024, 420);
    g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(14, 14, 996, 392);
    g.strokeStyle = 'rgba(255,196,138,0.5)'; g.lineWidth = 2; g.strokeRect(28, 28, 968, 364);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 28px Poppins,sans-serif'; g.fillStyle = '#ffc48a';
    g.fillText('HUB ' + pad(i + 1) + '  //  ' + (DISTRICTS[i] || 'VICE STRIP'), 512, 74);
    var upper = ev.n.toUpperCase();
    var fs = upper.length > 15 ? 84 : upper.length > 11 ? 98 : 114;
    g.font = '400 ' + fs + 'px "Bebas Neue",Impact,sans-serif';
    g.fillStyle = '#ffffff';
    g.fillText(upper, 512, 198);
    g.font = '600 32px Poppins,sans-serif'; g.fillStyle = '#7df9ff';
    g.fillText(ev.t.toUpperCase(), 512, 304);
    g.fillStyle = 'rgba(255,255,255,0.72)'; g.font = '600 24px Poppins,sans-serif';
    g.fillText(TRACKS[ev.track].name + '  •  TEAM ' + ev.cap + '  •  ' + ev.type.toUpperCase(), 512, 354);
    var tex = new THREE_.CanvasTexture(c);
    tex.encoding = THREE_.sRGBEncoding; tex.anisotropy = maxAniso;
    return tex;
  }

  function totemTexture(ev, i) {
    var c = document.createElement('canvas'); c.width = 512; c.height = 720;
    var g = c.getContext('2d');
    var accent = TRACKS[ev.track].c[0];
    g.fillStyle = '#090714'; g.fillRect(0, 0, 512, 720);
    g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(12, 12, 488, 696);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = accent; g.font = '400 72px "Bebas Neue",Impact,sans-serif';
    g.fillText('HUB ' + pad(i + 1), 256, 86);
    g.fillStyle = '#ffc48a'; g.font = '600 26px Poppins,sans-serif';
    g.fillText(ev.code + ' · ' + TRACKS[ev.track].name, 256, 152);
    var nm = ev.n.toUpperCase();
    var words = nm.split(' ');
    g.fillStyle = '#ffffff';
    if (nm.length > 13 && words.length > 1) {
      var mid = Math.ceil(words.length / 2);
      g.font = '400 68px "Bebas Neue",Impact,sans-serif';
      g.fillText(words.slice(0, mid).join(' '), 256, 260);
      g.fillText(words.slice(mid).join(' '), 256, 336);
    } else {
      g.font = '400 80px "Bebas Neue",Impact,sans-serif';
      g.fillText(nm, 256, 294);
    }
    g.fillStyle = '#7df9ff'; g.font = '600 26px Poppins,sans-serif';
    g.fillText(ev.t.toUpperCase().slice(0, 24), 256, 434);
    g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = '600 26px Poppins,sans-serif';
    g.fillText('TEAM ' + ev.cap + ' · ' + ev.type.toUpperCase(), 256, 496);
    g.fillStyle = accent;
    g.fillRect(96, 560, 320, 62);
    g.fillStyle = '#120820'; g.font = '400 36px "Bebas Neue",Impact,sans-serif';
    g.fillText('STOP AT CIRCLE', 256, 593);
    var tx = new THREE_.CanvasTexture(c); tx.encoding = THREE_.sRGBEncoding; tx.anisotropy = maxAniso;
    return tx;
  }

  function makeCircleStencilTex(i, accentCss) {
    var c = document.createElement('canvas'); c.width = 512; c.height = 512;
    var g = c.getContext('2d');
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = accentCss; g.lineWidth = 10;
    g.beginPath(); g.arc(256, 256, 224, 0, Math.PI * 2); g.stroke();
    g.setLineDash([28, 18]); g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,0.72)';
    g.beginPath(); g.arc(256, 256, 194, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(12,10,24,0.45)';
    g.beginPath(); g.arc(256, 256, 186, 0, Math.PI * 2); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.font = '400 66px "Bebas Neue",Impact,sans-serif';
    g.fillText('HUB ' + pad(i + 1), 256, 228);
    g.fillStyle = accentCss; g.font = '700 30px Poppins,sans-serif';
    g.fillText('EVENT STOP', 256, 290);
    var tx = new THREE_.CanvasTexture(c); tx.encoding = THREE_.sRGBEncoding; tx.anisotropy = maxAniso;
    return tx;
  }

  stations.forEach(function (st, i) {
    var ev = EV[i];
    var accentCss = TRACKS[ev.track].c[0];
    var accent = new THREE_.Color(accentCss);

    var grp = new THREE_.Group();
    grp.position.copy(st.pos);
    grp.rotation.y = st.yaw;

    // 1. Raised Travertine / Concrete Showcase Plaza + Sidewalk Connection
    var plaza = new THREE_.Mesh(new THREE_.BoxGeometry(14.5, 0.28, 12.0), concretePlazaMat);
    plaza.position.set(0, 0.02, 0.6); plaza.receiveShadow = true; grp.add(plaza);

    var carpet = new THREE_.Mesh(
      new THREE_.PlaneGeometry(3.2, 7.0),
      new THREE_.MeshStandardMaterial({ color: 0x451226, roughness: 0.92 })
    );
    carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, 0.17, 4.4); carpet.receiveShadow = true; grp.add(carpet);

    // Brushed Steel Illuminated Bollards framing the plaza front
    [-5.8, -2.5, 2.5, 5.8].forEach(function (bx) {
      var bol = new THREE_.Mesh(new THREE_.CylinderGeometry(0.11, 0.12, 0.95, 10), brushedAluMat);
      bol.position.set(bx, 0.62, 6.2); bol.castShadow = true; grp.add(bol);
      var cap = new THREE_.Mesh(new THREE_.CylinderGeometry(0.115, 0.115, 0.1, 10), new THREE_.MeshBasicMaterial({ color: accent }));
      cap.position.set(bx, 1.02, 6.2); grp.add(cap);
    });

    // 2. Contemporary Architectural Showroom Pavilion
    var hallW = 12.6, hallH = 6.2, hallD = 7.2;
    var hallWall = new THREE_.Mesh(new THREE_.BoxGeometry(hallW, hallH, hallD), facadeMats[i % 4]);
    hallWall.position.set(0, hallH / 2 + 0.16, -2.2);
    hallWall.castShadow = hallWall.receiveShadow = true; grp.add(hallWall);

    // Interior warm showcase room + columns behind glazed front
    var interiorGlow = new THREE_.Mesh(new THREE_.PlaneGeometry(10.6, 4.2), warmShopMat);
    interiorGlow.position.set(0, 2.35, 1.32); grp.add(interiorGlow);
    var frontGlass = new THREE_.Mesh(new THREE_.PlaneGeometry(11.2, 4.5), lobbyGlassMat);
    frontGlass.position.set(0, 2.45, 1.44); grp.add(frontGlass);

    // Architectural Steel Canopy & Columns
    for (var cx = -5.4; cx <= 5.4; cx += 3.6) {
      var col = new THREE_.Mesh(new THREE_.CylinderGeometry(0.16, 0.18, 5.2, 10), darkSteelMat);
      col.position.set(cx, 2.75, 4.2); col.castShadow = true; grp.add(col);
    }
    var canopy = new THREE_.Mesh(new THREE_.BoxGeometry(13.2, 0.34, 4.4), darkSteelMat);
    canopy.position.set(0, 5.45, 2.6); canopy.castShadow = true; grp.add(canopy);
    var canopyLed = new THREE_.Mesh(new THREE_.BoxGeometry(13.25, 0.1, 0.12), new THREE_.MeshBasicMaterial({ color: accent }));
    canopyLed.position.set(0, 5.42, 4.82); grp.add(canopyLed);

    // Upper Pavilion Structure + Framed Backlit Digital Marquee Screen
    var upper = new THREE_.Mesh(new THREE_.BoxGeometry(9.6, 5.6, 5.4), concreteTrimMat);
    upper.position.set(0, 9.1, -2.5); upper.castShadow = upper.receiveShadow = true; grp.add(upper);
    var signFrame = new THREE_.Mesh(new THREE_.BoxGeometry(12.2, 4.8, 0.45), darkSteelMat);
    signFrame.position.set(0, 8.6, 1.8); signFrame.castShadow = true; grp.add(signFrame);
    var signTex = signTexture(ev, i);
    var signFace = new THREE_.Mesh(new THREE_.PlaneGeometry(11.6, 4.4), new THREE_.MeshBasicMaterial({ map: signTex }));
    signFace.position.set(0, 8.6, 2.05); grp.add(signFace);
    var signBack = signFace.clone(); signBack.rotation.y = Math.PI; signBack.position.set(0, 8.6, 1.55); grp.add(signBack);

    scene.add(grp);

    // 3. Curbside Digital Kiosk Totem (eye-level right beside the Event Circle)
    var outX = st.right.x * st.side, outZ = st.right.z * st.side;
    var tx = st.roadCenter.x + outX * 8.9, tz = st.roadCenter.z + outZ * 8.9;
    var totem = new THREE_.Group();
    totem.position.set(tx, 0.16, tz);
    totem.rotation.y = Math.atan2(-outX, -outZ);
    var tBase = new THREE_.Mesh(new THREE_.BoxGeometry(2.4, 0.65, 0.55), darkSteelMat);
    tBase.position.y = 0.32; tBase.castShadow = true; totem.add(tBase);
    var tFrame = new THREE_.Mesh(new THREE_.BoxGeometry(2.3, 3.25, 0.28), darkSteelMat);
    tFrame.position.y = 2.25; tFrame.castShadow = true; totem.add(tFrame);
    var tScreen = new THREE_.Mesh(new THREE_.PlaneGeometry(2.05, 2.9), new THREE_.MeshBasicMaterial({ map: totemTexture(ev, i) }));
    tScreen.position.set(0, 2.25, 0.16); totem.add(tScreen);
    var tScreen2 = tScreen.clone(); tScreen2.rotation.y = Math.PI; tScreen2.position.set(0, 2.25, -0.16); totem.add(tScreen2);
    scene.add(totem);

    // 4. Grounded Illuminated Road Event Circle (Checkpoint Zone)
    var stencilMat = new THREE_.MeshBasicMaterial({
      map: makeCircleStencilTex(i, accentCss),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4
    });
    var circlePad = new THREE_.Mesh(new THREE_.PlaneGeometry(6.8, 6.8), stencilMat);
    circlePad.rotation.x = -Math.PI / 2;
    circlePad.rotation.z = Math.atan2(st.tan.x, st.tan.z);
    circlePad.position.set(st.stopCenter.x, 0.04, st.stopCenter.z);
    scene.add(circlePad);

    var pulseRingMat = new THREE_.MeshBasicMaterial({
      color: accent, transparent: true, opacity: 0.65, side: THREE_.DoubleSide, depthWrite: false
    });
    var pulseRing = new THREE_.Mesh(new THREE_.RingGeometry(3.25, 3.55, 48), pulseRingMat);
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.set(st.stopCenter.x, 0.048, st.stopCenter.z);
    scene.add(pulseRing);

    st.grp = grp;
    st.circlePad = circlePad;
    st.pulseRing = pulseRing;
    st.accentColor = accent;
  });

  // --- Hero Ferrari 599 (vice-car.glb) + Parked Fleet ---
  var carRoot = new THREE_.Group();
  var chassis = new THREE_.Group();
  var heroGroup = new THREE_.Group();
  carRoot.add(chassis);
  chassis.add(heroGroup);
  scene.add(carRoot);

  // Under-car soft contact shadow
  var carShadow = new THREE_.Mesh(
    new THREE_.PlaneGeometry(2.6, 5.0),
    new THREE_.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.85 })
  );
  carShadow.rotation.x = -Math.PI / 2;
  carShadow.position.y = 0.032;
  carRoot.add(carShadow);

  // Real Forward Headlight SpotLights
  var headLights = [];
  [-0.68, 0.68].forEach(function (hx) {
    var spot = new THREE_.SpotLight(0xfff1d6, 2.2, 48, Math.PI / 5.5, 0.55, 1.3);
    spot.position.set(hx, 0.72, 1.85);
    var tgt = new THREE_.Object3D();
    tgt.position.set(hx * 0.85, 0.0, 22);
    chassis.add(spot);
    chassis.add(tgt);
    spot.target = tgt;
    headLights.push(spot);
  });

  var carReady = false;
  var wheelSteerPivots = [];
  var wheelSpinGroups = [];
  var steeringWheelPivot = null;
  var tailLightMats = [];
  var headLightMats = [];
  var dracoLoader = null;

  var gltfLoader = new THREE_.GLTFLoader();
  if (THREE_.DRACOLoader) {
    dracoLoader = new THREE_.DRACOLoader();
    dracoLoader.setDecoderPath('assets/vendor/three/draco/');
    gltfLoader.setDRACOLoader(dracoLoader);
  }

  function normalizeCar(model) {
    var box = new THREE_.Box3().setFromObject(model);
    var size = new THREE_.Vector3(); box.getSize(size);
    model.scale.setScalar(4.45 / Math.max(size.x, size.z, 0.001));
    model.rotation.y = Math.PI; // flip nose to +Z
    var n2 = new THREE_.Box3().setFromObject(model);
    var ctr = new THREE_.Vector3(); n2.getCenter(ctr);
    model.position.x -= ctr.x;
    model.position.z -= ctr.z;
    model.position.y -= n2.min.y;
    model.updateMatrixWorld(true);
    return model;
  }

  function enhanceHeroCar(sceneRoot) {
    // Material polish for realistic clearcoat, reflections, headlights & brake lights
    sceneRoot.traverse(function (o) {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      var mat = o.material;
      if (!mat) return;
      var mn = (mat.name || '').toLowerCase();
      if (mn === 'body_color') {
        o.material = new THREE_.MeshPhysicalMaterial({
          color: 0xb8142c,
          roughness: 0.16,
          metalness: 0.45,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.7
        });
      } else if (mn === 'glass_gray') {
        o.material = new THREE_.MeshPhysicalMaterial({
          color: 0x0b121c,
          roughness: 0.05,
          metalness: 0.15,
          transparent: true,
          opacity: 0.56,
          clearcoat: 1.0,
          envMapIntensity: 1.9
        });
      } else if (mn === 'metal_chrome') {
        o.material = new THREE_.MeshStandardMaterial({
          color: 0xf4f7fc, roughness: 0.08, metalness: 0.96, envMapIntensity: 1.7
        });
      } else if (mn === 'projector_glass' || (o.name || '').toLowerCase() === 'lights' || (o.name || '').toLowerCase() === 'leds') {
        var hl = new THREE_.MeshStandardMaterial({
          color: 0xfff8ea, emissive: 0xffecc8, emissiveIntensity: 2.2, roughness: 0.1, metalness: 0.2
        });
        o.material = hl;
        headLightMats.push(hl);
      } else if (mn === 'taillight_glass' || (o.name || '').toLowerCase() === 'lights_red') {
        var tl = new THREE_.MeshStandardMaterial({
          color: 0xaa0c18, emissive: 0xff162c, emissiveIntensity: 1.0, roughness: 0.18, metalness: 0.2
        });
        o.material = tl;
        tailLightMats.push(tl);
      } else if (mat.isMeshStandardMaterial) {
        mat.envMapIntensity = 1.3;
      }
    });

    // Separate spinning wheel assemblies from stationary brake calipers + steer pivots for front wheels
    ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach(function (wName) {
      var wNode = sceneRoot.getObjectByName(wName);
      if (!wNode || !wNode.parent) return;
      var parent = wNode.parent;

      // Wrap wNode in a steering pivot oriented cleanly with +Y up in car space
      var steerPivot = new THREE_.Group();
      steerPivot.position.copy(wNode.position);
      parent.add(steerPivot);
      wNode.position.set(0, 0, 0);
      steerPivot.add(wNode);

      if (wName === 'wheel_fl' || wName === 'wheel_fr') {
        wheelSteerPivots.push(steerPivot);
      }

      // Spin group inside wNode that holds tire/rim/centre/nuts (keeping brake caliper non-spinning!)
      var spinGrp = new THREE_.Group();
      wNode.add(spinGrp);
      var toMove = [];
      wNode.children.forEach(function (ch) {
        if (ch === spinGrp) return;
        var cn = (ch.name || '').toLowerCase();
        if (cn.indexOf('brake') >= 0) return; // caliper stays fixed!
        toMove.push(ch);
      });
      toMove.forEach(function (ch) { spinGrp.add(ch); });
      wheelSpinGroups.push(spinGrp);
    });

    // Steering wheel node inside cabin
    var sw = sceneRoot.getObjectByName('steering_wheel');
    if (sw && sw.parent) {
      var swWrap = new THREE_.Group();
      swWrap.position.copy(sw.position);
      swWrap.quaternion.copy(sw.quaternion);
      sw.parent.add(swWrap);
      sw.position.set(0, 0, 0);
      sw.quaternion.identity();
      swWrap.add(sw);
      steeringWheelPivot = sw;
    }
  }

  function loadHeroAndFleet() {
    setLoadProgress(25, 'LOADING HERO VEHICLE…');
    gltfLoader.load('assets/models/vice-car.glb', function (gltf) {
      var model = normalizeCar(gltf.scene);
      enhanceHeroCar(model);
      heroGroup.add(model);
      carReady = true;
      setLoadProgress(70, 'POLISHING COASTAL REFLECTIONS…');
      spawnParkedFleet(gltf.scene);
    }, undefined, function () {
      // Fallback sculpted coupe if GLB fails
      var g = new THREE_.Group();
      var b = new THREE_.Mesh(new THREE_.BoxGeometry(1.9, 0.56, 4.3), new THREE_.MeshPhysicalMaterial({ color: 0xb8142c, roughness: 0.2, metalness: 0.5, clearcoat: 1 }));
      b.position.y = 0.55; b.castShadow = true; g.add(b);
      var cab = new THREE_.Mesh(new THREE_.BoxGeometry(1.5, 0.45, 1.9), lobbyGlassMat);
      cab.position.set(0, 1.0, 0.05); g.add(cab);
      heroGroup.add(g);
      carReady = true;
    });
  }

  function spawnParkedFleet(ferrariTemplate) {
    var parkedColors = [0x1c2538, 0xcad2dc, 0x1e1f26, 0xe8ebf0, 0x203a34];
    var baySpots = [0.08, 0.21, 0.36, 0.53, 0.68, 0.85];

    gltfLoader.load('assets/models/ergoninane-fast-71.glb', function (hyperGltf) {
      var hyperBase = normalizeCar(hyperGltf.scene);
      hyperBase.traverse(function (o) {
        if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material) o.material.envMapIntensity = 1.4; }
      });

      baySpots.forEach(function (tt, idx) {
        var p = curve.getPointAt(tt), tn = curve.getTangentAt(tt);
        tn.y = 0; tn.normalize();
        var rx = -tn.z, rz = tn.x;
        var sd = idx % 2 ? 1 : -1;
        var px = p.x + rx * sd * 6.05, pz = p.z + rz * sd * 6.05;
        // Skip if too close to any hub circle
        for (var hi = 0; hi < stations.length; hi++) {
          if (Math.abs(tt - stations[hi].t) * LENGTH < 16) return;
        }
        var carClone = (idx % 2 === 0) ? hyperBase.clone(true) : ferrariTemplate.clone(true);
        if (idx % 2 !== 0) {
          var paint = parkedColors[idx % parkedColors.length];
          carClone.traverse(function (o) {
            if (o.isMesh && o.material && (o.material.name || '').toLowerCase() === 'body_color') {
              o.material = o.material.clone();
              o.material.color.setHex(paint);
            }
          });
        }
        carClone.position.set(px, 0.02, pz);
        carClone.rotation.y = Math.atan2(tn.x, tn.z) + (sd < 0 ? Math.PI : 0);
        scene.add(carClone);
      });
    });
  }
  loadHeroAndFleet();

  // --- Radar & Right-Side Hub Jump Rail ---
  var radarRoute = document.getElementById('radarRoute');
  var radarHubs = document.getElementById('radarHubs');
  var blip = document.getElementById('playerBlip');
  var radarHubEls = [];
  (function buildRadar() {
    var pts = [], minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (var i = 0; i <= 70; i++) {
      var p = curve.getPointAt(i / 70);
      pts.push(p);
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    var pad2 = 12, W = Math.max(1, maxX - minX), H = Math.max(1, maxZ - minZ);
    var mx = function (x) { return pad2 + ((x - minX) / W) * (100 - pad2 * 2); };
    var mz = function (z) { return pad2 + ((z - minZ) / H) * (100 - pad2 * 2); };
    radarRoute.setAttribute('d', pts.map(function (p, i) { return (i ? 'L' : 'M') + mx(p.x).toFixed(1) + ',' + mz(p.z).toFixed(1); }).join(' '));
    stations.forEach(function (s) {
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', mx(s.stopCenter.x).toFixed(1));
      c.setAttribute('cy', mz(s.stopCenter.z).toFixed(1));
      c.setAttribute('r', '2.3');
      c.setAttribute('class', 'radar-hub');
      radarHubs.appendChild(c);
      radarHubEls.push(c);
    });
    window._mx = mx; window._mz = mz;
  })();

  var rail = document.getElementById('rail'), railBtns = [];
  EV.forEach(function (ev, i) {
    var b = document.createElement('button');
    b.textContent = pad(i + 1);
    b.title = ev.n;
    b.setAttribute('aria-label', 'Drive to ' + ev.n);
    b.onclick = function () { this.blur(); jumpToStation(i); };
    rail.appendChild(b);
    railBtns.push(b);
  });

  // --- Popup & HUD DOM Elements ---
  var starEls = document.querySelectorAll('#stars .w-star');
  var distEl = document.getElementById('dist');
  var spdEl = document.getElementById('spd');
  var progEl = document.getElementById('prog');
  var stEl = document.getElementById('st');
  var fillEl = document.getElementById('fill');
  var approachPill = document.getElementById('approachPill');
  var approachText = document.getElementById('approachText');
  var popupEl = document.getElementById('eventPopup');
  var reopenBtn = document.getElementById('reopenBtn');

  // --- Vehicle Dynamics & Scroll-Stop-Popup State Machine ---
  var carS = 0;
  var targetS = 0;
  var carSpeed = 0;
  var prevCarSpeed = 0;
  var lat = 0;
  var latVel = 0;
  var steerAngle = 0;
  var pitchAngle = 0;
  var rollAngle = 0;
  var headingYawOffset = 0;

  var dockedIdx = -1;       // Station index where car is currently stopped & showing popup
  var dockingIdx = -1;      // Station index currently pulling into / capturing
  var lastDockedIdx = -1;   // Recently departed station (ignored until >16m clear)
  var jumpTargetIdx = -1;   // Explicit hub selected from rail or [N]
  var dockTime = 0;
  var dockCooldownUntil = 0;
  var lastWheelTs = 0;
  var postDockWheelAccum = 0;
  var popupManuallyClosed = false;
  var visitedStations = {};

  function showEventPopup(i) {
    var ev = EV[i];
    var accent = TRACKS[ev.track].c[0];
    popupManuallyClosed = false;
    visitedStations[i] = true;
    if (radarHubEls[i]) radarHubEls[i].classList.add('visited');
    if (railBtns[i]) railBtns[i].classList.add('seen');

    document.getElementById('epNum').textContent = pad(i + 1);
    document.getElementById('epTrack').textContent = TRACKS[ev.track].name + ' · ' + ev.code;
    document.getElementById('epTrack').style.color = accent;
    document.getElementById('epSector').textContent = DISTRICTS[i] || 'VICE STRIP';
    document.getElementById('epName').textContent = ev.n;
    document.getElementById('epTheme').textContent = ev.t;
    document.getElementById('epAbout').textContent = ev.about;
    document.getElementById('epMeta').innerHTML =
      '<span>' + ev.type.toUpperCase() + '</span>' +
      '<span>TEAM ' + ev.cap + (ev.max === 1 ? ' PERSON' : ' MEMBERS') + '</span>' +
      '<span>' + ev.date.toUpperCase() + '</span>';
    var ul = document.getElementById('epRules');
    ul.innerHTML = '';
    ev.rules.forEach(function (r) {
      var li = document.createElement('li');
      li.textContent = r;
      ul.appendChild(li);
    });
    document.getElementById('epReg').href = 'registration.html?e=' + encodeURIComponent(ev.id);
    document.getElementById('ep2d').href = 'event.html?e=' + encodeURIComponent(ev.id);
    popupEl.style.borderTopColor = accent;
    popupEl.classList.add('open');
    reopenBtn.classList.remove('show');
  }

  function hideEventPopup(manual) {
    popupEl.classList.remove('open');
    if (manual && dockedIdx >= 0) {
      popupManuallyClosed = true;
      reopenBtn.classList.add('show');
    } else {
      popupManuallyClosed = false;
      reopenBtn.classList.remove('show');
    }
  }

  function releaseFromDock(driveImpulseMeters) {
    if (dockedIdx >= 0) {
      lastDockedIdx = dockedIdx;
      dockedIdx = -1;
    }
    hideEventPopup(false);
    postDockWheelAccum = 0;
    if (driveImpulseMeters) {
      targetS = clamp(carS + driveImpulseMeters, 0, LENGTH);
    }
  }

  function jumpToStation(i) {
    i = clamp(i, 0, N - 1);
    hideEventPopup(false);
    lastDockedIdx = dockedIdx >= 0 ? dockedIdx : -1;
    dockedIdx = -1;
    dockingIdx = -1;
    jumpTargetIdx = i;
    targetS = stations[i].stopS;
  }

  document.getElementById('epClose').onclick = function () { hideEventPopup(true); };
  document.getElementById('epContinue').onclick = function () { releaseFromDock(22); };
  reopenBtn.onclick = function () {
    if (dockedIdx >= 0) showEventPopup(dockedIdx);
  };

  // --- Camera Rig Controls ---
  var camMode = 0;
  var camNames = ['CHASE CAM', 'LOW ACTION', 'COCKPIT POV', 'CHOPPER CAM'];
  var camYaw = 0, camPitch = 0, orbitLockT = 0;
  document.getElementById('camBtn').onclick = cycleCam;
  document.getElementById('resetBtn').onclick = resetCam;
  function cycleCam() {
    camMode = (camMode + 1) % 4;
    document.getElementById('camBtn').textContent = 'CAM: ' + camNames[camMode];
  }
  function resetCam() { camYaw = 0; camPitch = 0; orbitLockT = 0; }

  // --- Input Handling (Scroll-First + Keyboard + Pointer Orbit + Touch) ---
  var keys = {};
  window.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (phase !== 'drive') { directorKey(e); return; }
    var k = e.key.toLowerCase();
    keys[k] = true;
    if (e.key.indexOf('Arrow') === 0) e.preventDefault();
    if (k === 'v' || k === 'c') cycleCam();
    else if (k === 'r') resetCam();
    else if (k === 'e') {
      if (dockedIdx >= 0 && popupManuallyClosed) showEventPopup(dockedIdx);
      else if (dockedIdx >= 0) hideEventPopup(true);
    } else if (e.key === 'Escape' && dockedIdx >= 0 && !popupManuallyClosed) {
      hideEventPopup(true);
    } else if (k === 'n') {
      var cur = dockedIdx >= 0 ? dockedIdx + 1 : Math.min(N - 1, Math.floor((carS / LENGTH) * (N + 1)));
      if (cur < N) jumpToStation(cur);
    } else if ((k === 'w' || k === 'arrowup' || k === 's' || k === 'arrowdown') && dockedIdx >= 0) {
      if (performance.now() > dockCooldownUntil) {
        releaseFromDock((k === 'w' || k === 'arrowup') ? 14 : -14);
      }
    }
  });
  window.addEventListener('keyup', function (e) {
    keys[e.key.toLowerCase()] = false;
  });

  // Scroll wheel / trackpad drives forward (deltaY > 0) and reverse (deltaY < 0)
  function handleScrollDelta(dy) {
    var now = performance.now();
    var sinceLastWheel = now - lastWheelTs;
    lastWheelTs = now;

    if (dockedIdx >= 0) {
      // Absorb trackpad momentum tail right after stopping at the Event Circle
      if (now < dockCooldownUntil) return;
      if (sinceLastWheel > 140) postDockWheelAccum = 0;
      postDockWheelAccum += dy;
      if (Math.abs(postDockWheelAccum) >= 24) {
        var dir = postDockWheelAccum > 0 ? 1 : -1;
        releaseFromDock(dir * clamp(Math.abs(postDockWheelAccum) * 0.28, 12, 34));
      }
      return;
    }

    if (dockingIdx >= 0) {
      // While decelerating into the Event Circle, ignore extra scroll in the same direction
      return;
    }

    jumpTargetIdx = -1;
    var step = clamp(dy * 0.16, -28, 28);
    targetS = clamp(targetS + step, 0, FINISH_S);
  }

  window.addEventListener('wheel', function (e) {
    // Allow scrolling inside the event popup ONLY if its text actually overflows and user hovers over it
    if (e.target && e.target.closest && e.target.closest('.event-popup')) {
      var el = popupEl;
      var canScrollInner = el.scrollHeight > el.clientHeight + 4;
      if (canScrollInner) {
        var atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
        var atTop = el.scrollTop <= 2;
        if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) return;
      }
    }
    e.preventDefault();
    if (phase !== 'drive') return;
    handleScrollDelta(e.deltaY);
  }, { passive: false });

  // Pointer drag to orbit camera + vertical swipe on touch screens
  var drag = { down: false, moved: false, x: 0, y: 0, type: 'mouse' };
  holder.addEventListener('pointerdown', function (e) {
    if (phase !== 'drive') return;
    drag = { down: true, moved: false, x: e.clientX, y: e.clientY, type: e.pointerType };
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag.down) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
    if (drag.moved) {
      if (drag.type === 'touch') {
        handleScrollDelta(-dy * 1.4);
        camYaw -= dx * 0.0045;
      } else {
        camYaw -= dx * 0.0058;
        camPitch = clamp(camPitch + dy * 0.0042, -0.22, 0.85);
        orbitLockT = 4.0;
      }
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  window.addEventListener('pointerup', function () { drag.down = false; });
  holder.addEventListener('dblclick', resetCam);

  // Touch buttons (Drive + Steer)
  if (window.matchMedia('(pointer:coarse)').matches) document.body.classList.add('touch');
  var touchState = { go: false, rev: false, left: false, right: false };
  function bindTouch(id, prop) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      touchState[prop] = true;
      if ((prop === 'go' || prop === 'rev') && dockedIdx >= 0 && performance.now() > dockCooldownUntil) {
        releaseFromDock(prop === 'go' ? 14 : -14);
      }
    });
    el.addEventListener('pointerup', function () { touchState[prop] = false; });
    el.addEventListener('pointercancel', function () { touchState[prop] = false; });
  }
  bindTouch('tGo', 'go');
  bindTouch('tRev', 'rev');
  bindTouch('tLeft', 'left');
  bindTouch('tRight', 'right');

  window.addEventListener('resize', function () {
    var w = window.innerWidth, h = window.innerHeight;
    cam3.aspect = w / h;
    cam3.updateProjectionMatrix();
    ren.setSize(w, h);
    if (composer) {
      composer.setSize(w, h);
      if (bloomPass) bloomPass.setSize(w, h);
    }
  });

  // =====================================================================================
  // --- Director: boot -> title -> trailer -> handoff -> drive -> finale -> endcard ---
  // =====================================================================================
  var phase = 'boot';
  var phaseT = 0;
  var bodyEl = document.body;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cineFadeEl = document.getElementById('cineFade');
  var cineCardEl = document.getElementById('cineCard');
  var cineKickerEl = document.getElementById('cineKicker');
  var cineTitleEl = document.getElementById('cineTitle');
  var objectiveEl = document.getElementById('objective');
  var passedEl = document.getElementById('passed');
  var passedContEl = document.getElementById('passedCont');
  var endcardEl = document.getElementById('endcard');
  var dirPos = new THREE_.Vector3(), dirLook = new THREE_.Vector3(), dirFov = 50;
  var hoPos = new THREE_.Vector3(), hoLook = new THREE_.Vector3(), hoFov = 50;
  var dirTmp = new THREE_.Vector3(), dirTmp2 = new THREE_.Vector3();
  var driveStats = { time: 0, dist: 0, top: 0 };
  var finaleArmed = true;
  var duskValue = 0, duskTarget = 0, envDusk = 0;
  var shots = [], shotIdx = 0, shotT = 0, cardState = '', holdShot = null, holdT = 0;

  function ease(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  // point on the boulevard at arc length s (negative s runs back along the straight lead-in)
  function roadPoint(s, latOff, y, out) {
    out = out || new THREE_.Vector3();
    if (s < 0) {
      var p0 = curve.getPointAt(0), t0 = curve.getTangentAt(0); t0.y = 0; t0.normalize();
      out.set(p0.x + t0.x * s - t0.z * latOff, y, p0.z + t0.z * s + t0.x * latOff);
      return out;
    }
    var uu = clamp(s / LENGTH, 0, 1), p = curve.getPointAt(uu), tn = curve.getTangentAt(Math.min(uu, 0.999));
    tn.y = 0; tn.normalize();
    return out.set(p.x - tn.z * latOff, y, p.z + tn.x * latOff);
  }
  function roadDir(s) {
    var tn = curve.getTangentAt(clamp(s / LENGTH, 0, 0.999)); tn.y = 0; return tn.normalize();
  }

  // ---- Trailer shots (each writes dirPos / dirLook / dirFov for local time t in seconds) ----
  var SUN_FLAT = new THREE_.Vector3(sunDir.x, 0, sunDir.z).normalize();
  var SHOT_COAST = {
    dur: 5.4, kicker: 'LEONIDA COAST  ·  15.12.2026', title: 'Welcome to Vice Strip',
    fn: function (t) {
      var k = ease(t / this.dur);
      dirPos.set(lerp(-90, -93, k), lerp(1.7, 2.3, k), lerp(34, -4, k));
      dirLook.copy(dirPos).add(dirTmp.set(SUN_FLAT.x * 100 + 22, 7 + k * 2, SUN_FLAT.z * 100 + 8));
      dirFov = lerp(40, 37, k);
    }
  };
  var SHOT_AERIAL = {
    dur: 5.0, kicker: 'YEN NEETHI 2K2VI', title: 'Sixteen missions',
    fn: function (t) {
      var k = ease(t / this.dur);
      dirPos.set(lerp(-58, -30, k), lerp(40, 27, k), lerp(78, 24, k));
      roadPoint(lerp(150, 175, k), 0, 0, dirLook);
      dirFov = 48;
    }
  };
  var SHOT_STREET = {
    dur: 4.8, kicker: 'MANAGEMENT  ·  TECHNICAL  ·  GENERAL', title: 'Three tracks. One crown.',
    fn: function (t) {
      var k = ease(t / this.dur), st0 = stations[0];
      roadPoint(lerp(st0.stopS - 36, st0.stopS - 16, k), -st0.side * 5.0, lerp(1.05, 1.35, k), dirPos);
      dirLook.copy(st0.pos); dirLook.y = lerp(5.0, 5.8, k);
      dirLook.lerp(roadPoint(st0.stopS + 30, 0, 3, dirTmp), 0.25);
      dirFov = 46;
    }
  };
  var SHOT_CAR = {
    dur: 5.2, kicker: 'YOUR RIDE IS READY', title: 'Take the wheel',
    fn: function (t) {
      var k = ease(t / this.dur);
      var fwd = roadDir(0), car = carRoot.position;
      var ang = lerp(0.62, Math.PI * 0.985, k);          // front three-quarter -> directly behind
      var rad = lerp(5.4, 9.6, k), hgt = lerp(0.62, 2.55, k);
      var rx = -fwd.z, rz = fwd.x;
      var cx = Math.cos(ang), sx = Math.sin(ang);
      dirPos.set(car.x + (fwd.x * cx + rx * sx) * rad, hgt, car.z + (fwd.z * cx + rz * sx) * rad);
      dirLook.set(car.x + fwd.x * lerp(0.2, 6.5, k), lerp(0.62, 1.3, k), car.z + fwd.z * lerp(0.2, 6.5, k));
      dirFov = lerp(34, 56, k);
    }
  };

  function setCard(kicker, title) {
    cineKickerEl.textContent = kicker || '';
    cineTitleEl.textContent = title || '';
  }
  function showCard(on) {
    var want = on ? 'show' : (cardState === 'show' ? 'out' : cardState);
    if (want === cardState) return;
    cardState = want;
    cineCardEl.classList.toggle('show', want === 'show');
    cineCardEl.classList.toggle('out', want === 'out');
  }
  function setPhase(p) { phase = p; phaseT = 0; }
  function setCinematic(on, letterbox) {
    bodyEl.classList.toggle('cinematic', !!on);
    bodyEl.classList.toggle('lb-on', !!letterbox);
  }

  function bootReady() {
    if (phase !== 'boot') return;
    setPhase('title');
    loaderEl.classList.add('ready');
    var press = document.getElementById('bootPress');
    if (bodyEl.classList.contains('touch')) press.textContent = 'TAP TO START';
    press.onclick = startFromTitle;
    loaderEl.addEventListener('pointerdown', function (e) { if (phase === 'title' && e.target !== press) startFromTitle(); });
  }
  function startFromTitle() {
    if (phase !== 'title') return;
    loaderEl.classList.add('leaving');
    loaderEl.classList.add('done');
    var seen = false;
    try { seen = sessionStorage.getItem('yn-vs-trailer') === '1'; sessionStorage.setItem('yn-vs-trailer', '1'); } catch (e) {}
    if (reduceMotion) { beginHandoff(true); return; }
    startTrailer(seen ? [SHOT_CAR] : [SHOT_COAST, SHOT_AERIAL, SHOT_STREET, SHOT_CAR]);
  }
  function startTrailer(list) {
    shots = list; shotIdx = 0; shotT = 0; cardState = '';
    hideEventPopup(false);
    setCinematic(true, true);
    bodyEl.classList.add('trailer');
    setPhase('trailer');
    setCard(shots[0].kicker, shots[0].title);
    cineFadeEl.style.opacity = '1';
  }
  function skipTrailer() {
    if (phase !== 'trailer') return;
    shotIdx = shots.length - 1;
    shots[shotIdx].fn(shots[shotIdx].dur);
    beginHandoff(false);
  }
  function beginHandoff(instant) {
    bodyEl.classList.remove('trailer');
    showCard(false);
    hoPos.copy(instant ? camPos : dirPos); hoLook.copy(instant ? camLook : dirLook); hoFov = instant ? cam3.fov : dirFov;
    if (instant) { camPosSmooth.copy(camPos); camLookSmooth.copy(camLook); }
    setPhase('handoff');
    cineFadeEl.style.opacity = '0';
  }
  var objectiveShown = false;
  function endHandoff() {
    setPhase('drive');
    setCinematic(false, false);
    if (objectiveShown) return;
    objectiveShown = true;
    objectiveEl.classList.add('show');
    setTimeout(function () { objectiveEl.classList.remove('show'); }, 7500);
  }

  // ---- Finale ----
  var FIN = { passedAt: 0.8, statsAt: 2.7, contAt: 4.4, autoAt: 10.5, craneDur: 7.5, endAt: 4.6 };
  var finStep = 0, finCraneT = -1, finFrom = new THREE_.Vector3(), finFromLook = new THREE_.Vector3();
  function visitedCount() { var c = 0; for (var i = 0; i < N; i++) if (visitedStations[i]) c++; return c; }
  function fmtTime(sec) { sec = Math.round(sec); return pad(Math.floor(sec / 60)) + ':' + pad(sec % 60); }
  function startFinale() {
    if (phase !== 'drive') return;
    finaleArmed = false;
    hideEventPopup(false);
    objectiveEl.classList.remove('show');
    keys = {};
    targetS = carS; carSpeed = 0;
    setCinematic(true, true);
    setPhase('finale');
    finStep = 0; finCraneT = -1;
    var vc = visitedCount();
    document.getElementById('psHubs').textContent = vc + '/' + N;
    document.getElementById('psHubs').className = vc === N ? 'ok' : '';
    document.getElementById('psDist').textContent = (driveStats.dist / 1000).toFixed(2) + ' KM';
    document.getElementById('psTop').textContent = Math.round(driveStats.top) + ' MPH';
    document.getElementById('psTime').textContent = fmtTime(driveStats.time);
    var pct = Math.round((vc / N) * 100);
    document.getElementById('psPct').textContent = pct + '%';
    document.getElementById('psMedal').className = 'medal ' + (vc === N ? 'gold' : vc >= Math.ceil(N * 0.6) ? 'silver' : 'bronze');
    document.getElementById('passedSub').textContent = vc === N ? 'VICE STRIP  ·  ALL 16 HUBS CLEARED' : 'VICE STRIP  ·  ' + vc + ' OF ' + N + ' HUBS';
    var missed = document.getElementById('endMissed');
    missed.hidden = vc === N;
    missed.textContent = 'Visit missed hubs (' + (N - vc) + ')';
    document.getElementById('endKicker').textContent = vc === N ? 'ALL MISSIONS COMPLETE' : 'SEE YOU ON THE STRIP';
  }
  function finaleContinue() {
    if (phase !== 'finale' || finCraneT >= 0 || phaseT < FIN.statsAt) return;
    passedEl.classList.remove('show', 'stats');
    passedContEl.classList.remove('armed');
    finFrom.copy(cam3.position); finFromLook.copy(dirLook);
    finCraneT = 0;
    duskTarget = 1;
  }
  function closeFinale(next) {
    endcardEl.classList.remove('show');
    passedEl.classList.remove('show', 'stats');
    passedContEl.classList.remove('armed');
    if (next === 'replay') {
      duskTarget = 0;
      carS = 0; targetS = 0; carSpeed = 0; lat = 0; latVel = 0; dockedIdx = -1; dockingIdx = -1; lastDockedIdx = -1; jumpTargetIdx = -1;
      driveStats = { time: 0, dist: 0, top: 0 };
      finaleArmed = true;
      cineFadeEl.style.transition = 'opacity .5s ease';
      cineFadeEl.style.opacity = '1';
      setTimeout(function () { cineFadeEl.style.transition = ''; startTrailer([SHOT_CAR]); }, 520);
      return;
    }
    hoPos.copy(cam3.position); hoLook.copy(dirLook); hoFov = cam3.fov;
    setPhase('handoff');
    if (next && next.missed) {
      for (var i = 0; i < N; i++) if (!visitedStations[i]) { var mi = i; setTimeout(function () { jumpToStation(mi); }, 1700); break; }
    }
  }
  passedContEl.onclick = finaleContinue;
  document.getElementById('endReplay').onclick = function () { closeFinale('replay'); };
  document.getElementById('endRoam').onclick = function () { closeFinale('roam'); };
  document.getElementById('endMissed').onclick = function () { closeFinale({ missed: true }); };
  document.getElementById('cineSkip').onclick = function () { this.blur(); skipTrailer(); };

  function directorKey(e) {
    var k = e.key;
    if (phase === 'title') { startFromTitle(); return; }
    if (phase === 'trailer' && (k === 'Escape' || k === 'Enter' || k === ' ')) { e.preventDefault(); skipTrailer(); return; }
    if (phase === 'finale' && (k === 'Enter' || k === ' ' || k === 'Escape')) { e.preventDefault(); finaleContinue(); return; }
  }

  // ---- Golden hour -> blue hour for the finale ----
  var duskMats = null;
  var SUN_DAY = new THREE_.Color(0xffb582), SUN_DUSK = new THREE_.Color(0xff7a5c);
  var HEMI_SKY_DAY = new THREE_.Color(0x9c86d0), HEMI_SKY_DUSK = new THREE_.Color(0x4b4f9a);
  var FOG_DAY = new THREE_.Color(0x1f142c), FOG_DUSK = new THREE_.Color(0x141634);
  function collectDuskMats() {
    duskMats = [];
    scene.traverse(function (o) {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      var m = o.material;
      if (m.emissiveMap && m.userData.baseEI === undefined && (finaleProps.letterMats || []).indexOf(m) < 0) {
        m.userData.baseEI = m.emissiveIntensity; duskMats.push(m);
      }
    });
  }
  function applyDusk(d) {
    if (!duskMats) collectDuskMats();
    skyUniforms.dusk.value = d;
    if (outputPass) { outputPass.uniforms.dusk.value = d; outputPass.uniforms.exposure.value = lerp(1.0, 1.12, d); }
    sunLight.intensity = lerp(1.45, 0.3, d); sunLight.color.copy(SUN_DAY).lerp(SUN_DUSK, d);
    hemiLight.intensity = lerp(0.38, 0.3, d); hemiLight.color.copy(HEMI_SKY_DAY).lerp(HEMI_SKY_DUSK, d);
    fillRimLight.intensity = lerp(0.42, 0.62, d);
    scene.fog.color.copy(FOG_DAY).lerp(FOG_DUSK, d);
    scene.fog.density = lerp(0.0024, 0.0029, d);
    for (var i = 0; i < duskMats.length; i++) duskMats[i].emissiveIntensity = duskMats[i].userData.baseEI * (1 + 0.9 * d);
    (finaleProps.letterMats || []).forEach(function (m) { m.emissiveIntensity = 2.1 * Math.pow(d, 1.5); });
    headLights.forEach(function (h) { h.intensity = lerp(2.2, 3.6, d); });
    if (bloomPass) bloomPass.strength = lerp(0.34, 0.52, d);
    if (Math.abs(d - envDusk) > 0.18 || (d === 0 && envDusk !== 0) || (d === 1 && envDusk !== 1)) { envDusk = d; rebuildEnvironment(d); }
  }

  function directorTick(dt, now) {
    phaseT += dt;
    if (Math.abs(duskValue - duskTarget) > 0.0005) {
      duskValue = duskTarget > duskValue ? Math.min(duskTarget, duskValue + dt / 5.5) : Math.max(duskTarget, duskValue - dt / 1.2);
      applyDusk(duskValue);
    }
    if (phase === 'trailer') {
      var sh = shots[shotIdx];
      shotT += dt;
      if (shotT >= sh.dur) {
        if (shotIdx === shots.length - 1) { sh.fn(sh.dur); beginHandoff(false); return; }
        shotIdx++; shotT = 0; sh = shots[shotIdx]; cardState = '';
        cineCardEl.classList.remove('show', 'out');
        setCard(sh.kicker, sh.title);
      }
      sh.fn(shotT);
      var first = shotIdx === 0, last = shotIdx === shots.length - 1;
      var fin = first ? 1 - smooth01(shotT / 1.3) : 1 - smooth01(shotT / 0.32);
      var fout = last ? 0 : smooth01((shotT - (sh.dur - 0.3)) / 0.3);
      cineFadeEl.style.opacity = Math.max(fin, fout).toFixed(3);
      showCard(shotT > 0.55 && shotT < sh.dur - 0.75);
    } else if (phase === 'handoff') {
      if (phaseT > 1.7) endHandoff();
    } else if (phase === 'finale') {
      if (finStep === 0 && phaseT > FIN.passedAt) { finStep = 1; passedEl.classList.add('show'); playPassedSting(); }
      if (finStep === 1 && phaseT > FIN.statsAt) {
        finStep = 2; passedEl.classList.add('stats');
        passedEl.querySelectorAll('.ps-row').forEach(function (r, i) { setTimeout(function () { r.classList.add('in'); }, 120 + i * 230); });
      }
      if (finStep === 2 && phaseT > FIN.contAt) { finStep = 3; passedContEl.classList.add('armed'); }
      if (finStep === 3 && phaseT > FIN.autoAt && finCraneT < 0) finaleContinue();
      if (finCraneT >= 0) {
        finCraneT += dt;
        if (finStep < 4 && finCraneT > FIN.endAt) { finStep = 4; endcardEl.classList.add('show'); }
      }
    }
    if (phase !== 'finale') passedEl.querySelectorAll('.ps-row.in').forEach(function (r) { r.classList.remove('in'); });
  }
  // Shots are authored for 16:9. On narrower screens, widen the vertical FOV so most of the horizontal
  // framing survives (half-way to a full horizontal match, capped to avoid fisheye on portrait phones).
  function adaptFov(v) {
    var asp = cam3.aspect, ref = 16 / 9;
    if (asp >= ref) return v;
    var h = 2 * Math.atan(Math.tan(v * Math.PI / 360) * ref);
    var full = 2 * Math.atan(Math.tan(h / 2) / asp) * 180 / Math.PI;
    return Math.min(72, lerp(v, full, 0.55));
  }
  function smooth01(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

  // Finale camera: hero three-quarter on the parked car, then a crane up toward the hillside sign.
  function finaleCamera(t) {
    var fwd = roadDir(FINISH_S), car = carRoot.position, rx = -fwd.z, rz = fwd.x;
    var k = smooth01(t / 10);
    var a = lerp(0.55, 0.95, k), rad = lerp(7.6, 6.6, k);
    var hx = car.x + (fwd.x * Math.cos(a) + rx * Math.sin(a)) * rad;
    var hz = car.z + (fwd.z * Math.cos(a) + rz * Math.sin(a)) * rad;
    dirPos.set(hx, lerp(0.85, 1.05, k), hz);
    dirLook.set(car.x - fwd.x * 1.2, 0.9, car.z - fwd.z * 1.2);
    dirFov = 36;
    if (finCraneT >= 0) {
      var c = ease(finCraneT / FIN.craneDur);
      var orbit = finCraneT > FIN.craneDur ? (finCraneT - FIN.craneDur) * 0.018 : 0;
      var cx = PLAZA_C.x - fwd.x * 44, cz = PLAZA_C.z - fwd.z * 44;
      var ox = Math.cos(orbit) * (cx - PLAZA_C.x) - Math.sin(orbit) * (cz - PLAZA_C.z) + PLAZA_C.x;
      var oz = Math.sin(orbit) * (cx - PLAZA_C.x) + Math.cos(orbit) * (cz - PLAZA_C.z) + PLAZA_C.z;
      dirTmp.set(ox + rx * 10, 21, oz + rz * 10);
      dirPos.lerpVectors(finFrom, dirTmp, c);
      dirTmp2.copy(finaleProps.signPos || PLAZA_C);
      dirTmp2.y = (finaleProps.signPos ? finaleProps.signPos.y : 10) - (cam3.aspect < 1 ? 30 : 15); // sign sits in the upper third, above the end-card lockup
      dirLook.lerpVectors(finFromLook, dirTmp2, c);
      dirFov = lerp(36, 44, c);
    }
  }

  function applyDirectorCamera(chasePos, chaseLook) {
    if (phase === 'boot' || phase === 'title') {
      SHOT_COAST.fn(0);
      dirPos.y += Math.sin(phaseT * 0.22) * 0.18; dirLook.x += Math.sin(phaseT * 0.13) * 2.2; dirLook.y += Math.sin(phaseT * 0.17) * 0.6;
      camPosSmooth.copy(chasePos); camLookSmooth.copy(chaseLook);
    } else if (phase === 'trailer') {
      camPosSmooth.copy(chasePos); camLookSmooth.copy(chaseLook);
    } else if (phase === 'hold') {
      holdShot.fn(holdT);
    } else if (phase === 'handoff') {
      var hk = ease(phaseT / 1.6);
      dirPos.lerpVectors(hoPos, camPosSmooth, hk);
      dirLook.lerpVectors(hoLook, camLookSmooth, hk);
      dirFov = lerp(hoFov, cam3.fov, hk);
    } else if (phase === 'finale') {
      finaleCamera(phaseT);
      camPosSmooth.copy(dirPos); camLookSmooth.copy(dirLook);
    } else {
      cam3.position.copy(camPosSmooth);
      cam3.lookAt(camLookSmooth);
      return;
    }
    cam3.position.copy(dirPos);
    cam3.lookAt(dirLook);
    var wantFov = adaptFov(dirFov);
    if (phase !== 'handoff' && Math.abs(cam3.fov - wantFov) > 0.01) { cam3.fov = wantFov; cam3.updateProjectionMatrix(); }
    else if (phase === 'handoff') { cam3.updateProjectionMatrix(); }
  }

  // ---- "Mission passed" sting: a short synthesized chord, music ducked underneath ----
  var stingCtx = null;
  function playPassedSting() {
    var soundOn = true;
    try { soundOn = localStorage.getItem('yn-sound-enabled') !== 'false'; } catch (e) {}
    if (!soundOn) return;
    var music = document.getElementById('yn-site-audio');
    if (music && !music.paused) {
      var v0 = music.volume, t0 = performance.now();
      music.volume = v0 * 0.3;
      setTimeout(function restore() {
        var p = Math.min(1, (performance.now() - t0 - 2600) / 2200);
        music.volume = v0 * (0.3 + 0.7 * Math.max(0, p));
        if (p < 1) setTimeout(restore, 60);
      }, 2600);
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      stingCtx = stingCtx || new AC();
      var ac = stingCtx;
      if (ac.state === 'suspended') ac.resume();
      var t = ac.currentTime + 0.03;
      var out = ac.createGain(); out.gain.value = 0.2;
      var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      var dly = ac.createDelay(); dly.delayTime.value = 0.23;
      var fb = ac.createGain(); fb.gain.value = 0.28;
      lp.connect(out); lp.connect(dly); dly.connect(fb); fb.connect(dly); dly.connect(out);
      out.connect(ac.destination);
      var notes = [185.0, 277.18, 369.99, 466.16, 554.37, 739.99];
      notes.forEach(function (f, i) {
        var st = t + i * 0.075;
        [['triangle', 1], ['sine', 1.004]].forEach(function (o) {
          var osc = ac.createOscillator(), g = ac.createGain();
          osc.type = o[0]; osc.frequency.value = f * o[1];
          g.gain.setValueAtTime(0.0001, st);
          g.gain.exponentialRampToValueAtTime(i === 0 ? 0.5 : 0.22, st + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, st + 2.6 - i * 0.15);
          osc.connect(g); g.connect(lp);
          osc.start(st); osc.stop(st + 2.8);
        });
      });
    } catch (e) {}
  }

  // Sound toggle shared with site-audio.js (same storage key and event as nav.js)
  (function soundButton() {
    var b = document.getElementById('sndBtn');
    if (!b) return;
    var on = true;
    try { on = localStorage.getItem('yn-sound-enabled') !== 'false'; } catch (e) {}
    b.setAttribute('aria-pressed', on);
    b.addEventListener('click', function () {
      on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', on);
      b.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
      try { localStorage.setItem('yn-sound-enabled', on); } catch (e) {}
      window.dispatchEvent(new CustomEvent('yn-sound', { detail: { on: on, userInitiated: true } }));
      b.blur();
    });
  })();

  // Automation hooks for the verification scripts
  window.__viceIntro = {
    start: function () { if (phase === 'boot') { loaderDone = true; bootReady(); } startFromTitle(); },
    skip: function () { if (phase === 'title') startFromTitle(); skipTrailer(); },
    finale: function () { carS = targetS = FINISH_S; startFinale(); },
    cont: function () { finaleContinue(); },
    // freeze the camera on trailer shot i at local time t (debug / screenshot grading only)
    hold: function (i, t) { if (phase === 'title') { loaderEl.classList.add('done'); } holdShot = [SHOT_COAST, SHOT_AERIAL, SHOT_STREET, SHOT_CAR][i]; holdT = t; setCinematic(true, true); setPhase('hold'); cineFadeEl.style.opacity = '0'; setCard(holdShot.kicker, holdShot.title); cineCardEl.classList.remove('out'); cineCardEl.classList.add('show'); cardState = 'show'; },
    get phase() { return phase; }
  };
  window.__viceDbgVisitAll = function () { for (var i = 0; i < N; i++) { visitedStations[i] = true; if (radarHubEls[i]) radarHubEls[i].classList.add('visited'); } };

  // --- Animation & Physics Loop ---
  var clock = new THREE_.Clock();
  var govTick = (window.YNPerf ? YNPerf.govern({ renderer: ren, composer: composer, bloom: bloomPass, basePR: Math.min(window.devicePixelRatio || 1, 1.25), minPR: 0.6 }) : function () {});
  var lampFrame = 0, nearestLamps = [];
  window.__YN = { ren: ren, scene: scene, sun: sunLight, composer: composer, cam: cam3, get water() { return water; } };
  var TMPV2 = new THREE_.Vector2();
  var PT = new THREE_.Vector3();
  var TN = new THREE_.Vector3();
  var camPos = new THREE_.Vector3();
  var camLook = new THREE_.Vector3();
  var camPosSmooth = new THREE_.Vector3(0, 4, 14);
  var camLookSmooth = new THREE_.Vector3(0, 1.5, -10);
  var smoothTN = new THREE_.Vector3(0, 0, -1);
  var readyFrames = 0;

  // Test/Debug handle for automated verification
  var fpsEma = 60, lastCalls = 0, lastTris = 0;
  ren.info.autoReset = false;
  window.__viceDbg = function () {
    return {
      fps: Math.round(fpsEma),
      phase: phase,
      pr: ren.getPixelRatio(),
      calls: lastCalls,
      tris: lastTris,
      carS: +carS.toFixed(2),
      targetS: +targetS.toFixed(2),
      carSpeed: +carSpeed.toFixed(2),
      lat: +lat.toFixed(2),
      steerAngle: +steerAngle.toFixed(3),
      dockedIdx: dockedIdx,
      dockingIdx: dockingIdx,
      popupOpen: popupEl.classList.contains('open'),
      u: +(carS / LENGTH).toFixed(4),
      stations: stations.map(function (s) { return { idx: s.idx, stopS: +s.stopS.toFixed(2) }; })
    };
  };

  function checkStationCapture(prevS, nextTargetS) {
    if (dockedIdx >= 0 || dockingIdx >= 0) return;

    // Re-arm lastDockedIdx once car drives at least 15m clear of it
    if (lastDockedIdx >= 0 && Math.abs(carS - stations[lastDockedIdx].stopS) > 15.0) {
      lastDockedIdx = -1;
    }

    // Explicit rail click jump goes straight to jumpTargetIdx
    if (jumpTargetIdx >= 0) {
      var js = stations[jumpTargetIdx];
      if (Math.abs(carS - js.stopS) < 12.0) {
        dockingIdx = jumpTargetIdx;
        targetS = js.stopS;
        jumpTargetIdx = -1;
      }
      return;
    }

    var delta = nextTargetS - prevS;
    if (Math.abs(delta) < 0.05) return;
    var dir = delta > 0 ? 1 : -1;
    var bestIdx = -1;
    var bestDist = Infinity;

    for (var i = 0; i < stations.length; i++) {
      if (i === lastDockedIdx) continue;
      var stopS = stations[i].stopS;
      var crossed = dir > 0
        ? (prevS <= stopS + 1.2 && nextTargetS >= stopS - 2.5)
        : (prevS >= stopS - 1.2 && nextTargetS <= stopS + 2.5);
      var nearAhead = dir > 0
        ? (stopS >= carS - 1.2 && stopS - carS < 8.0)
        : (stopS <= carS + 1.2 && carS - stopS < 8.0);
      if (crossed || nearAhead) {
        var d = Math.abs(stopS - carS);
        if (d < bestDist) { bestDist = d; bestIdx = i; }
      }
    }

    if (bestIdx >= 0) {
      dockingIdx = bestIdx;
      targetS = stations[bestIdx].stopS;
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    var rawDt = clock.getDelta();
    if (rawDt > 0) fpsEma += (1 / rawDt - fpsEma) * 0.05;
    lastCalls = ren.info.render.calls; lastTris = ren.info.render.triangles;
    ren.info.reset();
    govTick(rawDt);
    var dt = Math.min(rawDt, 0.05);
    var now = performance.now();

    directorTick(dt, now);

    // Keyboard / Touch continuous drive updates targetS when not parked
    if (dockedIdx < 0 && dockingIdx < 0 && phase === 'drive') {
      if (keys['w'] || keys['arrowup'] || touchState.go) {
        jumpTargetIdx = -1;
        targetS = clamp(targetS + dt * 32, 0, FINISH_S);
      }
      if (keys['s'] || keys['arrowdown'] || touchState.rev) {
        jumpTargetIdx = -1;
        targetS = clamp(targetS - dt * 32, 0, FINISH_S);
      }
    }

    // Check whether targetS crosses an Event Circle stop
    if (phase === 'drive') checkStationCapture(carS, targetS);

    // Smooth Velocity & Acceleration Physics
    prevCarSpeed = carSpeed;
    var gapMeters = targetS - carS;
    var maxCruise = jumpTargetIdx >= 0 ? 38 : 29;
    var desiredSpeed = dockedIdx >= 0 ? 0 : clamp(gapMeters * 2.4, -maxCruise, maxCruise);
    if (Math.abs(gapMeters) < 0.08 && Math.abs(carSpeed) < 0.4) desiredSpeed = 0;

    var accelLambda = Math.abs(desiredSpeed) < Math.abs(carSpeed) ? 7.8 : 4.8;
    carSpeed = damp(carSpeed, desiredSpeed, accelLambda, dt);
    if (Math.abs(carSpeed) < 0.04 && Math.abs(desiredSpeed) < 0.04) carSpeed = 0;

    carS = clamp(carS + carSpeed * dt, 0, LENGTH);

    // Finalize arrival at Event Circle -> Stop & Show Popup
    if (dockingIdx >= 0) {
      var stDock = stations[dockingIdx];
      var distToCircle = Math.abs(carS - stDock.stopS);
      if (distToCircle < 1.35 && Math.abs(carSpeed) < 3.6) {
        carS = stDock.stopS;
        targetS = stDock.stopS;
        carSpeed = 0;
        dockedIdx = dockingIdx;
        dockingIdx = -1;
        dockTime = now;
        dockCooldownUntil = now + 620;
        postDockWheelAccum = 0;
        showEventPopup(dockedIdx);
      }
    }

    // Smooth Lateral Steering Physics (A / D / ArrowLeft / ArrowRight)
    var steerInput = 0;
    if (keys['a'] || keys['arrowleft'] || touchState.left) steerInput -= 1;
    if (keys['d'] || keys['arrowright'] || touchState.right) steerInput += 1;

    steerAngle = damp(steerAngle, steerInput * 0.42, 9.5, dt);

    var targetLat = 0;
    if (dockingIdx >= 0) {
      targetLat = stations[dockingIdx].stopLat;
    } else if (dockedIdx >= 0) {
      targetLat = stations[dockedIdx].stopLat;
    }

    if (steerInput !== 0 && dockedIdx < 0) {
      var lateralAuthority = clamp(Math.abs(carSpeed) * 0.42 + 4.8, 4.8, 12.5);
      latVel = damp(latVel, steerInput * lateralAuthority, 8.0, dt);
    } else {
      // Gentle lane alignment (guides into Event Circle when docking, else soft lane keep)
      var alignStrength = (dockingIdx >= 0 || dockedIdx >= 0) ? 4.2 : 1.1;
      latVel = damp(latVel, (targetLat - lat) * alignStrength, 6.5, dt);
    }
    lat = clamp(lat + latVel * dt, -5.2, 5.2);

    // Position and Realistic Orientation on Curved Road
    var u = clamp(carS / LENGTH, 0, 1);
    curve.getPointAt(u, PT);
    curve.getTangentAt(Math.min(u, 0.999), TN);
    TN.y = 0; TN.normalize();
    smoothTN.lerp(TN, 1 - Math.exp(-10 * dt)).normalize();

    var rx = -TN.z, rz = TN.x;
    var cx = PT.x + rx * lat, cz = PT.z + rz * lat;
    carRoot.position.set(cx, 0.025, cz);

    var pathYaw = Math.atan2(TN.x, TN.z);
    var desiredYawOff = -clamp(latVel / Math.max(8.5, Math.abs(carSpeed)), -0.34, 0.34) - steerAngle * 0.16;
    if (Math.abs(carSpeed) < 0.25 && dockedIdx >= 0) desiredYawOff = 0;
    headingYawOffset = damp(headingYawOffset, desiredYawOff, 8.5, dt);
    carRoot.rotation.y = pathYaw + headingYawOffset;

    // Suspension Pitch (squat/dive) & Roll
    var longAccel = dt > 0.0001 ? (carSpeed - prevCarSpeed) / dt : 0;
    var desiredPitch = clamp(-longAccel * 0.0022, -0.042, 0.042);
    var desiredRoll = clamp(latVel * 0.0065, -0.055, 0.055);
    pitchAngle = damp(pitchAngle, desiredPitch, 9.0, dt);
    rollAngle = damp(rollAngle, desiredRoll, 9.0, dt);
    chassis.rotation.x = pitchAngle;
    chassis.rotation.z = rollAngle;

    // Wheel Steering & Rotation + Interior Steering Wheel
    wheelSteerPivots.forEach(function (piv) {
      piv.rotation.y = -steerAngle * 0.85;
    });
    wheelSpinGroups.forEach(function (sg) {
      sg.rotation.x += (carSpeed * dt) / 0.36;
    });
    if (steeringWheelPivot) {
      steeringWheelPivot.rotation.z = -steerAngle * 2.2;
    }

    // Dynamic Brake Lights (glow brighter when decelerating or stopped at Event Circle)
    var isBraking = dockedIdx >= 0 || dockingIdx >= 0 || longAccel < -1.5 || desiredSpeed < -0.5;
    var targetTailGlow = isBraking ? 3.8 : 1.05;
    tailLightMats.forEach(function (m) {
      m.emissiveIntensity = damp(m.emissiveIntensity, targetTailGlow, 10, dt);
    });

    // Approach Pill & Nearest Hub Status
    var nearestIdx = -1, nearestDist = Infinity;
    for (var si = 0; si < stations.length; si++) {
      var sdMeters = Math.abs(carS - stations[si].stopS);
      if (sdMeters < nearestDist) { nearestDist = sdMeters; nearestIdx = si; }
    }
    if (dockedIdx < 0 && nearestDist < 22) {
      approachText.innerHTML = 'APPROACHING HUB <b>' + pad(nearestIdx + 1) + '</b> · ' + EV[nearestIdx].n.toUpperCase();
      approachPill.classList.add('show');
    } else {
      approachPill.classList.remove('show');
    }

    // HUD & Radar Updates
    var mph = Math.round(Math.abs(carSpeed) * 1.45);
    spdEl.textContent = mph;
    progEl.textContent = Math.round(u * 100);
    fillEl.style.transform = 'scaleY(' + u + ')';

    var activeIdx = dockedIdx >= 0 ? dockedIdx : (nearestDist < 24 ? nearestIdx : clamp(Math.round(u * (N + 1)) - 1, 0, N - 1));
    distEl.textContent = u < 0.025 ? 'OCEAN DRIVE' : u > 0.965 ? 'VICEWOOD SIGN' : (DISTRICTS[activeIdx] || 'VICE STRIP');
    stEl.textContent = dockedIdx >= 0
      ? ('PARKED // HUB ' + pad(dockedIdx + 1))
      : (u < 0.025 ? 'START // STRIP' : u > 0.965 ? 'MISSION PASSED' : ('HUB ' + pad(activeIdx + 1) + ' / ' + pad(N)));

    var lit = clamp(Math.ceil(u * 5), 1, 5);
    starEls.forEach(function (el, k) { el.classList.toggle('lit', k < lit); });
    blip.setAttribute('cx', window._mx(carRoot.position.x).toFixed(1));
    blip.setAttribute('cy', window._mz(carRoot.position.z).toFixed(1));
    railBtns.forEach(function (b, i) { b.classList.toggle('on', i === activeIdx); });

    if (phase === 'drive') {
      driveStats.time += dt;
      driveStats.dist += Math.abs(carSpeed) * dt;
      driveStats.top = Math.max(driveStats.top, mph);
      if (finaleArmed && carS > FINISH_S - 1.2 && Math.abs(carSpeed) < 2.5) startFinale();
      if (!finaleArmed && carS < FINISH_S - 40) finaleArmed = true;
    }

    // Smooth Frame-Rate-Independent Camera Rig
    if (orbitLockT > 0) orbitLockT -= dt;
    else if (!drag.down) {
      camYaw = damp(camYaw, 0, 2.2, dt);
      camPitch = damp(camPitch, 0, 2.2, dt);
    }

    var modeName = camNames[camMode].split(' ')[0];
    var targetFov = modeName === 'LOW' ? 70 : (modeName === 'COCKPIT' ? 66 : (modeName === 'CHOPPER' ? 54 : 58)) + clamp(Math.abs(carSpeed) * 0.16, 0, 5.5);
    if (Math.abs(cam3.fov - targetFov) > 0.15) {
      cam3.fov = damp(cam3.fov, targetFov, 6, dt);
      cam3.updateProjectionMatrix();
    }

    var behind = smoothTN.clone().negate();
    if (modeName === 'COCKPIT') {
      var sideShift = new THREE_.Vector3(-smoothTN.z, 0, smoothTN.x).multiplyScalar(-0.34);
      camPos.copy(carRoot.position).add(sideShift).addScaledVector(smoothTN, 0.12);
      camPos.y += 1.24;
      camLook.copy(carRoot.position).add(sideShift).addScaledVector(smoothTN, 16);
      camLook.y += 1.05;
    } else {
      var backDist = modeName === 'LOW' ? 7.6 : (modeName === 'CHOPPER' ? 23.0 : 10.2);
      var upDist = modeName === 'LOW' ? 1.15 : (modeName === 'CHOPPER' ? 13.5 : 2.85);
      // Slight scenic angle when docked at Event Circle so both car & hub pavilion shine
      var dockAngleOffset = dockedIdx >= 0 ? stations[dockedIdx].side * 0.34 : 0;
      camPos.copy(carRoot.position).addScaledVector(behind, backDist);
      camPos.y += upDist;
      camLook.copy(carRoot.position).addScaledVector(smoothTN, dockedIdx >= 0 ? 5.5 : 8.5);
      camLook.y += 1.35;

      var totalYaw = camYaw + dockAngleOffset;
      if (Math.abs(totalYaw) > 0.001 || Math.abs(camPitch) > 0.001) {
        var off = camPos.clone().sub(camLook);
        var q = new THREE_.Quaternion().setFromEuler(new THREE_.Euler(camPitch, totalYaw, 0, 'YXZ'));
        off.applyQuaternion(q);
        camPos.copy(camLook).add(off);
      }
    }

    if (modeName === 'COCKPIT') {
      camPosSmooth.copy(camPos);
      camLookSmooth.copy(camLook);
    } else {
      var camFollow = 1 - Math.exp(-8.5 * dt);
      camPosSmooth.lerp(camPos, camFollow);
      camLookSmooth.lerp(camLook, camFollow);
    }
    applyDirectorCamera(camPos, camLook);

    // Move Shadow Sun Target with Car so crisp shadows surround the player everywhere!
    sunLight.position.set(carRoot.position.x - 42, 34, carRoot.position.z - 52);
    sunLight.target.position.copy(carRoot.position);
    sunLight.target.updateMatrixWorld();

    // Update Nearest 4 Streetlamp PointLights
    if (lampPositions.length > 0 && (lampFrame++ % 8 === 0)) {
      nearestLamps = [];
      for (var li = 0; li < lampPositions.length; li++) {
        var lp = lampPositions[li];
        var d2 = lp.distanceToSquared(carRoot.position);
        nearestLamps.push({ d2: d2, pos: lp });
      }
      nearestLamps.sort(function (a, b) { return a.d2 - b.d2; });
      for (var pi = 0; pi < lampPoolLights.length; pi++) {
        if (nearestLamps[pi]) {
          lampPoolLights[pi].position.copy(nearestLamps[pi].pos);
          lampPoolLights[pi].intensity = 1.45;
        }
      }
    }

    // Animate Ocean Water, Yachts, Palms & Event Circle Rings
    skyUniforms.time.value += dt;
    if (water && water.material && water.material.uniforms && water.material.uniforms.time) {
      water.material.uniforms.time.value += dt * 0.45;
    }
    for (var yi = 0; yi < yachts.length; yi++) {
      var yt = yachts[yi];
      yt.rotation.z = Math.sin(now * 0.0012 + yt.userData.phase) * 0.032;
      yt.rotation.x = Math.cos(now * 0.001 + yt.userData.phase) * 0.02;
    }
    for (var pci = 0; pci < palmCrowns.length; pci++) {
      var cr = palmCrowns[pci];
      cr.rotation.z = Math.sin(now * 0.0014 + cr.userData.phase) * 0.035;
      cr.rotation.x = Math.cos(now * 0.0011 + cr.userData.phase) * 0.025;
    }
    stations.forEach(function (st, i) {
      var ph = now * 0.0035 + i * 0.6;
      var isCur = dockedIdx === i || dockingIdx === i;
      var pulse = isCur ? 1.08 + 0.04 * Math.sin(ph * 1.8) : 1.0 + 0.05 * Math.sin(ph);
      st.pulseRing.scale.set(pulse, pulse, 1);
      st.pulseRing.material.opacity = isCur ? 0.95 : (0.45 + 0.25 * Math.sin(ph));
    });

    // Render Scene (HDR Composer or Direct Renderer)
    if (outputPass) {
      outputPass.uniforms.time.value = (now * 0.001) % 1000;
      var dbs = ren.getDrawingBufferSize(TMPV2);
      outputPass.uniforms.resolution.value.copy(dbs);
    }
    ren.shadowMap.needsUpdate = true;
    if (composer) composer.render();
    else ren.render(scene, cam3);

    if (carReady && !loaderDone) {
      readyFrames++;
      setLoadProgress(75 + readyFrames * 4);
      if (readyFrames >= 6 && now - bootT0 > 3400) {
        loaderDone = true;
        setLoadProgress(100);
        bootReady();
      }
    }
  }

  // ---- Performance: merge static meshes into few draw calls, cheap water reflection, single shadow pass ----
  var dynamicRoots = [carRoot].concat(yachts, palmCrowns, stations.map(function (s) { return s.pulseRing; }).filter(Boolean));
  function mergeWorld() {
    if (!window.YNMerge) return;
    try { YNMerge.run(THREE_, scene, { skip: dynamicRoots, cell: 90 }); } catch (e) { console.warn('merge skipped', e); }
  }
  mergeWorld();
  setTimeout(mergeWorld, 2500); setTimeout(mergeWorld, 6000); setTimeout(mergeWorld, 12000);

  ren.shadowMap.autoUpdate = false;      // otherwise the shadow map re-renders for the water reflection pass too
  if (water) {
    var keepInReflection = new Set([skyMesh, water].concat(yachts));
    var origOBR = water.onBeforeRender;
    water.onBeforeRender = function (r, s, c) {
      var hid = [], ch = s.children;
      for (var i = 0; i < ch.length; i++) {
        var o = ch[i];
        if (o.visible && !o.isLight && !keepInReflection.has(o)) { o.visible = false; hid.push(o); }
      }
      origOBR.call(this, r, s, c);
      for (var j = 0; j < hid.length; j++) hid[j].visible = true;
    };
  }
  frame();
  setTimeout(function () {
    if (!loaderDone) {
      loaderDone = true;
      setLoadProgress(100);
      bootReady();
    }
  }, 12000);
})();
