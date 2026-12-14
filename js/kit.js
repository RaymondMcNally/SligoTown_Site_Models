/* Site Models: the 3D site kit (beta). Each town has its own origin, the SW corner of its data square (model.json).
   A model of the square to design a proposal on: the ground, the building footprints and, if the admin page allows it,
   the neighbouring buildings as massing. Every kit uses ONE origin for the whole borough, so a proposal modelled on any
   kit and exported without being moved lands in the right place on the archive's site scans.

   Coordinates: metres from the borough origin, the SW corner of the data square (ITM E 567100.1, N 833788.2),
   heights in m OD (Malin Head).
   - DXF (CAD, Z up):  X = E − 567100.1, Y = N − 833788.2, Z = m OD
   - GLB (glTF, Y up): x = E − 567100.1, y = m OD, z = −(N − 833788.2)
   These are the same place: CAD programs convert Z-up to Y-up when they export glTF. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- geometry (Z up, borough metres)
  // ground: a grid over the square, 1 m for small squares, up to 4 m for the largest
  function groundMesh(DATA, q) {
    const step = q.g <= 125 ? 1 : q.g <= 250 ? 2 : 4, n = Math.round(q.g / step) + 1, d = q.g / (n - 1);
    const { lo } = SiteData.groundRange(DATA, q);
    const P = new Float64Array(n * n * 3), I = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      let z = DATA.D.sample(q.x0 + c * d, q.y0 + r * d); if (z !== z) z = lo;
      P.set([q.x0 + c * d, q.y0 + r * d, z], (r * n + c) * 3);
    }
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const a = r * n + c; I.push([a, a + 1, a + n + 1, a + n]); }   // quads
    return { name: 'GROUND', P, F: I, step };
  }
  // a footprint (clipped to the square) as a prism from z0 to z1, triangulated with three.js
  function prism(poly, z0, z1, out) {
    const ring = r => { const a = r.slice(); if (a.length > 1 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1]) a.pop(); return a; };
    const outer = ring(poly[0]), holes = poly.slice(1).map(ring);
    if (outer.length < 3 || Math.abs(SiteData.area(outer)) < .5) return;
    const V2 = THREE.Vector2, contour = outer.map(([x, y]) => new V2(x, y)), hl = holes.map(h => h.map(([x, y]) => new V2(x, y)));
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    hl.forEach(h => { if (!THREE.ShapeUtils.isClockWise(h)) h.reverse(); });
    const tris = THREE.ShapeUtils.triangulateShape(contour, hl), all = contour.concat(...hl);
    const base = out.P.length / 3;
    all.forEach(v => out.P.push(v.x, v.y, z1)); all.forEach(v => out.P.push(v.x, v.y, z0));
    const N = all.length;
    tris.forEach(([a, b, c]) => { out.F.push([base + a, base + b, base + c]); out.F.push([base + N + c, base + N + b, base + N + a]); });
    let k = 0;
    [contour, ...hl].forEach(r => { for (let i = 0; i < r.length; i++) { const a = base + k + i, b = base + k + (i + 1) % r.length; out.F.push([b, a, a + N, b + N]); } k += r.length; });
  }
  function buildings(DATA, q, massing) {
    const fp = { name: 'FOOTPRINT', P: [], F: [] }, ms = { name: 'MASSING', P: [], F: [] };
    SiteData.footprintsIn(DATA, q).forEach(({ b, polys }) => polys.forEach(p => {
      prism(p, b.ground - .1, b.ground + .1, fp);                          // a 20 cm pad at ground level
      if (massing) prism(p, b.ground, b.ground + Math.max(.5, b.h), ms);   // block massing, no roof pitch
    }));
    return [fp, ms].filter(m => m.F.length).map(m => Object.assign(m, { P: Float64Array.from(m.P) }));
  }

  // ---------------------------------------------------------------- DXF (R12, 3DFACE, Z up)
  function dxf(meshes, q, DATA) {
    const L = [], f = v => (Math.round(v * 1000) / 1000).toString();
    const put = (...a) => { for (let i = 0; i < a.length; i += 2) L.push(a[i], a[i + 1]); };
    put(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 6, 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC');
    const COL = { GROUND: 8, FOOTPRINT: 1, MASSING: 7, SITE_SQUARE: 30 };
    put(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(COL).length);
    Object.entries(COL).forEach(([n, c]) => put(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS'));
    put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    meshes.forEach(m => m.F.forEach(face => {
      const v = face.length === 3 ? [face[0], face[1], face[2], face[2]] : face;
      put(0, '3DFACE', 8, m.name);
      v.forEach((k, i) => put(10 + i, f(m.P[k * 3]), 20 + i, f(m.P[k * 3 + 1]), 30 + i, f(m.P[k * 3 + 2])));
    }));
    const { lo } = SiteData.groundRange(DATA, q);
    put(0, 'POLYLINE', 8, 'SITE_SQUARE', 66, 1, 70, 9, 10, 0, 20, 0, 30, 0);
    [[0, 0], [q.g, 0], [q.g, q.g], [0, q.g]].forEach(([x, y]) => put(0, 'VERTEX', 8, 'SITE_SQUARE', 10, f(q.x0 + x), 20, f(q.y0 + y), 30, f(lo), 70, 32));
    put(0, 'SEQEND', 8, 'SITE_SQUARE', 0, 'ENDSEC', 0, 'EOF');
    return L.join('\r\n') + '\r\n';
  }

  // ---------------------------------------------------------------- GLB (glTF 2.0, Y up)
  function glb(meshes) {
    const COLOURS = { GROUND: [.62, .64, .58, 1], FOOTPRINT: [.35, .33, .3, 1], MASSING: [.86, .84, .8, 1] };
    const bin = [], views = [], accs = [], gmeshes = [], nodes = [], mats = [];
    let off = 0;
    const add = (arr, target) => { const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); bin.push(b); const pad = (4 - b.byteLength % 4) % 4; if (pad) bin.push(new Uint8Array(pad)); views.push({ buffer: 0, byteOffset: off, byteLength: b.byteLength, target }); off += b.byteLength + pad; return views.length - 1; };
    meshes.forEach(m => {
      // triangles, each with its own vertices (flat shading reads well for terrain and blocks)
      const tri = []; m.F.forEach(f => { tri.push([f[0], f[1], f[2]]); if (f.length === 4) tri.push([f[0], f[2], f[3]]); });
      const pos = new Float32Array(tri.length * 9), nor = new Float32Array(tri.length * 9);
      const Y = k => [m.P[k * 3], m.P[k * 3 + 2], -m.P[k * 3 + 1]];             // Z up → Y up
      let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      tri.forEach((t, i) => {
        const [a, b, c] = t.map(Y), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
        [a, b, c].forEach((p, j) => { pos.set(p, i * 9 + j * 3); nor.set(n, i * 9 + j * 3); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } });
      });
      const vp = add(pos, 34962), vn = add(nor, 34962);
      accs.push({ bufferView: vp, componentType: 5126, count: tri.length * 3, type: 'VEC3', min: mn, max: mx });
      accs.push({ bufferView: vn, componentType: 5126, count: tri.length * 3, type: 'VEC3' });
      mats.push({ name: m.name, pbrMetallicRoughness: { baseColorFactor: COLOURS[m.name] || [.8, .8, .8, 1], metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true });
      gmeshes.push({ name: m.name, primitives: [{ attributes: { POSITION: accs.length - 2, NORMAL: accs.length - 1 }, material: mats.length - 1 }] });
      nodes.push({ name: m.name, mesh: gmeshes.length - 1 });
    });
    const json = { asset: { version: '2.0', generator: 'Site Models site kit (ATU Sligo)' }, scene: 0, scenes: [{ name: 'Site kit', nodes: nodes.map((_, i) => i) }],
      nodes, meshes: gmeshes, materials: mats, accessors: accs, bufferViews: views, buffers: [{ byteLength: off }] };
    let js = new TextEncoder().encode(JSON.stringify(json)); const jp = (4 - js.length % 4) % 4;
    if (jp) { const t = new Uint8Array(js.length + jp); t.set(js); t.fill(32, js.length); js = t; }
    const total = 12 + 8 + js.length + 8 + off, out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4E4F534A, true); out.set(js, 20);
    let p = 20 + js.length; dv.setUint32(p, off, true); dv.setUint32(p + 4, 0x004E4942, true); p += 8;
    bin.forEach(b => { out.set(b, p); p += b.byteLength; });
    return out;
  }

  // ---------------------------------------------------------------- the kit
  async function make(o, prog) {
    const { DATA, sq: q } = o, E0 = DATA.X0, N0 = DATA.Y0;
    prog('Building the ground…', .2); await new Promise(r => setTimeout(r, 20));
    const g = groundMesh(DATA, q);
    prog('Adding the buildings…', .45); await new Promise(r => setTimeout(r, 20));
    const meshes = [g, ...buildings(DATA, q, o.massing)];
    prog('Writing the DXF and GLB…', .7); await new Promise(r => setTimeout(r, 20));
    const D = dxf(meshes, q, DATA), G = glb(meshes);
    const fx = v => v.toFixed(1), { lo, hi } = SiteData.groundRange(DATA, q);
    const readme = [
      `3D SITE KIT (BETA): ${o.name || (DATA.town ? DATA.town.name : 'Sligo') + ' site'}`,
      `Square: ${q.g} m, SW corner ITM E ${fx(E0 + q.x0)} N ${fx(N0 + q.y0)}. Ground ${lo.toFixed(1)}–${hi.toFixed(1)} m OD (Malin Head).`,
      '',
      'Files',
      `  ${o.tag}_site.dxf  for CAD (Rhino, SketchUp, Revit, Archicad, AutoCAD). Z up, metres.`,
      `                     Layers GROUND (${g.step} m grid), FOOTPRINT (20 cm pads at ground level)${o.massing ? ', MASSING (neighbouring buildings, block heights, no roof pitches)' : ''}, SITE_SQUARE.`,
      `  ${o.tag}_site.glb  the same model as glTF (Rhino 8, Blender, and for checking). Y up.`,
      '',
      `Coordinates: the SAME for every kit in ${DATA.town && DATA.town.slug !== 'sligo' ? DATA.town.name : 'the borough'}`,
      `  X (east)  = ITM E − ${fx(E0)}`,
      `  Y (north) = ITM N − ${fx(N0)}`,
      '  Z (up)    = height in m OD (Malin Head)',
      `  So this site sits about ${Math.round(q.x0)} m east and ${Math.round(q.y0)} m north of the origin. That is intended: do not move it.`,
      '',
      'Making your proposal for the 3D archive (site scans, headsets)',
      '  1. Open the DXF in metres. Do not move, rotate or scale the kit.',
      '  2. Model your proposal in place, on top of the kit, at full size (1:1, metres).',
      '  3. Delete or hide the kit layers (GROUND, FOOTPRINT, MASSING, SITE_SQUARE): hand in the proposal only.',
      '  4. Export the proposal as GLB (binary glTF) with the default settings: keep the units in metres and',
      '     do not tick options that move it to the origin ("centre", "reset position" or similar).',
      '  5. Keep it light: up to a few hundred thousand triangles, plain colours or textures up to 2048 px.',
      '  6. Name the file  Surname_Firstname_ProjectTitle.glb  and hand it in as your tutor asks.',
      '',
      'Buildings: heights are roof minus ground and some are estimated.',
      ...(DATA.town ? [DATA.town.credits.ground, DATA.town.credits.buildings] : ['Ground: OPW lidar, 2 m.']),
      'Data square and town model: As Water Arrives (ATU Sligo).'
    ].join('\r\n');
    const zip = new JSZip();
    zip.file(o.tag + '_site.dxf', D); zip.file(o.tag + '_site.glb', G); zip.file('README.txt', readme);
    prog('Packing the ZIP…', .9);
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    const nTri = meshes.reduce((s, m) => s + m.F.reduce((t, f) => t + f.length - 2, 0), 0);
    return { blob, glb: G, meshes, nTri, step: g.step, nB: SiteData.footprintsIn(DATA, q).length };
  }
  root.SiteKit = { make, glb, dxf };
})(window);
