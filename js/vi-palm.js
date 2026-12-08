/* ============================================================================
   Procedural palm — replaces the broken palm.glb.
   ----------------------------------------------------------------------------
   palm.glb was authored with the trunk lying along -Z and all nine fronds coplanar
   in the X-Y plane, and vi-nature.js only applies a yaw rotation. Measured on the
   live scene, a single instance's world bounds were y -2.04 .. +2.47 on a tree whose
   native height is 9.7 m: every one of the 631 palms lay on its side with a flat
   green fan half buried in the sand. Seen edge-on that fan read as a bundle of bare
   sticks — the "broken tree" visible all over the beach and the palm grove.

   Rebuilt here as real geometry: a curved, ring-bulged trunk, eleven fronds
   radiating in 3D with drooping tips and pinnate leaflets, and three coconuts.
   ~390 tris, the same budget as the old asset.
   ========================================================================== */
(function () {
  'use strict';
  if (typeof window.__viBuildPalm === 'function') return;

  var H = 9.7;            // native height, matches PALM_NATIVE_H in vi-nature.js
  var LEAN = 0.62;        // metres of lean over the full height

  function trunkRadius(t) {
    // taper + the ring bulges a real palm trunk has where old fronds fell off
    return 0.255 * (1 - 0.44 * t) * (1 + 0.055 * Math.sin(t * H * 2.3 + 0.7));
  }
  function trunkX(t) { return LEAN * Math.pow(t, 1.7); }

  function buildTrunk() {
    var SEG = 10, RAD = 7;
    var pos = [], idx = [];
    for (var i = 0; i <= SEG; i++) {
      var t = i / SEG;
      var r = trunkRadius(t), cx = trunkX(t), cy = t * H;
      for (var j = 0; j < RAD; j++) {
        var a = (j / RAD) * Math.PI * 2;
        pos.push(cx + Math.cos(a) * r, cy, Math.sin(a) * r);
      }
    }
    for (var i2 = 0; i2 < SEG; i2++) {
      for (var j2 = 0; j2 < RAD; j2++) {
        var a0 = i2 * RAD + j2, a1 = i2 * RAD + ((j2 + 1) % RAD);
        var b0 = (i2 + 1) * RAD + j2, b1 = (i2 + 1) * RAD + ((j2 + 1) % RAD);
        idx.push(a0, b0, a1, a1, b0, b1);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildFronds() {
    var N = 11;          // fronds around the crown
    var ST = 7;          // segments along each frond
    var pos = [];
    var topX = trunkX(1), topY = H;
    for (var k = 0; k < N; k++) {
      var yaw = (k / N) * Math.PI * 2 + (k % 2 ? 0.16 : -0.11);
      var cy = Math.cos(yaw), sy = Math.sin(yaw);
      // spine: rises out of the crown then droops under its own weight
      function spine(t) {
        var d = 0.26 + 3.30 * t;
        var y = topY + 0.66 * Math.sin(t * Math.PI * 0.80) - 2.15 * t * t;
        return [topX + cy * d, y, sy * d];
      }
      /* Solid V-folded ribbon rather than a comb of thin leaflets. The leaflet version
         read as a spiky ball: 16 needles per frond is nowhere near the 60-100 leaflets a
         real pinnate frond has, and at any distance they alias into noise. A ribbon whose
         half-width swells through the middle and whose centre is folded 0.1 m below its
         edges gives a solid, light-catching frond for 28 tris. */
      var L = [], C = [], R = [];
      for (var s = 0; s <= ST; s++) {
        var t = s / ST;
        var P = spine(t);
        var Pn = spine(Math.min(1, t + 0.05));
        var tx = Pn[0] - P[0], ty = Pn[1] - P[1], tz = Pn[2] - P[2];
        var tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        var sx = -tz, sz = tx;
        var sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
        // serrated edge: alternate the half-width slightly so the silhouette is not a blade
        var serr = 1 + (s % 2 ? 0.10 : -0.06);
        var w = 0.44 * Math.pow(Math.sin(Math.PI * (0.09 + 0.91 * t)), 0.62) * serr;
        var fold = 0.10 * (w / 0.44);
        L.push([P[0] + sx * w, P[1] + ty * w * 0.35, P[2] + sz * w]);
        C.push([P[0], P[1] - fold, P[2]]);
        R.push([P[0] - sx * w, P[1] + ty * w * 0.35, P[2] - sz * w]);
      }
      for (var q = 0; q < ST; q++) {
        // left half
        pos.push(L[q][0], L[q][1], L[q][2], C[q][0], C[q][1], C[q][2], L[q + 1][0], L[q + 1][1], L[q + 1][2]);
        pos.push(C[q][0], C[q][1], C[q][2], C[q + 1][0], C[q + 1][1], C[q + 1][2], L[q + 1][0], L[q + 1][1], L[q + 1][2]);
        // right half
        pos.push(C[q][0], C[q][1], C[q][2], R[q][0], R[q][1], R[q][2], C[q + 1][0], C[q + 1][1], C[q + 1][2]);
        pos.push(R[q][0], R[q][1], R[q][2], R[q + 1][0], R[q + 1][1], R[q + 1][2], C[q + 1][0], C[q + 1][1], C[q + 1][2]);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  function buildCoconuts() {
    var pos = [], idx = [], base = 0;
    var spots = [[0.30, -0.05], [-0.22, 0.24], [-0.05, -0.30]];
    var R = 0.135, LAT = 4, LON = 6;
    for (var c = 0; c < spots.length; c++) {
      var cx = trunkX(1) + spots[c][0], cy = H - 0.16, cz = spots[c][1];
      for (var i = 0; i <= LAT; i++) {
        var phi = (i / LAT) * Math.PI;
        for (var j = 0; j <= LON; j++) {
          var th = (j / LON) * Math.PI * 2;
          pos.push(cx + R * Math.sin(phi) * Math.cos(th), cy + R * Math.cos(phi), cz + R * Math.sin(phi) * Math.sin(th));
        }
      }
      for (var i2 = 0; i2 < LAT; i2++) {
        for (var j2 = 0; j2 < LON; j2++) {
          var a0 = base + i2 * (LON + 1) + j2, a1 = a0 + 1;
          var b0 = base + (i2 + 1) * (LON + 1) + j2, b1 = b0 + 1;
          idx.push(a0, b0, a1, a1, b0, b1);
        }
      }
      base += (LAT + 1) * (LON + 1);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  window.__viBuildPalm = function () {
    return { trunk: buildTrunk(), frond: buildFronds(), coconut: buildCoconuts() };
  };
})();
