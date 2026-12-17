"""Offline tests. Fixtures are trimmed copies of live responses captured 17 Dec 2026."""
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "scripts"))
import relif_th_connectors as c  # noqa: E402

WATERLEVEL = {"waterlevel_data": {"result": "OK", "data": [
    {"id": 1355850739, "waterlevel_datetime": "2026-12-17 10:20", "waterlevel_msl": "1.62",
     "waterlevel_msl_previous": "1.59", "storage_percent": "113.48", "situation_level": 5,
     "agency": {"agency_shortname": {"th": "สสน.", "en": "HII"}},
     "basin": {"basin_name": {"th": "ลุ่มน้ำเจ้าพระยา", "en": "Chao Phraya Basin"}},
     "station": {"id": 575566, "tele_station_name": {"en": "Wat Bangkachao Nok Gate"},
                 "tele_station_lat": 13.689612, "tele_station_long": 100.554886,
                 "tele_station_oldcode": "BKC002", "min_bank": 1.26, "critical_level_msl": None,
                 "is_key_station": False},
     "geocode": {"province_code": "11", "province_name": {"en": "Samut Prakan"},
                 "amphoe_name": {"en": "Phra Pradaeng District"}, "tumbon_name": {"en": "Bang Krachao"}},
     "diff_wl_bank": "0.36", "river_name": "คลองบางกะเจ้า"},
    {"id": 1355851027, "waterlevel_datetime": "2026-12-17 10:20", "waterlevel_msl": "0.67",
     "storage_percent": "95.83", "situation_level": 4,
     "station": {"id": 859, "tele_station_name": {"en": "Songkhla Lake 5", "th": "ปากรอ"},
                 "tele_station_lat": 7.261514, "tele_station_long": 100.42447},
     "geocode": {"province_code": "90", "province_name": {"en": "Songkhla"}},
     "diff_wl_bank": "0.30"},
]}}

RAIN = {"result": "OK", "data": [
    {"id": 324008222, "rain_24h": 75.2, "rain_1h": 1.2, "rainfall_datetime": "2026-12-17 10:00",
     "agency": {"agency_shortname": {"en": "HII"}},
     "geocode": {"warning_zone": "09", "province_code": "96", "province_name": {"en": "Narathiwat"}},
     "station": {"id": 933, "tele_station_lat": 6.22419, "tele_station_long": 101.81099,
                 "tele_station_oldcode": "STH025"}},
]}

CKAN_PAGE = {"success": True, "result": {"total": 2, "records": [
    {"_id": 1, "ศูนย์ปภ.เขต": "ศูนย์ปภ. เขต 10 ลำปาง", "รหัสจังหวัด": 50, "จังหวัด": "เชียงใหม่",
     "รหัสอำเภอ": 5003, "อำเภอ": "แม่แจ่ม", "รหัสตำบล": 500302, "ตำบล": "ท่าผา", "หมู่ที่": 6,
     "รหัสหมู่บ้าน": 50030206, "lat": 18.475723, "lon": 98.37074, "2560": 7, "2567": 5,
     "จำนวนครั้ง รวม": 24, "ความเสี่ยง": "เสี่ยงสูงมาก"},
    {"_id": 2, "รหัสจังหวัด": 50, "รหัสหมู่บ้าน": 50090102, "lat": 19.922398, "lon": 99.21972,
     "จำนวนครั้ง รวม": 24, "ความเสี่ยง": "เสี่ยงสูง"},
]}}

CAP = b"""<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
 <identifier>TMD-2026-12-17-01</identifier><sent>2026-12-17T05:00:00+07:00</sent>
 <info><language>en-US</language><event>Heavy rain</event><urgency>Expected</urgency>
  <severity>Severe</severity><certainty>Likely</certainty><expires>2026-12-19T00:00:00+07:00</expires>
  <area><areaDesc>Narathiwat</areaDesc><polygon>6.0,101.5 6.5,101.5 6.5,102.0 6.0,102.0 6.0,101.5</polygon></area>
  <area><areaDesc>Yala</areaDesc></area>
 </info>
</alert>"""


class FakeResp:
    def __init__(self, payload=None, content=None, status=200):
        self._p, self.content, self.status_code = payload, content, status

    def json(self):
        return self._p

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


class FakeSession:
    def __init__(self, responder):
        self.responder, self.calls = responder, []

    def get(self, url, params=None, headers=None, timeout=None):
        self.calls.append((url, params, headers))
        return self.responder(url, params)


def test_waterlevel_normalises_and_flags_over_bank():
    fc = c.thaiwater_waterlevel(session=FakeSession(lambda u, p: FakeResp(WATERLEVEL)))
    assert fc["metadata"]["count"] == 2
    f = fc["features"][0]
    assert f["geometry"]["coordinates"] == [100.554886, 13.689612]
    p = f["properties"]
    assert p["over_bank"] is True and p["situation_level"] == 5 and p["pct_bank_full"] == 113.48
    assert p["province"] == "Samut Prakan" and p["agency"] == "HII"
    assert fc["features"][1]["properties"]["over_bank"] is False


def test_waterlevel_province_and_bbox_filters():
    s = FakeSession(lambda u, p: FakeResp(WATERLEVEL))
    assert c.thaiwater_waterlevel(province="90", session=s)["metadata"]["count"] == 1
    assert c.thaiwater_waterlevel(bbox=(100, 13, 101, 14), session=s)["metadata"]["count"] == 1


def test_rain24h():
    fc = c.thaiwater_rain24h(session=FakeSession(lambda u, p: FakeResp(RAIN)))
    p = fc["features"][0]["properties"]
    assert p["rain_24h_mm"] == 75.2 and p["province"] == "Narathiwat" and p["warning_zone"] == "09"


def test_ddpm_villages_translates_and_filters_by_province():
    s = FakeSession(lambda u, p: FakeResp(CKAN_PAGE))
    fc = c.ddpm_villages("flood", province="50", session=s)
    assert fc["metadata"]["count"] == 2
    p = fc["features"][0]["properties"]
    assert p["risk_class"] == "very_high" and p["village_code"] == "50030206"
    assert p["events_by_year"]["2017"] == 7 and p["events_by_year"]["2024"] == 5
    assert fc["features"][1]["properties"]["risk_class"] == "high"
    sent = s.calls[0][1]
    assert sent["resource_id"] == c.DDPM_RESOURCES["flood"]
    assert json.loads(sent["filters"]) == {"รหัสจังหวัด": 50}


def test_ddpm_paginates():
    pages = [{"result": {"total": 3, "records": [{"lat": 1, "lon": 2}] * 2}},
             {"result": {"total": 3, "records": [{"lat": 1, "lon": 2}]}}]
    s = FakeSession(lambda u, p: FakeResp(pages[p["offset"] // 2]))
    assert c.ddpm_villages(session=s)["metadata"]["count"] == 3
    assert [call[1]["offset"] for call in s.calls] == [0, 2]


def test_gistda_requires_key_and_sends_header(monkeypatch):
    monkeypatch.delenv("GISTDA_API_KEY", raising=False)
    with pytest.raises(RuntimeError):
        c.gistda_features()
    monkeypatch.setenv("GISTDA_API_KEY", "k")
    poly = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}}
    s = FakeSession(lambda u, p: FakeResp({"type": "FeatureCollection", "features": [poly]}))
    fc = c.gistda_features("flood_7d", province="50", page_size=10, session=s)
    url, params, headers = s.calls[0]
    assert url.endswith("/features/flood/7days") and headers == {"API-Key": "k"}
    assert params["pv_idn"] == "50" and fc["metadata"]["count"] == 1


def test_gistda_404_means_no_data(monkeypatch):
    monkeypatch.setenv("GISTDA_API_KEY", "k")
    s = FakeSession(lambda u, p: FakeResp({}, status=404))
    assert c.gistda_features(session=s)["metadata"]["count"] == 0


def test_cap_polygon_and_admin_only_areas():
    s = FakeSession(lambda u, p: FakeResp(content=CAP))
    fc = c.tmd_cap(session=s)
    assert fc["metadata"]["count"] == 2
    poly, admin = fc["features"]
    assert poly["geometry"]["coordinates"][0][0] == [101.5, 6.0]
    assert poly["properties"]["severity"] == "Severe"
    assert admin["geometry"] is None and admin["properties"]["area_desc"] == "Yala"
