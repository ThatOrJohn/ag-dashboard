import json

import numpy as np
import pandas as pd

from kad import map_history


def test_exact_week_change_and_published_acres(tmp_path):
    drought = pd.DataFrame({"geo": ["a"] * 4, "date": pd.to_datetime([
        "2026-01-01", "2026-01-08", "2026-01-22", "2026-01-29"]), "d1": [15, 12.5, 20, 22.5]})
    crops = {"a": {"corn:planted_acres": {2021: 0, 2024: 100}, "cotton:planted_acres": {2021: 50}},
             "b": {"corn:planted_acres": {2024: 200}}}
    layers = map_history.write(tmp_path, ["b", "a"], drought, None, None, pd.DataFrame(), crops)
    assert layers == ["change", "corn"]
    assert json.loads((tmp_path / "map-change.json").read_text())["frames"] == [
        {"date": "2026-01-08", "values": [None, -2]}, {"date": "2026-01-29", "values": [None, 3]}]
    assert json.loads((tmp_path / "map-corn.json").read_text()) == {
        "counties": ["b", "a"], "frames": [{"date": "2021", "values": [None, 0]},
                                           {"date": "2024", "values": [200, 100]}]}
    assert map_history.write(tmp_path, ["a"], None, None, None, pd.DataFrame(), {}) == []
    assert not list(tmp_path.glob("map-*.json"))


def test_weekly_rain_requires_complete_observations_and_normal():
    class Normals:
        def on(self, geo, dates):
            if geo == "c":
                return None
            return np.full((len(dates), 3), 1.27 if geo != "d" else 0.01)

    dates = pd.date_range("2026-01-01", periods=37)
    nc = pd.DataFrame([{"geo": f, "date": d, "var": "rain_mm", "value": 2.54}
                       for f in "abcd" for d in dates if f != "b" or d != dates[-1]])
    frames = dict(map_history.rain_frames(nc, Normals()))
    assert frames["rain"].loc[dates[-1], "a"] == 0.7
    assert pd.isna(frames["rain"].loc[dates[-1], "b"])
    ratios = frames["normal"].dropna(how="all")
    assert list(ratios.index) == [dates[-8], dates[-1]]
    assert ratios["a"].tolist() == [200, 200]
    assert ratios.loc[dates[-1], ["b", "c", "d"]].isna().all()
    assert list(dict(map_history.rain_frames(nc, None))) == ["rain"]


def test_forage_uses_only_production_to_date_and_at_least_eight_prior_years():
    prod = pd.DataFrame([{"geo": "a", "date": pd.Timestamp(y, m, 1), "var": "prod:her_lb_ac",
                          "value": 10 if y < 2024 or m == 6 else 20}
                         for y in range(2016, 2025) for m in [3, 6]])
    frames = map_history.forage_frames(prod)
    assert pd.isna(frames.at[pd.Timestamp("2023-06-01"), "a"])
    assert frames.at[pd.Timestamp("2024-03-01"), "a"] == 200
    assert frames.at[pd.Timestamp("2024-06-01"), "a"] == 150
