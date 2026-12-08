/* ============================================================================
   VI CARS · parametric vehicle bodies
   ----------------------------------------------------------------------------
   The traffic fleet shipped as seven ~570-triangle GLBs: a 96-vertex box for the
   sedan body, a 48-vertex box for the bus. Next to the 57K-triangle Ferrari they read
   as flat slabs, which is exactly what they look like in game.

   There is no asset library and no generator available in this environment (Blender's
   Sketchfab / Poly Haven / Tripo / Meshy providers are all off), so the fleet is built
   here instead: a lofted body shell, a separate lofted greenhouse with real windshield
   rake, wheel arches cut by the arch geometry itself, bumpers, sills, and lamp lenses.
   One parametric builder drives all seven silhouettes.

   Output matches the conventions the car system already expects: materials named
   Body_Color / Glass_Gray / Projector_Glass / Taillight_Glass / metal_gray / Tires /
   rim_alloy, and wheel_fl / wheel_fr / wheel_rl / wheel_rr nodes for spin + steering.
   ========================================================================== */
(function () {
  'use strict';
  if (typeof window.__viBuildCar === 'function') return;

  var V3 = THREE.Vector3;

  /* Superellipse cross-section: a rounded rectangle. n=2 is an ellipse, n->inf a box.
     `tumble` narrows the section as it rises, which is what gives a car its shoulder line
     and stops the greenhouse reading as a box balanced on the roof. */
  function sectionPoint(a, hw, y0, y1, n, tumble) {
    var ca = Math.cos(a), sa = Math.sin(a);
    var px = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n);
    var py = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
    var cy = (y0 + y1) * 0.5, hy = (y1 - y0) * 0.5;
    var y = cy + py * hy;
    var t = (y - y0) / Math.max(0.001, y1 - y0);
    var w = hw * (1 - (tumble || 0) * t);
    return [px * w, y];
  }

  /* Loft a closed cross-section along Z. `prof(t, z)` returns { hw, y0, y1, n, tumble }. */
  function loft(z0, z1, steps, radial, prof, capFront, capBack) {
    var pos = [], idx = [];
    for (var s = 0; s <= steps; s++) {
      var t = s / steps;
      var z = z0 + (z1 - z0) * t;
      var p = prof(t, z);
      for (var r = 0; r < radial; r++) {
        var a = (r / radial) * Math.PI * 2;
        var q = sectionPoint(a, p.hw, p.y0, p.y1, p.n || 3.4, p.tumble);
        pos.push(q[0], q[1], z);
      }
    }
    for (var s2 = 0; s2 < steps; s2++) {
      for (var r2 = 0; r2 < radial; r2++) {
        var a0 = s2 * radial + r2, a1 = s2 * radial + ((r2 + 1) % radial);
        var b0 = (s2 + 1) * radial + r2, b1 = (s2 + 1) * radial + ((r2 + 1) % radial);
        idx.push(a0, b0, a1, a1, b0, b1);
      }
    }
    // flat caps so the nose and tail are not hollow
    function cap(ringStart, flip) {
      var cx = 0, cy = 0;
      for (var r3 = 0; r3 < radial; r3++) { cx += pos[(ringStart + r3) * 3]; cy += pos[(ringStart + r3) * 3 + 1]; }
      cx /= radial; cy /= radial;
      var ci = pos.length / 3;
      pos.push(cx, cy, pos[ringStart * 3 + 2]);
      for (var r4 = 0; r4 < radial; r4++) {
        var i0 = ringStart + r4, i1 = ringStart + ((r4 + 1) % radial);
        if (flip) idx.push(ci, i1, i0); else idx.push(ci, i0, i1);
      }
    }
    if (capBack) cap(0, true);
    if (capFront) cap(steps * radial, false);
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function box(w, h, d, x, y, z) {
    var g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return g;
  }

  function wheelGeo(r, w) {
    // tyre: a solid cylinder lying on its side — its flat sidewall is the dark background
    // the rim face is drawn against
    var t = new THREE.CylinderGeometry(r, r, w, 16, 1, false);
    t.rotateZ(Math.PI / 2);
    /* Rim: an outer lip ring, a hub and five spokes. A plain cylinder read as a flat grey
       disc — most of why the fleet looked like toys next to the Ferrari. The lip has to be
       a torus, not a cylinder, or it covers the spokes it is supposed to frame. */
    var parts = [];
    var lip = new THREE.TorusGeometry(r * 0.60, r * 0.075, 5, 16);
    lip.rotateY(Math.PI / 2);
    lip.translate(w * 0.50, 0, 0);
    parts.push(lip);
    var hub = new THREE.CylinderGeometry(r * 0.19, r * 0.21, w * 0.22, 10, 1, false);
    hub.rotateZ(Math.PI / 2);
    hub.translate(w * 0.50, 0, 0);
    parts.push(hub);
    for (var s = 0; s < 5; s++) {
      var a = (s / 5) * Math.PI * 2;
      var spoke = new THREE.BoxGeometry(w * 0.16, r * 0.44, r * 0.115);
      spoke.translate(w * 0.50, r * 0.30, 0);
      spoke.rotateX(a);
      parts.push(spoke);
    }
    return { tyre: t, rim: mergeGeos(parts) };
  }

  /* ---------- the seven silhouettes ----------
     All dimensions in metres, real-world: a sedan is 4.6 x 1.82 x 1.45, a city bus is
     12 x 2.55 x 3.2. `cab` is the glasshouse extent along Z (negative = rear).
       roofFlat  fraction of the cabin half-length that stays at full roof height
                 (a bus is a flat box, a sedan is a dome)
       glassFrac how far up from the beltline the glazing reaches, as a fraction of the
                 remaining height (a bus has a window band, a car has a full greenhouse)
       floor     underside height, so a bus body sits above its big wheels */
  var SPECS = {
    sedan: { L: 4.60, W: 1.82, belt: 0.94, roof: 1.44, cab: [-1.55, 0.62], nose: 0.86, tail: 0.92, wb: 2.72, wr: 0.325, ww: 0.22, floor: 0.16, roofFlat: 0.42, glassFrac: 0.94 },
    hatch: { L: 4.05, W: 1.78, belt: 0.96, roof: 1.48, cab: [-1.62, 0.42], nose: 0.88, tail: 1.02, wb: 2.50, wr: 0.315, ww: 0.21, floor: 0.16, roofFlat: 0.46, glassFrac: 0.94 },
    suv: { L: 4.80, W: 1.95, belt: 1.10, roof: 1.76, cab: [-1.72, 0.66], nose: 1.02, tail: 1.10, wb: 2.86, wr: 0.375, ww: 0.26, floor: 0.30, roofFlat: 0.55, glassFrac: 0.90 },
    pickup: { L: 5.40, W: 2.00, belt: 1.16, roof: 1.86, cab: [-0.30, 1.05], nose: 1.10, tail: 1.06, wb: 3.30, wr: 0.385, ww: 0.27, floor: 0.34, roofFlat: 0.34, glassFrac: 0.92 },
    van: { L: 5.20, W: 2.00, belt: 1.30, roof: 2.10, cab: [-2.10, 1.30], nose: 1.14, tail: 1.24, wb: 3.20, wr: 0.355, ww: 0.24, floor: 0.30, roofFlat: 0.74, glassFrac: 0.62 },
    bus: { L: 12.0, W: 2.55, belt: 1.55, roof: 3.20, cab: [-5.60, 5.20], nose: 1.30, tail: 1.40, wb: 6.60, wr: 0.505, ww: 0.30, floor: 0.38, roofFlat: 0.93, glassFrac: 0.60 },
    taxi: { L: 4.70, W: 1.82, belt: 0.96, roof: 1.48, cab: [-1.58, 0.66], nose: 0.88, tail: 0.94, wb: 2.78, wr: 0.33, ww: 0.22, floor: 0.16, roofFlat: 0.42, glassFrac: 0.94 }
  };

  function buildBody(sp) {
    var hw = sp.W * 0.5;
    var half = sp.L * 0.5;
    var archR = sp.wr + 0.045;

    /* Wheel arches are cut into the body by lifting the cross-section's floor over each
       wheel, not by bolting a torus ring to the side (which read as a door handle). */
    function archLift(z) {
      var lift = 0;
      for (var i = 0; i < 2; i++) {
        var wz = (i ? 1 : -1) * sp.wb * 0.5;
        var d = Math.abs(z - wz);
        if (d < archR) {
          var h = Math.sqrt(archR * archR - d * d) * 0.92;
          if (h > lift) lift = h;
        }
      }
      return lift;
    }

    /* ONE silhouette from nose to tail. The previous version lofted a slab whose top was
       the beltline for the whole length and then balanced a separate glass box on it,
       which is why it read as a 1950s blob with a cabin bolted on. Here the roof height
       is a function of z: flat over the cabin, raked down through the windshield and
       backlight, then flat along the hood and the boot. */
    var cabZ0 = sp.cab[0], cabZ1 = sp.cab[1];
    var cabMid = (cabZ0 + cabZ1) * 0.5, cabHalf = Math.max(0.2, (cabZ1 - cabZ0) * 0.5);
    var roofFlat = sp.roofFlat !== undefined ? sp.roofFlat : 0.42;

    function silhouette(z) {
      var d = Math.abs(z - cabMid) / cabHalf;          // 0 at cabin centre, 1 at its edge
      if (d <= roofFlat) return sp.roof;
      if (d <= 1) {
        // windshield / backlight rake
        var k = (d - roofFlat) / (1 - roofFlat);
        return sp.roof - (sp.roof - sp.belt - 0.02) * Math.pow(k, 1.5);
      }
      // hood or boot
      var k2 = Math.min(1, (d - 1) / 1.35);
      var endH = z > cabMid ? sp.nose : sp.tail;
      return sp.belt + 0.02 + (endH - sp.belt - 0.02) * Math.pow(k2, 0.75);
    }

    var body = loft(-half, half, 30, 20, function (t, z) {
      var e = Math.abs(t * 2 - 1);                       // 0 centre .. 1 ends
      var taper = 1 - 0.075 * Math.pow(e, 2.6);
      var floor = sp.floor + archLift(z);
      return { hw: hw * taper, y0: floor, y1: silhouette(z), n: 7.0, tumble: 0.10 };
    }, true, true);

    /* Glass is a thin shell over the same silhouette, from the beltline up to a fraction of
       the way to the roof — a car's glazing reaches almost to the roof, a bus has a window
       band with painted bodywork above it. */
    var gf = sp.glassFrac !== undefined ? sp.glassFrac : 0.94;
    var gz0 = Math.max(-half + 0.06, cabMid - cabHalf * 1.28);
    var gz1 = Math.min(half - 0.06, cabMid + cabHalf * 1.28);
    var glass = loft(gz0, gz1, 16, 20, function (t, z) {
      var e = Math.abs(t * 2 - 1);
      var taper = 1 - 0.075 * Math.pow(e, 2.6);
      var sil = silhouette(z);
      var top = sp.belt + (sil - sp.belt) * gf;
      if (top < sp.belt + 0.03) top = sp.belt + 0.03;
      /* The glass band is its own loft, so its superellipse tapers to nothing at its top
         edge while the body's side is still nearly full width there — the two surfaces
         crossed and the window edge came out scalloped. A near-rectangular section (n=10)
         keeps the band's sides vertical and its top edge flat, so it sits cleanly outside
         the bodywork for the whole height of the window. */
      return { hw: hw * taper * 1.012, y0: sp.belt - 0.02, y1: top, n: 10.0, tumble: 0.06 };
    }, true, true);

    // bumpers and grille: dark trim that breaks up the painted slab. (The old side sills
    // hung below the body's floor line and read as a black bar floating under the car.)
    var trim = [];
    trim.push(box(sp.W * 0.90, 0.17, 0.14, 0, sp.floor + 0.10, half - 0.09));       // front bumper
    trim.push(box(sp.W * 0.90, 0.17, 0.14, 0, sp.floor + 0.10, -half + 0.09));      // rear bumper
    trim.push(box(sp.W * 0.46, 0.14, 0.08, 0, sp.nose - 0.20, half - 0.03));        // grille
    var trimGeo = mergeGeos(trim);

    // lamps
    var hl = [], tl = [];
    var lampY = sp.nose - 0.22;
    for (var s2 = -1; s2 <= 1; s2 += 2) {
      hl.push(box(sp.W * 0.24, 0.10, 0.05, s2 * sp.W * 0.31, lampY, half - 0.015));
      tl.push(box(sp.W * 0.22, 0.12, 0.05, s2 * sp.W * 0.32, sp.tail - 0.24, -half + 0.015));
    }
    return { body: body, glass: glass, trim: trimGeo, hl: mergeGeos(hl), tl: mergeGeos(tl) };
  }

  /* Minimal geometry merge — the fleet builder only ever merges non-indexed boxes and
     torus rings that already share a material, so position + normal is enough. */
  function mergeGeos(list) {
    var pos = [], nor = [];
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      var p = g.attributes.position, n = g.attributes.normal;
      var idx = g.index;
      if (idx) {
        for (var k = 0; k < idx.count; k++) {
          var vi = idx.getX(k);
          pos.push(p.getX(vi), p.getY(vi), p.getZ(vi));
          nor.push(n.getX(vi), n.getY(vi), n.getZ(vi));
        }
      } else {
        for (var v = 0; v < p.count; v++) {
          pos.push(p.getX(v), p.getY(v), p.getZ(v));
          nor.push(n.getX(v), n.getY(v), n.getZ(v));
        }
      }
      g.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return out;
  }

  /* ---------- one-mesh car assembly ----------
     A car used to be 13 separate meshes (body, glass, trim, two lamp meshes, four tyres,
     four rims). At 4x CPU throttle the frame is draw-call bound at ~0.124 ms per call, and
     ~12 visible cars x 13 = 156 of the frame's 295 calls were car parts. Everything that
     does not move relative to the body is now baked into ONE geometry carrying its own
     per-vertex material data, so a car is 1 body mesh + 4 wheel meshes instead of 13.

     Per-vertex attributes:
       color      base albedo (used where aPaint is 0)
       aPaint     1 on painted panels — the shader mixes in the per-car paint uniform
       aRough     roughness
       aMetal     metalness
       aEmissive  additive emissive (headlights, taillights)
     The paint stays a material uniform so all cars of a kind can share one geometry. */
  function bake(geo, opts) {
    var g = geo.index ? geo.toNonIndexed() : geo;
    var p = g.attributes.position, n = g.attributes.normal;
    var cnt = p.count;
    var col = new Float32Array(cnt * 3), paint = new Float32Array(cnt);
    var rough = new Float32Array(cnt), metal = new Float32Array(cnt), emis = new Float32Array(cnt * 3);
    var c = opts.color, e = opts.emissive;
    for (var i = 0; i < cnt; i++) {
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      paint[i] = opts.paint ? 1 : 0;
      rough[i] = opts.rough; metal[i] = opts.metal;
      if (e) { emis[i * 3] = e[0]; emis[i * 3 + 1] = e[1]; emis[i * 3 + 2] = e[2]; }
    }
    return {
      pos: p.array.slice ? p.array.slice(0, cnt * 3) : new Float32Array(p.array),
      nor: n ? (n.array.slice ? n.array.slice(0, cnt * 3) : new Float32Array(n.array)) : null,
      col: col, paint: paint, rough: rough, metal: metal, emis: emis, count: cnt
    };
  }

  function concatBakes(list) {
    var total = 0;
    for (var i = 0; i < list.length; i++) total += list[i].count;
    var pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
    var col = new Float32Array(total * 3), paint = new Float32Array(total);
    var rough = new Float32Array(total), metal = new Float32Array(total), emis = new Float32Array(total * 3);
    var o = 0;
    for (var j = 0; j < list.length; j++) {
      var b = list[j];
      pos.set(b.pos, o * 3); nor.set(b.nor, o * 3);
      col.set(b.col, o * 3); paint.set(b.paint, o);
      rough.set(b.rough, o); metal.set(b.metal, o); emis.set(b.emis, o * 3);
      o += b.count;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aPaint', new THREE.BufferAttribute(paint, 1));
    g.setAttribute('aRough', new THREE.BufferAttribute(rough, 1));
    g.setAttribute('aMetal', new THREE.BufferAttribute(metal, 1));
    g.setAttribute('aEmissive', new THREE.BufferAttribute(emis, 3));
    g.computeBoundingSphere();
    return g;
  }

  /* One shared material for the whole fleet. The paint colour is a uniform so each car gets
     its own clone; everything else comes from the vertex attributes. */
  const CAR_MAT_CACHE = new WeakMap();
  function carMaterial(paintHex) {
    const m = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
      roughness: 0.5, metalness: 0.3,
      clearcoat: 0.85, clearcoatRoughness: 0.07,
      envMapIntensity: 1.5,
    });
    m.name = 'CarAtlas';
    m.userData.__viCarAtlas = true;
    m.userData.uPaint = { value: new THREE.Color(paintHex) };
    m.onBeforeCompile = function (shader) {
      // `this` is the material, so a per-car clone picks up its own paint uniform.
      shader.uniforms.uPaint = this.userData.uPaint;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPaint;\nattribute float aRough;\nattribute float aMetal;\nattribute vec3 aEmissive;\nvarying float vPaint;\nvarying float vRough;\nvarying float vMetal;\nvarying vec3 vEmissive;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = aPaint;\nvRough = aRough;\nvMetal = aMetal;\nvEmissive = aEmissive;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uPaint;\nvarying float vPaint;\nvarying float vRough;\nvarying float vMetal;\nvarying vec3 vEmissive;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uPaint, vPaint);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRough;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMetal;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmissive;');
    };
    return m;
  }

  window.__viBuildCar = function (kind) {
    var sp = SPECS[kind] || SPECS.sedan;
    var parts = buildBody(sp);
    var g = new THREE.Group();
    g.name = 'car_' + kind;

    var GLASS = [0.055, 0.070, 0.095], TRIM = [0.10, 0.11, 0.13];
    var HL = [0.95, 0.92, 0.84], TL = [0.85, 0.10, 0.07];
    var baked = [
      bake(parts.body, { color: [1, 1, 1], paint: true, rough: 0.30, metal: 0.25 }),
      bake(parts.glass, { color: GLASS, rough: 0.05, metal: 0.55 }),
      bake(parts.trim, { color: TRIM, rough: 0.40, metal: 0.80 }),
      bake(parts.hl, { color: HL, rough: 0.10, metal: 0.30, emissive: [0.55, 0.50, 0.42] }),
      bake(parts.tl, { color: TL, rough: 0.12, metal: 0.10, emissive: [0.70, 0.06, 0.04] }),
    ];
    var bodyGeo = concatBakes(baked);
    var bodyMesh = new THREE.Mesh(bodyGeo, carMaterial(0xffffff));
    bodyMesh.name = 'C_Body_Color';
    bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
    g.add(bodyMesh);

    /* Wheels stay separate meshes because they spin and steer, but each one is now a single
       mesh (tyre + rim baked together) instead of two. */
    var wg = wheelGeo(sp.wr, sp.ww);
    var tyreBake = bake(wg.tyre, { color: [0.045, 0.048, 0.055], rough: 0.94, metal: 0.0 });
    var rimBake = bake(wg.rim, { color: [0.62, 0.66, 0.72], rough: 0.24, metal: 0.92 });
    var wheelGeoMerged = concatBakes([tyreBake, rimBake]);
    var wheelMat = carMaterial(0xffffff);
    var names = [['wheel_fl', -1, 1], ['wheel_fr', 1, 1], ['wheel_rl', -1, -1], ['wheel_rr', 1, -1]];
    for (var i = 0; i < names.length; i++) {
      var nm = names[i][0], sx = names[i][1], sz = names[i][2];
      var node = new THREE.Group();
      node.name = nm;
      node.position.set(sx * (sp.W * 0.5 - sp.ww * 0.55), sp.wr, sz * sp.wb * 0.5);
      var wm = new THREE.Mesh(wheelGeoMerged, wheelMat);
      wm.name = nm + '_mesh'; wm.castShadow = true; wm.receiveShadow = true;
      node.add(wm);
      g.add(node);
    }
    g.userData.carKind = kind;
    return g;
  };

  window.__viCarSpecs = SPECS;
})();
