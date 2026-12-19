from datetime import date, datetime, timedelta, timezone
import json

import pandas as pd
import pytest

from kad import build, config, store
from kad.adapters import texmesonet as soil


def test_soil_units_locations_and_partial_depths():
    region = config.load_region("tx")
    now = datetime(2026, 12, 19, 15, tzinfo=timezone.utc)
    roster = [{"stationId": i, "stationName": "Altwein Rd", "state": "TX", "active": i != 3,
               "latitude": 30.14957, "longitude": -98.54044} for i in range(1, 6)]
    row = {"stationId": 1, "recordedTime": "2026-12-19T14:45:00Z", "soilTemperature5Cm": "0",
           "soilMoisture5Cm": "0.243", "soilMoisture10Cm": "0", "soilTemperature10Cm": "-9999",
           "soilMoisture20Cm": "NaN", "soilTemperature20Cm": "", "soilMoisture50Cm": "1.1"}
    payload = {"units": {"soilTemp": "Celsius", "soilMoisture": "Centimeters Cubed per Centimeters Cubed"},
               "data": [row, dict(row, stationId=2, recordedTime="2026-12-18T14:00:00Z"),
                        dict(row, stationId=3), dict(row, stationId=4, recordedTime="2026-12-20T00:00:00Z"),
                        dict(row, stationId=5, recordedTime="bad")]}
    station, = soil.parse(region, roster, payload, now)
    assert station["fips"] == "48031"
    assert station["profile"] == [{"cm": 5, "moisture": 24.3, "temp": 32.0},
                                  {"cm": 10, "moisture": 0, "temp": None}]
    payload["units"]["soilTemp"] = "Fahrenheit"
    with pytest.raises(ValueError, match="units"):
        soil.parse(region, roster, payload, now)


def test_soil_build_local_dates_and_history(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(build, "SITE_OUT", tmp_path / "site")
    region = config.load_region("tx")
    stamp = datetime(2025, 12, 20, 1, tzinfo=timezone.utc)  # Dec 19 in Central time

    def sample(hours, value, sid=1):
        return {"id": sid, "name": "Altwein Rd", "fips": "48031",
                "time": (stamp + timedelta(hours=hours)).isoformat(),
                "profile": [{"cm": 5, "moisture": value, "temp": None}]}

    store.write_snapshot(region, soil.KEY, [sample(-168, 12), sample(-158, 18), sample(0, 14.3),
                                            sample(-25, 16, 2), sample(10, 90)])
    result = build.build(region, date(2025, 12, 19))
    station, = result["texas"]["soil"]
    assert station["profile"][0]["change"] == 2.3
    assert result["sources"]["texmesonet"]["as_of"] == "2025-12-19"
    district = next(c.district for c in region.counties if c.fips == "48031")
    files = (build.SITE_OUT / "tx/districts").glob("*.json")
    assert [p.stem for p in files if json.loads(p.read_text())["soil"]] == [district]
    later = date(2025, 12, 22)
    fresh = build.Freshness(region, pd.Timestamp(later))
    assert soil.cards(region, fresh, later) == []
    assert fresh.sources[soil.KEY]["stale"]


def test_refresh_replaces_revised_reading_and_keeps_last_good_snapshot(tmp_path, monkeypatch):
    from contextlib import nullcontext
    from types import SimpleNamespace

    monkeypatch.setattr(config, "DATA", tmp_path)
    region = config.load_region("tx")
    now = datetime.now(timezone.utc).replace(microsecond=0)
    roster = [{"stationId": 1, "stationName": "Altwein Rd", "state": "TX", "active": True,
               "latitude": 30.14957, "longitude": -98.54044}]
    row = {"stationId": 1, "recordedTime": now.isoformat(), "soilTemperature5Cm": "10"}
    payload = {"units": {"soilTemp": "Celsius", "soilMoisture": "Centimeters Cubed per Centimeters Cubed"},
               "data": [row]}

    def get(url, **kwargs):
        data = {soil.API + "Stations": roster, soil.API + "CurrentData": payload}[url]
        return SimpleNamespace(raise_for_status=lambda: None, json=lambda: data)

    monkeypatch.setattr(soil.http, "session", lambda: nullcontext(SimpleNamespace(get=get)))
    store.write_snapshot(region, soil.KEY, [{"id": 1, "time": (now - timedelta(days=10)).isoformat()}])
    soil.refresh(region)
    row["soilTemperature5Cm"] = "15"
    soil.refresh(region)
    sample, = store.read_snapshot(region, soil.KEY)
    assert sample["profile"][0]["temp"] == 59
    last_fetch = store.read_fetch_log(region)[soil.KEY]
    payload["data"] = []
    with pytest.raises(ValueError, match="No recent"):
        soil.refresh(region)
    assert store.read_snapshot(region, soil.KEY) == [sample]
    assert store.read_fetch_log(region)[soil.KEY] == last_fetch
