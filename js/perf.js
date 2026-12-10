/* Adaptive quality governor for three.js scenes.
 * YNPerf.govern({ renderer, composer, bloom, basePR, minPR, resize })
 * Call the returned tick(dtSeconds) once per frame. It watches a smoothed frame
 * time and trades pixel ratio (then bloom) for a steady ~60fps on laptops.
 */
(function () {
  var TARGET_HI = 1000 / 52;   // slower than this -> step quality down
  var TARGET_LO = 1000 / 100;  // faster than this for a while -> step quality up

  function govern(o) {
    var ren = o.renderer, composer = o.composer || null, bloom = o.bloom || null;
    var maxPR = o.basePR || Math.min(window.devicePixelRatio || 1, 1.25);
    var minPR = o.minPR || 0.6;
    var pr = maxPR, ema = 16.7, slow = 0, fast = 0, warm = 45, cool = 0;

    function apply() {
      ren.setPixelRatio(pr);
      var w = window.innerWidth, h = window.innerHeight;
      ren.setSize(w, h);
      if (composer) { composer.setPixelRatio(pr); composer.setSize(w, h); }
      if (o.onChange) o.onChange(pr);
    }
    apply();
    window.addEventListener('resize', function () { apply(); });

    return function tick(dt) {
      if (window.__viPerfActive) return; // superseded by vi-perf.js smart DRS & GPU-tier governor
      if (document.hidden) { warm = 30; return; }
      if (warm > 0) { warm--; return; }          // ignore warm-up / tab-switch spikes
      if (cool > 0) cool--;
      var ms = Math.min(dt * 1000, 100);
      ema += (ms - ema) * 0.08;
      if (ema > TARGET_HI) { slow++; fast = 0; } else if (ema < TARGET_LO) { fast++; slow = 0; } else { slow = 0; fast = 0; }

      if (slow > 20 && !cool) {
        slow = 0; cool = 60;
        if (pr > minPR + 0.01) { pr = Math.max(minPR, pr - 0.15); apply(); }
        else if (bloom && bloom.enabled) { bloom.enabled = false; }
      } else if (fast > 240 && !cool) {
        fast = 0; cool = 180;
        if (bloom && !bloom.enabled && pr >= maxPR - 0.01) { /* keep bloom off once dropped */ }
        else if (pr < maxPR - 0.01) { pr = Math.min(maxPR, pr + 0.1); apply(); }
      }
    };
  }
  window.YNPerf = { govern: govern };
  /* Round-2 lossless: ONE shared DRACOLoader for the whole game. Previously 9 call
   * sites built private loaders, each spawning its own 4-worker pool and compiling
   * the Draco WASM separately (~36 workers). Decode is deterministic: same bytes in,
   * same geometry out — pixel-identical, strictly less boot churn. */
  window.__viDracoShared = function () {
    if (!window.__viDracoSingleton) {
      var dl = new THREE.DRACOLoader();
      dl.setDecoderPath('assets/vendor/three/draco/');
      dl.setWorkerLimit(4);
      window.__viDracoSingleton = dl;
    }
    return window.__viDracoSingleton;
  };
})();
