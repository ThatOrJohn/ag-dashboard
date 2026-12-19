"""Dated map values, aligned to county order. Missing observations stay null."""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from . import annual_build as ab
from .stories import WEEKS


def rain_frames(nc, nm):
    rain = nc[nc["var"] == "rain_mm"]
    if rain.empty:
        return
    end = rain["date"].max()
    dates = pd.date_range(max(rain["date"].min(), end - pd.Timedelta(days=7 * (WEEKS - 1) + 29)), end)
    observed = rain.pivot(index="date", columns="geo", values="value").reindex(dates)
    # Anchor weekly windows to the newest observation. Require every day in each window.
    ends = dates[::-7][:WEEKS][::-1]
    yield "rain", (observed.rolling(7).sum().loc[ends] / 25.4).round(2)
    if nm is None:
        return
    normals = pd.DataFrame({f: a[:, 2] for f in observed if (a := nm.on(f, dates)) is not None}, index=dates)
    actual = observed.rolling(30).sum().loc[ends] / 25.4
    expected = normals.rolling(30).sum().loc[ends] / 25.4
    ratios = actual.div(expected.where(expected >= 0.1)).mul(100).round()
    yield "normal", ratios


def forage_frames(rap):
    prod = rap[rap["var"] == "prod:her_lb_ac"]
    dates = pd.DatetimeIndex(prod["date"].unique()).sort_values()[-WEEKS:]
    rows = {}
    for fips, group in prod.groupby("geo"):
        series = ab.forage_series(group, dates.intersection(group["date"]))
        rows[fips] = {d: series[d]["pct_of_normal"] for d in series}
    return pd.DataFrame(rows)


def write(out, counties, drought, weather, normals, rap, county_idx):
    available = []

    def publish(key, data):
        data = data.reindex(columns=counties).dropna(how="all").sort_index()
        if len(data) < 2:
            return
        convert = float if key == "rain" else int
        frames = [{"date": str(date)[:10], "values": [None if pd.isna(v) else convert(v) for v in row]}
                  for date, row in data.iterrows()]
        payload = {"counties": counties, "frames": frames}
        (out / f"map-{key}.json").write_text(json.dumps(payload, separators=(",", ":"), allow_nan=False))
        available.append(key)

    if drought is not None and "d1" in drought:
        shares = drought.pivot(index="date", columns="geo", values="d1").sort_index()
        # Match the one-decimal county cards and JavaScript Math.round (ties toward +infinity).
        shares = shares.apply(lambda col: col.map(lambda n: round(float(n), 1)))
        delta = shares - shares.shift(freq="7D").reindex(shares.index)
        publish("change", np.floor(delta + 0.5).tail(WEEKS))
    if weather is not None:
        for key, data in rain_frames(weather, normals):
            publish(key, data)
    if not rap.empty:
        publish("forage", forage_frames(rap))
    for crop in ab.CROPS:
        acres = {f: values.get(f"{crop}:planted_acres", {}) for f, values in county_idx.items()}
        publish(crop, pd.DataFrame(acres).round())
    # A rebuild can reuse the output directory after a source goes stale.
    for key in {"change", "rain", "normal", "forage", *ab.CROPS} - set(available):
        (out / f"map-{key}.json").unlink(missing_ok=True)
    return available
