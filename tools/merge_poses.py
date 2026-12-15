#!/usr/bin/env python3
"""Fold poses exported from align.html (flood_photo_poses.json) into data/flood/flood_photos.json.

    python3 tools/merge_poses.py ~/Downloads/flood_photo_poses.json

Hand-aligned poses replace automatic ones; an automatic pose is never put over a hand one. Prints what changed."""
import json, sys
src = json.load(open(sys.argv[1]))
path = 'data/flood/flood_photos.json'
data = json.load(open(path))
by = {p['file']: p for p in data['photos']}
new = upd = 0
for p in src.get('photos', []):
    pose = p.get('pose')
    if not pose or p['file'] not in by: continue
    cur = by[p['file']].get('pose')
    if pose.get('status') != 'hand' and cur and cur.get('status') == 'hand': continue
    if cur == pose: continue
    keep = {k: pose[k] for k in ('C', 'heading', 'tilt', 'roll', 'fpx', 'status', 'by', 'rms_px', 'date') if k in pose}
    by[p['file']]['pose'] = keep
    if 'pairs' in p: by[p['file']]['pairs'] = p['pairs']
    new += cur is None; upd += cur is not None
json.dump(data, open(path, 'w'), separators=(',', ':'))
n = sum('pose' in p for p in data['photos'])
print(f'{new} new and {upd} updated poses; {n} of {len(data["photos"])} photos now aligned')
