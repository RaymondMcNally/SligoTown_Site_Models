# Site Models (SligoTown_Site_Models)

A static website for fifth-year architecture students at ATU Sligo. Students choose a town, put a square on their site and download a terrain model of it at 1:200 to 1:2500. It uses the ground, buildings, roads and water of the 1:2500 *As Water Arrives* town models (the Sligo borough model and the seven *Beyond Sligo* towns), and the contour, laser and 3MF code from the Site Model Hub.

## Towns

| Town | Ground | Buildings | Model area |
|---|---|---|---|
| Sligo | 2006 Sligo survey DTM, gaps from OPW 2011 lidar | Tailte Éireann footprints and heights | One Irish mile around the Lady Erin monument |
| Ballisodare, Collooney, Ballymote, Coolaney–Rockfield, Riverstown, Gorteen, Charlestown–Bellaghy | OPW 2011 lidar DTM, 2 m | OpenStreetMap footprints, heights from the lidar DSM (default height = *estimated*) | Development-plan zoning plus 500 m |

The list is `data/towns.json` (name, credits, the word used for measured heights in the tables). Each town's data is in `data/towns/<slug>/`, in the same format as Sligo's: `model.json`, `model/terrain.json`, `model/dtm2m.bin`, `model/roads.json`, `model/water.json`, `buildings.json`, `roads.json`, `hillshade.png`. The towns' lidar stops near their model outline, so their `model.json` has a `limit` (the outline in local metres) and the square cannot leave it; ground outside the lidar is transparent on the map.

**Adding a town** built with the As Water Arrives town pipeline (`~/Towns/<slug>` with `out/`, `osm/` and `layout/`; the raw `lidar/` tiles are used too if present):

```
python3 tools/make_town.py ~/Towns/ballina data/towns/ballina "Ballina"
```

then add an entry to `data/towns.json` (copy one of the lidar towns) and run `python3 tools/make_thumbs.py` for the start-page picture. Needs `numpy pyogrio rasterio shapely pyproj scipy pillow`.

| Page | What it does |
|---|---|
| `index.html` | **Choose your town.** A card per town with its relief, buildings and model area. On the first visit of a browser session a splash plays first: a laser cuts the County Sligo outline and engraves a circle and name for each town; once drawn, clicking a town opens it (`js/splash.js`, `css/splash.css`, drawing in `data/county.json` from `tools/make_county.py`; replay with `index.html?intro`). |
| `align.html` | **Align flood photos** (staff). Match points between a 10 December 2015 flood photograph and the map; the camera is solved (Levenberg–Marquardt, soft priors on the GPS position and the lens) and the town model is drawn over the photo. Photos are chosen from a local folder and never uploaded; poses are kept in the browser and exported as `flood_photo_poses.json`. Starting data: `data/flood/flood_photos.json` (all 301 photos: camera from GPS, interpolated along the flight where it repeated; lens; nearest town; the 17 Sligo poses fitted automatically). © Sligo County Council. |
| *Flood 2015* (in `make.html`, `js/flood.js`) | The 10 December 2015 flood photographs (© Sligo County Council): a **Flood 2015** map layer (where each photo was taken from; aligned photos with their sightline and footprint), **Your site in the 2015 flood** under the map (aligned photos that show the student's square, best first, the square drawn on each) and **From the plane, 2015** in the 3D view (the camera put where the photo was taken; slide between the photo and today's model). Off until switched on in the admin page (*Flood photographs*). The photos are not in this repository: put the web copies (`web/` 2400 px, `thumb/` 480 px, made on the Mac in *Sligo Flood Photography/Web*) online and set *Photo location* to that address. After aligning more photos in `align.html`, export the poses and run `python3 tools/merge_poses.py flood_photo_poses.json`. |
| `make.html?town=<slug>` | **Make a site model.** A map of the town (relief or OpenStreetMap streets) with a square that students drag onto their site (40–500 m). Under the map is a 3D view of the square, with the ground and the buildings at their heights. Students can click a building for its number and heights. Then they choose an output and a scale. |
| `admin.html` | Staff page: switch tools and choices on or off for students (see below) |
| `guide.html` | How to use it, sizes at each scale, what each file is, the heights table and the data sources |

## The rule on buildings

Buildings are **shown on the website only**: in the 3D view, as massing. Footprints come from Tailte Éireann and heights are roof minus ground, so the massing has no roof pitches. No download contains building volumes:

- **3D print:** terrain only. The footprints are marked on the ground in one of four ways: an incised outline (0.6 mm wide, 0.4 mm deep), a raised outline (0.4 mm), a raised pad (0.4 mm), or none.
- **Laser kit:** on the layer kits, footprints and optionally their numbers are engraved on the layer each building stands on. On the waffle, each section is engraved where it crosses a building.
- **Contour plan:**
  - **Footprints:** can be switched on or off.
  - **Numbers:** can be switched on or off separately.
  - **Height table:** the PDF's A4 pages after the plan list No., Use, Ground, Eaves, Roof, Top (all m OD), Height (m) and Source (survey or estimated).

The same numbering is used in the plan, the laser kit, the 3D view, the PDF table and the CSV. Buildings are numbered in ten bands from the north edge of the square, west to east within each band. A building belongs to the square when its label point is inside it.

## Admin page (`admin.html`)

Staff use the admin page to choose what students can use. It isn't linked from the student pages and is marked `noindex`. The settings live in `config.json`, which the student page reads on every visit. Anything not in the file defaults to on (`js/config.js`).

- **Site:** open or closed, a message for when it is closed, and a notice at the top of the page.
- **Towns:** which towns students can choose (`townsOff` in `config.json` lists the ones switched off).
- **Map and 3D view:** the street map, buildings in the 3D view, building numbers, click-for-levels, and building numbers with the heights table across all downloads.
- **Square sizes** students can choose, and the starting square.
- **3D print:** on or off, scales, footprint mark styles, level platforms, exaggerated heights, whether students can switch off roads and water, and the most tiles per model.
- **Laser-cut kit:** on or off, kinds (hollow, solid, waffle), scales, boards, sheet sizes, level platforms and engraved footprints.
- **Contour plan:** on or off, scales, contour intervals, which files students can download, and spot heights.

To use it:

- **Preview as a student** opens `index.html?preview=1` (the town links carry the preview on) with the unsaved settings, from this browser only.
- **Publish** writes `config.json` to the repository through the GitHub API, using a fine-grained token with *Contents: read and write* on this repository. The token is kept only in that browser, and only if *Remember* is ticked.
- **No token:** use *Download config.json* and upload the file to the repository by hand.

The settings decide what the page offers, but the site is static. A student who knows the browser developer tools could still get around them, so treat them as course settings, not security.

## Level building platforms (option)

On the 3D print and all three laser kits, a switch cuts a level platform for each building. The platform is at the contour at or below the lowest ground under the footprint, so cutting only ever removes material and never builds up. The lowest ground is read at the footprint's corners and on a grid of about 20 × 20 points inside it.

- **3D print:** each footprint is cut down to its platform with an exact prism (manifold-3d). The contour step is 0.5, 1 or 2 m.
- **Hollow and solid layers:** each footprint is subtracted (an exact 2D boolean) from every layer above the layer under its lowest ground. The building then stands on that layer, where its outline is engraved.
- **Waffle:** the sections read a ground surface that is cut flat inside each footprint, with a contour step of 0.5, 1 or 2 m.
- **Tables:** the heights table and CSV gain a `Platform` column (m OD).

## Outputs

| Output | Files |
|---|---|
| 3D print | 3MF and STL per tile (Bambu P1S, mm, north +Y), the numbered plan PDF, `building_heights.pdf/.csv`, README. A square over 230 mm is split into n × n equal tiles (up to 4 × 4): A, B… west to east, 1, 2… north to south. All tiles share one datum, so their edges are flush. Made in the browser with manifold-3d (`js/print3d.js`). |
| Laser-cut kit | Three kinds: **hollow layers** (15 mm glue strip under the next layer, nested into the offcuts), **solid layers**, and **waffle** sections (A west–east slotted from below, B south–north slotted from above, 15–30 mm apart, building crossings engraved, `section_key.svg`). Sheets as SVG and DXF (cut red, engrave blue), contour plan, heights table, README. Geometry from the Site Model Hub (`buildModel`, `nest`, `buildWaffle`, `packShelves`). |
| Contour plan | PDF on A3, A2, A1 or A0 (the smallest that fits) with the table of heights on A4. Also an SVG; a DXF for CAD (R12; contours and footprints as 3D polylines at their levels in ITM metres, layers `CONTOUR`, `CONTOUR_INDEX`, `FOOTPRINT`, `BUILDING_NO`, `WATER`, `ROAD`, `SITE_SQUARE`); the heights as CSV; and a **site pack** that the Site Model Hub imports (ground grid, building features, ITM origin). |

Scales: print 1:200, 1:250, 1:500, 1:1000, 1:1250 and 1:2500. Laser 1:200 to 1:1250. Plan 1:200 to 1:2500.

## Files

- `js/towns.js`: the town list and `?town=`; sets the data folder (`AW.BASE`)
- `js/town-page.js`: puts the town's name and credits into `make.html`
- `js/app.js`: the tool page (map, square kept inside the model area, 3D view, controls)
- `js/site-data.js`: data loading, numbering, clipping, contour chaining, DXF writer, site pack
- `js/outputs.js`: contour plan with heights table, plan DXF, laser kit, tiled print
- `js/print3d.js`: terrain-only print with footprint marks (adapted from As Water Arrives)
- `js/model-core.js`: from the Site Model Hub, unchanged
- `js/common.js`: from As Water Arrives (ITM ↔ WGS 84, terrain reader)
- `data/towns/sligo/model/dtm2m.bin`, `terrain.json`, `roads.json`, `water.json`, `hillshade.png`, `model.json`, `roads.json`: copied from As Water Arrives
- `data/towns/<other towns>/`: made by `tools/make_town.py` from the As Water Arrives town builds; `img/towns/*.jpg` by `tools/make_thumbs.py`
- `data/towns/sligo/buildings.json`: 11,125 footprints in local metres from the data square's SW corner (ITM E 567100.1, N 833788.2), with ground, eaves, roof, top, height, estimated flag, footprint area and use. No addresses, occupancy or sales data. Rebuild it with:
  ```
  python3 tools/extract_buildings.py ~/Sligo/sligo-server/data/Sligo_master.gpkg _build/bld_raw.json
  python3 tools/make_buildings.py _build/bld_raw.json ../As-Water-Arrives/data/buildings.json data/towns/sligo/buildings.json data/towns/sligo/model/dtm2m.bin
  ```
  Buildings without surveyed heights (3,166) take the corrected model height from As Water Arrives: the OPW lidar DSM capped for small footprints, or a default for sheds. They are flagged *estimated*. Their ground level is the median DTM level at the footprint's corners and centre.

## 3D site kit (beta)

Off by default: switch it on in `admin.html` under **3D site kit** (and use **Preview as a student** to try it first). It adds a fourth output, a full-size model of the square for students to design their proposals on, made in `js/kit.js`:

- **ZIP:** `<tag>_site.dxf` (R12 3DFACE, Z up: layers `GROUND`, `FOOTPRINT`, `MASSING`, `SITE_SQUARE`), `<tag>_site.glb` (Y up) and a README for students.
- **One origin per town:** the SW corner of the town's data square (`origin` in its `model.json`). Sligo: ITM E 567100.1, N 833788.2, heights m OD. DXF: X = E − 567100.1, Y = N − 833788.2, Z = m OD. GLB: x = E − 567100.1, y = m OD, z = −(N − 833788.2).
- **Ground** on a 1 m grid (squares up to 125 m), 2 m (up to 250 m) or 4 m. **Footprints** as 20 cm pads at ground level.
- **Massing:** the neighbouring buildings as blocks, only if the admin page allows it (`kit.massing`, off by default), as an exception to the no-building-volumes rule.

A proposal modelled on any kit and exported as GLB without being moved lands in place on the ATU Digital Archive's site scans (`proposals/` there, also beta).

## Running it

Static files, no build step. GitHub Pages works: Settings › Pages › Deploy from branch › `main` / root. To test locally, run `python3 -m http.server 8000` in this folder and open http://localhost:8000. It must be served over http(s), not opened from disk. The street map needs internet; everything else is in the repository.

## Credits

Ground: 2006 Sligo survey DTM with gaps filled from the OPW 2011 lidar; the other towns OPW 2011 lidar (Contains Irish Public Sector Data (GSI & OPW) licensed under CC BY 4.0). Buildings and heights: Tailte Éireann (Sligo); OpenStreetMap footprints with lidar heights (other towns). Model extents of the towns: MyPlan generalised zoning plus 500 m. Roads and water: © OpenStreetMap contributors (ODbL). Libraries: MapLibre GL, three.js, manifold-3d, JSZip, jsPDF (licences in `vendor/`).

Created by R McNally, ATU Sligo Department of Architecture.
