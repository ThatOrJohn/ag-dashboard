# TexasET and TexMesonet feasibility

Checked December 19, 2026. The [scheduled pipeline](ARCHITECTURE.md) now uses TWDB soil observations. TexasET and calculated ET₀ remain outside this phase.

**Defer TexasET ingestion.** It offers useful reference evapotranspiration (ET₀) and crop heat units,
including in the High Plains. TWDB's documented TexMesonet API is easier to automate for local
soil conditions. It leaves both High Plains districts uncovered.

## TexasET

[TexasET](https://texaset.tamu.edu/) adds a measure of atmospheric water demand to the dashboard's
rain and water supply indicators. Compare cumulative rain and grass reference ET₀ at the same station
over the same complete days. A negative difference alone cannot establish soil moisture, actual crop
water use or irrigation required. The [manual](https://texaset.tamu.edu/Resources/Documents/Texas%20ET%20Manual%20%28Updated%202013%29.pdf)
also describes heat units for cotton, corn and sorghum.

The [station map JSON](https://texaset.tamu.edu/api/weatherstations/online) provides IDs and coordinates.
Public HTML at `/DataSummary/Daily/{id}` returned seven dated days without login or JavaScript.
All four sample stations reported zero rain for December 12–18. Published weekly ET₀ varied substantially.

| Station | ET₀ (inches) |
| --- | ---: |
| [Canyon](https://texaset.tamu.edu/DataSummary/Daily/325) | 0.71 |
| [Halfway](https://texaset.tamu.edu/DataSummary/Daily/120) | 0.64 |
| [Lubbock](https://texaset.tamu.edu/DataSummary/Daily/169) | 0.60 |
| [Uvalde Research](https://texaset.tamu.edu/DataSummary/Daily/81) | 0.35 |

The [inventory](https://texaset.tamu.edu/DataSummary/Order) marked 108 stations active. Of these,
78 had data through December 18, nine through December 17 and 21 ended earlier. Check actual dates
and missing values per station. The homepage marks some observations as coming from TexMesonet,
so the networks overlap.

I found no documented public daily observations API or explicit terms for routine reuse of the HTML.
If revisited, overlap each pull by seven days and upsert by station, variable and date. Longer gaps
can outlast the public window. The [order form](https://texaset.tamu.edu/Resources/Documents/TexasET%20Weather%20Data%20Order%20Form.pdf)
lists annual daily summaries at $400 for online stations and $200 for discontinued stations, plus
$100 for hourly data. These are archive prices. They do not establish terms for polling recent data.

## Coverage comparison

Station coordinates were matched to the [county boundaries](../regions/tx-counties.geojson) and
[district table](../regions/tx-counties.csv). Counts indicate a station inside a county, not
representative coverage of its land area. One TexasET entry, Nasho in Rwanda, was excluded.

| Sample | Texas stations | Counties | Districts |
| --- | ---: | ---: | ---: |
| TexasET online roster | 107 | 60 | 14 |
| TexasET December 18 summary | 78 | 47 | 14 |
| TWDB active roster | 131 | 83 | 12 |
| TWDB with 10 cm soil temperature and moisture | 113 | 72 | 12 |
| TWDB with 2 m air temperature, humidity, 2 m wind and solar radiation | 94 | 67 | 12 |

The last two rows count nonempty fields at 14:40–14:45 UTC on December 19. They do not measure
full-day completeness. Neither roster covered the Northern Low Plains. TWDB also missed the Northern
and Southern High Plains. Partner stations on the viewer have separate access arrangements.

## TexMesonet

The [API guide](https://www.texmesonet.org/Apis) documents [Stations](https://www.texmesonet.org/api/Stations)
and [CurrentData](https://www.texmesonet.org/api/CurrentData). Both returned JSON without credentials.
[TWDB's copyright policy](https://www.twdb.texas.gov/policies/site/index.asp#copyright) allows copying
and distribution of its materials. Credit TWDB and restrict this approach to its own observations.
The [disclaimer](https://www.texmesonet.org/Home/Disclaimer) warns that readings can change or be removed.

The dashboard fetches station metadata and CurrentData once per scheduled run. It shows station,
depth and observation time. It reports volumetric water content as a percentage and avoids universal
wet/dry thresholds across soil types.

For [FAO-56 Penman–Monteith](https://www.fao.org/4/X0490E/x0490e06.htm), use complete local days of
temperature, humidity, wind and solar radiation, plus latitude and elevation (convert feet to meters).
Derive vapor pressure, net radiation and mean 2 m wind. Verify interval averaging before integrating
solar flux. Two snapshots a day cannot capture these inputs.

At [Garner State Park](https://www.texmesonet.org/api/AllChartingFieldsById/14/1440), the chart API
returned 97 records for 1,440 minutes and 49 for 2,880 minutes. Altwein Road returned blank solar values.
Prefer the [five-minute TWDB archive or custom downloads](https://texmesonet.org/DataProducts/CustomDownloads)
for validation. Check gaps, day boundaries, sensor quality and agreement with published station ET₀
before displaying estimates.
