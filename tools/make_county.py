#!/usr/bin/env python3
"""The start-page splash's drawing: data/county.json with the County Sligo outline and a circle for each town.

    python3 tools/make_county.py ~/Ireland-Open-Data/layers/admin_counties.gpkg

Outline: OSi National Statutory Boundaries (generalised), simplified to about 40 m, ITM metres. Largest piece first
(the mainland), then the islands. Towns: every entry in data/towns.json, at the centre of its model area (Sligo: the
Lady Erin monument), with the radius of a circle of the same area (Sligo: the Irish mile). Run it again after adding a town.
"""
import json, math, sys
import numpy as np, pyogrio
from shapely.geometry import Polygon, MultiPolygon, Point
from pyproj import Transformer

src = sys.argv[1]
C = pyogrio.read_dataframe(src).to_crs(2157)
g = C[C['english'].str.upper() == 'SLIGO'].geometry.union_all().simplify(40)
parts = sorted((g.geoms if isinstance(g, MultiPolygon) else [g]), key=lambda p: -p.area)
parts = [p for p in parts if p.area > 150_000]               # islands of 0.15 km² and more
rings = [[[int(round(x)), int(round(y))] for x, y in p.exterior.coords] for p in parts]

to_itm = Transformer.from_crs(4326, 2157, always_xy=True)
towns = []
for t in json.load(open('data/towns.json'))['towns']:
    m = json.load(open(f"data/towns/{t['slug']}/model.json"))
    X0, Y0 = m['origin']
    if m.get('limit'):
        poly = MultiPolygon([Polygon([(x + X0, y + Y0) for x, y in r]) for r in m['limit']]).buffer(0)
        c, r = poly.centroid, math.sqrt(poly.area / math.pi)
        if not poly.contains(c): c = poly.representative_point()
        cx, cy = c.x, c.y
    else:                                                     # Sligo: the borough circle
        cx, cy = m['centre']; r = 2048.0
    towns.append({'slug': t['slug'], 'name': t['name'], 'x': round(cx), 'y': round(cy), 'r': round(r)})

# labels to the right unless a neighbour sits there
for a in towns:
    right = any(0 < b['x'] - a['x'] < 14000 and abs(b['y'] - a['y']) < 4500 for b in towns if b is not a)
    left = any(0 < a['x'] - b['x'] < 14000 and abs(b['y'] - a['y']) < 4500 for b in towns if b is not a)
    a['label'] = 'left' if right and not left else 'right'

xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
json.dump({'note': 'County Sligo outline (OSi National Statutory Boundaries, generalised; CC BY 4.0) and the towns, ITM metres. Made by tools/make_county.py.',
           'bounds': [min(xs), min(ys), max(xs), max(ys)], 'outline': rings, 'towns': towns},
          open('data/county.json', 'w'), separators=(',', ':'))
print(len(rings), 'pieces,', sum(len(r) for r in rings), 'points;', [(t['name'], t['r'], t['label']) for t in towns])
