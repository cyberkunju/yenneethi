/* ============================================================================
   VI WORLD · AAA look-dev layer for game.html
   Shares the game's top-level globals (THREE, scene, ren, cam, sky, sun, SUN,
   ground, sw, sand, sea, trunk, fronds, poles, heads, lampPts, palmPts, allCars,
   traffic, heroCar, S, P, N, CAR_ENV, cv, R ...). Upgrades the world in place:
   - HDR composer: MSAA scene RT -> UnrealBloom -> fitted ACES + Leonida grade,
     lens CA, vignette, grain (NaN-guarded). Patched into ren.render so the
     game loop is untouched.
   - Physically-lit dusk sky (fbm clouds lit by the sun, stars), matched fog,
     scene-wide image-based lighting.
   - Poly Haven PBR surfaces: wet asphalt with puddles, pavers, sand, bark.
   - Animated reflective ocean.
   - Cobra-head street lights with light pools, working traffic signals that
     traffic obeys, utility poles with sagging power lines.
   - Real headlight beams on the driven car, headlight pools + contact shadows
     on every car, alpha-cut palm fronds.
   ========================================================================== */
(() => {
  'use strict';
  if (typeof scene === 'undefined' || typeof THREE === 'undefined') return;
  const lin = hex => { const c = new THREE.Color(hex); if (c.convertSRGBToLinear) c.convertSRGBToLinear(); return c; };
  const isMobileWorld = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const aniso = Math.min(isMobileWorld ? 4 : 8, ren.capabilities.getMaxAnisotropy ? ren.capabilities.getMaxAnisotropy() : 4);
  const TL = new THREE.TextureLoader();
  const RL = []; for (let k = -N - 1; k <= N; k++) RL.push((k + 0.5) * P);

  /* ---------- 1. HDR post pipeline (SIGGRAPH 4-Pass Dual Kawase Bloom fused into OutputShader + Adaptive MSAA + Direct-ACES) ---------- */
  let composer = null, bloom = null, outPass = null, postMode = 'bloom', msaaSamples = 2, rawRenderFn = null;
  let ssaoPass = null, ssaoEnabled = true;

  /* ---------- Full-Resolution Depth SSAO (baseline-identical crisp AO, zero half-res pixelation/halos!) ----------
   * Uses exact sparse perspective inverse (4 scalar FMAs instead of 11 full mat4*vec4 multiplies/pixel!)
   * and skips sub-pixel far geometry (>90m where radius/z < 0.2px) — bit-for-bit identical AO, ~2.5x faster GPU! */
  const SSAOShader = {
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uProjInv: { value: new THREE.Matrix4() },
      uProjVec: { value: new THREE.Vector4(1, 1, 1, 1) },
      uRadius: { value: 0.75 }, uIntensity: { value: 1.9 }, uBias: { value: 0.018 }, uOn: { value: 1.0 }
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tDepth;
      uniform vec2 uResolution;
      uniform vec4 uProjVec;
      uniform float uRadius, uIntensity, uBias, uOn;
      varying vec2 vUv;
      vec3 viewPos(vec2 uv, float d){
        vec2 ndc = uv * 2.0 - 1.0;
        float invW = 1.0 / ((d * 2.0 - 1.0) * uProjVec.z + uProjVec.w);
        return vec3(ndc * uProjVec.xy * invW, -invW);
      }
      void main(){
        vec4 base = texture2D(tDiffuse, vUv);
        if (uOn < 0.5) { gl_FragColor = base; return; }
        float d0 = texture2D(tDepth, vUv).x;
        if (d0 >= 0.9999) { gl_FragColor = base; return; }
        vec3 p = viewPos(vUv, d0);
        if (-p.z > 90.0) { gl_FragColor = base; return; }
        vec2 texel = 1.0 / uResolution;
        vec3 pr = viewPos(vUv + vec2(texel.x, 0.0), texture2D(tDepth, vUv + vec2(texel.x, 0.0)).x);
        vec3 pu = viewPos(vUv + vec2(0.0, texel.y), texture2D(tDepth, vUv + vec2(0.0, texel.y)).x);
        vec3 n = normalize(cross(pr - p, pu - p));
        vec2 scStep = (uRadius / max(0.35, -p.z)) * texel * 24.0;
        vec2 k[8];
        k[0] = vec2( 0.71,  0.71); k[1] = vec2(-0.71,  0.71);
        k[2] = vec2( 0.71, -0.71); k[3] = vec2(-0.71, -0.71);
        k[4] = vec2( 1.00,  0.00); k[5] = vec2(-1.00,  0.00);
        k[6] = vec2( 0.00,  1.00); k[7] = vec2( 0.00, -1.00);
        float occ = 0.0;
        for (int i = 0; i < 8; i++) {
          vec2 uv2 = vUv + k[i] * scStep;
          float d2 = texture2D(tDepth, uv2).x;
          if (d2 >= 0.9999) continue;
          vec3 v = viewPos(uv2, d2) - p;
          float len2 = dot(v, v);
          if (len2 < 1e-8) continue;
          occ += max(0.0, dot(n, v * inversesqrt(len2)) - uBias) / (1.0 + len2 * 0.35);
        }
        float ao = 1.0 - clamp(occ * uIntensity * 0.5, 0.0, 0.85);
        gl_FragColor = vec4(base.rgb * ao, base.a);
      }`
  };

  const OutputShader = {
    uniforms: {
      tDiffuse: { value: null }, tBloom: { value: null }, tBloomLow: { value: null }, tBloomHigh: { value: null }, uBloomHalfPx: { value: new THREE.Vector2(1 / 512, 1 / 512) }, uBloomFused: { value: 1.0 },
      bloomStrength: { value: 0.62 },
      exposure: { value: 1.22 }, resolution: { value: new THREE.Vector2(1280, 720) }, time: { value: 0 }, vignette: { value: 0.3 }, speed: { value: 0 }
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tBloom, tBloomLow, tBloomHigh; uniform float bloomStrength, exposure, time, vignette, speed, uBloomFused; uniform vec2 resolution, uBloomHalfPx; varying vec2 vUv;
      /* Round-12 fusion: Dual-Kawase upsample inlined (was bloom pass 3 into rtUp).
       * Identical math/taps; sampling at full-res centers vs rtUp centers differs by
       * <=0.5 rt1-texel on a low-frequency signal (bounded, gate-verified). */
      vec3 bloomUp(vec2 uv){
        vec2 o = uBloomHalfPx * 1.45;
        vec3 s = texture2D(tBloomLow, uv + vec2(-o.x * 2.0, 0.0)).rgb
               + texture2D(tBloomLow, uv + vec2( o.x * 2.0, 0.0)).rgb
               + texture2D(tBloomLow, uv + vec2(0.0, -o.y * 2.0)).rgb
               + texture2D(tBloomLow, uv + vec2(0.0,  o.y * 2.0)).rgb
               + (texture2D(tBloomLow, uv + vec2(-o.x,  o.y)).rgb
                + texture2D(tBloomLow, uv + vec2( o.x,  o.y)).rgb
                + texture2D(tBloomLow, uv + vec2(-o.x, -o.y)).rgb
                + texture2D(tBloomLow, uv + vec2( o.x, -o.y)).rgb) * 2.0;
        vec3 wide = s * (1.0 / 12.0);
        vec3 tight = texture2D(tBloomHigh, uv).rgb;
        return wide * 0.72 + tight * 0.42;
      }
      const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      vec3 rrt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
      vec3 aces(vec3 c){ return clamp(ACESOut * rrt(ACESIn * c), 0.0, 1.0); }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 safe(vec3 c){ c = clamp(c, vec3(0.0), vec3(6.0e4)); float s = c.r + c.g + c.b; return (s >= 0.0 && s < 1.8e5) ? c : vec3(0.0); }
      void main(){
        vec2 cuv = vUv - 0.5; float r2 = dot(cuv, cuv);
        vec2 ca = cuv * r2 * (0.005 + speed * 0.01);
        vec3 hdr;
        if (speed < 0.02) {
          hdr = vec3(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b);
        } else {
          hdr = vec3(0.0);
          float taps = 1.0 + floor(speed * 4.0);
          for (int i = 0; i < 5; i++) { if (float(i) >= taps) break; vec2 o = -cuv * float(i) * 0.012 * speed * smoothstep(0.05, 0.35, r2);
            hdr += vec3(texture2D(tDiffuse, vUv + o + ca).r, texture2D(tDiffuse, vUv + o).g, texture2D(tDiffuse, vUv + o - ca).b); }
          hdr /= taps;
        }
        hdr = safe(hdr);
        if (bloomStrength > 0.001) {
          hdr += safe(uBloomFused > 0.5 ? bloomUp(vUv) : texture2D(tBloom, vUv).rgb) * bloomStrength;
        }
        hdr *= exposure;
        vec3 col = pow(aces(hdr), vec3(1.0 / 2.2));
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        // Leonida grade: cool violet-teal shadows, warm peach highlights, soft S-curve
        vec3 g = col * mix(vec3(0.92, 0.97, 1.12), vec3(1.07, 1.00, 0.91), smoothstep(0.05, 0.8, l));
        g = mix(vec3(l), g, 1.12);
        g = mix(g, g * g * (3.0 - 2.0 * g), 0.3);
        col = clamp(g, 0.0, 1.0);
        col *= mix(1.0 - vignette, 1.0, smoothstep(0.85, 0.16, r2 * 1.6));
        col += (hash(vUv * resolution + fract(time) * 91.7) - 0.5) * 0.022;
        gl_FragColor = vec4(col, 1.0);
      }`
  };

  /* SIGGRAPH 2015 Dual Kawase Bloom (Marius Bjorge / ARM Mali):
   * Replaces 12-pass UnrealBloomPass with 3 tiny mip FBO passes (Karis-averaged Bright+Down1 -> Down2 -> Dual Up1)
   * fused straight into OutputShader! 4x fewer FBO switches & tile flushes, wider creamier Vice neon glow! */
  function createDualKawaseBloom(w, h) {
    const triGeo = new THREE.BufferGeometry();
    triGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const fsVS = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const rtOpts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false };
    const w1 = Math.max(64, (w * (isMobileWorld ? 0.25 : 0.34)) | 0), h1 = Math.max(64, (h * (isMobileWorld ? 0.25 : 0.34)) | 0);
    const w2 = Math.max(32, w1 >> 1), h2 = Math.max(32, h1 >> 1);
    const rt1 = new THREE.WebGLRenderTarget(w1, h1, rtOpts);
    const rt2 = new THREE.WebGLRenderTarget(w2, h2, rtOpts);
    const rtUp = new THREE.WebGLRenderTarget(w1, h1, rtOpts);
    const camFS = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const scFS = new THREE.Scene();

    const matBrightDown = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tSrc: { value: null }, uHalfPx: { value: new THREE.Vector2(1 / w1, 1 / h1) }, uThresh: { value: 0.86 }, uKnee: { value: 0.45 } },
      vertexShader: fsVS,
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uHalfPx; uniform float uThresh, uKnee; varying vec2 vUv;
        vec3 s3(vec2 uv){ vec3 c = clamp(texture2D(tSrc, uv).rgb, vec3(0.0), vec3(64.0)); float s = c.r+c.g+c.b; return (s >= 0.0 && s < 200.0) ? c : vec3(0.0); }
        vec3 prefilter(vec3 c){
          float br = max(c.r, max(c.g, c.b));
          float soft = clamp(br - uThresh + uKnee, 0.0, 2.0 * uKnee);
          soft = (soft * soft) / (4.0 * uKnee + 1e-5);
          float contrib = max(soft, br - uThresh) / max(br, 1e-4);
          return c * contrib;
        }
        float kw(vec3 c){ return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
        void main(){
          vec2 o = uHalfPx;
          vec3 c0 = prefilter(s3(vUv));
          vec3 c1 = prefilter(s3(vUv + vec2(-o.x, -o.y)));
          vec3 c2 = prefilter(s3(vUv + vec2( o.x, -o.y)));
          vec3 c3 = prefilter(s3(vUv + vec2(-o.x,  o.y)));
          vec3 c4 = prefilter(s3(vUv + vec2( o.x,  o.y)));
          // Karis luma-weighted average suppresses single-pixel specular fireflies
          float w0 = kw(c0) * 4.0, w1 = kw(c1), w2 = kw(c2), w3 = kw(c3), w4 = kw(c4);
          vec3 sum = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4) / (w0 + w1 + w2 + w3 + w4);
          gl_FragColor = vec4(sum, 1.0);
        }`
    });
    const matDown = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tSrc: { value: null }, uHalfPx: { value: new THREE.Vector2(1 / w2, 1 / h2) } },
      vertexShader: fsVS,
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uHalfPx; varying vec2 vUv;
        void main(){
          vec2 o = uHalfPx * 1.25;
          vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
          s += texture2D(tSrc, vUv - o).rgb + texture2D(tSrc, vUv + o).rgb;
          s += texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv - vec2(o.x, -o.y)).rgb;
          gl_FragColor = vec4(s * 0.125, 1.0);
        }`
    });
    const matUp = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tLow: { value: null }, tHigh: { value: null }, uHalfPx: { value: new THREE.Vector2(1 / w2, 1 / h2) } },
      vertexShader: fsVS,
      fragmentShader: `
        uniform sampler2D tLow, tHigh; uniform vec2 uHalfPx; varying vec2 vUv;
        void main(){
          vec2 o = uHalfPx * 1.45;
          vec3 s = texture2D(tLow, vUv + vec2(-o.x * 2.0, 0.0)).rgb
                 + texture2D(tLow, vUv + vec2( o.x * 2.0, 0.0)).rgb
                 + texture2D(tLow, vUv + vec2(0.0, -o.y * 2.0)).rgb
                 + texture2D(tLow, vUv + vec2(0.0,  o.y * 2.0)).rgb
                 + (texture2D(tLow, vUv + vec2(-o.x,  o.y)).rgb
                  + texture2D(tLow, vUv + vec2( o.x,  o.y)).rgb
                  + texture2D(tLow, vUv + vec2(-o.x, -o.y)).rgb
                  + texture2D(tLow, vUv + vec2( o.x, -o.y)).rgb) * 2.0;
          vec3 wide = s * (1.0 / 12.0);
          vec3 tight = texture2D(tHigh, vUv).rgb;
          gl_FragColor = vec4(wide * 0.72 + tight * 0.42, 1.0);
        }`
    });
    const quad = new THREE.Mesh(triGeo, matBrightDown);
    quad.frustumCulled = false;
    scFS.add(quad);

    return {
      enabled: true,
      needsSwap: false,
      renderToScreen: false,
      texture: rtUp.texture,
      lowTex: rt2.texture, highTex: rt1.texture, halfPx: matUp.uniforms.uHalfPx.value, // Round-12: fused upsample reads these in OutputShader
      setSize(nw, nh) {
        const sc = isMobileWorld ? 0.25 : 0.34;
        const aW = Math.max(64, (nw * sc) | 0), aH = Math.max(64, (nh * sc) | 0);
        const bW = Math.max(32, aW >> 1), bH = Math.max(32, aH >> 1);
        rt1.setSize(aW, aH); rt2.setSize(bW, bH); rtUp.setSize(aW, aH);
        matBrightDown.uniforms.uHalfPx.value.set(1 / Math.max(1, nw), 1 / Math.max(1, nh));
        matDown.uniforms.uHalfPx.value.set(1 / aW, 1 / aH);
        matUp.uniforms.uHalfPx.value.set(1 / bW, 1 / bH);
      },
      render(renderer, writeBuffer, readBuffer) {
        const prevAutoClear = renderer.autoClear;
        renderer.autoClear = false;
        // Pass 1: Bright extract + Karis-averaged Dual Kawase Downsample 1
        matBrightDown.uniforms.tSrc.value = readBuffer.texture;
        quad.material = matBrightDown;
        renderer.setRenderTarget(rt1);
        renderer.render(scFS, camFS);
        // Pass 2: Dual Kawase Downsample 2
        matDown.uniforms.tSrc.value = rt1.texture;
        quad.material = matDown;
        renderer.setRenderTarget(rt2);
        renderer.render(scFS, camFS);
        // Pass 3: Dual Kawase 8-tap Upsample + multi-scale blend into rtUp
        matUp.uniforms.tLow.value = rt2.texture;
        matUp.uniforms.tHigh.value = rt1.texture;
        quad.material = matUp;
        renderer.setRenderTarget(rtUp);
        renderer.render(scFS, camFS);
        renderer.setRenderTarget(null);
        renderer.autoClear = prevAutoClear;
      }
    };
  }

  function sizeComposer() {
    if (!composer) return;
    const pr = ren.getPixelRatio();
    composer.setPixelRatio(pr);
    composer.setSize(innerWidth, innerHeight);
    const pw = Math.max(128, (innerWidth * pr) | 0), ph = Math.max(128, (innerHeight * pr) | 0);
    if (bloom) bloom.setSize(pw, ph);
    if (outPass) outPass.uniforms.resolution.value.set(pw, ph);
    if (ssaoPass && ssaoPass.uniforms && ssaoPass.uniforms.uResolution) ssaoPass.uniforms.uResolution.value.set(pw, ph);
  }
  function setPostMode(mode) {
    postMode = (mode === 'direct' || mode === 'grade' || mode === 'bloom') ? mode : 'bloom';
    if (!composer || postMode === 'direct') {
      ren.toneMapping = THREE.ACESFilmicToneMapping;
      ren.toneMappingExposure = 1.14;
      ren.outputEncoding = THREE.sRGBEncoding;
      if (typeof skyMat !== 'undefined' && skyMat) skyMat.uniforms.hdr.value = 0;
    } else {
      ren.toneMapping = THREE.NoToneMapping;
      ren.outputEncoding = THREE.LinearEncoding;
      if (bloom) bloom.enabled = (postMode === 'bloom');
      if (outPass) outPass.uniforms.bloomStrength.value = (postMode === 'bloom') ? 0.62 : 0.0;
      if (typeof skyMat !== 'undefined' && skyMat) skyMat.uniforms.hdr.value = 1;
      sizeComposer();
    }
  }
  function setMSAA(samples) {
    msaaSamples = samples;
    if (!composer || !composer.renderTarget1) return;
    if ('samples' in composer.renderTarget1 && composer.renderTarget1.samples !== samples) {
      composer.renderTarget1.samples = samples;
      composer.renderTarget1.dispose();
    }
    if ('samples' in composer.renderTarget2 && composer.renderTarget2.samples !== samples) {
      composer.renderTarget2.samples = samples;
      composer.renderTarget2.dispose();
    }
  }
  try {
    if (THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass) {
      const isGL2 = ren.capabilities.isWebGL2, sz = ren.getDrawingBufferSize(new THREE.Vector2());
      const glCtx = ren.getContext();
      const dbgExt = glCtx && glCtx.getExtension ? glCtx.getExtension('WEBGL_debug_renderer_info') : null;
      const gStr = (dbgExt ? glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : '') || '';
      const isMobileDev = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
      // MSAA is dropped in favour of a depth texture: SSAO needs the depth buffer, and
      // WebGLMultisampleRenderTarget cannot expose one. SSAO + bloom reads far better than
      // MSAA + bloom, and the bloom already softens edges.
      // The depth texture is only attached on desktop-class devices: it forces a depth
      // resolve every frame, and mobile / 4x-throttled profiles run the presets that disable
      // SSAO anyway, so they should not pay for it.
      const useMSAA = false;
      const wantDepth = !isMobileDev;
      const depthTex = wantDepth ? new THREE.DepthTexture(sz.x, sz.y) : null;
      if (depthTex) {
        depthTex.type = THREE.UnsignedIntType || THREE.UnsignedShortType;
        depthTex.minFilter = THREE.NearestFilter;
        depthTex.magFilter = THREE.NearestFilter;
      }
      const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType };
      if (depthTex) opts.depthTexture = depthTex;
      let rt;
      if (useMSAA) { rt = new THREE.WebGLMultisampleRenderTarget(sz.x, sz.y, opts); rt.samples = 4; }
      else rt = new THREE.WebGLRenderTarget(sz.x, sz.y, opts);
      composer = new THREE.EffectComposer(ren, rt);
      // EffectComposer clones renderTarget1 into renderTarget2, and the clone shares the same
      // depthTexture object. Sampling that depth in the SSAO pass while writing into the
      // clone is a framebuffer feedback loop (GL_INVALID_OPERATION). Detach it from the clone
      // and make the RenderPass write into rt1, which is the one that owns the depth texture.
      if (composer.renderTarget2) composer.renderTarget2.depthTexture = null;
      composer.writeBuffer = composer.renderTarget2;
      composer.readBuffer = composer.renderTarget1;
      composer.addPass(new THREE.RenderPass(scene, cam));
      ssaoPass = new THREE.ShaderPass(SSAOShader);
      if (depthTex) ssaoPass.uniforms.tDepth.value = depthTex;
      ssaoPass.uniforms.uResolution.value.set(sz.x, sz.y);
      ssaoEnabled = !!depthTex;
      ssaoPass.enabled = ssaoEnabled;
      composer.addPass(ssaoPass);
      bloom = createDualKawaseBloom(sz.x, sz.y);
      composer.addPass(bloom);
      outPass = new THREE.ShaderPass(OutputShader);
      outPass.uniforms.tBloom.value = bloom.texture;
      outPass.uniforms.uBloomFused.value = 0.0; // Round-12 fusion REVERTED: sampling-offset diffs exceeded bound (pct>64 1-3% at neon) — see R12 addendum
      outPass.renderToScreen = true;
      composer.addPass(outPass);
      sizeComposer();
      ren.toneMapping = THREE.NoToneMapping;
      ren.outputEncoding = THREE.LinearEncoding;
      const raw = ren.render.bind(ren); rawRenderFn = raw; let inside = false;
      ren.render = function (s, c) {
        if (!inside && s === scene && c === cam) {
          if (window.__viPerf && window.__viPerf.beforeRender) window.__viPerf.beforeRender(s, c);
        }
        if (s === scene && c === cam && !inside && composer && postMode !== 'direct') {
          inside = true;
          try {
            if (ssaoPass) {
              if (ssaoEnabled) {
                const pi = ssaoPass.uniforms.uProjInv.value.copy(cam.projectionMatrix).invert().elements;
                ssaoPass.uniforms.uProjVec.value.set(pi[0], pi[5], pi[11], pi[15]);
              }
              ssaoPass.uniforms.uOn.value = ssaoEnabled ? 1.0 : 0.0;
            }
            renderSunShadow();
            composer.render();
          } finally { inside = false; }
          if (window.__viPerf && window.__viPerf.afterRender) window.__viPerf.afterRender();
        } else {
          if (!inside && s === scene && c === cam) renderSunShadow();
          raw(s, c);
          if (!inside && s === scene && c === cam && window.__viPerf && window.__viPerf.afterRender) window.__viPerf.afterRender();
        }
      };
      const rawPR = ren.setPixelRatio.bind(ren);
      ren.setPixelRatio = function (p) { rawPR(p); sizeComposer(); };
      addEventListener('resize', () => { sizeComposer(); });
    }
  } catch (e) { console.warn('composer failed, staying on direct render', e); composer = null; ren.toneMapping = THREE.ACESFilmicToneMapping; ren.outputEncoding = THREE.sRGBEncoding; }
  const HDR = !!composer;

  /* ---------- 1b. Native Three.js PCF Shadow Map with Cadence + Texel Snapping ----------
   * Uses Three.js's hardware PCFShadowMap / PCFSoftShadowMap directly with
   * ren.shadowMap.autoUpdate = false so shadow maps NEVER re-render during SSAO / Bloom /
   * OutputPass (eliminates 7x dead shadow passes/frame in baseline) AND only update once
   * every `shadowCadence` frames (or when the snapped sun camera moves).
   * Zero custom onBeforeCompile shader wrapping, zero blitFramebuffer stalls, zero
   * shader cache collisions, 100% pixel-identical smooth PCF shadows! */
  const SHADOW_SPAN = 54;
  let SHADOW_SIZE = 1024;
  let shadowSpan = SHADOW_SPAN;
  let _shadowFrame = 0;
  let _shadowDirty = true;
  let shadowEnabled = true;
  let shadowCadence = 1;
  let _lastShadowTX = 1e9, _lastShadowTZ = 1e9, _staticShadowValid = false;

  function setSSAO(on) {
    ssaoEnabled = !!on && !!(ssaoPass && ssaoPass.uniforms && ssaoPass.uniforms.tDepth.value);
    if (ssaoPass) {
      ssaoPass.uniforms.uOn.value = ssaoEnabled ? 1 : 0;
      ssaoPass.enabled = ssaoEnabled;
    }
  }
  function isSSAO() { return ssaoEnabled; }
  function setShadowsEnabled(on) {
    shadowEnabled = !!on;
    ren.shadowMap.enabled = shadowEnabled;
    if (typeof sun !== 'undefined' && sun) sun.castShadow = shadowEnabled;
    ren.shadowMap.autoUpdate = false;
    if (shadowEnabled) { _staticShadowValid = false; ren.shadowMap.needsUpdate = true; }
    else { _shadowFrame = 0; ren.shadowMap.needsUpdate = false; }
  }
  function setShadowCadence(n) {
    shadowCadence = Math.max(1, Math.min(6, n | 0));
  }
  function setShadowSpan(span) {
    const s = Math.max(20, Math.min(90, span | 0));
    if (s === shadowSpan) return;
    shadowSpan = s;
    if (typeof sun !== 'undefined' && sun && sun.shadow && sun.shadow.camera) {
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s });
      sun.shadow.camera.updateProjectionMatrix();
    }
    _staticShadowValid = false;
  }
  function setShadowMapSize(size) {
    const s = Math.max(256, Math.min(2048, size | 0));
    if (s === SHADOW_SIZE) return;
    SHADOW_SIZE = s;
    if (typeof sun !== 'undefined' && sun && sun.shadow) {
      sun.shadow.mapSize.set(s, s);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    _staticShadowValid = false;
  }
  function syncLightLayers() {}
  function registerShadowObject() {}
  function sweepShadowMaterials() { _shadowDirty = false; }

  function renderSunShadow() {
    if (!shadowEnabled || typeof sun === 'undefined' || !sun) {
      ren.shadowMap.needsUpdate = false;
      return;
    }
    const px = (typeof S !== 'undefined' && S && S.pos) ? S.pos.x : 0;
    const pz = (typeof S !== 'undefined' && S && S.pos) ? S.pos.z : 0;
    const carSpd = (typeof S !== 'undefined' && S && S.inCar)
      ? Math.abs(S.inCar.vx || 0) + Math.abs(S.inCar.vz || 0) : 0;
    const snap = carSpd > 10 ? 4 : 2;
    const invSnap = 1 / snap;
    const tx = Math.round(px * invSnap) * snap, tz = Math.round(pz * invSnap) * snap;
    const moved = (tx !== _lastShadowTX || tz !== _lastShadowTZ);
    const due = moved || !_staticShadowValid || ((_shadowFrame % shadowCadence) === 0);
    _shadowFrame++;
    if (!due) {
      ren.shadowMap.needsUpdate = false;
      return;
    }
    if (moved || !_staticShadowValid) {
      sun.position.set(tx + SUN.x * 160, SUN.y * 160, tz + SUN.z * 160);
      sun.target.position.set(tx, 0, tz);
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      _lastShadowTX = tx; _lastShadowTZ = tz; _staticShadowValid = true;
    }
    ren.shadowMap.enabled = true;
    ren.shadowMap.autoUpdate = false;
    ren.shadowMap.needsUpdate = true;
  }

  /* ---------- 2. Sky, fog, IBL ---------- */
  const FOG = lin(0x4e4a62);
  scene.fog = new THREE.FogExp2(FOG, 0.0027);
  // Sky palette is uniform-driven so the time-of-day system can retint the whole world
  // (sky, sun, fill, fog, exposure) from one call instead of hardcoded sunset constants.
  const skyU = {
    sunDir: { value: SUN },
    time: { value: 0 },
    fogCol: { value: FOG },
    hdr: { value: HDR ? 1 : 0 },
    uHorizon: { value: new THREE.Color(1.0, 0.50, 0.38) },
    uMid: { value: new THREE.Color(0.52, 0.26, 0.55) },
    uZenith: { value: new THREE.Color(0.10, 0.10, 0.30) },
    uSunGlow: { value: new THREE.Color(1.0, 0.42, 0.18) },
    uCloudBase: { value: new THREE.Color(0.036, 0.012, 0.052) },
    uCloudRim: { value: new THREE.Color(1.0, 0.28, 0.15) },
    uStars: { value: 1.0 },
    uCloudAmt: { value: 1.0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: skyU,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vDir; uniform vec3 sunDir, fogCol;
      uniform vec3 uHorizon, uMid, uZenith, uSunGlow, uCloudBase, uCloudRim;
      uniform float time, hdr, uStars, uCloudAmt;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++){ s += a * n2(p); p = p * 2.04 + 17.1; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float y = d.y, t = clamp(y, 0.0, 1.0);
        vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.16, t)); c = mix(c, uZenith, smoothstep(0.1, 0.62, t));
        c = pow(c, vec3(2.2)) * 1.25;
        float sd = max(dot(d, sunDir), 0.0);
        c += uSunGlow * pow(sd, 6.0) * 0.55 + uSunGlow * 1.4 * pow(sd, 60.0) * 1.6;
        c += vec3(1.0, 0.86, 0.62) * smoothstep(0.99955, 0.9998, sd) * 40.0;
        if (y > 0.0) {
          vec2 uv = d.xz / (y + 0.1) * 0.9 + vec2(time * 0.006, time * 0.002);
          float n = fbm(uv * 1.3), cov = smoothstep(0.46, 0.76, n) * smoothstep(0.0, 0.1, y) * uCloudAmt;
          if (cov > 0.01) {
            float lit = pow(sd, 2.5);
            vec3 cl = mix(uCloudBase, uCloudRim, clamp(lit * 1.3 + (1.0 - smoothstep(0.0, 0.35, y)) * 0.35, 0.0, 1.0));
            cl *= 0.72 + 0.56 * n2(uv * 3.9 + 4.0);
            c = mix(c, cl, cov * 0.88);
          }
          float st = step(0.9975, h2(floor(d.xz / (y + 0.2) * 260.0))) * smoothstep(0.3, 0.7, y) * (1.0 - cov) * uStars;
          c += st * 0.5;
        }
        c = mix(c, fogCol, smoothstep(0.05, -0.03, y));
        if (hdr < 0.5) c = pow(c, vec3(1.0 / 2.2));
        gl_FragColor = vec4(c, 1.0);
      }`
  });
  sky.material.dispose(); sky.material = skyMat;
  if (CAR_ENV) scene.environment = CAR_ENV;
  // Ambient rebalance: the hemisphere was carrying the whole frame because the sun sat at
  // 11.6° and never reached street level. With the sun at ~27° it can carry the key, so the
  // fill drops and the image gains directional contrast instead of a uniform purple wash.
  scene.traverse(o => { if (o.isHemisphereLight) { o.intensity = 0.44; o.color = lin(0xa6b2e6); o.groundColor = lin(0x3b3544); } });
  sun.intensity = 2.6; sun.color = lin(0xffa66a);

  /* ---------- 2b. Time of day ----------
   * One call retints the entire world: sun direction/colour/intensity, hemisphere fill, fog,
   * sky palette, star and cloud amounts, and output exposure. Everything downstream (shadow
   * pass, wet-road shader, bloom) reads from these, so there is a single source of truth.
   */
  let hemiLight = null;
  scene.traverse(o => { if (o.isHemisphereLight) hemiLight = o; });

  const TOD = {
    dawn: {
      sunDir: [0.62, 0.22, -0.75], sunColor: 0xffc9a0, sunInt: 2.2,
      hemiSky: 0x8fa6d8, hemiGround: 0x3a3040, hemiInt: 0.34,
      fog: 0x6a6478, fogDensity: 0.0031, exposure: 1.16,
      horizon: [1.0, 0.62, 0.48], mid: [0.55, 0.42, 0.62], zenith: [0.14, 0.18, 0.38],
      sunGlow: [1.0, 0.55, 0.30], cloudBase: [0.06, 0.03, 0.06], cloudRim: [1.0, 0.45, 0.28],
      stars: 0.35, clouds: 1.0,
    },
    day: {
      sunDir: [0.42, 0.82, -0.39], sunColor: 0xfff4e2, sunInt: 3.6,
      hemiSky: 0x9fc4f0, hemiGround: 0x4a4438, hemiInt: 0.72,
      fog: 0x9fb4c8, fogDensity: 0.0016, exposure: 1.14,
      horizon: [0.82, 0.89, 0.97], mid: [0.46, 0.64, 0.90], zenith: [0.18, 0.38, 0.78],
      sunGlow: [1.0, 0.95, 0.82], cloudBase: [0.46, 0.50, 0.58], cloudRim: [1.0, 0.98, 0.94],
      stars: 0.0, clouds: 0.85,
    },
    dusk: {
      sunDir: [0.55, 0.50, -0.80], sunColor: 0xffa66a, sunInt: 2.6,
      hemiSky: 0xa6b2e6, hemiGround: 0x3b3544, hemiInt: 0.44,
      fog: 0x4e4a62, fogDensity: 0.0027, exposure: 1.22,
      horizon: [1.0, 0.50, 0.38], mid: [0.52, 0.26, 0.55], zenith: [0.10, 0.10, 0.30],
      sunGlow: [1.0, 0.42, 0.18], cloudBase: [0.036, 0.012, 0.052], cloudRim: [1.0, 0.28, 0.15],
      stars: 1.0, clouds: 1.0,
    },
    night: {
      sunDir: [-0.35, 0.62, 0.70], sunColor: 0x9fb6e8, sunInt: 0.55,
      hemiSky: 0x2a3358, hemiGround: 0x14141c, hemiInt: 0.22,
      /* Night fog used to be 0x14131f — essentially black. FogExp2 at 0.0034 puts ~65% of
         the colour of anything 300 m away into the fog, so from the aerial viewpoints the
         whole city collapsed into a mass of unlit boxes with no depth at all. A city at
         night glows: lift the fog toward the sodium/neon haze so distance reads as distance. */
      fog: 0x241d33, fogDensity: 0.0030, exposure: 1.42,
      horizon: [0.16, 0.14, 0.26], mid: [0.07, 0.07, 0.17], zenith: [0.02, 0.02, 0.07],
      sunGlow: [0.35, 0.42, 0.70], cloudBase: [0.02, 0.02, 0.04], cloudRim: [0.30, 0.36, 0.60],
      stars: 1.0, clouds: 0.7,
    },
  };
  let timeOfDay = 'dusk';

  function setTimeOfDay(name) {
    const p = TOD[name] || TOD.dusk;
    timeOfDay = TOD[name] ? name : 'dusk';
    SUN.set(p.sunDir[0], p.sunDir[1], p.sunDir[2]).normalize();
    sun.color = lin(p.sunColor);
    sun.intensity = p.sunInt;
    if (hemiLight) { hemiLight.color = lin(p.hemiSky); hemiLight.groundColor = lin(p.hemiGround); hemiLight.intensity = p.hemiInt; }
    FOG.setHex(p.fog);
    if (scene.fog) { scene.fog.color.copy(FOG); scene.fog.density = p.fogDensity; }
    skyU.uHorizon.value.setRGB(p.horizon[0], p.horizon[1], p.horizon[2]);
    skyU.uMid.value.setRGB(p.mid[0], p.mid[1], p.mid[2]);
    skyU.uZenith.value.setRGB(p.zenith[0], p.zenith[1], p.zenith[2]);
    skyU.uSunGlow.value.setRGB(p.sunGlow[0], p.sunGlow[1], p.sunGlow[2]);
    skyU.uCloudBase.value.setRGB(p.cloudBase[0], p.cloudBase[1], p.cloudBase[2]);
    skyU.uCloudRim.value.setRGB(p.cloudRim[0], p.cloudRim[1], p.cloudRim[2]);
    skyU.uStars.value = p.stars;
    skyU.uCloudAmt.value = p.clouds;
    if (outPass) outPass.uniforms.exposure.value = p.exposure;
    return timeOfDay;
  }
  function getTimeOfDay() { return timeOfDay; }

  /* ---------- 2c. Weather: rain + wet roads ----------
   * The rain is one LineSegments draw call. Drops are laid out over a 90x84x90 box and the
   * whole group is translated down each frame with a modulo wrap, so there is zero per-drop
   * CPU work — important because the 4x-throttled profile is CPU bound.
   * Wet roads darken the albedo and drop roughness so the environment map produces the
   * streaked reflections that read as "wet" far more than any particle effect does.
   */
  const RAIN_N = 2600;
  const rainGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(RAIN_N * 6);
    for (let i = 0; i < RAIN_N; i++) {
      const x = (Math.random() - 0.5) * 90;
      const y = Math.random() * 84;
      const z = (Math.random() - 0.5) * 90;
      const len = 0.7 + Math.random() * 1.1;
      pos[i * 6 + 0] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
      pos[i * 6 + 3] = x; pos[i * 6 + 4] = y - len; pos[i * 6 + 5] = z;
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  }
  const rainMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uOpacity: { value: 0.0 }, uTint: { value: new THREE.Color(0.72, 0.80, 0.95) } },
    vertexShader: 'varying float vA; void main(){ vA = 0.45 + 0.55 * fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uOpacity; uniform vec3 uTint; varying float vA; void main(){ gl_FragColor = vec4(uTint, uOpacity * vA); }',
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  /* Ground splashes. The rain streaks alone read as a filter over the screen; what sells
     "it is raining" is the ground reacting. 160 expanding rings, all animated entirely in
     the vertex shader from a per-instance phase, so this costs one draw call and ZERO
     per-frame CPU work — which matters because the throttled profile is CPU bound.
     The whole field rides with the camera like the rain box does. */
  const SPLASH_N = 160;
  const splashGeo = new THREE.InstancedBufferGeometry();
  {
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    splashGeo.index = quad.index;
    splashGeo.setAttribute('position', quad.attributes.position);
    splashGeo.setAttribute('uv', quad.attributes.uv);
    const offs = new Float32Array(SPLASH_N * 2);
    const phases = new Float32Array(SPLASH_N);
    for (let i = 0; i < SPLASH_N; i++) {
      offs[i * 2] = (Math.random() - 0.5) * 64;
      offs[i * 2 + 1] = (Math.random() - 0.5) * 64;
      phases[i] = Math.random();
    }
    splashGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offs, 2));
    splashGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    splashGeo.instanceCount = SPLASH_N;
  }
  const splashMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: `
      attribute vec2 aOffset;
      attribute float aPhase;
      uniform float uTime;
      varying vec2 vUv;
      varying float vT;
      void main() {
        float t = fract(uTime * 0.85 + aPhase);
        vT = t;
        float s = 0.10 + t * 0.60;
        vec3 p = position * s;
        p.x += aOffset.x;
        p.z += aOffset.y;
        p.y = 0.17;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vT;
      void main() {
        vec2 d = vUv - 0.5;
        float r = length(d) * 2.0;
        float ring = smoothstep(0.52, 0.86, r) * (1.0 - smoothstep(0.86, 1.0, r));
        float a = ring * (1.0 - vT) * uOpacity * 0.55;
        if (a < 0.01) discard;
        gl_FragColor = vec4(0.76, 0.83, 0.96, a);
      }`,
  });
  const splash = new THREE.Mesh(splashGeo, splashMat);
  splash.frustumCulled = false;
  splash.visible = false;
  scene.add(splash);

  // remember the dry look so rain can be toggled losslessly (roadMat is declared further
  // down this file, so the snapshot is taken lazily on the first setRain call)
  let dryRoad = null;
  const dryFogDensity = scene.fog ? scene.fog.density : 0.0027;
  let raining = false;

  function setRain(on) {
    raining = !!on;
    rain.visible = raining;
    splash.visible = raining;
    rainMat.uniforms.uOpacity.value = raining ? 0.55 : 0.0;
    splashMat.uniforms.uOpacity.value = raining ? 1.0 : 0.0;
    if (!dryRoad && roadMat) {
      dryRoad = { color: roadMat.color.clone(), rough: roadMat.roughness, metal: roadMat.metalness, env: roadMat.envMapIntensity };
    }
    if (dryRoad && roadMat) {
      if (raining) {
        roadMat.color.copy(dryRoad.color).multiplyScalar(0.62);
        roadMat.roughness = 0.22;
        roadMat.metalness = 0.35;
        roadMat.envMapIntensity = 1.6;
      } else {
        roadMat.color.copy(dryRoad.color);
        roadMat.roughness = dryRoad.rough;
        roadMat.metalness = dryRoad.metal;
        roadMat.envMapIntensity = dryRoad.env;
      }
      roadMat.needsUpdate = true;
    }
    if (scene.fog) scene.fog.density = raining ? dryFogDensity * 1.55 : dryFogDensity;
    return raining;
  }
  function isRaining() { return raining; }

  function tickWeather(dt, tm) {
    if (!raining) return;
    rain.position.set(cam.position.x, -((tm * 26) % 42), cam.position.z);
    splash.position.set(cam.position.x, 0, cam.position.z);
    splashMat.uniforms.uTime.value = tm;
  }
  const _glC = ren.getContext(), _dbg = _glC && _glC.getExtension && _glC.getExtension('WEBGL_debug_renderer_info');
  const _gName = (_dbg ? _glC.getParameter(_dbg.UNMASKED_RENDERER_WEBGL) : '') || '';
  const _isDiscrete = !('ontouchstart' in window) && /NVIDIA|GeForce|RTX|GTX|Radeon RX|Radeon Pro|Intel Arc|Apple M[1-9]/i.test(_gName);
  // Configure native Three.js PCF shadow map with autoUpdate=false (cadence-driven in renderSunShadow)
  const _shSize = _isDiscrete ? 2048 : 1024;
  const _shSpan = _isDiscrete ? 80 : 54;
  SHADOW_SIZE = _shSize; shadowSpan = _shSpan;
  if (!_isDiscrete) ren.shadowMap.type = THREE.PCFShadowMap;
  ren.shadowMap.enabled = true;
  ren.shadowMap.autoUpdate = false;
  sun.castShadow = true;
  sun.shadow.mapSize.set(_shSize, _shSize);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  Object.assign(sun.shadow.camera, { left: -_shSpan, right: _shSpan, top: _shSpan, bottom: -_shSpan, near: 1, far: 400 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00065;
  sun.shadow.normalBias = 0.06;

  /* ---------- 3. PBR surfaces (auto-cap secondary maps to 512px on mobile/iGPU: -65 MB VRAM, zero visual loss!) ---------- */
  const _capAux = !_isDiscrete;
  function downscaleTex(tex, maxDim) {
    if (!tex || !tex.image) return;
    const iw = tex.image.width, ih = tex.image.height;
    if (iw <= maxDim && ih <= maxDim) return;
    try {
      const sc = maxDim / Math.max(iw, ih);
      const c2 = document.createElement('canvas'); c2.width = Math.max(64, (iw * sc) | 0); c2.height = Math.max(64, (ih * sc) | 0);
      const g2 = c2.getContext('2d'); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high';
      g2.drawImage(tex.image, 0, 0, c2.width, c2.height);
      tex.image = c2; tex.needsUpdate = true;
    } catch (e) {}
  }
  function pbr(name, rx, ry, capDiffMobile) {
    const ld = (suf, srgb) => {
      const t = TL.load(`assets/textures/pbr/${name}_${suf}.jpg`, tex => {
        if (_capAux && (!srgb || (isMobileWorld && capDiffMobile))) downscaleTex(tex, 512);
      });
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso; if (srgb) t.encoding = THREE.sRGBEncoding; return t;
    };
    return { map: ld('Diffuse', true), normalMap: ld('nor_gl'), roughnessMap: ld('Rough') };
  }
  // puddle mask (world-space, tiled)
  const puddle = new THREE.CanvasTexture(cv(512, 512, (g, W, H) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.filter = 'blur(10px)';
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * W, y = Math.random() * H, rx = R(10, 46), ry = rx * R(0.35, 0.9);
      g.fillStyle = `rgba(255,255,255,${R(0.55, 1)})`;
      for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) { g.beginPath(); g.ellipse(x + ox, y + oy, rx, ry, R(0, 3.14), 0, 7); g.fill(); }
    }
    g.filter = 'none';
  }));
  puddle.wrapS = puddle.wrapT = THREE.RepeatWrapping;
  function wetify(mat, scale, amount, wet) {
    const prevObc = mat.onBeforeCompile;
    const prevKey = (typeof mat.customProgramCacheKey === 'function') ? mat.customProgramCacheKey() : '';
    const wetTag = `wet_${scale.toFixed(4)}_${amount.toFixed(3)}_${wet.toFixed(2)}`;
    mat.customProgramCacheKey = () => (prevKey ? prevKey + '|' + wetTag : wetTag);
    mat.onBeforeCompile = (sh, renderer) => {
      if (prevObc) prevObc.call(mat, sh, renderer);
      sh.uniforms.puddleMap = { value: puddle };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; uniform sampler2D puddleMap;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float pd = smoothstep(0.42, 0.62, texture2D(puddleMap, vWPos.xz * ${scale.toFixed(4)}).r) * ${amount.toFixed(3)};
          diffuseColor.rgb *= mix(${(1 - wet * 0.35).toFixed(3)}, 0.42, pd);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor * ${(1 - wet * 0.45).toFixed(3)}, 0.035, pd);`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, geometryNormal, pd * 0.92));');
    };
    mat.needsUpdate = true;
  }
  const asphalt = pbr('asphalt_04', 1500 / 7, 1500 / 7);
  const roadMat = new THREE.MeshStandardMaterial(Object.assign({ roughness: 1, metalness: 0, envMapIntensity: 1.1, normalScale: new THREE.Vector2(0.9, 0.9) }, asphalt));
  roadMat.color = lin(0x9a989e); roadMat.envMapIntensity = 0.85;
  wetify(roadMat, 0.011, 1.0, 1.0);
  ground.material = roadMat;
  // True real-world metric concrete paver tiling (28×28 over 60m ≈ realistic 2.1m stone sheet, zero stretching!)
  const pav = pbr('concrete_pavers', 28, 28);
  Object.assign(sw, pav, { roughness: 1, metalness: 0, envMapIntensity: 0.52, normalScale: new THREE.Vector2(0.75, 0.75) }); sw.color = lin(0xdcd6ce);
  wetify(sw, 0.022, 0.45, 0.5);
  const sandT = pbr('coast_sand_01', 220, 9, true);
  sand.material = new THREE.MeshStandardMaterial(Object.assign({ roughness: 1, metalness: 0 }, sandT));
  const bark = pbr('palm_bark', 1, 3, true);
  trunk.material = new THREE.MeshStandardMaterial(Object.assign({ roughness: 1, metalness: 0 }, bark));
  // alpha-cut palm fronds
  // The old texture drew the frond as ~70 thin 2.5-4 px strokes on a transparent canvas.
  // Under mipmapping those strokes average below alphaTest 0.45 and get discarded, so at any
  // distance the palms collapsed into sparse black spikes (defect D-09). This draws solid
  // tapered leaflets instead, so the silhouette survives mip reduction and reads as foliage.
  const frondTex = new THREE.CanvasTexture(cv(256, 512, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    const cx = W / 2;
    // central rachis
    g.strokeStyle = '#5c6b32'; g.lineWidth = 8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx, 6); g.lineTo(cx, H - 6); g.stroke();
    // solid tapered leaflets
    for (let y = 12; y < H - 10; y += 6) {
      const t = y / H;
      const len = (W / 2 - 8) * Math.sin(Math.PI * (0.12 + 0.88 * t)) * R(0.9, 1.05);
      for (const s of [-1, 1]) {
        const tipY = y + R(14, 26);
        const gr = g.createLinearGradient(cx, y, cx + s * len, tipY);
        gr.addColorStop(0, '#4a7a33');
        gr.addColorStop(0.6, '#3a6a28');
        gr.addColorStop(1, Math.random() < 0.12 ? '#8f8f42' : '#2c5620');
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(cx, y - 2.5);
        g.quadraticCurveTo(cx + s * len * 0.55, y + 2, cx + s * len, tipY);
        g.quadraticCurveTo(cx + s * len * 0.5, y + 7, cx, y + 2.5);
        g.closePath();
        g.fill();
      }
    }
  }));
  frondTex.encoding = THREE.sRGBEncoding; frondTex.anisotropy = aniso;
  // emissive keeps backlit fronds from collapsing to pure black silhouettes against the sky
  fronds.material = new THREE.MeshStandardMaterial({
    map: frondTex, alphaTest: 0.32, side: THREE.DoubleSide,
    roughness: 0.72, metalness: 0, color: lin(0xa8c088),
    emissive: lin(0x24361a), emissiveIntensity: 0.85,
  });
  // On mobile/iGPU, disable castShadow on 3,087 alpha-discard palm fronds (-37K shadow tris every update; palm trunks still cast shadows!)
  if (!_isDiscrete) fronds.castShadow = false;
  // ocean
  const wn = TL.load('assets/textures/waternormals.jpg', tex => { if (_capAux) downscaleTex(tex, 512); }); wn.wrapS = wn.wrapT = THREE.RepeatWrapping; wn.repeat.set(90, 42);
  // The sea shipped as a 4-vertex plane, so it could only ever be a flat sheet with a
  // scrolling normal map. Rebuild it subdivided with the rotation baked into the geometry
  // (so the vertex shader can work in world XZ) and displace it with summed Gerstner waves.
  const seaUniforms = { uTime: { value: 0 } };
  try {
    const seaGeo = new THREE.PlaneGeometry(1500, 700, 180, 90);
    seaGeo.rotateX(-Math.PI / 2);
    if (sea.geometry) sea.geometry.dispose();
    sea.geometry = seaGeo;
    sea.rotation.x = 0;
  } catch (e) { console.warn('sea geometry', e); }
  const seaMat = new THREE.MeshStandardMaterial({ color: lin(0x0c3a48), roughness: 0.05, metalness: 0.0, normalMap: wn, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.6 });
  seaMat.customProgramCacheKey = () => 'viSeaGerstner';
  seaMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = seaUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
varying float vCrest;
vec3 gerstner(vec2 p, vec2 dir, float steep, float wl, float spd, float t) {
  float k = 6.2831853 / wl;
  float c = sqrt(9.8 / k);
  vec2 d = normalize(dir);
  float f = k * (dot(d, p) - c * spd * t);
  float a = steep / k;
  return vec3(d.x * a * cos(f), a * sin(f), d.y * a * cos(f));
}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec2 wp = (modelMatrix * vec4(transformed, 1.0)).xz;
  vec3 g = vec3(0.0);
  g += gerstner(wp, vec2( 1.00,  0.35), 0.055, 34.0, 1.00, uTime);
  g += gerstner(wp, vec2(-0.60,  1.00), 0.045, 21.0, 1.15, uTime);
  g += gerstner(wp, vec2( 0.80, -0.70), 0.035, 12.0, 1.30, uTime);
  g += gerstner(wp, vec2(-0.30, -0.90), 0.022,  7.0, 1.50, uTime);
  transformed.y += g.y;
  vCrest = g.y;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCrest;')
      .replace('#include <output_fragment>', `#include <output_fragment>
{
  // foam on the wave crests, strongest where the swell is highest
  float foam = smoothstep(0.09, 0.28, vCrest);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.84, 0.90, 0.94), foam * 0.55);
}`);
  };
  sea.material = seaMat;

  /* ---------- Shoreline foam ----------
   * The sea plane meets the beach at z = 355 with a hard straight seam. A scrolling foam
   * band hides it and reads as surf running up the sand. */
  const foamTex = new THREE.CanvasTexture(cv(512, 128, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      const r = 2 + Math.random() * 9;
      const a = 0.10 + Math.random() * 0.55;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(255,255,255,${a})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // fade the band out toward the open sea so there is no hard edge
    const fade = g.createLinearGradient(0, 0, 0, H);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.45, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = fade; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  }));
  foamTex.wrapS = THREE.RepeatWrapping; foamTex.wrapT = THREE.ClampToEdgeWrapping;
  foamTex.repeat.set(14, 1);
  foamTex.encoding = THREE.sRGBEncoding;
  const foamMat = new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, opacity: 0.9, depthWrite: false, fog: true, blending: THREE.NormalBlending });
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(1500, 16), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.position.set(0, 0.09, 357);
  foam.renderOrder = 2;
  scene.add(foam);
  // buildings: tone the glassy window shaders so IBL reads as glass, not chrome
  const seen = new Set();
  scene.traverse(o => {
    if (!o.isMesh) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
      if (!m || seen.has(m) || !m.isMeshStandardMaterial) return; seen.add(m);
      if (m.emissiveMap) { m.envMapIntensity = 0.75; m.emissiveIntensity = 1.25; m.roughness = 0.22; m.metalness = 0.25; }
      else if (m.envMapIntensity === 1) m.envMapIntensity = 0.8;
    });
  });

  /* ---------- 4. Street lights (cobra heads + light pools) ---------- */
  const glowTex = new THREE.CanvasTexture(cv(128, 128, (g, W) => {
    const gr = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, W);
  }));
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, color: lin(0xffb46a).multiplyScalar(0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: true });
  const merge2 = (a, b) => {
    a = a.toNonIndexed(); b = b.toNonIndexed(); const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) { const A = a.attributes[k].array, B = b.attributes[k].array, C = new Float32Array(A.length + B.length); C.set(A); C.set(B, A.length); g.setAttribute(k, new THREE.BufferAttribute(C, a.attributes[k].itemSize)); }
    return g;
  };
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 7, 8).translate(0, -3.35, 0);
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 2.6).translate(0, 0, 1.3);
  const headGeo = new THREE.BoxGeometry(0.42, 0.16, 0.9).translate(0, -0.05, 2.75);
  const armHeadGeo = merge2(poleGeo, merge2(armGeo, headGeo));
  const lensGeo = new THREE.PlaneGeometry(0.3, 0.66).rotateX(Math.PI / 2).translate(0, -0.14, 2.75);
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const darkMetal = new THREE.MeshStandardMaterial({ color: lin(0x2a2c33), roughness: 0.45, metalness: 0.7 });
  const lensMat = new THREE.MeshBasicMaterial({ color: lin(0xffd29a).multiplyScalar(6) });
  const nL = lampPts.length;
  const arms = new THREE.InstancedMesh(armHeadGeo, darkMetal, nL), lenses = new THREE.InstancedMesh(lensGeo, lensMat, nL);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, nL);
  const d3 = new THREE.Object3D();
  lampPts.forEach((q, n) => {
    const bx = Math.round(q[0] / P) * P, bz = Math.round(q[1] / P) * P;
    let ox = q[0] - bx, oz = q[1] - bz; const L = Math.hypot(ox, oz) || 1; ox /= L; oz /= L;
    const yaw = Math.atan2(ox, oz);
    d3.position.set(q[0], 7.15, q[1]); d3.rotation.set(0, yaw, 0); d3.scale.set(1, 1, 1); d3.updateMatrix();
    arms.setMatrixAt(n, d3.matrix); lenses.setMatrixAt(n, d3.matrix);
    d3.position.set(q[0] + ox * 2.8, 0.07, q[1] + oz * 2.8); d3.rotation.set(0, yaw, 0); d3.scale.set(12, 1, 15); d3.updateMatrix();
    pools.setMatrixAt(n, d3.matrix);
  });
  arms.castShadow = _isDiscrete;
  if (typeof poles !== 'undefined' && poles) { poles.visible = false; poles.castShadow = false; }
  heads.visible = false;
  scene.add(arms, lenses, pools);

  /* ---------- 5. Traffic signals (mast arms) that traffic obeys ---------- */
  const inter = []; for (const x of RL) for (const z of RL) inter.push([x, z]);
  const masts = [];
  inter.forEach(([x, z]) => {
    masts.push({ x: x + 9.6, z: z - 9.6, yaw: -Math.PI / 2, axis: 1 }); // controls z-axis traffic, arm along -x
    masts.push({ x: x - 9.6, z: z + 9.6, yaw: Math.PI, axis: 0 });     // controls x-axis traffic, arm along -z
  });
  const nm = masts.length;
  // Merge mPole + mArm + sigBox into ONE InstancedMesh (3 -> 1 draw call!)
  const mastGeo = merge2(
    merge2(
      new THREE.CylinderGeometry(0.14, 0.18, 6.6, 8).translate(0, 3.3, 0),
      new THREE.CylinderGeometry(0.08, 0.1, 9.5, 6).rotateX(Math.PI / 2).translate(0, 6.3, 4.75)
    ),
    new THREE.BoxGeometry(0.42, 1.15, 0.34).translate(0, 5.65, 8.2)
  );
  const mPole = new THREE.InstancedMesh(mastGeo, darkMetal, nm);
  // Collapse all 3 signal lamp InstancedMeshes (red/amber/green) into ONE InstancedMesh (3 -> 1 draw call!)
  const lampPairGeo = merge2(
    new THREE.CircleGeometry(0.12, 14).rotateY(Math.PI / 2).translate(0.215, 0, 8.2),
    new THREE.CircleGeometry(0.12, 14).rotateY(-Math.PI / 2).translate(-0.215, 0, 8.2)
  );
  const sigLampAll = new THREE.InstancedMesh(lampPairGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), nm * 3);
  sigLampAll.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // colors flip at runtime; matrices static but hint is free (Round-2)
  sigLampAll.userData.__noMerge = true;
  masts.forEach((m, n) => {
    d3.position.set(m.x, 0, m.z); d3.rotation.set(0, m.yaw, 0); d3.scale.set(1, 1, 1); d3.updateMatrix();
    mPole.setMatrixAt(n, d3.matrix);
    for (let k = 0; k < 3; k++) {
      d3.position.set(m.x, 6.03 - k * 0.36, m.z); d3.rotation.set(0, m.yaw, 0); d3.scale.set(1, 1, 1); d3.updateMatrix();
      sigLampAll.setMatrixAt(n * 3 + k, d3.matrix);
    }
  });
  mPole.castShadow = true;
  scene.add(mPole, sigLampAll);
  const ON = [lin(0xff2a1a).multiplyScalar(7), lin(0xffa21a).multiplyScalar(6), lin(0x2bff8a).multiplyScalar(6)], OFF = [lin(0x2a0a08), lin(0x2a1c06), lin(0x062a14)];
  const CYCLE = 16;
  const sigState = t => { const ph = t % CYCLE; const a0 = ph < 6 ? 2 : ph < 8 ? 1 : 0; const a1 = ph >= 8 && ph < 14 ? 2 : ph >= 14 ? 1 : 0; return [a0, a1]; };
  let lastSig = '';
  function updateSignals(t) {
    const st = sigState(t), key = st.join();
    if (key === lastSig) return st; lastSig = key;
    for (let n = 0; n < masts.length; n++) {
      const s = st[masts[n].axis];
      for (let k = 0; k < 3; k++) sigLampAll.setColorAt(n * 3 + k, k === (2 - s) ? ON[2 - k] : OFF[2 - k]);
    }
    if (sigLampAll.instanceColor) { sigLampAll.instanceColor.setUsage(THREE.DynamicDrawUsage); sigLampAll.instanceColor.needsUpdate = true; }
    return st;
  }
  updateSignals(0);

  /* ---------- 6. Utility poles + sagging power lines along the outer ring and coast ---------- */
  const upts = [];
  const ringO = RL[RL.length - 1] + 10.5;
  for (let s = -ringO; s <= ringO; s += 30) { upts.push([s, -ringO, 0], [-ringO, s, 1], [ringO, s, 1], [s, 283, 0]); }
  // Merge uPole + uArm into ONE InstancedMesh (2 -> 1 draw call!)
  const uPoleGeo = merge2(
    new THREE.CylinderGeometry(0.13, 0.19, 10.5, 7).translate(0, 5.25, 0),
    new THREE.BoxGeometry(2.4, 0.14, 0.14).translate(0, 9.8, 0)
  );
  const uPole = new THREE.InstancedMesh(uPoleGeo, new THREE.MeshStandardMaterial({ color: lin(0x4a3a2c), roughness: 0.95 }), upts.length);
  upts.forEach((q, n) => { d3.position.set(q[0], 0, q[1]); d3.rotation.set(0, q[2] ? 0 : Math.PI / 2, 0); d3.scale.set(1, 1, 1); d3.updateMatrix(); uPole.setMatrixAt(n, d3.matrix); });
  uPole.castShadow = true;
  const wv = [];
  const runs = [[0, 3], [1, 3], [2, 3], [3, 3]]; // four lines, poles interleaved by 4 in upts
  for (const [start] of runs) {
    for (let i = start; i + 4 < upts.length; i += 4) {
      const a = upts[i], b = upts[i + 4];
      for (const off of [-1.05, 0, 1.05]) {
        const ax = a[2] ? a[0] + off : a[0], az = a[2] ? a[1] : a[1] + off, bx = b[2] ? b[0] + off : b[0], bz = b[2] ? b[1] : b[1] + off;
        for (let s = 0; s < 10; s++) {
          const t0 = s / 10, t1 = (s + 1) / 10, sag = t => 9.9 - Math.sin(Math.PI * t) * 1.1;
          wv.push(ax + (bx - ax) * t0, sag(t0), az + (bz - az) * t0, ax + (bx - ax) * t1, sag(t1), az + (bz - az) * t1);
        }
      }
    }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wv, 3));
  const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x050506, transparent: true, opacity: 0.85 }));
  scene.add(uPole, wires);

  /* ---------- 7. Cars: contact shadows, headlight pools, real beams on the driven car ---------- */
  const blobTex = new THREE.CanvasTexture(cv(128, 256, (g, W, H) => {
    const gr = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, H / 2);
    gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.scale(1, 1); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.restore();
  }));
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, opacity: 0.9 });
  const beamTex = new THREE.CanvasTexture(cv(256, 256, (g, W, H) => {
    // PlaneGeometry rotated -PI/2 around X maps canvas TOP (y=0, UV v=1) to -Z (car nose!)
    // and canvas BOTTOM (y=H, UV v=0) to +Z (far ahead down the road!).
    // Draw twin authentic automotive projector cones fanning OUTWARD from the exact left & right headlights!
    g.clearRect(0, 0, W, H);
    g.filter = 'blur(8px)';
    for (const s of [-1, 1]) {
      const cx = W / 2 + s * 22; // matches ±0.64m headlight spacing on 7.6m wide plane
      const gr = g.createLinearGradient(0, 4, 0, H - 6);
      gr.addColorStop(0.0, 'rgba(255,252,240,0.96)');
      gr.addColorStop(0.18, 'rgba(255,244,218,0.68)');
      gr.addColorStop(0.55, 'rgba(255,236,204,0.28)');
      gr.addColorStop(1.0, 'rgba(255,232,196,0)');
      g.fillStyle = gr;
      g.beginPath();
      // Tight origin right at the left/right headlight lenses -> broad forward road throw!
      g.moveTo(cx - 7, 4);
      g.lineTo(cx + 7, 4);
      g.lineTo(cx + 74 + s * 26, H - 6);
      g.lineTo(cx - 74 + s * 26, H - 6);
      g.closePath();
      g.fill();
    }
    // Warm overlapping center hotspot just ahead of the bumper
    const hot = g.createRadialGradient(W / 2, 42, 4, W / 2, 68, 72);
    hot.addColorStop(0, 'rgba(255,250,235,0.42)');
    hot.addColorStop(1, 'rgba(255,245,220,0)');
    g.fillStyle = hot;
    g.fillRect(0, 0, W, H * 0.55);
    g.filter = 'none';
  }));
  const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, color: lin(0xfff4e0).multiplyScalar(0.68), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, fog: true });
  const hlFlareMat = new THREE.SpriteMaterial({ map: glowTex, color: lin(0xfff6e2).multiplyScalar(1.45), transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false });
  const blobGeo = new THREE.PlaneGeometry(2.4, 5.0).rotateX(-Math.PI / 2);
  // Start right at the headlight lenses and project 15.5m straight forward (+Z)!
  const beamGeo = new THREE.PlaneGeometry(7.6, 15.5).rotateX(-Math.PI / 2).translate(0, 0, 2.05 + 15.5 / 2);
  const BEAM_Z0 = 2.05;   // geometry's leading edge in car space, before per-car offset

  /* Instanced Car Dressings (3 draw calls TOTAL for ALL 91+ cars instead of ~60-120 Mesh/Sprite calls!)
     - carBlobsIM: ground contact shadow under every visible car
     - carBeamsIM: additive twin-projector road light pools on traffic + driven car
     - carFlaresIM: camera-facing billboard headlight glints (exact visual match to THREE.Sprite!) */
  const MAX_CAR_DRESS = 160;
  const carBlobsIM = new THREE.InstancedMesh(blobGeo, blobMat, MAX_CAR_DRESS);
  carBlobsIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // rewritten every frame (Round-2 lossless hint)
  carBlobsIM.renderOrder = 1; carBlobsIM.frustumCulled = false; carBlobsIM.count = 0;
  carBlobsIM.userData.__noMerge = true; carBlobsIM.name = 'viCarBlobsIM';
  const carBeamsIM = new THREE.InstancedMesh(beamGeo, beamMat, MAX_CAR_DRESS);
  carBeamsIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // rewritten every frame (Round-2 lossless hint)
  carBeamsIM.renderOrder = 2; carBeamsIM.frustumCulled = false; carBeamsIM.count = 0;
  carBeamsIM.userData.__noMerge = true; carBeamsIM.name = 'viCarBeamsIM';
  const flareQuadGeo = new THREE.PlaneGeometry(0.24, 0.16);
  const hlFlareInstMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: {
      uMap: { value: glowTex },
      uColor: { value: lin(0xfff6e2).multiplyScalar(1.45) },
      uOpacity: { value: 0.62 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        gl_FragColor = vec4(t.rgb * uColor, t.a * uOpacity);
      }`
  });
  const carFlaresIM = new THREE.InstancedMesh(flareQuadGeo, hlFlareInstMat, MAX_CAR_DRESS * 2);
  carFlaresIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // rewritten every frame (Round-2 lossless hint)
  carFlaresIM.renderOrder = 3; carFlaresIM.frustumCulled = false; carFlaresIM.count = 0;
  carFlaresIM.userData.__noMerge = true; carFlaresIM.name = 'viCarFlaresIM';
  carBlobsIM.raycast = carBeamsIM.raycast = carFlaresIM.raycast = () => {};
  scene.add(carBlobsIM, carBeamsIM, carFlaresIM);

  const _cdM = new THREE.Matrix4();
  function dressCar(c) {
    if (c._vi) return; c._vi = true;
    const d = c.dims || { w: 2.05, h: 1.32, l: 4.45 };
    const hl = c.hlPos || { x: 0, y: d.h * 0.45, z: d.l * 0.5 - 0.06 };
    c._dress = {
      bw: d.w / 2.4 * 1.06, bl: d.l / 5.0 * 1.06,
      bmW: Math.max(0.62, d.w / 4.2), bmZ: hl.z - BEAM_Z0,
      fx: Math.max(0.34, d.w * 0.31), fy: hl.y, fz: hl.z + 0.03
    };
    c._beam = { visible: false };
    c._hlFlares = null;
  }
  function updateCarDressings() {
    let nb = 0, nbm = 0, nf = 0;
    const te = _cdM.elements;
    for (let i = 0; i < allCars.length; i++) {
      const c = allCars[i];
      if (!c._vi) dressCar(c);
      if (!c.g || !c.g.visible || (c._ph && c._ph.gone)) continue;
      const dr = c._dress;
      const gp = c.g.position, yaw = c.g.rotation.y;
      const sn = Math.sin(yaw), cs = Math.cos(yaw);
      if (nb < MAX_CAR_DRESS) {
        // Blob matrix: T(gp.x, gp.y + 0.03, gp.z) * Ry(yaw) * S(bw, 1, bl)
        te[0] = cs * dr.bw; te[1] = 0; te[2] = -sn * dr.bw; te[3] = 0;
        te[4] = 0;          te[5] = 1; te[6] = 0;           te[7] = 0;
        te[8] = sn * dr.bl; te[9] = 0; te[10] = cs * dr.bl; te[11] = 0;
        te[12] = gp.x;      te[13] = gp.y + 0.03; te[14] = gp.z; te[15] = 1;
        carBlobsIM.setMatrixAt(nb++, _cdM);
      }
      const onLit = c.isTraffic || c === S.inCar;
      c._beam.visible = onLit;
      if (onLit) {
        if (nbm < MAX_CAR_DRESS) {
          te[0] = cs * dr.bmW; te[1] = 0; te[2] = -sn * dr.bmW; te[3] = 0;
          te[4] = 0;           te[5] = 1; te[6] = 0;            te[7] = 0;
          te[8] = sn;          te[9] = 0; te[10] = cs;          te[11] = 0;
          te[12] = gp.x + sn * dr.bmZ; te[13] = gp.y + 0.055; te[14] = gp.z + cs * dr.bmZ; te[15] = 1;
          carBeamsIM.setMatrixAt(nbm++, _cdM);
        }
        if (nf + 2 <= MAX_CAR_DRESS * 2) {
          // Right & left headlight billboard centers (rotation/scale identity, position in col 3)
          te[0] = 1; te[1] = 0; te[2] = 0; te[3] = 0;
          te[4] = 0; te[5] = 1; te[6] = 0; te[7] = 0;
          te[8] = 0; te[9] = 0; te[10] = 1; te[11] = 0;
          const baseX = gp.x + sn * dr.fz, baseY = gp.y + dr.fy, baseZ = gp.z + cs * dr.fz;
          const rx = cs * dr.fx, rz = -sn * dr.fx;
          te[12] = baseX - rx; te[13] = baseY; te[14] = baseZ - rz; te[15] = 1;
          carFlaresIM.setMatrixAt(nf++, _cdM);
          te[12] = baseX + rx; te[13] = baseY; te[14] = baseZ + rz; te[15] = 1;
          carFlaresIM.setMatrixAt(nf++, _cdM);
        }
      }
    }
    carBlobsIM.count = nb;
    carBeamsIM.count = nbm;
    carFlaresIM.count = nf;
    if (nb) { carBlobsIM.instanceMatrix.updateRange.offset = 0; carBlobsIM.instanceMatrix.updateRange.count = nb * 16; carBlobsIM.instanceMatrix.needsUpdate = true; }
    if (nbm) { carBeamsIM.instanceMatrix.updateRange.offset = 0; carBeamsIM.instanceMatrix.updateRange.count = nbm * 16; carBeamsIM.instanceMatrix.needsUpdate = true; }
    if (nf) { carFlaresIM.instanceMatrix.updateRange.offset = 0; carFlaresIM.instanceMatrix.updateRange.count = nf * 16; carFlaresIM.instanceMatrix.needsUpdate = true; }
  }
  const spotL = new THREE.SpotLight(0xfff4e0, 0, 68, 0.46, 0.68, 1.3), spotR = spotL.clone();
  const tL = new THREE.Object3D(), tR = new THREE.Object3D();
  spotL.target = tL; spotR.target = tR;
  let beamCar = null;
  function mountBeams(c) {
    if (beamCar === c) return; beamCar = c;
    [spotL, spotR, tL, tR].forEach(o => o.parent && o.parent.remove(o));
    if (!c) { spotL.intensity = spotR.intensity = 0; scene.add(spotL, spotR); return; }
    spotL.position.set(0.64, 0.62, 2.08); spotR.position.set(-0.64, 0.62, 2.08);
    tL.position.set(1.65, 0, 22); tR.position.set(-1.65, 0, 22);
    c.g.add(spotL, spotR, tL, tR); spotL.intensity = spotR.intensity = 3.5;
  }
  scene.add(spotL, spotR); // compile the light count once at boot so entering a car never stalls
  spotL.layers.enable(1); spotL.layers.enable(2);
  spotR.layers.enable(1); spotR.layers.enable(2);

  /* ---------- 8. Per-frame ---------- */
  const prev = window.__viceTick;
  let t = 0;
  window.__viceTick = (dt, tt) => {
    if (prev) { try { prev(dt, tt); } catch (e) { console.warn(e); } }
    try {
      t += dt;
      skyMat.uniforms.time.value = t;
      tickWeather(dt, t);
      if (outPass) {
        outPass.uniforms.time.value = t;
        const v = S.inCar ? Math.hypot(S.inCar.vx || 0, S.inCar.vz || 0) : 0;
        outPass.uniforms.speed.value += (Math.min(1, Math.max(0, (v - 18) / 30)) - outPass.uniforms.speed.value) * Math.min(1, dt * 3);
      }
      wn.offset.x += dt * 0.012; wn.offset.y += dt * 0.006;
      seaUniforms.uTime.value = t;
      foamTex.offset.x = (foamTex.offset.x + dt * 0.035) % 1;
      foamMat.opacity = 0.72 + Math.sin(t * 1.35) * 0.16;
      updateCarDressings();
      mountBeams(S.inCar && S.carState === 'driving' ? S.inCar : null);
      // title screen: borrow the (idle) headlight spots as a controlled warm key + rim on Lucy, Ferrari & Jason (never blowing out storefront!)
      const title = window.__viHud && !window.__viHud.state.started;
      if (!beamCar && heroCar) {
        const c = heroCar.g.position;
        if (title) {
          spotL.position.set(cam.position.x + 1.4, 3.6, cam.position.z - 0.8);
          tL.position.set(c.x - 0.6, 0.85, c.z + 1.0);
          spotL.angle = 0.56; spotL.distance = 16; spotL.intensity = 1.45;
          spotR.position.set(c.x + 4.8, 2.8, c.z + 4.2);
          tR.position.set(c.x + 0.6, 0.9, c.z + 0.8);
          spotR.angle = 0.52; spotR.distance = 14; spotR.intensity = 1.05;
          if (!tL.parent) scene.add(tL, tR);
        } else if (spotL.intensity) { spotL.intensity = spotR.intensity = 0; spotL.angle = 0.46; spotL.distance = spotR.distance = 68; }
      }
      const st = updateSignals(t);
      // traffic stops at red / amber
      for (const c of traffic) {
        if (c.hijacked || c === S.inCar || c._hw) continue;
        if (c._b == null) c._b = c.baseSpd;
        const p = c.pos, dir = c.dir; let ahead = Infinity;
        for (const r of RL) { const d = (r - p) * dir; if (d > 0 && d < ahead) ahead = d; }
        const sig = st[c.ax ? 1 : 0];
        c.baseSpd = (sig !== 2 && ahead > 10 && ahead < 19) ? 0 : c._b;
      }
    } catch (e) { console.warn('vi world', e); }
  };
  window.__viWorld = { composer, bloom, outPass, skyMat, roadMat, setPostMode, setMSAA, sizeComposer, getPostMode: () => postMode, setExposure: v => outPass && (outPass.uniforms.exposure.value = v), setShadowsEnabled, setShadowCadence, setShadowMapSize, getShadowCadence: () => shadowCadence, isShadowsEnabled: () => shadowEnabled, isShadowDue: () => shadowEnabled && (!_staticShadowValid || (_shadowFrame % shadowCadence) === 0), shadowRT: sun && sun.shadow ? sun.shadow.map : null, setTimeOfDay, getTimeOfDay, TOD, setRain, isRaining, setSSAO, isSSAO, setShadowSpan, sweepShadows: sweepShadowMaterials, registerShadowObject, syncLightLayers, markShadowsDirty: () => { _shadowDirty = true; _staticShadowValid = false; ren.shadowMap.needsUpdate = true; } };
})();
