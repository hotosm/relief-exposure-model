"""
RELIF Sprint 1 – Thailand data connectors.

Each connector fetches one source and returns a GeoJSON FeatureCollection (dict)
in EPSG:4326 with English property names, ready for RELIF hazard/exposure layering.

    python relif_th_connectors.py thaiwater_waterlevel --province 50 -o wl.geojson
    python relif_th_connectors.py ddpm_villages --hazard flood --province 50 -o villages.geojson

Public, no key:  thaiwater_waterlevel, thaiwater_rain24h, ddpm_villages, tmd_cap
Needs a key:     gistda_features  (env GISTDA_API_KEY – free registration)
Secrets come from environment variables only, never from config files.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import xml.etree.ElementTree as ET
from typing import Any, Iterable

import requests

TIMEOUT = 60
UA = {"User-Agent": "RELIF-HOT/0.1 (+https://www.hotosm.org)"}

THAIWATER_BASE = "https://api-v3.thaiwater.net/api/v1/thaiwater30/public"
GISTDA_BASE = "https://api-gateway.gistda.or.th/api/2.0/resources"
DDPM_CKAN = "https://catalog.disaster.go.th/api/3/action/datastore_search"
TMD_CAP_EN = "https://www.tmd.go.th/en/api/xml/CAP"

DDPM_RESOURCES = {
    "flood": "ebf3fe4f-5830-4e9d-bfca-8b869eec7446",    # dpm-gd017, 2560–2567 BE
    "drought": "837aa240-7182-44f6-bce7-0cfbb8b7fedb",  # dpm-gd016, 2560–2567 BE
}
RISK_CLASS = {
    "เสี่ยงสูงมาก": "very_high",
    "เสี่ยงสูง": "high",
    "เสี่ยงปานกลาง": "medium",
    "เสี่ยงต่ำ": "low",
}
GISTDA_FEATURES = {
    "flood_1d": "features/flood/1day",
    "flood_3d": "features/flood/3days",
    "flood_7d": "features/flood/7days",
    "flood_30d": "features/flood/30days",
    "flood_freq": "features/flood-freq",
}


# ── helpers ──────────────────────────────────────────────────────────────────
def _session() -> requests.Session:
    s = requests.Session()
    s.headers.update(UA)
    return s


def _fc(features: list[dict], source: str, **meta: Any) -> dict:
    return {"type": "FeatureCollection", "features": features,
            "metadata": {"source": source, "count": len(features), **meta}}


def _point(lon: float | None, lat: float | None) -> dict | None:
    if lon is None or lat is None:
        return None
    return {"type": "Point", "coordinates": [float(lon), float(lat)]}


def _num(v: Any) -> float | None:
    try:
        return None if v in (None, "") else float(v)
    except (TypeError, ValueError):
        return None


def _en(d: dict | None) -> str | None:
    """ThaiWater i18n dicts: prefer English, fall back to Thai."""
    if not isinstance(d, dict):
        return d
    return d.get("en") or d.get("th")


def _in_bbox(geom: dict | None, bbox: tuple[float, float, float, float] | None) -> bool:
    if bbox is None:
        return True
    if not geom or geom.get("type") != "Point":
        return False
    x, y = geom["coordinates"]
    return bbox[0] <= x <= bbox[2] and bbox[1] <= y <= bbox[3]


# ── 1. ThaiWater (HII / ONWR) – public, no key ──────────────────────────────
def thaiwater_waterlevel(province: str | None = None, bbox=None, session=None) -> dict:
    """Latest telemetry water level per station, with bank-overflow status.
    Endpoint returns {"waterlevel_data": {"result": "OK", "data": [...]}}."""
    s = session or _session()
    r = s.get(f"{THAIWATER_BASE}/waterlevel_load", timeout=TIMEOUT)
    r.raise_for_status()
    rows = r.json().get("waterlevel_data", {}).get("data", [])
    feats = []
    for row in rows:
        st, gc = row.get("station") or {}, row.get("geocode") or {}
        if province and str(gc.get("province_code")) != str(province):
            continue
        geom = _point(st.get("tele_station_long"), st.get("tele_station_lat"))
        if not _in_bbox(geom, bbox):
            continue
        feats.append({"type": "Feature", "geometry": geom, "properties": {
            "station_id": st.get("id"),
            "station_code": st.get("tele_station_oldcode"),
            "station_name": _en(st.get("tele_station_name")),
            "agency": _en((row.get("agency") or {}).get("agency_shortname")),
            "basin": _en((row.get("basin") or {}).get("basin_name")),
            "river": row.get("river_name"),
            "province_code": gc.get("province_code"),
            "province": _en(gc.get("province_name")),
            "amphoe": _en(gc.get("amphoe_name")),
            "tambon": _en(gc.get("tumbon_name")),
            "observed_at": row.get("waterlevel_datetime"),       # local time, UTC+7
            "waterlevel_msl": _num(row.get("waterlevel_msl")),
            "waterlevel_msl_prev": _num(row.get("waterlevel_msl_previous")),
            "pct_bank_full": _num(row.get("storage_percent")),
            "situation_level": row.get("situation_level"),       # 1–5, 5 = over bank
            "m_to_bank": _num(row.get("diff_wl_bank")),
            "over_bank": _num(row.get("storage_percent")) is not None
                         and _num(row.get("storage_percent")) > 100,
            "min_bank_msl": _num(st.get("min_bank")),
            "critical_level_msl": _num(st.get("critical_level_msl")),
            "is_key_station": st.get("is_key_station"),
        }})
    return _fc(feats, "ThaiWater/HII waterlevel_load", tz="Asia/Bangkok")


def thaiwater_rain24h(province: str | None = None, bbox=None, session=None) -> dict:
    """Rolling 24-h rainfall per gauge. Endpoint returns {"result": "OK", "data": [...]}."""
    s = session or _session()
    r = s.get(f"{THAIWATER_BASE}/rain_24h", timeout=TIMEOUT)
    r.raise_for_status()
    feats = []
    for row in r.json().get("data", []):
        st, gc = row.get("station") or {}, row.get("geocode") or {}
        if province and str(gc.get("province_code")) != str(province):
            continue
        geom = _point(st.get("tele_station_long"), st.get("tele_station_lat"))
        if not _in_bbox(geom, bbox):
            continue
        feats.append({"type": "Feature", "geometry": geom, "properties": {
            "station_id": st.get("id"),
            "station_code": st.get("tele_station_oldcode"),
            "station_name": _en(st.get("tele_station_name")),
            "agency": _en((row.get("agency") or {}).get("agency_shortname")),
            "province_code": gc.get("province_code"),
            "province": _en(gc.get("province_name")),
            "amphoe": _en(gc.get("amphoe_name")),
            "tambon": _en(gc.get("tumbon_name")),
            "warning_zone": gc.get("warning_zone"),
            "observed_at": row.get("rainfall_datetime"),
            "rain_24h_mm": _num(row.get("rain_24h")),
            "rain_1h_mm": _num(row.get("rain_1h")),
        }})
    return _fc(feats, "ThaiWater/HII rain_24h", tz="Asia/Bangkok")


# ── 2. GISTDA Disaster Platform – API key ────────────────────────────────────
def gistda_features(layer: str = "flood_7d", bbox=None, province: str | None = None,
                    amphoe: str | None = None, tambon: str | None = None,
                    page_size: int = 1000, max_pages: int = 200, session=None) -> dict:
    """Satellite flood extent polygons. Pages with limit/offset until a short page."""
    key = os.environ.get("GISTDA_API_KEY")
    if not key:
        raise RuntimeError("Set GISTDA_API_KEY (free, register at disaster.gistda.or.th/services/open-api)")
    s = session or _session()
    params: dict[str, Any] = {"limit": page_size}
    if bbox:
        params["bbox"] = ",".join(str(v) for v in bbox)
    if province:
        params["pv_idn"] = province
    if amphoe:
        params["ap_idn"] = amphoe
    if tambon:
        params["tb_idn"] = tambon
    feats: list[dict] = []
    for page in range(max_pages):
        params["offset"] = page * page_size
        r = s.get(f"{GISTDA_BASE}/{GISTDA_FEATURES[layer]}", params=params,
                  headers={"API-Key": key}, timeout=TIMEOUT)
        if r.status_code == 404:          # API answers 404 when there is no data
            break
        r.raise_for_status()
        body = r.json()
        batch = body.get("features", []) if isinstance(body, dict) else []
        feats.extend(batch)
        if len(batch) < page_size:
            break
    return _fc(feats, f"GISTDA {GISTDA_FEATURES[layer]}")


def gistda_tile_url(layer: str = "flood/7days", kind: str = "tms") -> str:
    """Upstream tile/WMS URL. Needs the API-Key header -> serve via the RELIF backend proxy."""
    return f"{GISTDA_BASE}/maps/{layer}/" + ("tms/{z}/{x}/{y}" if kind == "tms" else kind)


# ── 3. DDPM flood/drought-prone villages – CKAN datastore, public ────────────
def _ckan_records(resource_id: str, filters: dict | None, session, page_size=32000) -> Iterable[dict]:
    offset = 0
    while True:
        params = {"resource_id": resource_id, "limit": page_size, "offset": offset}
        if filters:
            params["filters"] = json.dumps(filters, ensure_ascii=False)
        r = session.get(DDPM_CKAN, params=params, timeout=TIMEOUT)
        r.raise_for_status()
        res = r.json()["result"]
        recs = res.get("records", [])
        yield from recs
        offset += len(recs)
        if not recs or offset >= res.get("total", 0):
            break


def ddpm_villages(hazard: str = "flood", province: str | None = None, bbox=None, session=None) -> dict:
    """DDPM villages in flood- or drought-prone areas, 2560–2567 BE (2017–2024)."""
    s = session or _session()
    filters = {"รหัสจังหวัด": int(province)} if province else None
    years = {str(be): str(be - 543) for be in range(2560, 2568)}
    feats = []
    for rec in _ckan_records(DDPM_RESOURCES[hazard], filters, s):
        geom = _point(rec.get("lon"), rec.get("lat"))
        if not _in_bbox(geom, bbox):
            continue
        count = rec.get("จำนวนครั้ง รวม", rec.get("จำนวนครั้งรอบ 8 ปี"))
        feats.append({"type": "Feature", "geometry": geom, "properties": {
            "village_code": str(rec.get("รหัสหมู่บ้าน")),
            "village_no": rec.get("หมู่ที่"),
            "province_code": rec.get("รหัสจังหวัด"),
            "province": rec.get("จังหวัด"),
            "amphoe_code": rec.get("รหัสอำเภอ"),
            "amphoe": rec.get("อำเภอ"),
            "tambon_code": rec.get("รหัสตำบล"),
            "tambon": rec.get("ตำบล"),
            "ddpm_region_center": rec.get("ศูนย์ปภ.เขต"),
            "hazard": hazard,
            "event_count_2017_2024": _num(count),
            "events_by_year": {ce: _num(rec.get(be)) for be, ce in years.items()},
            "risk_class": RISK_CLASS.get(rec.get("ความเสี่ยง"), rec.get("ความเสี่ยง")),
            "risk_class_th": rec.get("ความเสี่ยง"),
        }})
    return _fc(feats, f"DDPM catalog {hazard}-prone villages", license="Open Data Common")


# ── 4. TMD official warnings – CAP feed, public ──────────────────────────────
CAP_NS = {"cap": "urn:oasis:names:tc:emergency:cap:1.2"}


def _cap_polygon(text: str) -> dict | None:
    """CAP polygon 'lat,lon lat,lon ...' -> GeoJSON Polygon (lon,lat)."""
    pts = []
    for pair in text.split():
        lat, lon = pair.split(",")[:2]
        pts.append([float(lon), float(lat)])
    if len(pts) < 4:
        return None
    if pts[0] != pts[-1]:
        pts.append(pts[0])
    return {"type": "Polygon", "coordinates": [pts]}


def parse_cap(xml_bytes: bytes) -> list[dict]:
    root = ET.fromstring(xml_bytes)
    alerts = [root] if root.tag.endswith("alert") else root.findall(".//cap:alert", CAP_NS)
    feats = []
    for al in alerts:
        ident = al.findtext("cap:identifier", namespaces=CAP_NS)
        sent = al.findtext("cap:sent", namespaces=CAP_NS)
        for info in al.findall("cap:info", CAP_NS):
            base = {k: info.findtext(f"cap:{k}", namespaces=CAP_NS) for k in
                    ("event", "urgency", "severity", "certainty", "effective",
                     "onset", "expires", "headline", "language")}
            for area in info.findall("cap:area", CAP_NS) or [None]:
                geom, desc, geocodes = None, None, {}
                if area is not None:
                    desc = area.findtext("cap:areaDesc", namespaces=CAP_NS)
                    poly = area.findtext("cap:polygon", namespaces=CAP_NS)
                    geom = _cap_polygon(poly) if poly else None
                    for gc in area.findall("cap:geocode", CAP_NS):
                        geocodes[gc.findtext("cap:valueName", namespaces=CAP_NS)] = \
                            gc.findtext("cap:value", namespaces=CAP_NS)
                feats.append({"type": "Feature", "geometry": geom, "properties": {
                    "identifier": ident, "sent": sent, **base,
                    "area_desc": desc, "geocodes": geocodes or None}})
    return feats


def tmd_cap(url: str = TMD_CAP_EN, session=None) -> dict:
    """TMD warnings. Handles either a direct CAP alert or an RSS/Atom index of CAP links."""
    s = session or _session()
    r = s.get(url, timeout=TIMEOUT)
    r.raise_for_status()
    root = ET.fromstring(r.content)
    if root.tag.endswith("alert") or root.find(".//cap:alert", CAP_NS) is not None:
        feats = parse_cap(r.content)
    else:  # index feed: follow each item's link
        links = [e.text for e in root.iter() if e.tag.split("}")[-1] == "link" and e.text]
        links += [e.get("href") for e in root.iter() if e.tag.split("}")[-1] == "link" and e.get("href")]
        feats = []
        for link in dict.fromkeys(l for l in links if l and l.rstrip("/") != url.rstrip("/")):
            try:
                rr = s.get(link, timeout=TIMEOUT)
                rr.raise_for_status()
                feats.extend(parse_cap(rr.content))
            except (requests.RequestException, ET.ParseError):
                continue
    return _fc(feats, "TMD CAP", note="geometry=null -> join area_desc/geocodes to admin boundaries")


# ── CLI ──────────────────────────────────────────────────────────────────────
CONNECTORS = {
    "thaiwater_waterlevel": thaiwater_waterlevel,
    "thaiwater_rain24h": thaiwater_rain24h,
    "gistda_features": gistda_features,
    "ddpm_villages": ddpm_villages,
    "tmd_cap": tmd_cap,
}


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("connector", choices=CONNECTORS)
    p.add_argument("--province", help="DOPA province code, e.g. 50 = Chiang Mai")
    p.add_argument("--bbox", help="minx,miny,maxx,maxy (lon/lat)")
    p.add_argument("--hazard", default="flood", choices=["flood", "drought"], help="ddpm_villages")
    p.add_argument("--layer", default="flood_7d", choices=list(GISTDA_FEATURES), help="gistda_features")
    p.add_argument("-o", "--out", help="output GeoJSON path (default stdout)")
    a = p.parse_args(argv)
    bbox = tuple(float(v) for v in a.bbox.split(",")) if a.bbox else None
    kw: dict[str, Any] = {}
    if a.connector != "tmd_cap":
        kw.update(province=a.province, bbox=bbox)
    if a.connector == "ddpm_villages":
        kw["hazard"] = a.hazard
    if a.connector == "gistda_features":
        kw["layer"] = a.layer
    fc = CONNECTORS[a.connector](**kw)
    text = json.dumps(fc, ensure_ascii=False)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"{fc['metadata']['count']} features -> {a.out}", file=sys.stderr)
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
