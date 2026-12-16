/* Site Models: put the chosen town's name, area and credits into make.html (before app.js runs). */
(async function () {
  'use strict';
  const t = await Towns.current();
  if (!t) return;                                     // app.js sends the visitor back to the start page
  document.title = `${t.name} · Make a site model · Site Models`;
  document.querySelectorAll('[data-town-name]').forEach(e => { e.textContent = t.name; });
  document.querySelectorAll('[data-town-area]').forEach(e => { e.textContent = t.slug === 'sligo' ? 'the old Sligo borough' : `the ${t.name} model area`; });
  document.querySelectorAll('[data-town-href]').forEach(e => { e.href = 'make.html?town=' + t.slug; });
  document.querySelectorAll('[data-town-sections]').forEach(e => { e.href = 'sections.html?town=' + t.slug; });
  document.querySelectorAll('[data-town-credits]').forEach(e => { e.textContent = [t.credits.ground, t.credits.buildings, t.credits.roads].join(' '); });
})();
