/* Site Models · Sections (sections.html?town=<slug>): cut the town model along any line.
   After the Gleniff Mill sections page, with the town model in place of the scan: the lidar ground drawn solid in the cut,
   buildings cut where the line crosses them and in elevation behind, today's water and a chosen water level.
   Plan: local metres from the SW corner of the town's data square (x east, y north). 3D: the same x, y, z = level × height factor.
   Big screen: sections.html?town=<slug>&display follows this page through the BroadcastChannel 'ssm-sections-<slug>'. */
(async function () {
  'use strict';
  const $ = s => document.getElementById(s), esc = AW.esc;
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const compass = a => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((a % 360) + 360) % 360 / 45) % 8];
  const fmt = (v, d = 1) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
  const DEPTHS = [0, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 1000, Infinity];
  const DISPLAY = document.documentElement.classList.contains('sx-display');
  const load = $('load'), loadTxt = $('loadTxt');
  const fail = m => { loadTxt.textContent = m; load.classList.add('err'); };

  const TOWN = await Towns.current();
  if (!TOWN) { location.replace('index.html'); return; }
  document.querySelectorAll('[data-town-sections]').forEach(a => { a.href = 'sections.html?town=' + TOWN.slug; });
  document.title = `${TOWN.name} · Sections · Site Models`;
  let DATA, NAMES = [];
  try {
    DATA = await SiteData.load();
    const R = await AW.getJSON(AW.BASE + 'roads.json').catch(() => null);      // named streets, for labels where the line crosses them
    if (R) NAMES = R.features.filter(f => f.properties && f.properties.name && f.geometry.type === 'LineString')
      .map(f => ({ name: f.properties.name, pts: f.geometry.coordinates.map(([lo, la]) => { const [E, N] = AW.toITM(lo, la); return [E - DATA.X0, N - DATA.Y0]; }) }));
  } catch (e) { fail('The town data could not be loaded. Reload the page.'); return; }
  const { X0, Y0, SZ, MJ } = DATA, G = (x, y) => DATA.D.sample(x, y);
  const BLD = DATA.bld;
  const WATER = DATA.water.items.flatMap(([lev, ps]) => ps.map(p => ({ lev, rings: p })));
  // the student's square on the make page, if there is one
  let SITE = null; try { const s = JSON.parse(localStorage.getItem(TOWN.slug === 'sligo' ? 'ssm-state' : 'ssm-state-' + TOWN.slug) || 'null'); if (s && s.cx) SITE = { cx: s.cx, cy: s.cy, g: s.g || 100, name: s.name || '' }; } catch (e) { }

  // ------------------------------------------------------------------ state
  const KEY = 'ssm-sections-' + TOWN.slug;
  const S = { A: null, B: null, look: 1, depth: 6, above: 100, vex: 1, poche: true, bld: true, water: true, flood: false, floodLev: 4, cam: 'section', scale: 500, beyond: true, nums: true };
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { }
  const save = () => { if (DISPLAY) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } };
  const clampPt = p => [Math.max(1, Math.min(SZ - 1, p[0])), Math.max(1, Math.min(SZ - 1, p[1]))];
  function lineThrough(cx, cy, half, ang = 0) { S.A = clampPt([cx - Math.cos(ang) * half, cy - Math.sin(ang) * half]); S.B = clampPt([cx + Math.cos(ang) * half, cy + Math.sin(ang) * half]); }
  function defaultLine() {
    if (SITE) lineThrough(SITE.cx, SITE.cy, Math.max(120, SITE.g * 1.6));
    else { const c = MJ.centre ? [MJ.centre[0] - X0, MJ.centre[1] - Y0] : [SZ / 2, SZ / 2]; lineThrough(c[0], c[1], 200); }
    S.look = 1;
  }
  if (!S.A) defaultLine();
  const geom = () => {
    const [ax, ay] = S.A, [bx, by] = S.B, L = Math.hypot(bx - ax, by - ay) || 1, u = [(bx - ax) / L, (by - ay) / L];
    return { L, u, v: [-u[1] * S.look, u[0] * S.look], ax, ay, bx, by };
  };
  const depthM = () => DEPTHS[S.depth];

  // ------------------------------------------------------------------ what the line cuts
  function profile(step) {
    const { L, u, ax, ay } = geom(); step = step || Math.max(0.5, L / 1500);
    const n = Math.max(2, Math.ceil(L / step) + 1), s = new Float32Array(n), g = new Float32Array(n); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const t = i / (n - 1) * L; s[i] = t; const z = G(ax + u[0] * t, ay + u[1] * t); g[i] = z; if (z === z) { lo = Math.min(lo, z); hi = Math.max(hi, z); } }
    return { s, g, n, L, lo, hi };
  }
  function crossings(rings) {                                // even–odd crossings of the line with polygon rings, as distances along it
    const { ax, ay, bx, by, L } = geom(), out = [];
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const p = r[j], q = r[i], d = (bx - ax) * (q[1] - p[1]) - (by - ay) * (q[0] - p[0]); if (Math.abs(d) < 1e-12) continue;
      const t = ((p[0] - ax) * (q[1] - p[1]) - (p[1] - ay) * (q[0] - p[0])) / d, s2 = ((p[0] - ax) * (by - ay) - (p[1] - ay) * (bx - ax)) / d;
      if (t >= 0 && t <= 1 && s2 >= 0 && s2 < 1) out.push(t * L);
    }
    return out.sort((a, b) => a - b);
  }
  const inside = (x, y, rings) => { let c = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  function intervals(rings) {                                // stretches of the line inside the rings
    const { ax, ay, u, L } = geom(), xs = crossings(rings), pts = [0, ...xs, L], out = [];
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; if (b - a < 0.05) continue; const m = (a + b) / 2; if (inside(ax + u[0] * m, ay + u[1] * m, rings)) out.push([a, b]); }
    return out;
  }
  const roofOf = b => (b.roof != null ? b.roof : b.ground + b.h);
  function cutWork() {                                       // buildings cut, buildings behind, water and streets along the line
    const { ax, ay, bx, by, u, v, L } = geom(), D = depthM(), cut = [], beyond = [], water = [], streets = [];
    const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
    const Dm = Math.min(D, 2000), bx0 = Math.min(x0, x0 + v[0] * Dm), bx1 = Math.max(x1, x1 + v[0] * Dm), by0 = Math.min(y0, y0 + v[1] * Dm), by1 = Math.max(y1, y1 + v[1] * Dm);
    for (const b of BLD) {
      if (b.box[2] < bx0 || b.box[0] > bx1 || b.box[3] < by0 || b.box[1] > by1) continue;
      const rings = b.polys.flat();
      const iv = b.box[2] >= x0 && b.box[0] <= x1 && b.box[3] >= y0 && b.box[1] <= y1 ? intervals(rings) : [];
      if (iv.length) { iv.forEach(([s0, s1]) => cut.push({ b, s0, s1, z0: b.ground, z1: roofOf(b) })); continue; }
      if (!(D > 0)) continue;
      let s0 = Infinity, s1 = -Infinity, dmin = Infinity;
      for (const r of b.polys[0] ? [b.polys[0][0]] : []) for (const p of r) { const dx = p[0] - ax, dy = p[1] - ay, s = dx * u[0] + dy * u[1], d = dx * v[0] + dy * v[1]; s0 = Math.min(s0, s); s1 = Math.max(s1, s); dmin = Math.min(dmin, d); }
      if (dmin < 0 || dmin > D || s1 < 0 || s0 > L) continue;
      beyond.push({ b, s0: Math.max(0, s0), s1: Math.min(L, s1), d: dmin, z0: b.ground, z1: roofOf(b) });
    }
    for (const w of WATER) { const iv = intervals(w.rings); iv.forEach(([s0, s1]) => water.push({ s0, s1, lev: w.lev })); }
    for (const st of NAMES) { const xs = []; for (let i = 0; i < st.pts.length - 1; i++) xs.push(...crossings([[st.pts[i], st.pts[i + 1], st.pts[i]]]).slice(0, 1)); xs.forEach(s => streets.push({ s, name: st.name })); }
    // one label per street within 15 m
    const st2 = []; streets.sort((a, b) => a.s - b.s).forEach(x => { if (!st2.some(y => y.name === x.name && Math.abs(y.s - x.s) < 15)) st2.push(x); });
    beyond.sort((a, b) => b.d - a.d);
    return { cut, beyond, water, streets: st2 };
  }

  // ------------------------------------------------------------------ three.js
  const view = $('view'), cvs = $('gl');
  const R = new THREE.WebGLRenderer({ canvas: cvs, antialias: true, preserveDrawingBuffer: true });
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); R.localClippingEnabled = true;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x4a5a66);
  const cam = new THREE.PerspectiveCamera(20, 1.6, 1, 40000); cam.up.set(0, 0, 1);
  const ctl = new THREE.OrbitControls(cam, cvs); ctl.enableDamping = true; ctl.dampingFactor = .12; ctl.screenSpacePanning = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x58524a, .7));
  const sun = new THREE.DirectionalLight(0xffffff, .6); sun.position.set(-0.5, -0.8, 1.2); scene.add(sun);
  const clipCut = new THREE.Plane(), clipBack = new THREE.Plane(), clipTop = new THREE.Plane();
  const CL = [clipCut, clipBack, clipTop];
  const mats = {
    ground: new THREE.MeshLambertMaterial({ color: 0xa99f8a, clippingPlanes: CL }),
    bld: new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: CL, side: THREE.DoubleSide }),
    water: new THREE.MeshLambertMaterial({ color: 0x3f8fd0, transparent: true, opacity: .85, side: THREE.DoubleSide, clippingPlanes: CL, depthWrite: false }),
    flood: new THREE.MeshBasicMaterial({ color: 0x3fa8e0, transparent: true, opacity: .35, side: THREE.DoubleSide, clippingPlanes: [clipCut, clipBack], depthWrite: false }),
    pocheG: new THREE.MeshBasicMaterial({ color: 0x161a1e, side: THREE.DoubleSide, clippingPlanes: [clipTop] }),
    pocheB: new THREE.MeshBasicMaterial({ color: 0x8e8a84, side: THREE.DoubleSide, clippingPlanes: [clipTop] }),
    edge: new THREE.LineBasicMaterial({ color: 0xe5533d })
  };
  let win = null, gMesh = null, bMesh = null, wGroup = null, fMesh = null, pocheGrp = null;
  const ZS = () => S.vex;
  function disposeObj(o) { if (!o) return; scene.remove(o); o.traverse(c => c.geometry && c.geometry.dispose()); }
  function needWindow() {                                    // the part of the town the 3D view holds: the line, what's behind it, and a margin
    const { ax, ay, bx, by, v } = geom(), D = Math.min(depthM(), 600), m = 120;
    const xs = [ax, bx, ax + v[0] * D, bx + v[0] * D], ys = [ay, by, ay + v[1] * D, by + v[1] * D];
    return [Math.max(0, Math.min(...xs) - m), Math.max(0, Math.min(...ys) - m), Math.min(SZ, Math.max(...xs) + m), Math.min(SZ, Math.max(...ys) + m)];
  }
  function buildScene(force) {
    const w = needWindow();
    if (!force && win && w[0] >= win[0] && w[1] >= win[1] && w[2] <= win[2] && w[3] <= win[3] && win.vex === S.vex) return;
    const pad = 150; win = [Math.max(0, w[0] - pad), Math.max(0, w[1] - pad), Math.min(SZ, w[2] + pad), Math.min(SZ, w[3] + pad)]; win.vex = S.vex;
    [gMesh, bMesh, wGroup, fMesh].forEach(disposeObj);
    const [x0, y0, x1, y1] = win, z = ZS();
    // ground
    const st = Math.max(2, Math.max(x1 - x0, y1 - y0) / 360), nx = Math.ceil((x1 - x0) / st) + 1, ny = Math.ceil((y1 - y0) / st) + 1;
    const pos = new Float32Array(nx * ny * 3), idx = [];
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const x = Math.min(x1, x0 + c * st), y = Math.min(y1, y0 + r * st); let g = G(x, y); if (g !== g) g = 0; pos.set([x, y, g * z], (r * nx + c) * 3); }
    for (let r = 0; r < ny - 1; r++) for (let c = 0; c < nx - 1; c++) { const a = r * nx + c; idx.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); gg.setIndex(idx); gg.computeVertexNormals();
    gMesh = new THREE.Mesh(gg, mats.ground); scene.add(gMesh);
    // buildings: one merged mesh, walls + flat roofs; estimated heights paler
    const P = [], C = [], cA = [0.80, 0.78, 0.74], cE = [0.90, 0.89, 0.86];
    for (const b of BLD) {
      if (b.box[2] < x0 || b.box[0] > x1 || b.box[3] < y0 || b.box[1] > y1) continue;
      const z0 = (b.ground - 1) * z, z1 = roofOf(b) * z, col = b.est ? cE : cA;
      for (const poly of b.polys) {
        const outer = poly[0].slice(); if (outer.length > 3 && outer[0][0] === outer[outer.length - 1][0] && outer[0][1] === outer[outer.length - 1][1]) outer.pop();
        const holes = poly.slice(1).map(h => { h = h.slice(); if (h.length > 3 && h[0][0] === h[h.length - 1][0] && h[0][1] === h[h.length - 1][1]) h.pop(); return h; });
        for (const r of [outer, ...holes]) for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length]; P.push(a[0], a[1], z0, c[0], c[1], z0, c[0], c[1], z1, a[0], a[1], z0, c[0], c[1], z1, a[0], a[1], z1); for (let k = 0; k < 6; k++) C.push(...col); }
        try {
          const all = [outer, ...holes].flat(), tri = THREE.ShapeUtils.triangulateShape(outer.map(p => new THREE.Vector2(p[0], p[1])), holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1]))));
          tri.forEach(t => t.forEach(k => { P.push(all[k][0], all[k][1], z1); C.push(...col); }));
        } catch (e) { }
      }
    }
    if (P.length) { const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); bg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); bg.computeVertexNormals(); bMesh = new THREE.Mesh(bg, mats.bld); scene.add(bMesh); }
    // water at its normal level
    wGroup = new THREE.Group();
    for (const w2 of WATER) {
      const r = w2.rings[0]; if (!r || r.length < 3) continue;
      let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity; for (const p of r) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); by0 = Math.min(by0, p[1]); by1 = Math.max(by1, p[1]); }
      if (bx1 < x0 || bx0 > x1 || by1 < y0 || by0 > y1) continue;
      const sh = new THREE.Shape(r.map(p => new THREE.Vector2(p[0], p[1]))); w2.rings.slice(1).forEach(h => sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1])))));
      const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), mats.water); m.position.z = (w2.lev + .15) * z; m.renderOrder = 2; wGroup.add(m);
    }
    scene.add(wGroup);
    // chosen water level
    const fg = new THREE.PlaneGeometry(x1 - x0, y1 - y0); fMesh = new THREE.Mesh(fg, mats.flood); fMesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, S.floodLev * z); fMesh.renderOrder = 3; scene.add(fMesh);
  }
  function buildPoche(W) {
    disposeObj(pocheGrp); pocheGrp = new THREE.Group();
    const { u, v, ax, ay } = geom(), z = ZS(), P = profile(), base = Math.floor(((P.lo === Infinity ? 0 : P.lo) - 6) / 2) * 2;
    const at = (s, lev, e = .08) => [ax + u[0] * s - v[0] * e, ay + u[1] * s - v[1] * e, lev * z];
    if (S.poche) {
      const pos = [], line = [];
      for (let i = 0; i < P.n - 1; i++) {
        const g0 = P.g[i], g1 = P.g[i + 1]; if (!(g0 === g0 && g1 === g1)) continue;
        const a = at(P.s[i], g0), b = at(P.s[i + 1], g1), c = at(P.s[i + 1], base), d = at(P.s[i], base);
        pos.push(...a, ...d, ...b, ...b, ...d, ...c); line.push(...a, ...b);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pocheGrp.add(new THREE.Mesh(g, mats.pocheG));
      const l = new THREE.BufferGeometry(); l.setAttribute('position', new THREE.Float32BufferAttribute(line.map((v, i) => i % 3 === 2 ? v + .05 : v), 3)); pocheGrp.add(new THREE.LineSegments(l, mats.edge));
    }
    if (S.bld) {
      const pos = [];
      for (const c of W.cut) { const a = at(c.s0, c.z0, .1), b = at(c.s1, c.z0, .1), d = at(c.s1, c.z1, .1), e = at(c.s0, c.z1, .1); pos.push(...a, ...b, ...d, ...a, ...d, ...e); }
      if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pocheGrp.add(new THREE.Mesh(g, mats.pocheB)); }
    }
    scene.add(pocheGrp);
  }
  function topLevel(P) { if (S.above >= 100) return null; const lo = P.lo === Infinity ? 0 : P.lo, hi = Math.max(lo + 10, (P.hi === -Infinity ? 30 : P.hi) + 35); return lo + S.above / 100 * (hi - lo); }
  let lastW = null;
  function applyCut(final) {
    wake();
    const { u, v, ax, ay, L } = geom(), z = ZS(), D = depthM();
    if (final || !win) buildScene();
    const n = new THREE.Vector3(v[0], v[1], 0), A = new THREE.Vector3(ax, ay, 0);
    clipCut.setFromNormalAndCoplanarPoint(n, A);
    clipBack.setFromNormalAndCoplanarPoint(n.clone().negate(), A.clone().addScaledVector(n, D === Infinity ? 1e6 : Math.max(D, 0.5)));
    const P = profile(), top = topLevel(P);
    clipTop.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, top === null ? 1e6 : top * z));
    if (bMesh) bMesh.visible = S.bld; if (wGroup) wGroup.visible = S.water; if (fMesh) { fMesh.visible = S.flood; fMesh.position.z = S.floodLev * z; }
    const W = cutWork(); lastW = W; buildPoche(W);
    // facts
    $('specLen').textContent = `${L.toFixed(0)} m`;
    $('specLook').textContent = compass(deg(Math.atan2(v[0], v[1])));
    $('specLev').textContent = P.lo === Infinity ? 'off the ground data' : `${fmt(P.lo)} to ${fmt(P.hi)} m OD`;
    $('specCut').textContent = `${new Set(W.cut.map(c => c.b)).size}`;
    $('oDepth').textContent = D === Infinity ? 'everything' : D === 0 ? 'nothing (cut only)' : `${D} m`;
    $('oAbove').textContent = top === null ? 'nothing hidden' : `${fmt(top)} m OD`;
    $('oVex').textContent = S.vex === 1 ? 'true' : `×${S.vex}`;
    $('oFlood').textContent = `${fmt(S.floodLev)} m OD`;
    if (DISPLAY) caption(); else { drawMap(); drawSection(); share(final); }
  }

  // ------------------------------------------------------------------ cameras
  let tween = null;
  function setCam(kind, instant) {
    S.cam = kind; save(); share(true);
    document.querySelectorAll('[data-cam]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cam === kind));
    const { L, u, v, ax, ay } = geom(), P = profile(), z = ZS(), mid = [ax + u[0] * L / 2, ay + u[1] * L / 2];
    const lo = P.lo === Infinity ? 0 : P.lo, hi = P.hi === -Infinity ? 10 : P.hi, lev = ((lo + hi) / 2 + 8) * z;
    const target = new THREE.Vector3(mid[0], mid[1], lev), asp = Math.max(.5, view.clientWidth / Math.max(1, view.clientHeight));
    let fov = 20, pos;
    if (kind === 'section') {
      const hf = 2 * Math.atan(Math.tan(rad(fov / 2)) * asp), d = Math.max(L * .56 / Math.tan(hf / 2), ((hi - lo) * z + 60) * .6 / Math.tan(rad(fov / 2)));
      pos = new THREE.Vector3(mid[0] - v[0] * d, mid[1] - v[1] * d, lev + d * .04);
    } else if (kind === 'plan') {
      fov = 30; const d = Math.max(L, 80) * .9 / 2 / Math.tan(rad(fov / 2)) / Math.min(1, asp);
      pos = new THREE.Vector3(mid[0], mid[1] - .01, lev + d);
    } else {
      fov = 35; const d = Math.max(L, 120) * 1.2;
      pos = new THREE.Vector3(mid[0] - v[0] * d * .75 - u[0] * d * .3, mid[1] - v[1] * d * .75 - u[1] * d * .3, lev + d * .5);
    }
    const from = { p: cam.position.clone(), t: ctl.target.clone(), f: cam.fov };
    if (instant || from.p.lengthSq() === 0) { cam.position.copy(pos); ctl.target.copy(target); cam.fov = fov; cam.updateProjectionMatrix(); wake(); return; }
    tween = { from, to: { p: pos, t: target, f: fov }, t0: performance.now() }; wake(900);
  }
  function stepTween(now) {
    if (!tween) return;
    const k = Math.min(1, (now - tween.t0) / 650), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    cam.position.lerpVectors(tween.from.p, tween.to.p, e); ctl.target.lerpVectors(tween.from.t, tween.to.t, e);
    cam.fov = tween.from.f + (tween.to.f - tween.from.f) * e; cam.updateProjectionMatrix(); if (k >= 1) tween = null;
  }
  function resize() { const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); wake(); }
  new ResizeObserver(resize).observe(view);
  let awake = 0; const wake = (ms = 600) => { awake = Math.max(awake, performance.now() + ms); };
  ctl.addEventListener('change', () => wake());
  R.setAnimationLoop(now => { stepTween(now); ctl.update(); if (tween || now < awake) R.render(scene, cam); });

  // ------------------------------------------------------------------ plan (map)
  let map = null, mA = null, mB = null;
  const ll = ([x, y]) => AW.fromITM(x + X0, y + Y0);
  const toLocal = ({ lng, lat }) => { const [E, N] = AW.toITM(lng, lat); return [E - X0, N - Y0]; };
  function drawMap() {
    if (!map || !map.getSource('sx-line')) return;
    const { ax, ay, bx, by, u, v, L } = geom(), D = Math.min(depthM(), 2000), F = [];
    F.push({ type: 'Feature', properties: { k: 'line' }, geometry: { type: 'LineString', coordinates: [ll(S.A), ll(S.B)] } });
    // looking arrows at the ends and the middle
    const len = Math.max(8, L * .06);
    [0, .5, 1].forEach(f => { const p = [ax + u[0] * L * f, ay + u[1] * L * f], q = [p[0] + v[0] * len, p[1] + v[1] * len], h = len * .35;
      F.push({ type: 'Feature', properties: { k: 'arrow' }, geometry: { type: 'LineString', coordinates: [ll(p), ll(q)] } });
      F.push({ type: 'Feature', properties: { k: 'arrow' }, geometry: { type: 'LineString', coordinates: [ll([q[0] - v[0] * h + u[0] * h * .7, q[1] - v[1] * h + u[1] * h * .7]), ll(q), ll([q[0] - v[0] * h - u[0] * h * .7, q[1] - v[1] * h - u[1] * h * .7])] } }); });
    map.getSource('sx-line').setData({ type: 'FeatureCollection', features: F });
    const band = D > 0 ? [[ax, ay], [bx, by], [bx + v[0] * D, by + v[1] * D], [ax + v[0] * D, ay + v[1] * D], [ax, ay]].map(ll) : [];
    map.getSource('sx-band').setData(band.length ? { type: 'Feature', geometry: { type: 'Polygon', coordinates: [band] } } : { type: 'FeatureCollection', features: [] });
    // cut buildings highlighted
    const cutSet = new Set((lastW ? lastW.cut : []).map(c => c.b));
    map.getSource('sx-cut').setData({ type: 'FeatureCollection', features: [...cutSet].map(b => ({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: b.polys.map(p => p.map(r => r.map(ll))) } })) });
    if (mA) mA.setLngLat(ll(S.A)); if (mB) mB.setLngLat(ll(S.B));
  }
  async function setupMap() {
    map = new maplibregl.Map({ container: 'map', attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0, doubleClickZoom: false,
      center: ll([(S.A[0] + S.B[0]) / 2, (S.A[1] + S.B[1]) / 2]), zoom: 15.5,
      style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9e6df' } }] } });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    await new Promise(r => map.on('load', r));
    map.addSource('hs', { type: 'image', url: AW.BASE + 'hillshade.png', coordinates: [[0, SZ], [SZ, SZ], [SZ, 0], [0, 0]].map(ll) });
    map.addLayer({ id: 'hs', type: 'raster', source: 'hs', paint: { 'raster-opacity': .85 } });
    map.addSource('w', { type: 'geojson', data: { type: 'FeatureCollection', features: WATER.map(w => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: w.rings.map(r => r.map(ll)) } })) } });
    map.addLayer({ id: 'w', type: 'fill', source: 'w', paint: { 'fill-color': '#6fa8d6', 'fill-opacity': .7 } });
    map.addSource('b', { type: 'geojson', data: { type: 'FeatureCollection', features: BLD.map(b => ({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: b.polys.map(p => p.map(r => r.map(ll))) } })) } });
    map.addLayer({ id: 'b', type: 'fill', source: 'b', paint: { 'fill-color': '#2d3b47', 'fill-opacity': .55 } });
    map.addSource('sx-band', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'sx-band', type: 'fill', source: 'sx-band', paint: { 'fill-color': '#e5533d', 'fill-opacity': .12 } });
    map.addSource('sx-cut', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'sx-cut', type: 'fill', source: 'sx-cut', paint: { 'fill-color': '#e5533d', 'fill-opacity': .55 } });
    map.addSource('sx-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'sx-hit', type: 'line', source: 'sx-line', filter: ['==', ['get', 'k'], 'line'], paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 } });
    map.addLayer({ id: 'sx-line', type: 'line', source: 'sx-line', paint: { 'line-color': '#e5533d', 'line-width': ['case', ['==', ['get', 'k'], 'line'], 3, 2], 'line-dasharray': [1, 0] } });
    if (SITE) {
      const q = [[SITE.cx - SITE.g / 2, SITE.cy - SITE.g / 2], [SITE.cx + SITE.g / 2, SITE.cy - SITE.g / 2], [SITE.cx + SITE.g / 2, SITE.cy + SITE.g / 2], [SITE.cx - SITE.g / 2, SITE.cy + SITE.g / 2]];
      map.addSource('site', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...q, q[0]].map(ll)] } } });
      map.addLayer({ id: 'site', type: 'line', source: 'site', paint: { 'line-color': '#b5532f', 'line-width': 2, 'line-dasharray': [2, 1.5] } });
    }
    const pin = t => { const el = document.createElement('div'); el.className = 'sx-pin'; el.textContent = t; return el; };
    mA = new maplibregl.Marker({ element: pin('A'), draggable: true }).setLngLat(ll(S.A)).addTo(map);
    mB = new maplibregl.Marker({ element: pin('B'), draggable: true }).setLngLat(ll(S.B)).addTo(map);
    let shift = false; addEventListener('keydown', e => { if (e.key === 'Shift') shift = true; }); addEventListener('keyup', e => { if (e.key === 'Shift') shift = false; });
    const onPin = (m, k) => {
      m.on('drag', () => {
        let p = clampPt(toLocal(m.getLngLat())); const o = k === 'A' ? S.B : S.A;
        if (shift) { const a = Math.atan2(p[1] - o[1], p[0] - o[0]), r = Math.hypot(p[0] - o[0], p[1] - o[1]), q = Math.round(a / rad(15)) * rad(15); p = clampPt([o[0] + Math.cos(q) * r, o[1] + Math.sin(q) * r]); }
        if (Math.hypot(p[0] - o[0], p[1] - o[1]) < 5) return;
        S[k] = p; live();
      });
      m.on('dragend', () => { save(); applyCut(true); setCam(S.cam); });
    };
    onPin(mA, 'A'); onPin(mB, 'B');
    // drag the line itself
    let mv = null;
    map.on('mouseenter', 'sx-hit', () => { map.getCanvas().style.cursor = 'move'; });
    map.on('mouseleave', 'sx-hit', () => { if (!mv) map.getCanvas().style.cursor = ''; });
    map.on('mousedown', 'sx-hit', e => { e.preventDefault(); map.dragPan.disable(); mv = { p: toLocal(e.lngLat), A: S.A.slice(), B: S.B.slice() }; });
    map.on('mousemove', e => { if (!mv) return; const p = toLocal(e.lngLat), dx = p[0] - mv.p[0], dy = p[1] - mv.p[1]; S.A = clampPt([mv.A[0] + dx, mv.A[1] + dy]); S.B = clampPt([mv.B[0] + dx, mv.B[1] + dy]); live(); });
    map.on('mouseup', () => { if (!mv) return; mv = null; map.dragPan.enable(); map.getCanvas().style.cursor = ''; save(); applyCut(true); setCam(S.cam); });
    map.on('dblclick', e => { e.preventDefault(); const p = toLocal(e.lngLat), { L, u } = geom(); S.A = clampPt([p[0] - u[0] * L / 2, p[1] - u[1] * L / 2]); S.B = clampPt([p[0] + u[0] * L / 2, p[1] + u[1] * L / 2]); save(); applyCut(true); setCam(S.cam); });
    fitMap();
  }
  function fitMap() { if (!map) return; const { ax, ay, bx, by } = geom(), a = ll([ax, ay]), b = ll([bx, by]); map.fitBounds([[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]], { padding: 50, duration: 0, maxZoom: 17.5 }); }
  let liveT = 0; const live = () => { cancelAnimationFrame(liveT); liveT = requestAnimationFrame(() => applyCut(false)); };

  // ------------------------------------------------------------------ the section drawing (SVG + PDF from one list of marks, millimetres)
  function sectionMarks(scale, ts = 1) {
    const k = 1000 / scale, ky = k * S.vex, P = profile(Math.max(.25, scale / 2000)), { v, L } = geom(), W = cutWork(), marks = [];
    if (P.lo === Infinity) return null;
    let hiAll = P.hi; W.cut.forEach(c => { hiAll = Math.max(hiAll, c.z1); }); if (S.beyond) W.beyond.forEach(c => { if (c.d <= depthM()) hiAll = Math.max(hiAll, c.z1); });
    if (S.flood) hiAll = Math.max(hiAll, S.floodLev);
    const span = hiAll - P.lo, step = [1, 2, 5, 10, 20, 50].find(s => s * ky >= 4 * ts && span / s <= 12) || 50;
    const base = Math.floor((P.lo - 3) / step) * step, top = Math.ceil((hiAll + 2) / step) * step;
    const ml = 28, mt = 16 + 8 * ts, X = s => ml + s * k, Y = lev => mt + (top - lev) * ky, w = L * k;
    // level scale
    for (let Lv = base; Lv <= top + 1e-6; Lv += step) {
      marks.push({ t: 'line', a: [ml - 4, Y(Lv)], b: [ml, Y(Lv)], w: .25 });
      marks.push({ t: 'line', a: [ml, Y(Lv)], b: [ml + w, Y(Lv)], w: .1, dash: [.8, 1.6], col: '#aaa' });
      marks.push({ t: 'text', at: [ml - 5, Y(Lv) + 1], s: fmt(Lv, 0), size: 2.4 * ts, anchor: 'end' });
    }
    // buildings behind, far to near: white blocks with grey edges hide each other
    if (S.beyond && depthM() > 0) W.beyond.forEach(c => { const g = Math.max(base, c.z0); marks.push({ t: 'rect', x: X(c.s0), y: Y(c.z1), w: (c.s1 - c.s0) * k, h: (c.z1 - g) * ky, fill: '#ffffff', stroke: '#9a9a9a', sw: .12 }); });
    // water today and the chosen level
    W.water.forEach(wt => {
      const pts = [];
      for (let i = 0; i < P.n; i++) if (P.s[i] >= wt.s0 && P.s[i] <= wt.s1 && P.g[i] === P.g[i] && P.g[i] < wt.lev) pts.push([X(P.s[i]), Y(P.g[i])]);
      if (pts.length > 1) marks.push({ t: 'poly', pts: [[pts[0][0], Y(wt.lev)], ...pts, [pts[pts.length - 1][0], Y(wt.lev)]], fill: '#9cc8ea' });
      marks.push({ t: 'line', a: [X(wt.s0), Y(wt.lev)], b: [X(wt.s1), Y(wt.lev)], w: .3, col: '#2a78c2' });
    });
    if (S.flood) {
      let run = [];
      const flush = () => { if (run.length > 1) marks.push({ t: 'poly', pts: [[run[0][0], Y(S.floodLev)], ...run, [run[run.length - 1][0], Y(S.floodLev)]], fill: '#d3e7f6' }); run = []; };
      for (let i = 0; i < P.n; i++) { const g = P.g[i]; if (g === g && g < S.floodLev) run.push([X(P.s[i]), Y(g)]); else flush(); } flush();
      marks.push({ t: 'line', a: [ml, Y(S.floodLev)], b: [ml + w, Y(S.floodLev)], w: .35, dash: [3, 1.2], col: '#1f6fb3' });
      marks.push({ t: 'text', at: [ml + w + 1.5, Y(S.floodLev) + 1], s: `${fmt(S.floodLev)} m`, size: 2.3 * ts, anchor: 'start', col: '#1f6fb3' });
    }
    // ground in the cut
    let run = [];
    const flush = () => { if (run.length > 1) marks.push({ t: 'poly', pts: [...run, [run[run.length - 1][0], Y(base)], [run[0][0], Y(base)]], fill: '#1d2227' }); run = []; };
    for (let i = 0; i < P.n; i++) { const g = P.g[i]; if (g === g) run.push([X(P.s[i]), Y(g)]); else flush(); } flush();
    // buildings cut
    const heights = [];
    W.cut.forEach(c => {
      let g0 = c.z0; for (let i = 0; i < P.n; i++) if (P.s[i] >= c.s0 && P.s[i] <= c.s1 && P.g[i] === P.g[i]) g0 = Math.min(g0, P.g[i]);   // down to the ground under it
      marks.push({ t: 'rect', x: X(c.s0), y: Y(c.z1), w: (c.s1 - c.s0) * k, h: (c.z1 - Math.max(base, g0)) * ky, fill: '#8f8b85', stroke: '#1d2227', sw: .3 });
      if (S.nums && (c.s1 - c.s0) * k > 4) heights.push({ x: X((c.s0 + c.s1) / 2), y: Y(c.z1), s: `${fmt(c.z1 - c.z0)} m${c.b.est ? '*' : ''}` });
    });
    let hx = -1e9; heights.sort((a, b) => a.x - b.x).filter(h => { const wd = h.s.length * 2.1 * ts * .6; if (h.x - wd / 2 < hx + 1) return false; hx = h.x + wd / 2; return true; }).forEach(h => marks.push({ t: 'text', at: [h.x, h.y - 1.2], s: h.s, size: 2.1 * ts, anchor: 'middle', col: '#333' }));
    marks.push({ t: 'line', a: [ml, Y(top)], b: [ml, Y(base)], w: .25 });
    // A, B and street names along the top
    marks.push({ t: 'text', at: [X(0), mt - 6 * ts], s: 'A', size: 4.2 * Math.min(ts, 1.6), anchor: 'middle', bold: true, col: '#c8452e' });
    marks.push({ t: 'text', at: [X(L), mt - 6 * ts], s: 'B', size: 4.2 * Math.min(ts, 1.6), anchor: 'middle', bold: true, col: '#c8452e' });
    const rows = [], fs = 2.2 * ts;
    W.streets.forEach(st => {
      const x = X(st.s), wd = st.name.length * fs * .6 + 2; let r = 0; while (rows[r] !== undefined && rows[r] > x - wd / 2) r++; rows[r] = x + wd / 2;
      const g = profile(1) && G(geom().ax + geom().u[0] * st.s, geom().ay + geom().u[1] * st.s);
      if (g === g) marks.push({ t: 'line', a: [x, Y(g) - 1], b: [x, Y(top) + 1], w: .15, dash: [1, 1], col: '#3a7fae' });
      marks.push({ t: 'text', at: [x, Y(top) - 1 - r * (fs + 1.2)], s: st.name, size: fs, anchor: 'middle', col: '#3a7fae' });
    });
    // spot levels: ends, high and low ground
    const first = P.g.findIndex(g => g === g), last = P.n - 1 - [...P.g].reverse().findIndex(g => g === g); let ih = first, il = first;
    for (let i = first; i <= last; i++) if (P.g[i] === P.g[i]) { if (P.g[i] > P.g[ih]) ih = i; if (P.g[i] < P.g[il]) il = i; }
    const spots = []; [first, last, ih, il].forEach(i => { if (!spots.some(j => Math.abs(P.s[j] - P.s[i]) * k < 14)) spots.push(i); });
    spots.forEach(i => { const x = X(P.s[i]), y = Y(P.g[i]), an = x < ml + 8 ? 'start' : x > ml + w - 8 ? 'end' : 'middle'; marks.push({ t: 'line', a: [x, y + 1], b: [x, y + 5], w: .2, col: '#fff' }); marks.push({ t: 'text', at: [x + (an === 'start' ? .8 : an === 'end' ? -.8 : 0), y + 8], s: fmt(P.g[i]), size: 2.2 * ts, anchor: an, col: '#fff' }); });
    // scale bar and title
    const sb = [5, 10, 20, 50, 100, 200, 500].find(m => m * k >= 30) || 500, sy = Y(base) + 9;
    for (let i = 0; i < 4; i++) marks.push({ t: 'rect', x: ml + i * sb * k / 4, y: sy, w: sb * k / 4, h: 1.4, fill: i % 2 ? '#fff' : '#222', stroke: '#222', sw: .15 });
    marks.push({ t: 'text', at: [ml + sb * k + 2, sy + 1.6], s: `${sb} m`, size: 2.4 * ts, anchor: 'start' });
    const look = compass(deg(Math.atan2(v[0], v[1]))), vx = S.vex === 1 ? '' : ` · heights ×${S.vex}`;
    marks.push({ t: 'text', at: [ml, sy + 4 + 5 * ts], s: `${TOWN.name} · Section A–B looking ${look} · 1:${scale}${vx} · ${L.toFixed(0)} m`, size: 3.2 * ts, anchor: 'start', bold: true });
    const note = `Levels in m OD (Malin Head). Ground: ${TOWN.slug === 'sligo' ? '2006 survey and OPW 2011 lidar' : 'OPW 2011 lidar'}. Buildings cut grey to roof level${W.cut.some(c => c.b.est) ? ' (* height estimated)' : ''}; behind the cut in elevation to ${depthM() === Infinity ? 'the edge of the data' : depthM() + ' m'}, as blocks.${S.flood ? ` Dashed: a water level of ${fmt(S.floodLev)} m, not a flood model.` : ''}`;
    const per = Math.max(40, Math.floor((w + 10) / (2.2 * ts * .6))), lines = [];      // wrap the note to the drawing's width
    note.split(' ').forEach(wd => { if (!lines.length || (lines[lines.length - 1] + ' ' + wd).length > per) lines.push(wd); else lines[lines.length - 1] += ' ' + wd; });
    lines.forEach((t, i) => marks.push({ t: 'text', at: [ml, sy + 4 + (9.5 + i * 3.2) * ts], s: t, size: 2.2 * ts, anchor: 'start', col: '#555' }));
    return { marks, w: ml + w + 18, h: sy + 6 + (12 + (lines.length - 1) * 3.2) * ts };
  }
  const svgOf = (M, pxPerMm) => {
    const e = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const body = M.marks.map(m => {
      if (m.t === 'poly') return `<path d="M${m.pts.map(p => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('L')}Z" fill="${m.fill}"/>`;
      if (m.t === 'line') return `<line x1="${m.a[0].toFixed(2)}" y1="${m.a[1].toFixed(2)}" x2="${m.b[0].toFixed(2)}" y2="${m.b[1].toFixed(2)}" stroke="${m.col || '#222'}" stroke-width="${m.w}"${m.dash ? ` stroke-dasharray="${m.dash.join(' ')}"` : ''}/>`;
      if (m.t === 'rect') return `<rect x="${m.x.toFixed(2)}" y="${m.y.toFixed(2)}" width="${Math.max(0, m.w).toFixed(2)}" height="${Math.max(0, m.h).toFixed(2)}" fill="${m.fill}" stroke="${m.stroke || '#222'}" stroke-width="${m.sw || .15}"/>`;
      return `<text x="${m.at[0].toFixed(2)}" y="${m.at[1].toFixed(2)}" font-size="${m.size}" text-anchor="${m.anchor}" fill="${m.col || '#222'}" font-family="IBM Plex Mono, monospace"${m.bold ? ' font-weight="600"' : ''}>${e(m.s)}</text>`;
    }).join('');
    const size = pxPerMm ? `width="${(M.w * pxPerMm).toFixed(0)}" height="${(M.h * pxPerMm).toFixed(0)}"` : `width="${M.w.toFixed(1)}mm" height="${M.h.toFixed(1)}mm"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${M.w.toFixed(2)} ${M.h.toFixed(2)}"><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
  };
  const SHEETS = [['A4', 297, 210], ['A3', 420, 297], ['A2', 594, 420], ['A1', 841, 594], ['A0', 1189, 841]];
  const sheetFor = M => SHEETS.find(([, w, h]) => M.w + 20 <= w && M.h + 20 <= h);
  let drawT = 0;
  function drawSection() {
    if (DISPLAY) return;
    clearTimeout(drawT); drawT = setTimeout(() => {
      const box = $('draw'), M = sectionMarks(S.scale);
      if (!M) { box.innerHTML = '<p class="small" style="padding:16px">The section line is off the ground data.</p>'; $('dlPdf').disabled = $('dlSvg').disabled = true; $('paper').textContent = '—'; return; }
      const fit = Math.max(.8, Math.min(4, (box.clientWidth - 2) / M.w));
      box.innerHTML = svgOf(sectionMarks(S.scale, Math.max(1, 10 / (2.2 * fit))), fit);
      const sh = sheetFor(M);
      $('paper').textContent = sh ? `Prints on ${sh[0]} landscape at 1:${S.scale}` : `Too long for A0 at 1:${S.scale}: choose a smaller scale`;
      $('dlPdf').disabled = !sh; $('dlSvg').disabled = false; $('specScale').textContent = `1:${S.scale}${S.vex === 1 ? '' : ` · heights ×${S.vex}`}`;
    }, 60);
  }
  const fileBase = () => `${TOWN.slug}_section_${Math.round(S.A[0] + X0)}-${Math.round(S.A[1] + Y0)}_${Math.round(S.B[0] + X0)}-${Math.round(S.B[1] + Y0)}`;
  $('dlSvg').onclick = () => { const M = sectionMarks(S.scale); if (M) AW.download(fileBase() + `_1-${S.scale}.svg`, svgOf(M), 'image/svg+xml'); };
  $('dlPdf').onclick = () => {
    const M = sectionMarks(S.scale), sh = M && sheetFor(M); if (!sh) return;
    const { jsPDF } = window.jspdf, doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: sh[0].toLowerCase() });
    const ox = (sh[1] - M.w) / 2, oy = (sh[2] - M.h) / 2, hex = c => { let h = (c || '#222').slice(1); if (h.length === 3) h = h.replace(/./g, x => x + x); const n = parseInt(h, 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
    M.marks.forEach(m => {
      if (m.t === 'poly') { doc.setFillColor(...hex(m.fill)); const p0 = m.pts[0], d = m.pts.slice(1).map((p, i) => [p[0] - m.pts[i][0], p[1] - m.pts[i][1]]); doc.lines(d, ox + p0[0], oy + p0[1], [1, 1], 'F', true); }
      else if (m.t === 'line') { doc.setDrawColor(...hex(m.col)); doc.setLineWidth(m.w); doc.setLineDashPattern(m.dash || [], 0); doc.line(ox + m.a[0], oy + m.a[1], ox + m.b[0], oy + m.b[1]); doc.setLineDashPattern([], 0); }
      else if (m.t === 'rect') { if (m.w <= 0 || m.h <= 0) return; doc.setFillColor(...hex(m.fill)); doc.setDrawColor(...hex(m.stroke)); doc.setLineWidth(m.sw || .15); doc.rect(ox + m.x, oy + m.y, m.w, m.h, 'FD'); }
      else { doc.setTextColor(...hex(m.col)); doc.setFont('courier', m.bold ? 'bold' : 'normal'); doc.setFontSize(m.size / .3528); doc.text(m.s, ox + m.at[0], oy + m.at[1], { align: m.anchor === 'end' ? 'right' : m.anchor === 'middle' ? 'center' : 'left', maxWidth: m.anchor === 'start' ? sh[1] - ox - m.at[0] - 8 : undefined }); }
    });
    doc.setFontSize(7); doc.setTextColor(120); doc.setFont('courier', 'normal');
    doc.text(`Site Models · ATU Sligo · ${TOWN.name} · check the scale bar before measuring`, sh[1] - 10, sh[2] - 6, { align: 'right' });
    AW.download(fileBase() + `_1-${S.scale}.pdf`, doc.output('blob'), 'application/pdf');
  };
  $('dlView').onclick = () => { R.render(scene, cam); cvs.toBlob(b => b && AW.download(fileBase() + `_${S.cam}.png`, b, 'image/png'), 'image/png'); };
  addEventListener('resize', () => drawSection());

  // ------------------------------------------------------------------ controls
  const bind = (id, k, rebuild) => { const el = $(id); el.checked = !!S[k]; el.onchange = e => { S[k] = e.target.checked; save(); if (rebuild) win = null; applyCut(true); }; };
  bind('cPoche', 'poche'); bind('cBld', 'bld'); bind('cWater', 'water'); bind('cFlood', 'flood'); bind('dBeyond', 'beyond'); bind('dNums', 'nums');
  $('depth').value = S.depth; $('depth').oninput = e => { S.depth = +e.target.value; save(); applyCut(true); };
  $('above').value = S.above; $('above').oninput = e => { S.above = +e.target.value; save(); applyCut(false); };
  $('vex').value = String(S.vex); $('vex').onchange = e => { S.vex = +e.target.value; save(); win = null; applyCut(true); setCam(S.cam); };
  // the water level slider spans the levels along this town's data
  { let lo = Infinity, hi = -Infinity; for (let i = 0; i < 400; i++) { const x = (i % 20 + .5) / 20 * SZ, y = (Math.floor(i / 20) + .5) / 20 * SZ, g = G(x, y); if (g === g) { lo = Math.min(lo, g); hi = Math.max(hi, g); } }
    const f = $('flood'); f.min = Math.floor(Math.min(0, lo)); f.max = Math.ceil(Math.min(hi, (lo === Infinity ? 0 : lo) + 40)); f.step = .1; S.floodLev = Math.max(+f.min, Math.min(+f.max, S.floodLev)); f.value = S.floodLev;
    f.oninput = e => { S.floodLev = +e.target.value; if (!S.flood) { S.flood = true; $('cFlood').checked = true; } save(); applyCut(false); }; }
  $('dScale').value = String(S.scale); $('dScale').onchange = e => { S.scale = +e.target.value; save(); drawSection(); };
  $('flip').onclick = () => { S.look = -S.look; save(); applyCut(true); setCam(S.cam); };
  $('turn').onclick = () => { const { L, u, ax, ay } = geom(), m = [ax + u[0] * L / 2, ay + u[1] * L / 2], a = Math.atan2(u[1], u[0]) + Math.PI / 2; lineThrough(m[0], m[1], L / 2, a); save(); applyCut(true); setCam(S.cam); fitMap(); };
  $('toSite').disabled = !SITE;
  $('siteTip').textContent = SITE ? `${SITE.name ? SITE.name + ': ' : ''}${SITE.g} m square from the site model page` : 'Choose a site on the Make a site model page first';
  $('toSite').onclick = () => { if (!SITE) return; const { u } = geom(); lineThrough(SITE.cx, SITE.cy, Math.max(120, SITE.g * 1.6), Math.atan2(u[1], u[0])); save(); applyCut(true); setCam(S.cam); fitMap(); };
  document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => setCam(b.dataset.cam));
  addEventListener('keydown', e => { if (e.target.closest && e.target.closest('input,select,textarea')) return; const k = { '1': 'section', '2': 'orbit', '3': 'plan' }[e.key]; if (k) setCam(k); });

  // ------------------------------------------------------------------ big screen
  const LINK = 'BroadcastChannel' in window ? new BroadcastChannel('ssm-sections-' + TOWN.slug) : null;
  const KEYS = ['A', 'B', 'look', 'depth', 'above', 'vex', 'poche', 'bld', 'water', 'flood', 'floodLev'];
  let lastSend = 0, sendT = 0, bigOpen = false, lastHello = 0;
  function share(final) {
    if (DISPLAY || !LINK) return; clearTimeout(sendT);
    const msg = () => ({ t: 'cut', final: !!final, cam: S.cam, s: Object.fromEntries(KEYS.map(k => [k, S[k]])) });
    const now = performance.now();
    if (final || now - lastSend > 40) { lastSend = now; LINK.postMessage(msg()); } else sendT = setTimeout(() => { lastSend = performance.now(); LINK.postMessage(msg()); }, 40);
  }
  function caption() { $('sxCap').innerHTML = `<b>${esc(TOWN.name)}</b><span>Section A–B · looking ${$('specLook').textContent} · ${$('specLen').textContent} · ground ${$('specLev').textContent}</span>`; }
  const bigLink = on => { bigOpen = on; const l = $('bigLink'); if (l) l.textContent = on ? 'Big screen connected' : 'No big screen yet'; };
  if (LINK) LINK.onmessage = ({ data: m }) => {
    if (DISPLAY) {
      if (m.t === 'cut' && m.s && m.s.A) { const camCh = m.cam !== S.cam, vexCh = m.s.vex !== S.vex; Object.assign(S, m.s); if (vexCh) win = null; applyCut(!!m.final || vexCh); if (m.final || camCh) setCam(m.cam); }
      else if (m.t === 'ping') LINK.postMessage({ t: 'hello' });
      return;
    }
    if (m.t === 'hello') { lastHello = performance.now(); if (!bigOpen) { bigLink(true); share(true); } }
    else if (m.t === 'bye') bigLink(false);
  };
  if (DISPLAY) {
    addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (k === 'f') { e.preventDefault(); (document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : Promise.reject()).catch(() => { }); } else if (k === 'r') setCam(S.cam); });
    const hint = $('sxHint'); let q; const wk = () => { hint.classList.remove('quiet'); clearTimeout(q); q = setTimeout(() => hint.classList.add('quiet'), 3000); }; wk(); addEventListener('pointermove', wk);
    if (LINK) { LINK.postMessage({ t: 'hello' }); setInterval(() => LINK.postMessage({ t: 'hello' }), 2000); addEventListener('pagehide', () => LINK.postMessage({ t: 'bye' })); }
  } else {
    $('openBig').onclick = () => window.open(`sections.html?town=${encodeURIComponent(TOWN.slug)}&display`, 'ssm-sections-big', 'popup,width=1280,height=720');
    if (LINK) { LINK.postMessage({ t: 'ping' }); setInterval(() => { if (bigOpen && performance.now() - lastHello > 6000) bigLink(false); }, 2000); }
  }

  // ------------------------------------------------------------------ start
  resize(); applyCut(true); setCam(S.cam, true);
  load.classList.add('done');
  if (!DISPLAY) await setupMap();
  drawMap(); drawSection();
  window.SX = { S, applyCut, setCam, cutWork, sectionMarks, geom };      // for testing
})();
