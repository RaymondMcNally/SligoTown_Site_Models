/* Align flood photos (align.html): match points in an air photo to points on the map, solve the camera, and see the
   town model drawn over the photo. Photos are read from a local folder and never leave the computer; only poses are
   exported. Pose convention as data/flood/flood_photos.json: ITM metres / m OD; heading clockwise from grid north,
   tilt below horizontal, roll; fpx in pixels of the 5500 px wide frame; principal point (2750, 1833.5) from the top
   left (the web copies are cropped at the bottom only, so their pixel coordinates are the same). */
(async function () {
  'use strict';
  const { $, esc, fromITM, toITM, getJSON } = AW;
  const FW = 5500, CX = 2750, CY = 1833.5, SENSOR = 36;   // full-frame width, mm
  const STORE = 'flood-align-v1';

  // ---------------------------------------------------------------- camera
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function axes(h, t, r) {
    h = rad(h); t = rad(t); r = rad(r);
    const f = [Math.sin(h) * Math.cos(t), Math.cos(h) * Math.cos(t), -Math.sin(t)];
    const r0 = [Math.cos(h), -Math.sin(h), 0], u0 = cross(r0, f);
    const right = [0, 1, 2].map(i => Math.cos(r) * r0[i] + Math.sin(r) * u0[i]);
    return { f, right, up: cross(right, f) };
  }
  function makeProj(P) {                      // P: {C, heading, tilt, roll, fpx} -> (E,N,Z) -> [x, y, depth] in the 5500 frame
    const A = axes(P.heading, P.tilt, P.roll), C = P.C, fp = P.fpx;
    return (E, N, Z) => { const d = [E - C[0], N - C[1], Z - C[2]], z = dot(d, A.f); return [CX + fp * dot(d, A.right) / z, CY - fp * dot(d, A.up) / z, z]; };
  }
  function rayGround(P, x, y, ground) {        // photo point -> ground ITM by marching down the ray
    const A = axes(P.heading, P.tilt, P.roll), C = P.C;
    const v = [0, 1, 2].map(i => A.f[i] + (x - CX) / P.fpx * A.right[i] - (y - CY) / P.fpx * A.up[i]);
    const L = Math.hypot(...v); v.forEach((_, i) => v[i] /= L);
    if (v[2] >= -0.002) return null;
    let lo = 0, hi = 30000;
    for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2, p = [C[0] + v[0] * m, C[1] + v[1] * m, C[2] + v[2] * m]; const g = ground(p[0], p[1]); if (p[2] > (Number.isNaN(g) ? 0 : g)) lo = m; else hi = m; }
    return [C[0] + v[0] * hi, C[1] + v[1] * hi];
  }

  // ---------------------------------------------------------------- solver (Levenberg–Marquardt with soft priors)
  function solve(ph, pairs, start) {
    const C0 = ph.cam, f0 = ph.focal_mm / SENSOR * FW;
    const pts = pairs.filter(p => p.px && p.w);
    if (!pts.length) return null;
    const toP = x => ({ C: [C0[0] + x[0], C0[1] + x[1], C0[2] + x[2]], heading: x[3], tilt: x[4], roll: x[5], fpx: x[6] });
    const W = 12;                                                 // prior strength, in pixels
    function res(x) {
      const P = toP(x), pr = makeProj(P), r = [];
      for (const p of pts) { const q = pr(...p.w); if (q[2] <= 1) { r.push(5e4, 5e4); continue; } r.push(q[0] - p.px[0], q[1] - p.px[1]); }
      r.push(W * x[0] / 150, W * x[1] / 150, W * x[2] / 60, W * x[5] / 10, W * (x[6] - f0) / (0.05 * f0));
      return r;
    }
    const cost = x => res(x).reduce((s, v) => s + v * v, 0);
    function lm(x) {
      let lam = 1e-2, c = cost(x); const step = [0.5, 0.5, 0.5, 0.005, 0.005, 0.005, f0 * 1e-4];
      for (let it = 0; it < 120; it++) {
        const r = res(x), n = 7, m = r.length, J = [];
        for (let j = 0; j < n; j++) { const xp = x.slice(); xp[j] += step[j]; const rp = res(xp); J.push(rp.map((v, i) => (v - r[i]) / step[j])); }
        const A = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => { let s = 0; for (let i = 0; i < m; i++) s += J[a][i] * J[b][i]; return s; }));
        const g = Array.from({ length: n }, (_, a) => { let s = 0; for (let i = 0; i < m; i++) s += J[a][i] * r[i]; return s; });
        let improved = false;
        for (let k = 0; k < 8; k++) {
          const M = A.map((row, a) => row.map((v, b) => v + (a === b ? lam * (A[a][a] + 1e-9) : 0)));
          const d = gauss(M, g.map(v => -v)); if (!d) { lam *= 10; continue; }
          const xn = x.map((v, i) => v + d[i]); const cn = cost(xn);
          if (cn < c) { const done = (c - cn) < 1e-9 * c; x = xn; c = cn; lam = Math.max(lam / 3, 1e-7); improved = true; if (done) return { x, c }; break; }
          lam *= 4;
        }
        if (!improved) break;
      }
      return { x, c };
    }
    // starts: the current pose, and aimed at the points from the photo's camera
    const starts = [];
    if (start) starts.push([start.C[0] - C0[0], start.C[1] - C0[1], start.C[2] - C0[2], start.heading, start.tilt, start.roll, start.fpx]);
    const cE = pts.reduce((s, p) => s + p.w[0], 0) / pts.length, cN = pts.reduce((s, p) => s + p.w[1], 0) / pts.length, cZ = pts.reduce((s, p) => s + p.w[2], 0) / pts.length;
    const bear = deg(Math.atan2(cE - C0[0], cN - C0[1])), tl = deg(Math.atan2(C0[2] - cZ, Math.hypot(cE - C0[0], cN - C0[1])));
    for (const dh of [0, -15, 15]) starts.push([0, 0, 0, bear + dh, Math.max(5, tl), 0, f0]);
    let best = null;
    for (const s of starts) { const r = lm(s); if (!best || r.c < best.c) best = r; }
    const P = toP(best.x); P.heading = ((P.heading % 360) + 360) % 360;
    const pr = makeProj(P);
    pts.forEach(p => { const q = pr(...p.w); p.err = q[2] > 0 ? Math.hypot(q[0] - p.px[0], q[1] - p.px[1]) : Infinity; });
    P.rms = Math.sqrt(pts.reduce((s, p) => s + p.err * p.err, 0) / pts.length);
    return P;
  }
  function gauss(A, b) {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }

  // ---------------------------------------------------------------- data
  const FL = await getJSON('data/flood/flood_photos.json');
  const TOWNS = (await getJSON('data/towns.json')).towns;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { }
  const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { } };
  const files = new Map();                                     // name -> File
  let T = null;                                                // town data
  async function loadTown(slug) {
    AW.BASE = `data/towns/${slug}/`;
    const [MJ, BJ, WJ, TR] = await Promise.all([getJSON(AW.BASE + 'model.json'), getJSON(AW.BASE + 'buildings.json'), getJSON(AW.BASE + 'model/water.json'), AW.terrain('dtm2m')]);
    const [X0, Y0] = MJ.origin;
    // roof rings in ITM with their roof level, and water rings with their level
    const roofs = BJ.items.filter(it => it[7] > 25).map(it => ({ z: it[3] ?? (it[1] + it[5]), rings: it[8].map(p => p[0].map(([x, y]) => [x + X0, y + Y0])) }));
    const water = []; WJ.items.forEach(([lev, ps]) => ps.forEach(p => water.push({ z: lev, ring: p[0].map(([x, y]) => [x + X0, y + Y0]) })));
    T = { slug, MJ, X0, Y0, SZ: MJ.size, roofs, water, ground: TR.sampleITM, BJ };
    setupMapData();
  }
  function buildingAt(E, N) {                                  // roof level of the building under a point, or null
    const x = E - T.X0, y = N - T.Y0;
    for (const it of T.BJ.items) for (const p of it[8]) {
      const r = p[0]; let inside = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
      if (inside) return it[3] ?? (it[1] + it[5]);
    }
    return null;
  }

  // ---------------------------------------------------------------- state
  let cur = null;          // current photo record
  let pose = null;         // current pose
  let pairs = [];          // [{px:[x,y], w:[E,N,Z], roof, err}]
  let sel = -1;            // selected pair
  let img = null, imgScale = 1;   // image, natural px per 5500-frame px
  const statusOf = ph => saved[ph.file] ? 'hand' : ph.pose ? ph.pose.status : 'none';
  const poseOf = ph => saved[ph.file]?.pose || ph.pose || null;

  // ---------------------------------------------------------------- town select + list
  const townSel = $('#town');
  townSel.innerHTML = TOWNS.map(t => `<option value="${esc(t.slug)}">${esc(t.name)}</option>`).join('');
  townSel.value = 'sligo';
  function renderList() {
    const all = $('#allPhotos').checked, slug = townSel.value;
    const L = FL.photos.filter(p => all || p.town === slug);
    $('#list').innerHTML = L.map(p => {
      const st = statusOf(p);
      return `<button type="button" role="listitem" data-f="${esc(p.file)}" class="${files.size && !files.has(p.file) ? 'nofile' : ''}" aria-current="${cur && cur.file === p.file}">
        <span class="dot ${st === 'fitted' ? 'fitted' : st === 'approximate' ? 'approximate' : st === 'hand' ? 'hand' : ''}" title="${st === 'none' ? 'not aligned yet' : st === 'hand' ? 'aligned by hand' : st}"></span>
        <span>${esc(p.file.replace('.JPG', ''))} <small>${esc(p.time.slice(0, 5))}</small></span><small>${p.focal_mm}mm</small></button>`;
    }).join('') || '<p class="msg" style="padding:10px">No photos near this town.</p>';
  }
  $('#list').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) openPhoto(b.dataset.f); });
  townSel.onchange = async () => { await loadTown(townSel.value); renderList(); if (cur) drawAll(); };
  $('#allPhotos').onchange = renderList;

  // ---------------------------------------------------------------- folder
  $('#pick').onclick = () => $('#folderIn').click();
  function takeFiles(list) {
    let n = 0; for (const f of list) if (/\.jpe?g$/i.test(f.name) && FL.photos.some(p => p.file.toLowerCase() === f.name.toLowerCase())) { const k = FL.photos.find(p => p.file.toLowerCase() === f.name.toLowerCase()).file; if (!files.has(k)) n++; files.set(k, f); }
    $('#folderMsg').innerHTML = files.size ? `<b>${files.size}</b> flood photos loaded.` : 'No flood photos found in that folder (names like IMG_6722.JPG).';
    renderList();
    if (n && !cur) { const first = FL.photos.find(p => p.town === townSel.value && files.has(p.file)); if (first) openPhoto(first.file); }
  }
  $('#folderIn').onchange = e => takeFiles(e.target.files);
  $('#filesIn').onchange = e => takeFiles(e.target.files);
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { e.preventDefault(); takeFiles(e.dataTransfer.files); });

  // ---------------------------------------------------------------- photo canvas
  const cv = $('#cv'), ctx = cv.getContext('2d'), wrap = $('#photoWrap');
  let view = { k: 1, ox: 0, oy: 0 }, ovOn = true, ovOp = 0.75, proj = null, ovCache = null;
  function fitView() {
    const r = wrap.getBoundingClientRect(), H = img ? img.naturalHeight / imgScale : 3667;
    view.k = Math.min(r.width / FW, r.height / H); view.ox = (r.width - FW * view.k) / 2; view.oy = (r.height - H * view.k) / 2;
  }
  const toScreen = (x, y) => [view.ox + x * view.k, view.oy + y * view.k];
  const toFrame = (sx, sy) => [(sx - view.ox) / view.k, (sy - view.oy) / view.k];
  function sizeCanvas() { const r = wrap.getBoundingClientRect(), d = devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
  function overlayLines() {                                   // projected model lines in frame pixels (cached per pose)
    if (!pose || !T) return null;
    if (ovCache && ovCache.pose === pose && ovCache.town === T.slug) return ovCache;
    const pr = makeProj(pose), Hf = img ? img.naturalHeight / imgScale : 3667;
    const keep = pts => { const out = []; for (const [E, N, Z] of pts) { const q = pr(E, N, Z); if (q[2] <= 1) return null; out.push(q); }
      return out.some(q => q[0] > -200 && q[0] < FW + 200 && q[1] > -200 && q[1] < Hf + 200) ? out : null; };
    const roofs = [], water = [];
    for (const b of T.roofs) for (const r of b.rings) { const l = keep(r.map(([E, N]) => [E, N, b.z])); if (l) roofs.push(l); }
    for (const w of T.water) { const l = keep(w.ring.map(([E, N]) => [E, N, w.z])); if (l) water.push(l); }
    ovCache = { pose, town: T.slug, roofs, water };
    return ovCache;
  }
  function drawPhoto() {
    const r = wrap.getBoundingClientRect(); ctx.clearRect(0, 0, r.width, r.height);
    if (!img) return;
    const [x0, y0] = toScreen(0, 0);
    ctx.drawImage(img, x0, y0, FW * view.k, img.naturalHeight / imgScale * view.k);
    if (ovOn) {
      const L = overlayLines();
      if (L) {
        ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, FW * view.k, img.naturalHeight / imgScale * view.k); ctx.clip();
        ctx.globalAlpha = ovOp; ctx.lineJoin = 'round';
        ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 1;
        for (const l of L.roofs) { ctx.beginPath(); l.forEach((q, i) => { const [sx, sy] = toScreen(q[0], q[1]); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.closePath(); ctx.stroke(); }
        ctx.strokeStyle = '#22e0ff'; ctx.lineWidth = 2;
        for (const l of L.water) { ctx.beginPath(); l.forEach((q, i) => { const [sx, sy] = toScreen(q[0], q[1]); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.closePath(); ctx.stroke(); }
        ctx.globalAlpha = 1; ctx.restore();
      }
    }
    // pairs: photo point, and where the map point lands with the current pose
    const pr = pose ? makeProj(pose) : null;
    pairs.forEach((p, i) => {
      if (pr && p.w && p.px) { const q = pr(...p.w); if (q[2] > 0) { const [a, b] = toScreen(...p.px), [c, d] = toScreen(q[0], q[1]); ctx.strokeStyle = '#ff6a5a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); ctx.fillStyle = '#ff6a5a'; ctx.beginPath(); ctx.arc(c, d, 3, 0, 7); ctx.fill(); } }
      if (!p.px) return;
      const [sx, sy] = toScreen(...p.px);
      ctx.fillStyle = i === sel ? '#22e0ff' : '#e08a5c'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 10, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#17212b'; ctx.font = '600 11px "IBM Plex Mono", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(i + 1, sx, sy + 0.5);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(sx - 16, sy); ctx.lineTo(sx - 11, sy); ctx.moveTo(sx + 11, sy); ctx.lineTo(sx + 16, sy); ctx.moveTo(sx, sy - 16); ctx.lineTo(sx, sy - 11); ctx.moveTo(sx, sy + 11); ctx.lineTo(sx, sy + 16); ctx.stroke();
    });
    // credit
    ctx.font = '12px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillText('© Sligo County Council', r.width - 10, r.height - 8);
  }
  // zoom / pan / click / drag points
  wrap.addEventListener('wheel', e => {
    if (!img) return; e.preventDefault();
    const r = wrap.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, [fx, fy] = toFrame(mx, my);
    const k = Math.max(0.03, Math.min(4, view.k * Math.exp(-e.deltaY * 0.0015)));
    view.k = k; view.ox = mx - fx * k; view.oy = my - fy * k; drawPhoto();
  }, { passive: false });
  let drag = null;
  wrap.addEventListener('pointerdown', e => {
    if (!img) return; wrap.setPointerCapture(e.pointerId);
    const r = wrap.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = pairs.findIndex(p => p.px && Math.hypot(...toScreen(...p.px).map((v, i) => v - [mx, my][i])) < 12);
    drag = { x: mx, y: my, ox: view.ox, oy: view.oy, moved: false, pt: hit };
    if (hit >= 0) { sel = hit; renderPairs(); }
  });
  wrap.addEventListener('pointermove', e => {
    if (!drag) return;
    const r = wrap.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (Math.hypot(mx - drag.x, my - drag.y) > 3) drag.moved = true;
    if (!drag.moved) return;
    if (drag.pt >= 0) { pairs[drag.pt].px = toFrame(mx, my).map(v => +v.toFixed(1)); drawPhoto(); }
    else { view.ox = drag.ox + mx - drag.x; view.oy = drag.oy + my - drag.y; drawPhoto(); }
  });
  wrap.addEventListener('pointerup', e => {
    if (!drag) return; const d = drag; drag = null;
    if (d.pt >= 0) { if (d.moved) changed(); return; }
    if (d.moved) return;
    const r = wrap.getBoundingClientRect(); const fp = toFrame(e.clientX - r.left, e.clientY - r.top).map(v => +v.toFixed(1));
    if (fp[0] < 0 || fp[0] > FW || fp[1] < 0) return;
    let i = pairs.findIndex(p => !p.px);                     // a pair waiting for its photo point
    if (i < 0) { pairs.push({ px: null, w: null }); i = pairs.length - 1; }
    pairs[i].px = fp; sel = i; changed();
  });
  new ResizeObserver(() => { sizeCanvas(); if (img) { fitView(); } drawPhoto(); map && map.resize(); }).observe(wrap);

  // ---------------------------------------------------------------- map
  const map = new maplibregl.Map({ container: 'map', attributionControl: false, center: [-8.4746, 54.2717], zoom: 14,
    style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#17212b' } }] }, dragRotate: false, maxPitch: 0 });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  await new Promise(r => map.on('load', r));
  map.addSource('osm', { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' });
  map.addLayer({ id: 'osm', type: 'raster', source: 'osm' });
  const ll = ([E, N]) => fromITM(E, N).map(v => +v.toFixed(7));
  function setupMapData() {
    ['hs', 'bf', 'bl', 'wl', 'cone', 'cone-l'].forEach(id => map.getLayer(id) && map.removeLayer(id));
    ['hs', 'b', 'w', 'cone'].forEach(id => map.getSource(id) && map.removeSource(id));
    const { X0, Y0, SZ } = T;
    map.addSource('hs', { type: 'image', url: AW.BASE + 'hillshade.png', coordinates: [[X0, Y0 + SZ], [X0 + SZ, Y0 + SZ], [X0 + SZ, Y0], [X0, Y0]].map(ll) });
    map.addLayer({ id: 'hs', type: 'raster', source: 'hs', paint: { 'raster-opacity': .9 }, layout: { visibility: osmOn ? 'none' : 'visible' } });
    map.addSource('b', { type: 'geojson', data: { type: 'FeatureCollection', features: T.roofs.map(b => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: b.rings.slice(0, 1).map(r => r.map(ll)) } })) } });
    map.addLayer({ id: 'bf', type: 'fill', source: 'b', paint: { 'fill-color': '#17212b', 'fill-opacity': osmOn ? .18 : .6 } });
    map.addLayer({ id: 'bl', type: 'line', source: 'b', paint: { 'line-color': '#c49a2a', 'line-width': .6 } });
    map.addSource('w', { type: 'geojson', data: { type: 'FeatureCollection', features: T.water.map(w => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: w.ring.map(ll) } })) } });
    map.addLayer({ id: 'wl', type: 'line', source: 'w', paint: { 'line-color': '#0ab4d8', 'line-width': 1.2 } });
    map.addSource('cone', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'cone', type: 'fill', source: 'cone', paint: { 'fill-color': '#e08a5c', 'fill-opacity': .12 } });
    map.addLayer({ id: 'cone-l', type: 'line', source: 'cone', paint: { 'line-color': '#e08a5c', 'line-width': 1.5 } });
  }
  let osmOn = true;
  $('#osmBtn').onclick = () => { osmOn = !osmOn; $('#osmBtn').setAttribute('aria-pressed', osmOn); map.setLayoutProperty('osm', 'visibility', osmOn ? 'visible' : 'none'); map.setLayoutProperty('hs', 'visibility', osmOn ? 'none' : 'visible'); map.setPaintProperty('bf', 'fill-opacity', osmOn ? .18 : .6); };
  const camMarker = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'cam', title: 'Camera' }) });
  let pinMarkers = [];
  function drawMap() {
    pinMarkers.forEach(m => m.remove()); pinMarkers = [];
    pairs.forEach((p, i) => {
      if (!p.w) return;
      const el = document.createElement('div'); el.className = 'pin' + (i === sel ? ' cur' : ''); el.textContent = i + 1;
      el.title = p.roof ? 'On a roof' : 'On the ground';
      const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(ll(p.w)).addTo(map);
      m.on('dragend', () => { const { lng, lat } = m.getLngLat(); setWorld(i, toITM(lng, lat), p.roof); changed(); });
      el.addEventListener('click', ev => { ev.stopPropagation(); sel = i; renderPairs(); drawPhoto(); drawMap(); });
      pinMarkers.push(m);
    });
    if (pose) {
      camMarker.setLngLat(ll(pose.C)).addTo(map);
      // view footprint: the photo's edges cast onto the ground
      const Hf = img ? img.naturalHeight / imgScale : 3667, ring = [], n = 12;
      const edge = [];
      for (let i = 0; i <= n; i++) edge.push([FW * i / n, 0]);
      for (let i = 1; i <= n; i++) edge.push([FW, Hf * i / n]);
      for (let i = n - 1; i >= 0; i--) edge.push([FW * i / n, Hf]);
      for (let i = n - 1; i > 0; i--) edge.push([0, Hf * i / n]);
      for (const [x, y] of edge) { const g = rayGround(pose, x, y, T.ground); if (g) ring.push(ll(g)); else { const A = axes(pose.heading, 0, 0); ring.push(ll([pose.C[0] + A.f[0] * 12000, pose.C[1] + A.f[1] * 12000])); } }
      ring.push(ring[0]);
      map.getSource('cone').setData({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } });
    } else { camMarker.remove(); map.getSource('cone').setData({ type: 'FeatureCollection', features: [] }); }
  }
  function setWorld(i, [E, N], roof) {
    let z = T.ground(E, N), onRoof = false;
    if (roof) { const rz = buildingAt(E, N); if (rz != null) { z = rz; onRoof = true; } }
    if (Number.isNaN(z)) z = 0;
    pairs[i].w = [+E.toFixed(1), +N.toFixed(1), +z.toFixed(2)]; pairs[i].roof = onRoof;
  }
  map.on('click', e => {
    if (!cur) return;
    let i = pairs.findIndex(p => !p.w);
    if (i < 0) { pairs.push({ px: null, w: null }); i = pairs.length - 1; }
    setWorld(i, toITM(e.lngLat.lng, e.lngLat.lat), $('#roof').checked);
    sel = i; changed();
  });

  // ---------------------------------------------------------------- pairs table, solving, sliders
  function renderPairs() {
    $('#pairs').innerHTML = pairs.map((p, i) => `<tr class="${i === sel ? 'cur' : ''}" data-i="${i}">
      <td>${i + 1}</td><td>${p.px ? p.px.map(v => v.toFixed(0)).join(', ') : '<i>click the photo</i>'}</td>
      <td>${p.w ? `${p.w[0].toFixed(0)}, ${p.w[1].toFixed(0)}, ${p.w[2].toFixed(1)} m${p.roof ? ' roof' : ''}` : '<i>click the map</i>'}</td>
      <td class="${p.err == null ? '' : p.err < 25 ? 'okk' : p.err > 80 ? 'bad' : ''}">${p.err == null || !isFinite(p.err) ? '—' : p.err.toFixed(0) + ' px'}</td></tr>`).join('')
      || '<tr><td colspan="4" class="msg">No points yet.</td></tr>';
  }
  $('#pairs').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) { sel = +tr.dataset.i; renderPairs(); drawPhoto(); drawMap(); } });
  let dirty = false;
  function changed(noSolve) {
    const full = pairs.filter(p => p.px && p.w);
    if (!noSolve && full.length) {
      const P = solve(cur, pairs, pose);
      if (P) setPose(P, true);
    }
    dirty = true; renderPairs(); drawPhoto(); drawMap();
    const n = full.length;
    $('#solveMsg').innerHTML = !n ? 'Click a feature in the photo, then the same feature on the map. Four or more points, spread across the photo, give a good fit.'
      : `<b>${n}</b> point${n > 1 ? 's' : ''} · fit error <b>${pose && pose.rms != null ? pose.rms.toFixed(0) : '—'} px</b> (in a ${FW} px wide photo)` + (n < 4 ? ' · add more points, spread across the photo' : pose.rms < 30 ? ' · good' : pose.rms < 80 ? ' · fair: check the points with big errors' : ' · poor: a point may be on the wrong feature');
  }
  const SL = { sH: 'heading', sT: 'tilt', sR: 'roll' };
  function setPose(P, fromSolve) {
    pose = P; ovCache = null;
    $('#sH').value = P.heading; $('#sT').value = P.tilt; $('#sR').value = P.roll; $('#sF').value = P.fpx / FW * SENSOR; $('#sZ').value = P.C[2];
    $('#oH').textContent = P.heading.toFixed(1) + '°'; $('#oT').textContent = P.tilt.toFixed(1) + '°'; $('#oR').textContent = P.roll.toFixed(1) + '°';
    $('#oF').textContent = (P.fpx / FW * SENSOR).toFixed(0) + ' mm'; $('#oZ').textContent = P.C[2].toFixed(0) + ' m';
    const off = cur ? Math.hypot(P.C[0] - cur.cam[0], P.C[1] - cur.cam[1]) : 0;
    const lens = P.fpx / FW * SENSOR, warn = [];
    if (off > 250) warn.push(`the camera is ${off.toFixed(0)} m from the GPS position`);
    if (cur && Math.abs(lens / cur.focal_mm - 1) > 0.12) warn.push(`the lens works out at ${lens.toFixed(0)} mm, the photo says ${cur.focal_mm} mm`);
    $('#poseMsg').innerHTML = `Camera E ${P.C[0].toFixed(0)}, N ${P.C[1].toFixed(0)}, ${P.C[2].toFixed(0)} m · ${off.toFixed(0)} m from the GPS position · lens ${cur ? cur.focal_mm : '—'} mm in the photo's data`
      + (warn.length && pairs.some(p => p.px && p.w) ? `<br><b style="color:#f0b35a">Check the points: ${warn.join(' and ')}.</b> A point may be on the wrong feature.` : '');
  }
  for (const id of ['sH', 'sT', 'sR', 'sF', 'sZ']) $('#' + id).addEventListener('input', () => {
    if (!pose) return;
    const P = { ...pose, C: pose.C.slice() };
    if (SL[id]) P[SL[id]] = +$('#' + id).value;
    if (id === 'sF') P.fpx = +$('#sF').value / SENSOR * FW;
    if (id === 'sZ') P.C[2] = +$('#sZ').value;
    const pr = makeProj(P); pairs.forEach(p => { if (p.px && p.w) { const q = pr(...p.w); p.err = q[2] > 0 ? Math.hypot(q[0] - p.px[0], q[1] - p.px[1]) : Infinity; } });
    const f = pairs.filter(p => p.px && p.w); P.rms = f.length ? Math.sqrt(f.reduce((s, p) => s + p.err * p.err, 0) / f.length) : null;
    setPose(P); dirty = true; renderPairs(); drawPhoto(); drawMap();
  });
  $('#solve').onclick = () => changed();
  $('#resetPose').onclick = () => { if (!cur) return; pose = null; const f0 = cur.focal_mm / SENSOR * FW; const P = cur.pose ? { ...cur.pose } : { C: cur.cam.slice(), heading: 0, tilt: 30, roll: 0, fpx: f0 };
    setPose(P); pairs.forEach(p => p.err = null); changed(true); };
  $('#addPair').onclick = () => { pairs.push({ px: null, w: null }); sel = pairs.length - 1; renderPairs(); };
  $('#delPair').onclick = () => { if (sel < 0 || !pairs[sel]) return; pairs.splice(sel, 1); sel = Math.min(sel, pairs.length - 1); changed(); };
  $('#ovBtn').onclick = () => { ovOn = !ovOn; $('#ovBtn').setAttribute('aria-pressed', ovOn); drawPhoto(); };
  $('#ovOp').oninput = e => { ovOp = +e.target.value; drawPhoto(); };
  function savePose() {
    if (!cur || !pose) return;
    saved[cur.file] = { pose: { C: pose.C.map(v => +v.toFixed(2)), heading: +pose.heading.toFixed(3), tilt: +pose.tilt.toFixed(3), roll: +pose.roll.toFixed(3), fpx: +pose.fpx.toFixed(1),
      rms_px: pose.rms != null ? +pose.rms.toFixed(1) : null, status: 'hand', by: 'aligned by hand', date: new Date().toISOString().slice(0, 10) },
      pairs: pairs.filter(p => p.px && p.w).map(p => ({ px: p.px, itm: p.w, roof: !!p.roof })) };
    persist(); dirty = false; renderList();
    $('#solveMsg').innerHTML = `<b>Saved</b> ${esc(cur.file)}. Export the poses when you have done a few.`;
  }
  $('#savePose').onclick = savePose;

  // ---------------------------------------------------------------- open a photo
  async function openPhoto(name) {
    if (dirty && cur && pairs.some(p => p.px && p.w) && !confirm(`Leave ${cur.file} without saving its pose?`)) return;
    const ph = FL.photos.find(p => p.file === name); if (!ph) return;
    cur = ph; dirty = false; sel = -1;
    const sv = saved[name];
    pairs = sv ? sv.pairs.map(p => ({ px: p.px.slice(), w: p.itm.slice(), roof: p.roof })) : [];
    const P0 = poseOf(ph) || { C: ph.cam.slice(), heading: 0, tilt: 30, roll: 0, fpx: ph.focal_mm / SENSOR * FW };
    setPose({ ...P0, C: P0.C.slice() });
    $('#photoBadge').textContent = `${name.replace('.JPG', '')} · ${ph.time} · ${ph.focal_mm} mm · ${statusOf(ph) === 'none' ? 'not aligned' : statusOf(ph) === 'hand' ? 'aligned by hand' : statusOf(ph)}`;
    renderList(); renderPairs();
    // nearest town data
    if (ph.town !== T.slug && TOWNS.some(t => t.slug === ph.town)) { townSel.value = ph.town; await loadTown(ph.town); }
    map.jumpTo({ center: ll(poseOf(ph) ? (() => { const g = rayGround(P0, CX, CY, T.ground); return g || ph.cam; })() : ph.cam), zoom: 14.5 });
    const file = files.get(name);
    if (!file) { img = null; $('#hint').hidden = false; $('#hint').textContent = `${name} is not in the loaded folder. Choose the folder with the flood photos.`; drawPhoto(); drawMap(); changed(true); return; }
    $('#hint').hidden = true;
    const url = URL.createObjectURL(file);
    img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    imgScale = img.naturalWidth / FW; fitView(); ovCache = null;
    pairs.forEach(p => p.err = null); changed(!pairs.some(p => p.px && p.w));
  }

  // ---------------------------------------------------------------- export / import / keys / help
  $('#exportBtn').onclick = () => {
    const out = { about: FL.about, exported: new Date().toISOString(), frame: FL.frame,
      photos: FL.photos.map(p => { const s = saved[p.file]; const o = { file: p.file, time: p.time, cam: p.cam, focal_mm: p.focal_mm, town: p.town };
        if (s) { o.pose = s.pose; o.pairs = s.pairs; } else if (p.pose) o.pose = p.pose; return o; }) };
    AW.download('flood_photo_poses.json', JSON.stringify(out, null, 1), 'application/json');
  };
  $('#importIn').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); let n = 0; for (const p of j.photos || []) if (p.pose && p.pose.status === 'hand') { saved[p.file] = { pose: p.pose, pairs: p.pairs || [] }; n++; }
      persist(); renderList(); alert(`${n} hand-aligned poses imported.`); } catch (err) { alert('That file could not be read: ' + err.message); }
    e.target.value = '';
  };
  $('#help').onclick = () => $('#helpDlg').showModal();
  addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea') && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    const k = e.key.toLowerCase();
    if (k === 'a') $('#addPair').click();
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); $('#delPair').click(); }
    else if (k === 'o') $('#ovBtn').click();
    else if (k === 'r') $('#roof').checked = !$('#roof').checked;
    else if (k === 's') { e.preventDefault(); savePose(); }
    else if (k === '[' || k === ']') {
      const btns = [...document.querySelectorAll('#list [data-f]')], i = btns.findIndex(b => b.dataset.f === cur?.file);
      const nb = btns[Math.max(0, Math.min(btns.length - 1, i + (k === ']' ? 1 : -1)))]; if (nb) openPhoto(nb.dataset.f);
    }
  });
  addEventListener('beforeunload', e => { if (dirty && pairs.some(p => p.px && p.w)) { e.preventDefault(); e.returnValue = ''; } });

  window.__alignTest = { solve, makeProj, FL };      // used by the automated test only
  await loadTown('sligo'); renderList(); sizeCanvas();
  if (!localStorage.getItem(STORE + '-seen')) { $('#helpDlg').showModal(); try { localStorage.setItem(STORE + '-seen', '1'); } catch (e) { } }
})();
