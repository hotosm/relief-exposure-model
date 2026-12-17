"""Builds index.html from src/. Run: python3 build.py"""
import re, json, pathlib
root = pathlib.Path(__file__).parent
src = root / 'src'
page = (src / 'app.html').read_text(encoding='utf-8')
css = (root / 'vendor' / 'leaflet-1.9.4.css').read_text(encoding='utf-8')
css = re.sub(r'url\(images/[^)]*\)', 'none', css)  # marker images are not used
page = page.replace('/*LEAFLETCSS*/', css)
for marker, name in [('/*ENGINE*/', 'engine.js'), ('/*EXAMPLE*/', 'example.js'), ('/*OSM*/', 'osm.js'), ('/*LAYERS*/', 'layers.js')]:
    page = page.replace(marker, (src / name).read_text(encoding='utf-8'))
# Country and layer list, inlined so the selector works even if data/ is missing.
catalog = json.loads((root / 'data' / 'layers.json').read_text(encoding='utf-8'))
page = page.replace('/*LAYERCATALOG*/null', json.dumps(catalog, ensure_ascii=False).replace('</', '<\\/'))
for cdn, local in [
    ('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js', 'vendor/leaflet-1.9.4.js'),
    ('https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js', 'vendor/papaparse-5.4.1.min.js'),
    ('https://cdn.jsdelivr.net/npm/shpjs@4.0.4/dist/shp.min.js', 'vendor/shpjs-4.0.4.min.js'),
]:
    page = page.replace(cdn, local)
(root / 'index.html').write_text(page, encoding='utf-8')
print('Wrote index.html,', len(page), 'bytes')
