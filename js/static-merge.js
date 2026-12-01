/* Static mesh merger: bakes thousands of tiny static meshes into a few per-material, per-cell
 * meshes so the GPU gets hundreds of draw calls instead of thousands (CPU-bound laptops).
 *
 *   YNMerge.run(THREE, scene, { skip: [Object3D...], cell: 90 })
 *
 * - Anything inside a `skip` subtree is left untouched (animated things, the hero car).
 * - Idempotent: already-merged and skipped meshes are ignored, so it can be re-run after
 *   async models finish loading.
 */
(function () {
  function run(THREE, scene, opts) {
    opts = opts || {};
    var CELL = opts.cell || 90;
    var MAXV = opts.maxVerts || 24000;       // bigger single meshes stay as they are
    var skipRoots = opts.skip || [];
    var skipSet = new Set(skipRoots);

    scene.updateMatrixWorld(true);

    var buckets = new Map();
    var candidates = [];

    function insideSkipped(o) {
      for (var p = o; p; p = p.parent) {
        if (skipSet.has(p) || p.userData.__noMerge || p.userData.__mergedRoot) return true;
        if (p.visible === false) return true;
      }
      return false;
    }

    scene.traverse(function (o) {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      if (o.userData.__merged) return;
      var m = o.material, g = o.geometry;
      if (!m || Array.isArray(m) || !g || !g.attributes || !g.attributes.position) return;
      if (m.isShaderMaterial || m.isRawShaderMaterial) return;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) return;
      if (Object.prototype.hasOwnProperty.call(o, 'onBeforeRender')) return;
      if (g.attributes.position.count > MAXV) return;
      if (insideSkipped(o)) return;
      if (opts.accept && !opts.accept(o)) return;
      candidates.push(o);
    });

    candidates.forEach(function (o) {
      var g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      var c = g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
      var hasUv2 = !!g.attributes.uv2, hasCol = !!g.attributes.color;
      var key = [o.material.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.renderOrder,
        hasUv2 ? 1 : 0, hasCol ? 1 : 0, Math.floor(c.x / CELL), Math.floor(c.z / CELL)].join('|');
      var b = buckets.get(key);
      if (!b) { b = { material: o.material, cast: o.castShadow, recv: o.receiveShadow, ro: o.renderOrder, uv2: hasUv2, col: hasCol, list: [] }; buckets.set(key, b); }
      b.list.push(o);
    });

    var before = candidates.length, made = 0;
    var v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();

    buckets.forEach(function (b) {
      if (b.list.length < 2) return;
      var vc = 0, ic = 0;
      b.list.forEach(function (o) {
        var g = o.geometry; vc += g.attributes.position.count;
        ic += g.index ? g.index.count : g.attributes.position.count;
      });
      var pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2);
      var uv2 = b.uv2 ? new Float32Array(vc * 2) : null, col = b.col ? new Float32Array(vc * 3) : null;
      var idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
      var vo = 0, io = 0;
      b.list.forEach(function (o) {
        var g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, U2 = g.attributes.uv2, C = g.attributes.color;
        if (!N) { g = g.clone(); g.computeVertexNormals(); N = g.attributes.normal; }
        nm.getNormalMatrix(o.matrixWorld);
        for (var i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
          pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
          n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          nor[(vo + i) * 3] = n.x; nor[(vo + i) * 3 + 1] = n.y; nor[(vo + i) * 3 + 2] = n.z;
          if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
          if (uv2) { var S = U2 || U; if (S) { uv2[(vo + i) * 2] = S.getX(i); uv2[(vo + i) * 2 + 1] = S.getY(i); } }
          if (col && C) { col[(vo + i) * 3] = C.getX(i); col[(vo + i) * 3 + 1] = C.getY(i); col[(vo + i) * 3 + 2] = C.getZ(i); }
        }
        // flip winding when the baked transform mirrors the mesh
        var flip = o.matrixWorld.determinant() < 0;
        var I = g.index, cnt = I ? I.count : P.count;
        for (var k = 0; k < cnt; k += 3) {
          var a = I ? I.getX(k) : k, bb = I ? I.getX(k + 1) : k + 1, c = I ? I.getX(k + 2) : k + 2;
          if (flip) { var t = bb; bb = c; c = t; }
          idx[io++] = vo + a; idx[io++] = vo + bb; idx[io++] = vo + c;
        }
        vo += P.count;
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (uv2) geo.setAttribute('uv2', new THREE.BufferAttribute(uv2, 2));
      if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      var mesh = new THREE.Mesh(geo, b.material);
      mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.renderOrder = b.ro;
      mesh.userData.__merged = true;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      b.list.forEach(function (o) { o.visible = false; o.castShadow = false; o.userData.__merged = true; if (o.parent) o.parent.remove(o); });
      made++;
    });

    // free geometry of removed meshes
    var disposed = new Set();
    buckets.forEach(function (b) {
      if (b.list.length < 2) return;
      b.list.forEach(function (o) { if (!disposed.has(o.geometry)) { disposed.add(o.geometry); } });
    });
    disposed.forEach(function (g) { g.dispose(); });

    return { meshesIn: before, meshesOut: made };
  }
  window.YNMerge = { run: run };
})();
