/* Site Models: which town. The list is data/towns.json; each town's data is in data/towns/<slug>/ in the same
   format (see tools/make_town.py). make.html?town=<slug> works on one town; without a valid town it goes back to
   the start page. AW.BASE is the town's data folder, used by common.js and site-data.js. */
(function (root) {
  'use strict';
  let list = null;
  async function all() {
    if (!list) list = fetch('data/towns.json').then(r => { if (!r.ok) throw new Error('data/towns.json: ' + r.status); return r.json(); }).then(j => j.towns);
    return list;
  }
  // the town in the address, or null
  async function current() {
    const slug = new URLSearchParams(location.search).get('town');
    const t = (await all()).find(x => x.slug === slug);
    if (t) root.AW.BASE = `data/towns/${t.slug}/`;
    return t || null;
  }
  root.Towns = { all, current };
})(window);
