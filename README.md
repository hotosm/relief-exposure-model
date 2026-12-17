# RELIF Exposure Model

A web tool that answers one question for community-based disaster risk work: **which surveyed households and buildings fall inside a hazard area, and how at-risk are they?**

It runs entirely in the user's browser. Household survey data is never uploaded to a server.

Built by the Humanitarian OpenStreetMap Team (HOT) in Sprint 1 of the RELIF project (pilots: Thailand field CBDRM, Mongolia secondary data), for handover to World Vision.

## What it does

The tool reproduces the RELIF QGIS model (`RELIF.model3`):

| Step | QGIS algorithm | In the web tool |
|---|---|---|
| 1 | Create points layer from table | Survey CSV rows become points from their latitude/longitude columns (EPSG:4326). Rows without usable coordinates are skipped and counted. |
| 2 | Join attributes by location | Each household's risk value is attached to a building footprint. |
| 3 | Select by location | Buildings that intersect the disaster-event polygons are selected. |
| 4 | Extract selected features | The selection is saved as *Buildings Affected*. |

Outputs: **Buildings with Risk** and **Buildings Affected** (GeoJSON, open directly in QGIS), and a CSV of affected buildings with centroid coordinates.

### Options that differ from the original QGIS model

Both default to the recommended setting. Each can be switched back to the original behaviour.

- **Matching households to buildings.** The QGIS model requires the GPS point to fall inside the footprint. Phone GPS is often 5–15 m off, so many households were silently dropped. The default is now *nearest footprint within 25 m*.
- **Several households in one building.** The QGIS model creates one row per household, which duplicates buildings. The default is now *one row per building, highest risk*. *Average risk* and the original behaviour are also available.

## Inputs

1. **Household survey**: CSV, for example a KoBoToolbox/ODK export. The latitude, longitude and risk columns are detected automatically (`_location_latitude`, `_location_longitude`, `risk_normalized`) and can be changed.
2. **Buildings**: either
   - **downloaded automatically from OpenStreetMap** around the survey points (default), or
   - uploaded as GeoJSON or a zipped shapefile.
3. **Disaster event**: hazard extent polygons, as GeoJSON or a zipped shapefile.

All spatial files must be in WGS 84 (EPSG:4326). In QGIS: right-click the layer → Export → Save Features As → GeoJSON, CRS EPSG:4326.

## Hosting

The tool is a static site: `index.html`, the `vendor/` folder and the `data/` folder. It needs no server or database.

**GitHub Pages (recommended):** go to Settings → Pages → Build and deployment → Source, and choose **GitHub Actions**. The workflow in `.github/workflows/pages.yml` then deploys the site on every push to `main` and once an hour. Each run fetches fresh reference layers first (see below). You can also start a run by hand under Actions → *Refresh layers and deploy* → Run workflow.

GitHub pauses scheduled workflows in public repositories after 60 days without commits. If the layers stop updating, re-enable the workflow on the Actions tab.

**Other static hosts** (Azure Static Web Apps, Netlify, Cloudflare Pages, an internal web server) work too. Run `python3 scripts/fetch_layers.py` on a schedule and copy `index.html`, `vendor/` and `data/` to the host. Without that step, the model still works but the reference layers say "Not fetched yet".

Serve it from a web address rather than opening `index.html` as a local file. OpenStreetMap tile servers and the reference layers both need the page to come from a website.

## Country and reference layers

The **Country** box at the top of the left panel switches between Thailand and Mongolia. It moves the map and lists that country's reference layers. Tick a layer to show it. These layers don't need survey data and don't require running the model. Click a point or area to see its details.

| Country | Layer | Source | Refreshed |
|---|---|---|---|
| Thailand | River water level vs bank | ThaiWater public API (HII / ONWR) | hourly |
| Thailand | Rainfall, last 24 hours | ThaiWater public API (HII / ONWR) | hourly |
| Thailand | TMD weather warnings | Thai Meteorological Department CAP feed | hourly |
| Thailand | Flood-prone villages | DDPM open data catalogue (dpm-gd017) | weekly |
| Thailand | Drought-prone villages | DDPM open data catalogue (dpm-gd016) | weekly |
| Mongolia | none yet | Secondary data sources to be added | |

**How it works.** Browsers can't call most agency APIs directly, because they don't allow cross-site requests and some need keys that must not be published. So `scripts/fetch_layers.py` fetches each layer on the server side (in GitHub Actions) and writes a GeoJSON file to `data/<country>/`. The page reads those files from its own address. A layer whose source is down keeps going without it, and the page says so.

**Adding a layer or a country.** Edit `data/layers.json`. A layer needs an `id`, a `name`, a `kind` (`waterlevel`, `rain`, `villages` or `warnings`; add a new kind in `src/layers.js`), a `file` under `data/`, and a `fetch.connector` that names a function in `scripts/relif_th_connectors.py` (or a new connector module for another country, registered in `fetch_layers.py`). Then run `python3 build.py`.

Layers that need keys, such as GISTDA flood extents and RID forecasts, aren't connected yet. When a key arrives, store it as a repository secret (Settings → Secrets and variables → Actions), pass it to the fetch step as an environment variable, and add the layer to `data/layers.json`. Never put a key in `data/layers.json` or in the page.

## External services and their limits

| Service | Used for | Notes for long-term use |
|---|---|---|
| Overpass API (`overpass-api.de`) | Downloading OSM buildings | A shared public server with fair-use limits. It can be slow or busy at peak times. For regular or large-scale use, run your own instance or use a commercial one, and change the address under **Buildings → Overpass server**. |
| OSM Humanitarian tiles (OSM France) | Basemap | Run by volunteers. Fine for light use. |
| OSM Standard tiles | Basemap | Subject to the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/). Heavy use is not allowed. |
| Esri World Imagery | Satellite basemap | Check that your use is covered by Esri's terms of use. Esri's nonprofit programme may apply. |
| ThaiWater API (`api-v3.thaiwater.net`) | Water level and rainfall layers | Public, no key. Called by the deploy workflow, not by browsers. |
| DDPM open data catalogue (`catalog.disaster.go.th`) | Flood- and drought-prone villages | Open Data Common licence. Fetched once a week. |
| TMD CAP feed (`tmd.go.th`) | Weather warnings | Public. Warnings without a polygon are counted but not drawn, so join them to admin boundaries later. |

Bing imagery is not included. Microsoft stopped issuing free Bing Maps keys and retired existing ones in June 2025.

Building data from OpenStreetMap is © OpenStreetMap contributors and available under the [Open Database License](https://www.openstreetmap.org/copyright). Outputs built from it must keep this attribution.

## Editing the tool

Source files are in `src/`:

- `app.html`: page layout, styles and interface logic
- `engine.js`: geometry and the four model steps (no browser dependencies)
- `osm.js`: Overpass download, tiling and OSM-to-GeoJSON conversion
- `example.js`: the synthetic example village shown on first load
- `layers.js`: styles, legends and popups for the reference layers

Reference layer data is defined in `data/layers.json` and fetched by `scripts/fetch_layers.py` (Python 3, `pip install requests`).

After editing, rebuild `index.html` with:

```
python3 build.py
```

Run the tests with Node.js:

```
node tests/test_engine.js
node tests/test_osm.js
node tests/test_layers.js
python3 -m pytest tests/py
```

Libraries are bundled in `vendor/`, so the tool does not depend on public CDNs: Leaflet 1.9.4, PapaParse 5.4.1 and shpjs 4.0.4. See `THIRD_PARTY.md`.

## Known limits

- Very large surveys spread over more than about 400 OSM download areas (each about 2 × 2 km) must use an uploaded buildings file.
- GeoPackage files are not read. Export layers to GeoJSON first.
- Risk bands are Low / Medium / High at 0.33 and 0.67 when risk values run from 0 to 1. Otherwise they are thirds of the range in the data.
