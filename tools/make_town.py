#!/usr/bin/env python3
"""Make one town's data folder for the site-model tool from an As Water Arrives town build (~/Towns/<slug>).

    python3 tools/make_town.py ~/Towns/ballisodare data/towns/ballisodare "Ballisodare"

Reads (paths as in the town's config_1-2500.json):
  out/<slug>_OPW_DTM_2m_ITM.tif   ground, 2 m, ITM, m OD
  out/buildings_for_mesh_osm.gpkg OSM footprints with lidar heights (layer 'buildings')
  out/water_model.gpkg            water bodies with their levels (layer 'water')
  osm/osm_roads.gpkg              OSM road centrelines (layer 'roads')
  layout/<slug>_1-2500_layout.gpkg  model outline (layer 'boundary')
Writes the same files the Sligo folder has: model.json, model/terrain.json, model/dtm2m.bin, model/roads.json,
model/water.json, buildings.json, roads.json (map lines, WGS 84) and hillshade.png.

The data square is the outline's bounding box made square and snapped to the lidar pixel centres, so grid nodes
are lidar pixels. Where the lidar has no value the nearest value is used, but that ground is shown
transparent on the map and the site square is kept inside the model outline ('limit' in model.json), where there is lidar.
"""
import json, math, os, sys
import numpy as np, pyogrio, rasterio
from PIL import Image
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import box, mapping, MultiPolygon, Polygon
from shapely.ops import unary_union

ROAD_W = {'motorway': 14, 'trunk': 12, 'trunk_link': 8, 'primary': 10, 'primary_link': 7, 'secondary': 9, 'secondary_link': 7,
          'tertiary': 8, 'tertiary_link': 7, 'residential': 6, 'unclassified': 6, 'living_street': 5, 'pedestrian': 5, 'service': 4}
MAP_CLASS = set(ROAD_W) | {'track', 'footway', 'path', 'cycleway', 'steps'}
USE = {'house': 'House', 'Unknown': 'Building', 'garage': 'Garage', 'shed': 'Shed', 'farm_auxiliary': 'Farm building', 'commercial': 'Commercial',
       'apartments': 'Apartments', 'school': 'School', 'ruins': 'Ruin', 'construction': 'Under construction', 'retail': 'Retail',
       'greenhouse': 'Greenhouse', 'industrial': 'Industrial', 'church': 'Church', 'farm': 'Farmhouse', 'residential': 'Residential',
       'roof': 'Canopy', 'kindergarten': 'Childcare', 'terrace': 'Terrace', 'train_station': 'Railway station', 'hotel': 'Hotel',
       'fire_station': 'Fire station', 'clinic': 'Clinic', 'barn': 'Barn', 'bank': 'Bank', 'oratory': 'Oratory', 'office': 'Office',
       'public': 'Public building', 'water_tower': 'Water tower', 'horsewalker': 'Horse walker', 'detached': 'House',
       'semidetached_house': 'House', 'bungalow': 'House', 'hospital': 'Hospital', 'warehouse': 'Warehouse', 'supermarket': 'Supermarket'}

def main(src, dst, name):
    slug = os.path.basename(os.path.normpath(src))
    cfg = {'dtm': f'out/{slug}_OPW_DTM_2m_ITM.tif', 'buildings': 'out/buildings_for_mesh_osm.gpkg', 'water': 'out/water_model.gpkg',
           'roads': 'osm/osm_roads.gpkg', 'layout': f'layout/{slug}_1-2500_layout.gpkg'}
    cf = os.path.join(src, 'config_1-2500.json')
    if os.path.exists(cf): cfg.update({k: v for k, v in json.load(open(cf)).items() if k in cfg or k == 'outline_layer'})
    p = lambda k: os.path.join(src, cfg[k])
    os.makedirs(os.path.join(dst, 'model'), exist_ok=True)
    to_ll = Transformer.from_crs(2157, 4326, always_xy=True)

    outline = pyogrio.read_dataframe(p('layout'), layer=cfg.get('outline_layer', 'boundary')).to_crs(2157).geometry.union_all()
    bx0, by0, bx1, by1 = outline.bounds
    dtm = rasterio.open(p('dtm'))
    res = dtm.res[0]; assert abs(res - 2) < 1e-6, 'expects a 2 m DTM'
    side = math.ceil(max(bx1 - bx0, by1 - by0) / res + 2) * res
    # snap the SW corner to a pixel centre
    pcx = lambda x: dtm.bounds.left + res / 2 + round((x - dtm.bounds.left - res / 2) / res) * res
    pcy = lambda y: dtm.bounds.bottom + res / 2 + round((y - dtm.bounds.bottom - res / 2) / res) * res
    X0, Y0 = pcx((bx0 + bx1) / 2 - side / 2), pcy((by0 + by1) / 2 - side / 2)
    n = int(round(side / res)) + 1

    # ---------------------------------------------------------------- ground grid
    a = dtm.read(1).astype('float64')
    if dtm.nodata is not None: a[a == dtm.nodata] = np.nan
    a[a < -50] = np.nan
    Z = np.full((n, n), np.nan)
    c0 = int(round((X0 - dtm.bounds.left - res / 2) / res))           # column of the first node
    r_top = int(round((dtm.bounds.top - res / 2 - (Y0 + (n - 1) * res)) / res))  # raster row of the northmost node
    for r in range(n):                                                 # grid row 0 = south
        rr = r_top + (n - 1 - r)
        if rr < 0 or rr >= a.shape[0]: continue
        cs, ce = max(0, c0), min(a.shape[1], c0 + n)
        if ce > cs: Z[r, cs - c0:ce - c0] = a[rr, cs:ce]
    # fill what the clipped DTM leaves out (outside the model outline) from the raw OPW lidar tiles
    import glob
    for tf in sorted(glob.glob(os.path.join(src, 'lidar', '*', '*_DTM.tif'))):
        if not np.isnan(Z).any(): break
        t = rasterio.open(tf); ta = t.read(1).astype('float64'); tr = t.res[0]
        if abs(tr - res) > 1e-6: continue
        if t.nodata is not None: ta[ta == t.nodata] = np.nan
        ta[ta < -50] = np.nan
        cols = np.round((X0 + np.arange(n) * res - t.bounds.left - res / 2) / res).astype(int)
        rows = np.round((t.bounds.top - res / 2 - (Y0 + np.arange(n) * res)) / res).astype(int)
        okc, okr = (cols >= 0) & (cols < ta.shape[1]), (rows >= 0) & (rows < ta.shape[0])
        if not okc.any() or not okr.any(): continue
        ri, ci = np.where(okr)[0], np.where(okc)[0]
        sub = ta[np.ix_(rows[ri], cols[ci])]
        cur = Z[np.ix_(ri, ci)]; m = np.isnan(cur) & ~np.isnan(sub); cur[m] = sub[m]; Z[np.ix_(ri, ci)] = cur
    miss = np.isnan(Z)
    if miss.all(): raise SystemExit('no ground in the data square')
    if miss.any():
        idx = ndimage.distance_transform_edt(miss, return_distances=False, return_indices=True)
        Z = Z[tuple(idx)]
    lo, hi = float(np.nanmin(Z)), float(np.nanmax(Z))
    assert hi < 327 and lo > -327, f'levels {lo}–{hi} do not fit Int16 cm'
    np.round(Z * 100).astype('<i2').tofile(os.path.join(dst, 'model', 'dtm2m.bin'))
    json.dump({'origin': [X0, Y0], 'size': side, 'grids': {'dtm2m': {'n': n, 'step': res}},
               'units': 'Int16 centimetres, little-endian, row 0 = south, column 0 = west, nodes on the grid', 'datum': 'm OD (Malin Head)'},
              open(os.path.join(dst, 'model', 'terrain.json'), 'w'))

    # hillshade from the north-west, light like Sligo's; row 0 = north
    zf = np.flipud(Z) * 2.0
    gy, gx = np.gradient(zf, res)
    slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(-gx, gy)
    az, alt = math.radians(315), math.radians(45)
    hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect - math.pi)
    hs = np.clip(hs, 0, 1)
    img = (120 + 135 * hs).clip(0, 255).astype('uint8')
    alpha = np.where(np.flipud(miss), 0, 255).astype('uint8')       # no lidar: transparent
    Image.fromarray(np.dstack([img, alpha]), 'LA').save(os.path.join(dst, 'hillshade.png'))

    sq = box(X0, Y0, X0 + side, Y0 + side)
    loc = lambda g: [[[round(x - X0, 1), round(y - Y0, 1)] for x, y in r.coords] for r in [g.exterior, *g.interiors]]
    polys = lambda g: [loc(q) for q in (g.geoms if isinstance(g, MultiPolygon) else [g]) if isinstance(q, Polygon) and not q.is_empty and q.area > 0.5]

    # ---------------------------------------------------------------- buildings
    B = pyogrio.read_dataframe(p('buildings'), layer='buildings').to_crs(2157)
    uses, items = [], []
    for _, b in B.iterrows():
        g = b.geometry
        if g is None or g.is_empty or not sq.contains(g.representative_point()): continue
        ps = polys(g.simplify(0.05))
        if not ps: continue
        u = USE.get(b['function'], str(b['function']).replace('_', ' ').capitalize())
        if u not in uses: uses.append(u)
        ground = float(b['ground']); roof = float(b['roof']); h = float(b['h_model'])
        est = 1 if b['src'] == 'default' else 0
        items.append([uses.index(u), round(ground, 2), None, round(roof, 2), None, round(h, 2), est, round(float(b['footprint_m2']), 1), ps])
    # uses sorted, as in Sligo
    order = sorted(range(len(uses)), key=lambda i: uses[i]); remap = {o: k for k, o in enumerate(order)}
    for it in items: it[0] = remap[it[0]]
    json.dump({'fields': ['use', 'ground_m_OD', 'eave_m_OD', 'roof_m_OD', 'top_m_OD', 'height_m', 'estimated', 'footprint_m2', 'polygons'],
               'uses': [uses[i] for i in order], 'origin': [X0, Y0], 'size': side,
               'note': 'Footprints: OpenStreetMap. Heights: OPW 2011 lidar DSM minus DTM; estimated = a default height (no lidar roof).',
               'items': items}, open(os.path.join(dst, 'buildings.json'), 'w'), separators=(',', ':'))

    # ---------------------------------------------------------------- roads: cut outlines (local metres) and map lines (WGS 84)
    R = pyogrio.read_dataframe(p('roads'), layer=pyogrio.list_layers(p('roads'))[0][0]).to_crs(2157)
    if 'highway' not in R and 'fclass' in R: R['highway'] = R['fclass']
    R = R.reset_index(drop=True)
    cut = [R.geometry[i].buffer(ROAD_W[R['highway'][i]] / 2, cap_style='flat') for i in range(len(R))
           if R['highway'][i] in ROAD_W and R.geometry[i] is not None and str(R['tunnel'][i] if 'tunnel' in R else '') not in ('yes', 'culvert')]
    ru = unary_union(cut).intersection(sq).simplify(0.2) if cut else Polygon()
    json.dump({'polygons': polys(ru)}, open(os.path.join(dst, 'model', 'roads.json'), 'w'), separators=(',', ':'))
    feats = []
    for i in range(len(R)):
        h, g = R['highway'][i], R.geometry[i]
        if h not in MAP_CLASS or g is None: continue
        g = g.intersection(sq)
        if g.is_empty: continue
        for line in (g.geoms if hasattr(g, 'geoms') else [g]):
            if line.geom_type != 'LineString': continue
            xs, ys = to_ll.transform(*np.array(line.coords).T[:2])
            nm = R['name'][i] if 'name' in R and isinstance(R['name'][i], str) else None
            ref = R['ref'][i] if 'ref' in R and isinstance(R['ref'][i], str) else None
            feats.append({'type': 'Feature', 'properties': {'fclass': h, 'name': nm, 'ref': ref},
                          'geometry': {'type': 'LineString', 'coordinates': [[round(x, 6), round(y, 6)] for x, y in zip(xs, ys)]}})
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(dst, 'roads.json'), 'w'), separators=(',', ':'))

    # ---------------------------------------------------------------- water, grouped by level
    W = pyogrio.read_dataframe(p('water'), layer='water').to_crs(2157)
    by = {}
    for lev, g in zip(W['level_m'], W.geometry):
        if g is None or lev != lev: continue
        g = g.intersection(sq)
        if g.is_empty: continue
        by.setdefault(round(float(lev), 2), []).append(g)
    witems = [[lev, polys(unary_union(gs).simplify(0.2))] for lev, gs in sorted(by.items())]
    json.dump({'items': [w for w in witems if w[1]]}, open(os.path.join(dst, 'model', 'water.json'), 'w'), separators=(',', ':'))

    # ---------------------------------------------------------------- model.json: outline in WGS 84, start point at the outline's centre
    ol = outline.simplify(2)
    def ring_ll(r): xs, ys = to_ll.transform(*np.array(r.coords).T[:2]); return [[round(x, 7), round(y, 7)] for x, y in zip(xs, ys)]
    og = [[ring_ll(q.exterior)] for q in (ol.geoms if isinstance(ol, MultiPolygon) else [ol])]
    cpt = outline.representative_point() if not outline.contains(outline.centroid) else outline.centroid
    # start the square in the busiest 250 m cell (the town centre), if there are buildings
    pts = np.array([g.representative_point().coords[0] for g in B.geometry if g is not None and sq.contains(g.representative_point())])
    if len(pts):
        H, ex, ey = np.histogram2d(pts[:, 0], pts[:, 1], bins=[np.arange(X0, X0 + side + 250, 250), np.arange(Y0, Y0 + side + 250, 250)])
        i, j = np.unravel_index(H.argmax(), H.shape)
        from shapely.geometry import Point
        c = Point((ex[i] + ex[i + 1]) / 2, (ey[j] + ey[j + 1]) / 2)
        if outline.contains(c): cpt = c
    lol = outline.simplify(4)
    local = [[[round(x - X0, 1), round(y - Y0, 1)] for x, y in q.exterior.coords] for q in (lol.geoms if isinstance(lol, MultiPolygon) else [lol])]
    json.dump({'name': name, 'centre': [round(cpt.x, 1), round(cpt.y, 1)], 'origin': [X0, Y0], 'size': side,
               'outline_bounds': [round(bx0 - X0, 1), round(by0 - Y0, 1), round(bx1 - X0, 1), round(by1 - Y0, 1)],
               'limit': local, 'ground_pct': round(100 * (1 - float(miss.mean())), 1),
               'centre_name': f'{name} model outline (development-plan zoning plus 500 m)',
               'circle': {'type': 'MultiPolygon', 'coordinates': og}},
              open(os.path.join(dst, 'model.json'), 'w'), separators=(',', ':'))
    print(f'{name}: square {side:.0f} m at E {X0} N {Y0}, grid {n}², ground {lo:.1f}–{hi:.1f} m OD, no lidar {miss.mean():.1%} of the square, '
          f'{len(items)} buildings ({sum(i[6] for i in items)} default height), {len(feats)} road lines, {len(witems)} water levels')

if __name__ == '__main__':
    main(*sys.argv[1:4])
