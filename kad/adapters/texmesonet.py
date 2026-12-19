"""TWDB station profiles. Keep subdaily samples together so depths never mix observation times."""
import json
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import numpy as np

from .. import http, store
from ..config import REGIONS
from ..geometry import inside_ring

KEY = "texmesonet"
API = "https://www.texmesonet.org/api/"
DEPTHS = (5, 10, 20, 50)


def station_counties(region, stations):
    # Publisher county names sometimes disagree with the station coordinates.
    x = np.array([s["longitude"] for s in stations])
    y = np.array([s["latitude"] for s in stations])
    matches = {}
    path = REGIONS / f"{region.id}-counties.geojson"
    for feature in json.loads(path.read_text())["features"]:
        geom = feature["geometry"]
        coords = geom["coordinates"]
        for polygon in [coords] if geom["type"] == "Polygon" else coords:
            inside = np.zeros(len(x), bool)
            for ring in polygon:
                rx, ry = np.asarray(ring).T
                inside ^= inside_ring(x, y, rx, ry)
            for i in np.flatnonzero(inside):
                matches[stations[i]["stationId"]] = feature["id"]
    return matches


def reading(raw, low, high):
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return value if low <= value <= high else None


def parse(region, roster, payload, now):
    units = payload["units"]
    if units["soilTemp"] != "Celsius" or units["soilMoisture"] != "Centimeters Cubed per Centimeters Cubed":
        raise ValueError("Unexpected TexMesonet soil units")
    sites = {s["stationId"]: s for s in roster if s["active"] and s["state"] == "TX"}
    counties = station_counties(region, list(sites.values()))
    samples = []
    for row in payload["data"]:
        sid = row["stationId"]
        if sid not in counties:
            continue
        try:
            stamp = datetime.fromisoformat(row["recordedTime"].replace("Z", "+00:00"))
        except (AttributeError, ValueError):
            continue
        if not stamp.tzinfo or not timedelta(0) <= now - stamp <= timedelta(hours=region.source(KEY)["max_age_hours"]):
            continue
        profile = []
        for cm in DEPTHS:
            m = reading(row.get(f"soilMoisture{cm}Cm"), 0, 1)
            t = reading(row.get(f"soilTemperature{cm}Cm"), -50, 80)
            if m is not None or t is not None:
                profile.append({"cm": cm, "moisture": round(m * 100, 1) if m is not None else None,
                                "temp": round(t * 1.8 + 32, 1) if t is not None else None})
        if profile:
            site = sites[sid]
            samples.append({"id": sid, "name": site["stationName"], "fips": counties[sid],
                            "lat": site["latitude"], "lon": site["longitude"],
                            "time": stamp.astimezone(timezone.utc).isoformat(), "profile": profile})
    if not samples:
        raise ValueError("No recent TexMesonet soil readings")
    return samples


def refresh(region):
    with http.session() as client:
        def fetch(path):
            response = client.get(API + path, timeout=30)
            response.raise_for_status()
            return response.json()

        roster = fetch("Stations")
        payload = fetch("CurrentData")
    now = datetime.now(timezone.utc)
    samples = parse(region, roster, payload, now)
    prior = store.read_snapshot(region, KEY) or []
    cutoff = (now - timedelta(days=9)).isoformat()
    history = {(s["id"], s["time"]): s for s in prior + samples if s["time"] >= cutoff}
    store.write_snapshot(region, KEY, list(history.values()))
    store.log_fetch(region, KEY)


def cards(region, fresh, asof=None):
    cfg = region.source(KEY)
    if not cfg:
        return []
    zone = ZoneInfo(region.timezone)
    now = datetime.now(timezone.utc)
    if asof:
        now = min(now, datetime.combine(asof, time.max, zone))
    history = {}
    for sample in store.read_snapshot(region, KEY) or []:
        stamp = datetime.fromisoformat(sample["time"])
        if stamp <= now:
            history.setdefault(sample["id"], {})[stamp] = sample
    newest = max((max(series) for series in history.values()), default=None)
    fresh.mark(KEY, newest.astimezone(zone).date() if newest else None)
    result = []
    for series in history.values():
        latest = max(series)
        if now - latest > timedelta(hours=cfg["max_age_hours"]):
            continue
        station = series[latest]
        target = latest - timedelta(days=7)
        then = min(series, key=lambda t: abs(t - target))
        if abs(then - target) <= timedelta(hours=2):
            prior = {r["cm"]: r["moisture"] for r in series[then]["profile"]}
            for row in station["profile"]:
                if row["moisture"] is not None and prior.get(row["cm"]) is not None:
                    row["change"] = round(row["moisture"] - prior[row["cm"]], 1)
        result.append(station)
    fresh.sources[KEY]["stale"] = not result
    return sorted(result, key=lambda s: s["name"])
