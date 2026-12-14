/* Start-page splash: a laser cuts the outline of County Sligo, then engraves a circle and the name of each town.
   Plays once per browser session over index.html (the gate is the small script in index.html's <head>).
   Replay with ?intro. Drawing from data/county.json (tools/make_county.py); towns switched off in the admin are left out.
   After it has drawn, a town's circle opens that town. Adapted from the Gleniff Mill splash. */
(async function () {
  'use strict';
  const doc = document.documentElement;
  if (!doc.classList.contains('intro-pending')) return;
  window.__introStarted = true;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const markSeen = () => { try { sessionStorage.setItem('ssm-intro', '1'); } catch (e) { } };
  const bail = () => { doc.classList.remove('intro-pending', 'intro-open'); markSeen(); };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- drawing
  let CO, off = [];
  try {
    CO = await fetch('data/county.json').then(r => { if (!r.ok) throw 0; return r.json(); });
    if (window.SSMConfig) { const c = await SSMConfig.load(); if (!c.site.open) return bail(); off = c._preview ? [] : (c.townsOff || []); }
  } catch (e) { return bail(); }
  const TOWNS = CO.towns.filter(t => !off.includes(t.slug));
  const [BX0, BY0, BX1, BY1] = CO.bounds, WM = BX1 - BX0, HM = BY1 - BY0;
  const mileKm = n => (n / 1000).toFixed(0);

  // ---------- overlay
  const box = document.createElement('div');
  box.id = 'intro'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Site Models: the towns of County Sligo');
  box.innerHTML = `<canvas id="intro-cv" aria-hidden="true"></canvas>
    <div class="ov">
      <div class="ov-top"><p class="ov-eb"><b>ATU Sligo</b> · Department of Architecture</p><button class="skip" type="button">Skip</button></div>
      <div class="ov-bot">
        <div><h1 class="ov-title">Site <em>Models</em></h1><p class="ov-lede">${TOWNS.length === 1 ? 'One town' : ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][TOWNS.length] || TOWNS.length} Sligo towns, any site, any scale.</p></div>
        <div class="ov-cta"><p class="ov-read"><b>County Sligo</b><br>${mileKm(WM)} × ${mileKm(HM)} km · ${TOWNS.length} town models · 1:200 to 1:2500</p><button class="enter" type="button">Choose your town</button></div>
      </div>
    </div>`;
  document.body.appendChild(box);
  doc.classList.add('intro-open'); doc.classList.remove('intro-pending');
  const cv = box.querySelector('#intro-cv'), ctx = cv.getContext('2d');
  const acc = document.createElement('canvas'), actx = acc.getContext('2d');   // what the laser has burnt so far

  // colours: a dark Atlantic bed, the outline cut in the site's orange, the towns engraved pale
  const COL = { bed: '#17212b', dot: 'rgba(242,240,235,.075)', cut: '#e08a5c', eng: '#f2f0eb', muted: 'rgba(242,240,235,.42)', glow: '255,120,70' };

  // ---------- the job: one list of moves in order (cut outline, then each town: circle, then its name)
  const circlePts = (t, n = 72) => Array.from({ length: n + 1 }, (_, i) => [t.x + t.r * Math.cos(Math.PI / 2 - i / n * 2 * Math.PI), t.y + t.r * Math.sin(Math.PI / 2 - i / n * 2 * Math.PI)]);
  const plen = pts => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };
  // towns in a short laser path, starting from Sligo
  const order = []; { const left = TOWNS.slice(); let cur = left.find(t => t.slug === 'sligo') || left[0];
    while (cur) { order.push(cur); left.splice(left.indexOf(cur), 1); cur = left.sort((a, b) => Math.hypot(a.x - cur.x, a.y - cur.y) - Math.hypot(b.x - cur.x, b.y - cur.y))[0]; } }
  const jobs = [];
  CO.outline.forEach((r, i) => jobs.push({ kind: 'cut', pts: r, dur: i === 0 ? 2.3 : 0.1 }));
  order.forEach(t => { jobs.push({ kind: 'ring', town: t, pts: circlePts(t), dur: 0.22 }); jobs.push({ kind: 'name', town: t, dur: 0.28 }); });
  let T = 0.35; jobs.forEach(j => { j.len = j.pts ? plen(j.pts) : 0; j.t0 = T; T += j.dur + 0.04; });
  const DUR = T + 0.2;

  // ---------- layout (device pixels)
  let w = 0, h = 0, dpr = 1, s = 1, ox = 0, oy = 0, fs = 12;
  const X = x => ox + (x - BX0) * s, Y = y => oy + (BY1 - y) * s;
  const R = t => Math.max(t.r * s, 7 * dpr);                         // circles never smaller than 7 px
  function labelBox(t) {
    actx.font = `500 ${fs}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
    const tw = actx.measureText(t.name.toUpperCase()).width, gap = R(t) + 7 * dpr;
    const x = t.label === 'left' ? X(t.x) - gap - tw : X(t.x) + gap;
    return { x, y: Y(t.y), w: tw };
  }

  // ---------- burning
  const done = new Set();                         // jobs burnt for good
  function strokeTo(j, frac) {                   // draw a path job up to frac, return the head point
    const target = j.len * frac; let d = 0, head = null;
    actx.beginPath();
    for (let i = 1; i < j.pts.length; i++) {
      const a = j.pts[i - 1], b = j.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (i === 1) actx.moveTo(X(a[0]), Y(a[1]));
      if (d + l >= target) { const f = l ? (target - d) / l : 0; head = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; actx.lineTo(X(head[0]), Y(head[1])); break; }
      actx.lineTo(X(b[0]), Y(b[1])); d += l; head = b;
    }
    actx.stroke();
    return head ? [X(head[0]), Y(head[1])] : null;
  }
  function burn(j, frac) {                       // returns the head position in device pixels
    actx.save(); actx.lineJoin = actx.lineCap = 'round';
    let head = null;
    if (j.kind === 'cut') { actx.strokeStyle = COL.cut; actx.lineWidth = 1.6 * dpr; head = strokeTo(j, frac); }
    else if (j.kind === 'ring') {
      const t = j.town, rr = R(t), cx = X(t.x), cy = Y(t.y), a0 = -Math.PI / 2, a1 = a0 + frac * 2 * Math.PI;
      actx.strokeStyle = COL.eng; actx.lineWidth = 1.3 * dpr; actx.beginPath(); actx.arc(cx, cy, rr, a0, a1); actx.stroke();
      if (frac >= 1) { actx.fillStyle = COL.cut; actx.beginPath(); actx.arc(cx, cy, 1.8 * dpr, 0, 7); actx.fill(); }
      head = [cx + rr * Math.cos(a1), cy + rr * Math.sin(a1)];
    } else {                                     // engrave the name, left to right
      const b = labelBox(j.town), x1 = b.x + b.w * frac;
      actx.beginPath(); actx.rect(b.x - 2, b.y - fs, x1 - b.x + 2, fs * 2); actx.clip();
      actx.textBaseline = 'middle'; actx.lineJoin = 'round'; actx.strokeStyle = COL.bed; actx.lineWidth = 4 * dpr; actx.strokeText(j.town.name.toUpperCase(), b.x, b.y);
      actx.fillStyle = COL.eng; actx.fillText(j.town.name.toUpperCase(), b.x, b.y);
      head = [x1, b.y + (Math.sin(frac * 60) * 0.35) * fs];
    }
    actx.restore();
    return head;
  }
  function redraw() {                            // after a resize: burn everything finished again
    actx.clearRect(0, 0, w, h);
    jobs.forEach(j => { if (done.has(j)) burn(j, 1); });
  }
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2); w = cv.width = acc.width = Math.round(innerWidth * dpr); h = cv.height = acc.height = Math.round(innerHeight * dpr);
    const narrow = innerWidth < 700;
    s = Math.min(w * (narrow ? 0.80 : 0.62) / WM, h * (narrow ? 0.50 : 0.66) / HM);
    ox = (w - WM * s) / 2; oy = (h - HM * s) / 2 - h * (narrow ? 0.10 : 0.06);
    fs = Math.round((narrow ? 9.5 : 11.5) * dpr);
    redraw();
  }
  function bed() {
    ctx.fillStyle = COL.bed; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = COL.dot; const gp = 16 * dpr;
    for (let y = gp / 2; y < h; y += gp) for (let x = (Math.round(y / gp) % 2 ? gp / 2 : 0) + gp / 4; x < w; x += gp) ctx.fillRect(x, y, 1.2 * dpr, 1.2 * dpr);
  }
  function headAt(hx, hy) {
    const gr = ctx.createRadialGradient(hx, hy, 0, hx, hy, 26 * dpr);
    gr.addColorStop(0, 'rgba(255,240,220,.95)'); gr.addColorStop(.18, `rgba(${COL.glow},.55)`); gr.addColorStop(1, `rgba(${COL.glow},0)`);
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(hx, hy, 26 * dpr, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx, hy, 2.2 * dpr, 0, 7); ctx.fill();
    ctx.strokeStyle = COL.muted; ctx.globalAlpha = .3; ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(hx, 0); ctx.lineTo(hx, h); ctx.moveTo(0, hy); ctx.lineTo(w, hy); ctx.stroke(); ctx.globalAlpha = 1;
  }

  // one frame: finished jobs are burnt into acc once; the job in progress is burnt (paths) or drawn on top (a name)
  function frame(t) {
    let head = null, name = null;
    for (const j of jobs) {
      if (done.has(j)) continue;
      if (t < j.t0) break;
      const f = Math.min(1, (t - j.t0) / j.dur);
      if (f >= 1) { burn(j, 1); done.add(j); continue; }
      if (j.kind === 'name') { const b = labelBox(j.town); name = { j, f, b }; head = [b.x + b.w * f, b.y + Math.sin(f * 50) * 0.3 * fs]; }
      else head = burn(j, f);
      break;
    }
    bed(); ctx.drawImage(acc, 0, 0);
    if (name) {
      const { j, f, b } = name;
      ctx.save(); ctx.beginPath(); ctx.rect(b.x - 2, b.y - fs, b.w * f + 2, fs * 2); ctx.clip();
      ctx.font = `500 ${fs}px "IBM Plex Mono", ui-monospace, Menlo, monospace`; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.strokeStyle = COL.bed; ctx.lineWidth = 4 * dpr; ctx.strokeText(j.town.name.toUpperCase(), b.x, b.y);
      ctx.fillStyle = COL.eng; ctx.fillText(j.town.name.toUpperCase(), b.x, b.y); ctx.restore();
    }
    if (head) headAt(head[0], head[1]);
  }

  // ---------- after drawing: a town's circle or name opens it
  function townAt(px, py) {
    let best = null, bd = Infinity;
    for (const t of TOWNS) {
      const d = Math.hypot(px - X(t.x), py - Y(t.y)), b = labelBox(t);
      const inName = px >= b.x - 4 * dpr && px <= b.x + b.w + 4 * dpr && Math.abs(py - b.y) < fs;
      if ((d < R(t) + 8 * dpr || inName) && d < bd) { best = t; bd = d; }
    }
    return best;
  }

  // ---------- run
  addEventListener('resize', resize); resize();
  if (document.fonts && document.fonts.load) { try { await Promise.race([document.fonts.load(`500 12px "IBM Plex Mono"`), new Promise(r => setTimeout(r, 600))]); } catch (e) { } }
  let t0 = performance.now(), phase = 0, raf = 0, finished = false;
  if (reduce) t0 -= (DUR + 1) * 1000;
  function tick(now) {
    const t = (now - t0) / 1000;
    frame(t);
    if (phase === 0 && t > DUR - 0.9) { phase = 1; box.classList.add('titled'); }
    if (phase === 1 && t > DUR + 0.2) { phase = 2; box.classList.add('ready'); }
    if (!finished) raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  function leave(to) {
    if (finished) return; finished = true; markSeen();
    if (to) { location.href = to; return; }
    box.classList.add('leaving');
    setTimeout(() => {
      cancelAnimationFrame(raf); removeEventListener('resize', resize);
      box.remove(); doc.classList.remove('intro-open');
      if (new URLSearchParams(location.search).has('intro')) { const u = new URL(location.href); u.searchParams.delete('intro'); history.replaceState(null, '', u); }
    }, 700);
  }
  box.querySelector('.skip').onclick = () => leave();
  box.querySelector('.enter').onclick = () => leave();
  cv.addEventListener('pointermove', e => { if (phase < 2) return; cv.style.cursor = townAt(e.clientX * dpr, e.clientY * dpr) ? 'pointer' : ''; });
  cv.addEventListener('click', e => {
    if (phase < 2) return;
    const t = townAt(e.clientX * dpr, e.clientY * dpr);
    if (t) leave(`make.html?town=${encodeURIComponent(t.slug)}${new URLSearchParams(location.search).has('preview') ? '&preview=1' : ''}`);
  });
  addEventListener('keydown', function key(e) {
    if (finished) { removeEventListener('keydown', key); return; }
    if (e.key === 'Escape' || (e.key === 'Enter' && phase === 2)) { e.preventDefault(); leave(); }
  });
})();
