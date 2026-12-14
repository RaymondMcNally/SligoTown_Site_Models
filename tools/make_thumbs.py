#!/usr/bin/env python3
"""Start-page pictures: img/towns/<slug>.jpg from each town's hillshade, footprints and outline.
    python3 tools/make_thumbs.py"""
import json, os
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
S = 720
to_itm = Transformer.from_crs(4326, 2157, always_xy=True)
os.makedirs('img/towns', exist_ok=True)
for t in json.load(open('data/towns.json'))['towns']:
    d = f"data/towns/{t['slug']}/"; m = json.load(open(d + 'model.json')); X0, Y0 = m['origin']; size = m['size']
    hs = Image.open(d + 'hillshade.png').convert('LA').resize((S, S), Image.LANCZOS)
    bg = Image.new('RGB', (S, S), (23, 33, 43)); bg.paste(hs.convert('L').convert('RGB'), mask=hs.split()[1])
    dr = ImageDraw.Draw(bg); px = lambda x, y: (x / size * S, S - y / size * S)
    for it in json.load(open(d + 'buildings.json'))['items']:
        for p in it[8]: dr.polygon([px(*q) for q in p[0]], fill=(40, 52, 64))
    g = m['circle']; polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    for poly in polys:
        ring = [px(*(np.array(to_itm.transform(lon, lat)) - [X0, Y0])) for lon, lat in poly[0]]
        dr.line(ring + [ring[0]], fill=(224, 138, 92), width=3)
    bg.save(f"img/towns/{t['slug']}.jpg", quality=82)
    print(t['slug'])
