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
     Cars sit around n=3.4 — enough corner radius to catch a highlight, still boxy enough
     to read as a car rather than a pill. */
  function sectionPoint(a, hw, y0, y1, n) {
    var ca = Math.cos(a), sa = Math.sin(a);
    var px = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n);
    var py = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n);
    var cy = (y0 + y1) * 0.5, hy = (y1 - y0) * 0.5;
    return [px * hw, cy + py * hy];
  }

  /* Loft a closed cross-section along Z. `prof(z)` returns { hw, y0, y1, n }. */
  function loft(z0, z1, steps, radial, prof, capFront, capBack) {
    var pos = [], idx = [];
    for (var s = 0; s <= steps; s++) {
      var t = s / steps;
      var z = z0 + (z1 - z0) * t;
      var p = prof(t, z);
      for (var r = 0; r < radial; r++) {
        var a = (r / radial) * Math.PI * 2;
        var q = sectionPoint(a, p.hw, p.y0, p.y1, p.n || 3.4);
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
    // tyre: a cylinder lying on its side, plus a dished rim face
    var t = new THREE.CylinderGeometry(r, r, w, 14, 1, false);
    t.rotateZ(Math.PI / 2);
    var rim = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w * 1.06, 12, 1, false);
    rim.rotateZ(Math.PI / 2);
    return { tyre: t, rim: rim };
  }

  /* ---------- the seven silhouettes ----------
     All dimensions in metres, real-world: a sedan is 4.6 x 1.82 x 1.45, a city bus is
     12 x 2.55 x 3.2. `cab` is the greenhouse extent along Z (negative = rear). */
  var SPECS = {
    sedan: { L: 4.60, W: 1.82, belt: 0.94, roof: 1.44, cab: [-1.55, 0.62], nose: 0.86, tail: 0.92, wb: 2.72, wr: 0.325, ww: 0.22, sill: 0.30, glassTaper: 0.80 },
    hatch: { L: 4.05, W: 1.78, belt: 0.96, roof: 1.48, cab: [-1.62, 0.42], nose: 0.88, tail: 1.02, wb: 2.50, wr: 0.315, ww: 0.21, sill: 0.30, glassTaper: 0.82 },
    suv: { L: 4.80, W: 1.95, belt: 1.10, roof: 1.76, cab: [-1.72, 0.66], nose: 1.02, tail: 1.10, wb: 2.86, wr: 0.375, ww: 0.26, sill: 0.38, glassTaper: 0.84 },
    pickup: { L: 5.40, W: 2.00, belt: 1.16, roof: 1.86, cab: [-0.30, 1.05], nose: 1.10, tail: 1.06, wb: 3.30, wr: 0.385, ww: 0.27, sill: 0.42, glassTaper: 0.86, bed: [-2.70, -0.35] },
    van: { L: 5.20, W: 2.00, belt: 1.30, roof: 2.10, cab: [-2.10, 1.30], nose: 1.14, tail: 1.24, wb: 3.20, wr: 0.355, ww: 0.24, sill: 0.36, glassTaper: 0.90 },
    bus: { L: 12.0, W: 2.55, belt: 1.55, roof: 3.20, cab: [-5.60, 5.20], nose: 1.30, tail: 1.40, wb: 6.60, wr: 0.505, ww: 0.30, sill: 0.42, glassTaper: 0.94 },
    taxi: { L: 4.70, W: 1.82, belt: 0.96, roof: 1.48, cab: [-1.58, 0.66], nose: 0.88, tail: 0.94, wb: 2.78, wr: 0.33, ww: 0.22, sill: 0.30, glassTaper: 0.80 }
  };

  function buildBody(sp) {
    var hw = sp.W * 0.5;
    var half = sp.L * 0.5;
    // lower shell: full width through the middle, tucked in at both ends
    var body = loft(-half, half, 16, 18, function (t) {
      var e = Math.abs(t * 2 - 1);                       // 0 centre .. 1 ends
      var taper = 1 - 0.10 * Math.pow(e, 2.6);
      var top = sp.belt - 0.10 * Math.pow(e, 3.2);       // hood and boot sit below the belt
      return { hw: hw * taper, y0: sp.sill * 0.55, y1: top, n: 5.2 };
    }, true, true);

    // greenhouse: narrower, raked at both ends, roof domed slightly
    var cabZ0 = sp.cab[0], cabZ1 = sp.cab[1];
    var glass = loft(cabZ0, cabZ1, 10, 16, function (t) {
      var taper = Math.pow(Math.sin(Math.PI * (0.10 + 0.80 * t)), 0.30);
      var w = hw * sp.glassTaper * (0.62 + 0.38 * taper);
      var top = sp.belt + (sp.roof - sp.belt) * (0.80 + 0.20 * Math.pow(Math.sin(Math.PI * t), 0.40));
      return { hw: w, y0: sp.belt - 0.06, y1: top, n: 4.2 };
    }, true, true);

    // sills / bumpers / grille: dark trim that breaks up the painted slab
    var trim = [];
    trim.push(box(sp.W * 0.99, sp.sill * 0.55, sp.L * 0.86, 0, sp.sill * 0.42, 0));
    trim.push(box(sp.W * 0.94, 0.20, 0.16, 0, sp.sill + 0.16, half - 0.10));       // front bumper
    trim.push(box(sp.W * 0.94, 0.20, 0.16, 0, sp.sill + 0.16, -half + 0.10));      // rear bumper
    trim.push(box(sp.W * 0.52, 0.16, 0.10, 0, sp.nose - 0.16, half - 0.04));       // grille
    // wheel arches: a dark lip around each wheel so the tyre does not float in a flat side
    var archR = sp.wr + 0.10;
    for (var sx = -1; sx <= 1; sx += 2) {
      for (var sz = -1; sz <= 1; sz += 2) {
        var az = sz * sp.wb * 0.5;
        var a = new THREE.TorusGeometry(archR, 0.045, 4, 10, Math.PI);
        a.rotateY(Math.PI / 2);
        a.translate(sx * (hw - 0.02), sp.wr + 0.02, az);
        trim.push(a);
      }
    }
    var trimGeo = mergeGeos(trim);

    // lamps
    var hl = [], tl = [];
    var lampY = sp.nose - 0.20;
    for (var s2 = -1; s2 <= 1; s2 += 2) {
      hl.push(box(sp.W * 0.26, 0.11, 0.06, s2 * sp.W * 0.30, lampY, half - 0.02));
      tl.push(box(sp.W * 0.24, 0.13, 0.06, s2 * sp.W * 0.31, sp.tail - 0.22, -half + 0.02));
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

  function mat(name, color, rough, metal) {
    var m = new THREE.MeshStandardMaterial({ color: color, roughness: rough, metalness: metal, side: THREE.DoubleSide });
    m.name = name;
    return m;
  }

  window.__viBuildCar = function (kind) {
    var sp = SPECS[kind] || SPECS.sedan;
    var parts = buildBody(sp);
    var g = new THREE.Group();
    g.name = 'car_' + kind;

    var mBody = mat('Body_Color', 0xffffff, 0.32, 0.25);
    var mGlass = mat('Glass_Gray', 0x1a1f28, 0.06, 0.2);
    mGlass.transparent = true; mGlass.opacity = 0.72;
    var mTrim = mat('metal_gray', 0x2a2d33, 0.42, 0.75);
    var mHL = mat('Projector_Glass', 0xfff3dc, 0.10, 0.3);
    mHL.emissive = new THREE.Color(0xfff0d8); mHL.emissiveIntensity = 0.5;
    var mTL = mat('Taillight_Glass', 0xff2a1c, 0.12, 0.1);
    mTL.emissive = new THREE.Color(0xff1a12); mTL.emissiveIntensity = 0.7;
    var mTyre = mat('Tires', 0x14161a, 0.92, 0.0);
    var mRim = mat('rim_alloy', 0xb8bec8, 0.26, 0.92);

    function add(geo, material, name) {
      var m = new THREE.Mesh(geo, material);
      m.name = name; m.castShadow = true; m.receiveShadow = true;
      g.add(m); return m;
    }
    add(parts.body, mBody, 'C_Body_Color');
    add(parts.glass, mGlass, 'C_Glass_Gray');
    add(parts.trim, mTrim, 'C_metal_gray');
    add(parts.hl, mHL, 'C_Projector_Glass');
    add(parts.tl, mTL, 'C_Taillight_Glass');

    var wg = wheelGeo(sp.wr, sp.ww);
    var half = sp.L * 0.5;
    var names = [['wheel_fl', -1, 1], ['wheel_fr', 1, 1], ['wheel_rl', -1, -1], ['wheel_rr', 1, -1]];
    for (var i = 0; i < names.length; i++) {
      var nm = names[i][0], sx = names[i][1], sz = names[i][2];
      var node = new THREE.Group();
      node.name = nm;
      node.position.set(sx * (sp.W * 0.5 - sp.ww * 0.55), sp.wr, sz * sp.wb * 0.5);
      var tyre = new THREE.Mesh(wg.tyre, mTyre); tyre.name = nm + '_tyre'; tyre.castShadow = true;
      var rim = new THREE.Mesh(wg.rim, mRim); rim.name = nm + '_rim';
      node.add(tyre, rim);
      g.add(node);
    }
    g.userData.carKind = kind;
    return g;
  };

  window.__viCarSpecs = SPECS;
})();
