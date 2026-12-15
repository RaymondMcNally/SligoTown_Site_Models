/* Site Models: the 10 December 2015 flood photographs (© Sligo County Council).
   1 · A "Flood 2015" layer on the map: where each photo was taken from and, once aligned, what it shows.
   2 · "Your site in the 2015 flood": the aligned photos that show the student's square, with the square drawn on them.
   3 · "View from the plane": the 3D view put where the camera was, fading between the photo and today's model.
   Off unless switched on in the admin page (flood.enabled); the photos are read from flood.photoBase (web/ and thumb/).
   Poses: data/flood/flood_photos.json (see align.html). */
(function () {
  'use strict';
  const FW = 5500, CX = 2750, CY = 1833.5, FH = 3595;          // frame of the poses; web copies are cropped to ~3595 rows
  const rad = d => d * Math.PI / 180;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function axes(h, t, r) {
    h = rad(h); t = rad(t); r = rad(r);
    const f = [Math.sin(h) * Math.cos(t), Math.cos(h) * Math.cos(t), -Math.sin(t)];
    const r0 = [Math.cos(h), -Math.sin(h), 0], u0 = cross(r0, f);
    const right = [0, 1, 2].map(i => Math.cos(r) * r0[i] + Math.sin(r) * u0[i]);
    return { f, right, up: cross(right, f) };
  }
  const proj = P => { const A = axes(P.heading, P.tilt, P.roll); return (E, N, Z) => { const d = [E - P.C[0], N - P.C[1], Z - P.C[2]], z = dot(d, A.f); return [CX + P.fpx * dot(d, A.right) / z, CY - P.fpx * dot(d, A.up) / z, z]; }; };
  function rayGround(P, x, y, ground) {
    const A = axes(P.heading, P.tilt, P.roll), C = P.C;
    const v = [0, 1, 2].map(i => A.f[i] + (x - CX) / P.fpx * A.right[i] - (y - CY) / P.fpx * A.up[i]); const L = Math.hypot(...v); v.forEach((_, i) => v[i] /= L);
    if (v[2] >= -0.004) return null;
    let lo = 0, hi = 25000;
    for (let k = 0; k < 44; k++) { const m = (lo + hi) / 2, p = [C[0] + v[0] * m, C[1] + v[1] * m, C[2] + v[2] * m]; const g = ground(p[0], p[1]); if (p[2] > (g === g ? g : 0)) lo = m; else hi = m; }
    return [C[0] + v[0] * hi, C[1] + v[1] * hi];
  }
  const when = t => t.slice(0, 5);

  document.addEventListener('ssm-ready', async () => {
    const SSM = window.SSM, { CFG, DATA, TOWN, X0, Y0, map, scene, cam, ctl } = SSM;
    const FC = Object.assign({ enabled: false, photoBase: 'flood-photos/', credit: '© Sligo County Council', photographer: '' }, CFG.flood || {});
    if (!FC.enabled) return;
    const BASE = FC.photoBase.replace(/\/?$/, '/');
    const url = (kind, f) => `${BASE}${kind}/${f.replace(/\.JPG$/i, '.jpg')}`;
    const $ = s => document.querySelector(s), esc = AW.esc;
    let FL; try { FL = await AW.getJSON('data/flood/flood_photos.json'); } catch (e) { console.warn('No flood photo data', e); return; }
    const SZ = DATA.MJ ? DATA.MJ.size : (DATA.SZ || 4100);
    const ground = (E, N) => DATA.D.sample(E - X0, N - Y0);
    const cx0 = X0 + SZ / 2, cy0 = Y0 + SZ / 2;
    // the town's photos: taken near the data square, or aligned and looking into it
    const P = FL.photos.filter(p => Math.hypot(p.cam[0] - cx0, p.cam[1] - cy0) < SZ / 2 + 3500).map(p => Object.assign({}, p, { posed: !!p.pose }));
    if (!P.length) return;
    P.forEach(p => {
      if (!p.posed) return;
      const pose = p.pose; p.pr = proj(pose);
      // centre of view on the ground, and the footprint of the photo
      p.look = rayGround(pose, CX, CY, ground);
      const ring = [], n = 8;
      const edge = [];
      for (let i = 0; i <= n; i++) edge.push([FW * i / n, 0]);
      for (let i = 1; i <= n; i++) edge.push([FW, FH * i / n]);
      for (let i = n - 1; i >= 0; i--) edge.push([FW * i / n, FH]);
      for (let i = n - 1; i > 0; i--) edge.push([0, FH * i / n]);
      for (const [x, y] of edge) { const g = rayGround(pose, x, y, ground); if (g) ring.push(g); }
      p.foot = ring.length > 4 ? ring : null;
    });
    const ll = ([E, N]) => AW.fromITM(E, N).map(v => +v.toFixed(7));

    // ================================================================ page furniture
    // map switch
    const sw = document.querySelector('.map-sw');
    const fb = document.createElement('button'); fb.type = 'button'; fb.setAttribute('aria-pressed', 'false'); fb.textContent = 'Flood 2015'; fb.title = 'Photographs of the flood, 10 December 2015';
    sw.append(fb);
    // 3D tab
    const tab = document.createElement('button'); tab.type = 'button'; tab.dataset.v = 'flood'; tab.setAttribute('aria-pressed', 'false'); tab.hidden = true; tab.textContent = 'From the plane, 2015';
    document.querySelector('.views .tabs [data-v="out"]').after(tab);
    tab.onclick = () => { if (planeFor) SSM.setView('flood'); };
    const stage = document.querySelector('.stage');
    stage.insertAdjacentHTML('beforeend', `
      <img class="fl-photo flood-only" id="flImg" alt="" hidden>
      <svg class="fl-sq flood-only" id="flSq" hidden></svg>
      <div class="fl-bar flood-only" hidden>
        <span id="flCap"></span>
        <label>Model <input type="range" id="flMix" min="0" max="1" step="0.01" value="0.65" aria-label="Fade between today's model and the 2015 photo"> Photo 2015</label>
        <button type="button" class="btn sm" id="flBack">Back to my site</button>
      </div>`);
    // stage 2 strip, under the map
    document.querySelector('.mapbox').insertAdjacentHTML('afterend', `
      <section class="fl-strip" id="flStrip" hidden aria-live="polite">
        <div class="fl-head"><b>Your site in the 2015 flood</b><span id="flCount"></span></div>
        <div class="fl-thumbs" id="flThumbs"></div>
        <p class="fl-note">Photographs from the air, 10 December 2015, during the Storm Desmond floods. ${esc(FC.credit)}${FC.photographer ? ' · ' + esc(FC.photographer) : ''}.</p>
      </section>`);
    // lightbox
    document.body.insertAdjacentHTML('beforeend', `
      <dialog class="fl-box" id="flBox" aria-label="Flood photograph">
        <div class="fl-pic"><img id="flBig" alt=""><svg id="flBigSq"></svg>
          <button type="button" class="fl-nav prev" id="flPrev" aria-label="Previous photo">‹</button><button type="button" class="fl-nav next" id="flNext" aria-label="Next photo">›</button></div>
        <div class="fl-foot"><div id="flBigCap"></div>
          <div class="fl-acts"><label id="flShowL"><input type="checkbox" id="flShow" checked> Show my site</label>
          <button type="button" class="btn sm" id="flPlane">View from the plane</button><button type="button" class="btn sm" id="flClose">Close</button></div></div>
      </dialog>`);

    // ================================================================ 1 · map layer
    const cams = { type: 'FeatureCollection', features: P.map(p => ({ type: 'Feature', properties: { f: p.file, posed: p.posed ? 1 : 0 }, geometry: { type: 'Point', coordinates: ll(p.posed ? p.pose.C : p.cam) } })) };
    const sights = { type: 'FeatureCollection', features: P.filter(p => p.posed && p.look).map(p => ({ type: 'Feature', properties: { f: p.file }, geometry: { type: 'LineString', coordinates: [ll(p.pose.C), ll(p.look)] } })) };
    map.addSource('fl-foot', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'fl-foot', type: 'fill', source: 'fl-foot', paint: { 'fill-color': '#22c8ee', 'fill-opacity': .14 }, layout: { visibility: 'none' } });
    map.addLayer({ id: 'fl-foot-l', type: 'line', source: 'fl-foot', paint: { 'line-color': '#22c8ee', 'line-width': 1.5 }, layout: { visibility: 'none' } });
    map.addSource('fl-sight', { type: 'geojson', data: sights });
    map.addLayer({ id: 'fl-sight', type: 'line', source: 'fl-sight', paint: { 'line-color': '#22c8ee', 'line-width': 1, 'line-opacity': .55 }, layout: { visibility: 'none' } });
    map.addSource('fl-cam', { type: 'geojson', data: cams });
    map.addLayer({ id: 'fl-cam', type: 'circle', source: 'fl-cam', paint: { 'circle-radius': ['case', ['==', ['get', 'posed'], 1], 6, 4.5], 'circle-color': ['case', ['==', ['get', 'posed'], 1], '#22c8ee', '#ffffff'], 'circle-stroke-color': '#17212b', 'circle-stroke-width': 1.5 }, layout: { visibility: 'none' } });
    const LAYERS = ['fl-foot', 'fl-foot-l', 'fl-sight', 'fl-cam'];
    let layerOn = false;
    function setLayer(on) {
      layerOn = on; fb.setAttribute('aria-pressed', on);
      LAYERS.forEach(id => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
      if (!on) showFoot(null);
    }
    fb.onclick = () => {
      setLayer(!layerOn);
      if (layerOn) {                                            // show the square and the cameras that look at it (or all of them)
        const q = SSM.sq(), pts = (current.length ? current.map(x => x.p) : P).map(p => p.posed ? p.pose.C : p.cam);
        pts.push([X0 + q.x0, Y0 + q.y0], [X0 + q.x0 + q.g, Y0 + q.y0 + q.g]);
        const lls = pts.map(ll), lo = [Math.min(...lls.map(v => v[0])), Math.min(...lls.map(v => v[1]))], hi = [Math.max(...lls.map(v => v[0])), Math.max(...lls.map(v => v[1]))];
        map.fitBounds([lo, hi], { padding: 60, duration: 600, maxZoom: 16 });
      }
    };
    function showFoot(p) { map.getSource('fl-foot').setData(p && p.foot ? { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...p.foot, p.foot[0]].map(ll)] } } : { type: 'FeatureCollection', features: [] }); }
    map.on('mouseenter', 'fl-cam', e => { map.getCanvas().style.cursor = 'pointer'; const p = P.find(q => q.file === e.features[0].properties.f); showFoot(p); });
    map.on('mouseleave', 'fl-cam', () => { map.getCanvas().style.cursor = ''; if (!boxP) showFoot(null); });
    map.on('click', 'fl-cam', e => { const f = e.features[0].properties.f; openBox(P.find(q => q.file === f), P); });

    // ================================================================ 2 · photos that show the square
    const sqRing = q => {                                       // the square's edge on the ground, every ~4 m, ITM + level
      const n = Math.max(8, Math.round(q.g / 4)), pts = [];
      const add = (x, y) => { let z = DATA.D.sample(x, y); if (z !== z) z = 0; pts.push([X0 + x, Y0 + y, z]); };
      for (let i = 0; i < n; i++) add(q.x0 + q.g * i / n, q.y0);
      for (let i = 0; i < n; i++) add(q.x0 + q.g, q.y0 + q.g * i / n);
      for (let i = 0; i < n; i++) add(q.x0 + q.g * (1 - i / n), q.y0 + q.g);
      for (let i = 0; i < n; i++) add(q.x0, q.y0 + q.g * (1 - i / n));
      return pts;
    };
    function sees(p, ring) {                                    // the square in this photo: outline in frame px, and a score
      if (!p.posed) return null;
      const out = [];
      for (const w of ring) { const s = p.pr(...w); if (s[2] <= 1) return null; out.push(s); }
      const xs = out.map(s => s[0]), ys = out.map(s => s[1]);
      const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(FW, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(FH, Math.max(...ys));
      if (x1 <= x0 || y1 <= y0) return null;
      const inside = out.filter(s => s[0] >= 0 && s[0] <= FW && s[1] >= 0 && s[1] <= FH).length / out.length;
      if (inside < .6) return null;
      let a = 0; for (let i = 0, j = out.length - 1; i < out.length; j = i++) a += (out[j][0] + out[i][0]) * (out[j][1] - out[i][1]);
      const area = Math.abs(a / 2) / (FW * FH);
      if (area < 0.0006) return null;                           // too small to see
      const cx = (x0 + x1) / 2 / FW - .5, cy = (y0 + y1) / 2 / FH - .5;
      return { pts: out, score: Math.sqrt(area) * inside * (1 - Math.hypot(cx, cy) * .5) };
    }
    let current = [];                                            // [{p, s}] best first
    let ringNow = null;
    function refreshStrip(q) {
      ringNow = sqRing(q || SSM.sq());
      current = P.map(p => ({ p, s: sees(p, ringNow) })).filter(x => x.s).sort((a, b) => b.s.score - a.s.score);
      const box = $('#flStrip'); box.hidden = false;
      $('#flCount').textContent = current.length ? `${current.length} photograph${current.length > 1 ? 's' : ''} show${current.length > 1 ? '' : 's'} your square` : '';
      if (!current.length) {
        const posed = P.filter(p => p.posed).length;
        $('#flThumbs').innerHTML = `<p class="fl-none">None of the ${posed} aligned photographs shows this square yet. Turn on <b>Flood 2015</b> on the map to see where they were taken.</p>`;
        return;
      }
      $('#flThumbs').innerHTML = current.slice(0, 12).map((x, i) => `<button type="button" class="fl-th" data-i="${i}" title="${esc(x.p.file)}, ${when(x.p.time)}">
          <img src="${url('thumb', x.p.file)}" alt="Flood photograph ${esc(x.p.file)}" loading="lazy"><svg viewBox="0 0 ${FW} ${FH}" preserveAspectRatio="none"><polygon points="${x.s.pts.map(s => s[0].toFixed(0) + ',' + s[1].toFixed(0)).join(' ')}"/></svg>
          <span>${when(x.p.time)}</span></button>`).join('');
    }
    $('#flThumbs').addEventListener('click', e => { const b = e.target.closest('.fl-th'); if (b) openBox(current[+b.dataset.i].p, current.map(x => x.p)); });
    SSM.onSquare.push(q => { clearTimeout(refreshStrip.t); refreshStrip.t = setTimeout(() => { refreshStrip(q); if (boxP) drawBigSq(); }, 300); });
    refreshStrip(SSM.sq());

    // ================================================================ lightbox
    const dlg = $('#flBox'); let boxP = null, boxList = [];
    function caption(p) { return `<b>${esc(p.file.replace(/\.JPG$/i, ''))}</b> · 10 December 2015, ${when(p.time)} · ${esc(FC.credit)}${FC.photographer ? ' · ' + esc(FC.photographer) : ''}${p.posed ? '' : ' · <span class="dim">not aligned yet</span>'}`; }
    function drawBigSq() {
      const s = boxP && boxP.posed && ringNow ? sees(boxP, ringNow) : null, svg = $('#flBigSq');
      $('#flShowL').hidden = !s;
      svg.setAttribute('viewBox', `0 0 ${FW} ${FH}`); svg.setAttribute('preserveAspectRatio', 'none');
      svg.innerHTML = s && $('#flShow').checked ? `<polygon points="${s.pts.map(q => q[0].toFixed(0) + ',' + q[1].toFixed(0)).join(' ')}"/>` : '';
    }
    function openBox(p, list) {
      boxP = p; boxList = list && list.length ? list : P;
      const img = $('#flBig'); img.src = url('web', p.file); img.alt = `Flood photograph ${p.file}, 10 December 2015, ${when(p.time)}`;
      $('#flBigCap').innerHTML = caption(p); $('#flPlane').hidden = !p.posed;
      const i = boxList.indexOf(p); $('#flPrev').hidden = i <= 0; $('#flNext').hidden = i < 0 || i >= boxList.length - 1;
      drawBigSq(); showFoot(p);
      if (!dlg.open) dlg.showModal();
    }
    $('#flShow').onchange = drawBigSq;
    $('#flPrev').onclick = () => { const i = boxList.indexOf(boxP); if (i > 0) openBox(boxList[i - 1], boxList); };
    $('#flNext').onclick = () => { const i = boxList.indexOf(boxP); if (i < boxList.length - 1) openBox(boxList[i + 1], boxList); };
    $('#flClose').onclick = () => dlg.close();
    dlg.addEventListener('close', () => { boxP = null; if (!layerOn) showFoot(null); });
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') $('#flPrev').click(); if (e.key === 'ArrowRight') $('#flNext').click(); });
    $('#flPlane').onclick = () => { const p = boxP; dlg.close(); plane(p); };

    // ================================================================ 3 · view from the plane
    let planeFor = null, planeGroup = null, saved = null;
    const matG = new THREE.MeshLambertMaterial({ color: 0xbdb7a6 });
    const matB = new THREE.MeshLambertMaterial({ color: 0xe9e4da });
    const matW = new THREE.MeshLambertMaterial({ color: 0x3f8fd0, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false });
    const matS = new THREE.MeshBasicMaterial({ color: 0xe08a5c, transparent: true, opacity: .35, side: THREE.DoubleSide, depthWrite: false });
    const lineS = new THREE.LineBasicMaterial({ color: 0xe08a5c, linewidth: 2 });
    function inPoly(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }
    function buildPlane(p) {
      const g = new THREE.Group(), O = p.look || [p.pose.C[0], p.pose.C[1]];
      // area: the photo's footprint (or a box round the view), clipped to the data square
      const foot = p.foot || [[O[0] - 800, O[1] - 800], [O[0] + 800, O[1] - 800], [O[0] + 800, O[1] + 800], [O[0] - 800, O[1] + 800]];
      const fx = foot.map(q => q[0]), fy = foot.map(q => q[1]);
      const ex0 = Math.max(X0, Math.min(...fx) - 60), ex1 = Math.min(X0 + SZ, Math.max(...fx) + 60), ey0 = Math.max(Y0, Math.min(...fy) - 60), ey1 = Math.min(Y0 + SZ, Math.max(...fy) + 60);
      if (ex1 <= ex0 || ey1 <= ey0) return g;
      // ground grid
      const step = Math.max(3, Math.max(ex1 - ex0, ey1 - ey0) / 420), nx = Math.ceil((ex1 - ex0) / step) + 1, ny = Math.ceil((ey1 - ey0) / step) + 1;
      const pos = new Float32Array(nx * ny * 3), idx = [];
      for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const E = Math.min(ex1, ex0 + c * step), N = Math.min(ey1, ey0 + r * step); let z = ground(E, N); if (z !== z) z = 0; pos.set([E - O[0], N - O[1], z], (r * nx + c) * 3); }
      for (let r = 0; r < ny - 1; r++) for (let c = 0; c < nx - 1; c++) { const a = r * nx + c; idx.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); gg.setIndex(idx); gg.computeVertexNormals();
      g.add(new THREE.Mesh(gg, matG));
      // buildings in the footprint, one merged mesh: walls + roofs
      const bp = [], fp = p.foot;
      for (const b of DATA.bld) {
        for (const poly of b.polys) {
          const r = poly[0]; const E = r[0][0] + X0, N = r[0][1] + Y0;
          if (E < ex0 || E > ex1 || N < ey0 || N > ey1) continue;
          if (fp && !inPoly(E, N, fp)) continue;
          const z0 = b.ground - 0.5, z1 = b.ground + Math.max(1, b.h);
          const pts = r.slice(0, r.length > 3 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? -1 : undefined).map(([x, y]) => [x + X0 - O[0], y + Y0 - O[1]]);
          for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; bp.push(a[0], a[1], z0, c[0], c[1], z0, c[0], c[1], z1, a[0], a[1], z0, c[0], c[1], z1, a[0], a[1], z1); }
          const tri = THREE.ShapeUtils.triangulateShape(pts.map(q => new THREE.Vector2(q[0], q[1])), []);
          tri.forEach(t => t.forEach(k => bp.push(pts[k][0], pts[k][1], z1)));
        }
      }
      if (bp.length) { const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.computeVertexNormals(); const m = new THREE.Mesh(bg, matB); m.material.side = THREE.DoubleSide; g.add(m); }
      // today's water (normal levels), to compare with the flood in the photo
      DATA.water.items.forEach(([lev, polys]) => polys.forEach(pl => {
        const r = pl[0]; if (r.length < 3) return;
        const sh = new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x + X0 - O[0], y + Y0 - O[1])));
        pl.slice(1).forEach(h => sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x + X0 - O[0], y + Y0 - O[1])))));
        const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), matW); m.position.z = lev + .2; m.renderOrder = 2; g.add(m);
      }));
      // the student's square, draped
      const q = SSM.sq(), ring = sqRing(q).map(([E, N, z]) => new THREE.Vector3(E - O[0], N - O[1], z + 1.5));
      ring.push(ring[0].clone()); g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), lineS));
      const sh = new THREE.Shape([[q.x0, q.y0], [q.x0 + q.g, q.y0], [q.x0 + q.g, q.y0 + q.g], [q.x0, q.y0 + q.g]].map(([x, y]) => new THREE.Vector2(x + X0 - O[0], y + Y0 - O[1])));
      const zc = (DATA.D.sample(q.x0 + q.g / 2, q.y0 + q.g / 2) || 0) + 1; const sm = new THREE.Mesh(new THREE.ShapeGeometry(sh), matS); sm.position.z = zc; sm.renderOrder = 3; g.add(sm);
      g.userData.O = O;
      return g;
    }
    function placeCamera() {
      if (!planeFor || !planeGroup) return;
      const p = planeFor, pose = p.pose, O = planeGroup.userData.O, cv = $('#v3d');
      const W = cv.clientWidth, H = cv.clientHeight;
      // the photo fitted inside the stage; the camera's field of view matched to it
      const k = Math.min(W / FW, H / FH), pw = FW * k, ph = FH * k, ox = (W - pw) / 2, oy = (H - ph) / 2;
      const img = $('#flImg'); Object.assign(img.style, { left: ox + 'px', top: oy + 'px', width: pw + 'px', height: ph + 'px' });
      const sq = $('#flSq'); Object.assign(sq.style, { left: ox + 'px', top: oy + 'px', width: pw + 'px', height: ph + 'px' });
      const A = axes(pose.heading, pose.tilt, pose.roll);
      // vertical field of view for the whole canvas, principal point offset from the canvas centre
      const fpxScreen = pose.fpx * k;
      cam.fov = 2 * Math.atan(H / 2 / fpxScreen) * 180 / Math.PI; cam.aspect = W / H;
      const ppx = ox + CX * k, ppy = oy + CY * k;                     // where the principal point falls on the canvas
      cam.clearViewOffset();
      if (Math.abs(ppx - W / 2) > .5 || Math.abs(ppy - H / 2) > .5) cam.setViewOffset(W, H, W / 2 - ppx, H / 2 - ppy, W, H);
      cam.near = 5; cam.far = 30000;
      cam.position.set(pose.C[0] - O[0], pose.C[1] - O[1], pose.C[2]);
      cam.up.set(...A.up);
      cam.lookAt(pose.C[0] - O[0] + A.f[0], pose.C[1] - O[1] + A.f[1], pose.C[2] + A.f[2]);
      cam.updateProjectionMatrix();
    }
    function mix() { $('#flImg').style.opacity = $('#flMix').value; }
    $('#flMix').oninput = mix;
    function plane(p) {
      if (!p || !p.posed) return;
      if (!saved) saved = { fov: cam.fov, near: cam.near, far: cam.far, up: cam.up.clone() };
      if (planeGroup) { scene.remove(planeGroup); planeGroup.traverse(o => o.geometry && o.geometry.dispose()); }
      planeFor = p; planeGroup = buildPlane(p); scene.add(planeGroup);
      tab.hidden = false; ctl.enabled = false;
      $('#flImg').src = url('web', p.file); $('#flImg').alt = `Flood photograph ${p.file}`;
      const s = ringNow ? sees(p, ringNow) : null;
      $('#flSq').setAttribute('viewBox', `0 0 ${FW} ${FH}`); $('#flSq').setAttribute('preserveAspectRatio', 'none');
      $('#flSq').innerHTML = s ? `<polygon points="${s.pts.map(q => q[0].toFixed(0) + ',' + q[1].toFixed(0)).join(' ')}"/>` : '';
      $('#flCap').innerHTML = `${esc(p.file.replace(/\.JPG$/i, ''))} · ${when(p.time)} · ${esc(FC.credit)}`;
      SSM.setView('flood'); planeGroup.visible = true; placeCamera(); mix();
      document.querySelector('.views').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    SSM.leaveFlood = () => {
      if (!saved) return;
      if (planeGroup) planeGroup.visible = false;
      cam.clearViewOffset(); cam.fov = saved.fov; cam.near = saved.near; cam.far = saved.far; cam.up.copy(saved.up); cam.updateProjectionMatrix();
      ctl.enabled = true; saved = null;
    };
    $('#flBack').onclick = () => { SSM.setView('site'); };
    new ResizeObserver(() => { if (planeFor && document.querySelector('[data-v="flood"]').getAttribute('aria-pressed') === 'true') placeCamera(); }).observe($('#v3d'));
    SSM.flood = { P, plane, openBox, refreshStrip, setLayer, current: () => current };     // for testing
  });
})();
