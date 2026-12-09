"""Texas A&M Forest Service county burn bans, from the daily KMZ behind their burn-ban map.

254 placemarks, one per county, each named by its 3-digit county FIPS padded with spaces ("001       ").
Each placemark points at a style. TFS renumbers the style ids (#PolyStyle02 became #PolyStyle04 in
December 2026), so we read the fill each style defines instead: the ban fill set in regions/tx.yaml means
ban, a fully transparent fill means no ban. Any other fill means TFS changed the map, so we fail rather than
guess (docs/decisions/0029).
"""
from __future__ import annotations

import io
import re
import zipfile
from collections import Counter
from datetime import datetime, timezone

from ..config import Region
from ..http import session

SOURCE = "burn_bans"
_PLACEMARK = re.compile(r"<Placemark\b.*?</Placemark>", re.S)
_NAME = re.compile(r"<name>\s*(.*?)\s*</name>", re.S)
_STYLE_URL = re.compile(r"<styleUrl>\s*(.*?)\s*</styleUrl>", re.S)
_STYLE = re.compile(r"<Style\b[^>]*\bid=\"([^\"]+)\"[^>]*>(.*?)</Style>", re.S)
_POLY_COLOR = re.compile(r"<PolyStyle\b[^>]*>.*?<color>\s*([0-9A-Fa-f]{8})\s*</color>", re.S)


def fetch(region: Region) -> dict:
    cfg = region.source("burn_bans")
    r = session().get(cfg["kmz"], timeout=120)
    r.raise_for_status()
    return parse(r.content, region.state_fips, cfg["ban_fill"], last_modified=r.headers.get("Last-Modified"))


def style_fills(kml: str) -> dict[str, str]:
    """Map "#<style id>" to its polygon fill, lower-case KML aabbggrr. Styles without a fill are left out."""
    fills = {}
    for sid, body in _STYLE.findall(kml):
        color = _POLY_COLOR.search(body)
        if color:
            fills["#" + sid] = color.group(1).lower()
    return fills


def parse(kmz: bytes, state_fips: str, ban_fill: str, last_modified: str | None = None) -> dict:
    z = zipfile.ZipFile(io.BytesIO(kmz))
    kml = z.read(next(n for n in z.namelist() if n.lower().endswith(".kml"))).decode("utf-8", "replace")
    counties = {}
    for pm in _PLACEMARK.findall(kml):
        name, style = _NAME.search(pm), _STYLE_URL.search(pm)
        if not name or not style or not name.group(1).strip().isdigit():
            continue
        fips = state_fips + name.group(1).strip().zfill(3)
        counties[fips] = style.group(1)
    if len(counties) < 250:
        raise ValueError(f"burn-ban KMZ has only {len(counties)} counties; format may have changed")

    fills = style_fills(kml)
    ban_fill = ban_fill.lower()
    meaning = {}  # style url -> True (ban) / False (no ban)
    unexpected = {}
    for s in Counter(counties.values()):
        fill = fills.get(s)
        if fill == ban_fill:
            meaning[s] = True
        elif fill is not None and fill.startswith("00"):  # alpha 00: transparent, county not shaded
            meaning[s] = False
        else:
            unexpected[s] = fill or "no fill defined"
    if unexpected:
        raise ValueError(f"burn-ban KMZ has styles with unexpected fills {dict(sorted(unexpected.items()))}; "
                         f"check docs/decisions/0029")
    return {
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "last_modified": last_modified,
        "counties": {f: meaning[s] for f, s in counties.items()},
    }
