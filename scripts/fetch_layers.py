"""
Fetch the reference layers listed in data/layers.json into data/<country>/*.geojson.

    pip install requests
    python3 scripts/fetch_layers.py                  # every layer
    python3 scripts/fetch_layers.py --refresh hourly # only the hourly ones
    python3 scripts/fetch_layers.py --layer th_thaiwater_rain_24h

The GitHub Actions workflow runs this before each deploy. The page then reads the
files from the same address, so browsers never call the agency APIs themselves
(most of them don't allow cross-site requests). A layer that fails keeps its
previous file and the others still run. The exit code is 1 only if every layer failed.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
import time
from datetime import datetime, timezone

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import relif_th_connectors as th  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONNECTORS = dict(th.CONNECTORS)

# Properties kept per layer kind. Everything else is dropped to keep files small.
KEEP = {
    "waterlevel": ["station_code", "station_name", "agency", "river", "province", "amphoe", "tambon",
                   "observed_at", "waterlevel_msl", "pct_bank_full", "situation_level", "m_to_bank",
                   "critical_level_msl"],
    "rain": ["station_code", "station_name", "agency", "province", "amphoe", "tambon",
             "observed_at", "rain_24h_mm", "rain_1h_mm"],
    "villages": ["village_code", "village_no", "province", "amphoe", "tambon",
                 "event_count_2017_2024", "risk_class"],
    "warnings": ["event", "severity", "urgency", "certainty", "headline", "onset", "expires",
                 "area_desc", "sent"],
}


def _round(coords, nd=5):
    if isinstance(coords, (int, float)):
        return round(coords, nd)
    return [_round(c, nd) for c in coords]


def slim(fc: dict, kind: str) -> dict:
    keep = KEEP.get(kind)
    feats = []
    for f in fc.get("features", []):
        props = f.get("properties") or {}
        if kind == "rain" and not (props.get("rain_24h_mm") or 0) > 0:
            continue  # dry gauges add thousands of points and no information
        if keep:
            props = {k: props.get(k) for k in keep if props.get(k) is not None}
        geom = f.get("geometry")
        if geom:
            geom = {"type": geom["type"], "coordinates": _round(geom["coordinates"])}
        feats.append({"type": "Feature", "geometry": geom, "properties": props})
    return {"type": "FeatureCollection", "features": feats}


def source_time(fc: dict) -> str | None:
    times = [f["properties"].get("observed_at") or f["properties"].get("sent")
             for f in fc["features"]]
    times = [t for t in times if t]
    return max(times) if times else None


def fetch_layer(layer: dict) -> dict:
    spec = layer["fetch"]
    fn = CONNECTORS[spec["connector"]]
    fc = slim(fn(**spec.get("args", {})), layer["kind"])
    fc["metadata"] = {
        "layer": layer["id"],
        "source": layer["source"],
        "source_url": layer.get("source_url"),
        "license": layer.get("license"),
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source_time": source_time(fc),
        "source_tz": "Asia/Bangkok",
        "count": len(fc["features"]),
        "unmapped": sum(1 for f in fc["features"] if not f["geometry"]),
    }
    return fc


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", help="only layers with this refresh value (hourly, weekly)")
    ap.add_argument("--layer", action="append", help="only this layer id (repeatable)")
    ap.add_argument("--catalog", default=str(ROOT / "data" / "layers.json"))
    a = ap.parse_args(argv)

    catalog = json.loads(pathlib.Path(a.catalog).read_text(encoding="utf-8"))
    todo = [l for c in catalog["countries"] for l in c["layers"] if l.get("fetch")
            and (not a.refresh or l.get("refresh") == a.refresh)
            and (not a.layer or l["id"] in a.layer)]
    ok = 0
    for layer in todo:
        out = ROOT / layer["file"]
        t0 = time.time()
        try:
            fc = fetch_layer(layer)
        except Exception as e:  # keep going: one agency being down shouldn't block the rest
            print(f"FAIL {layer['id']}: {type(e).__name__}: {e}", file=sys.stderr)
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        ok += 1
        print(f"ok   {layer['id']}: {fc['metadata']['count']} features, "
              f"{out.stat().st_size / 1e6:.1f} MB, {time.time() - t0:.0f}s")
    print(f"{ok}/{len(todo)} layers fetched")
    return 0 if ok or not todo else 1


if __name__ == "__main__":
    raise SystemExit(main())
