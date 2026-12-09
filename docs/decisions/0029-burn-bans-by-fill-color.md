# 0029: Burn bans read by each style's fill color, not its style id

- **Status:** Accepted (supersedes [0003](0003-burn-ban-style-ids.md))
- **Date:** 2026-12-09

## Context
0003 tied "ban" to the KML style id `#PolyStyle02`. On 2026-12-08 TFS rebuilt `Burn_Ban.kmz` with ban
counties styled `#PolyStyle04`; `#PolyStyle02` no longer exists. The adapter failed as designed and the
burn-ban section hid. The data itself was fine.

## Decision
Classify each county by the polygon fill of the style it points at. A fill equal to `ban_fill` in
`regions/tx.yaml` (opaque red, `ff0000ff` in KML's aabbggrr) is a ban. A fully transparent fill (alpha `00`)
is no ban. Any other fill, or a style with no fill defined, fails the adapter, so the section still hides
instead of guessing.

## Why
The fill is what TFS's own map shows people, and it stayed the same while the id changed. Under both ids the
ban style is `ff0000ff` and the no-ban style `#PolyStyle00` is transparent (`00828282` in December). On
2026-12-09 the 79 counties with the red fill matched TFS's `BURNBAN.txt` ("79 Texas Burn Bans - 12/8/2026")
exactly. A test parses the November file's ids (`#PolyStyle02`) and the December ones (`#PolyStyle04`)
the same way.

## Consequences
Renumbered style ids no longer hide the section. A new category (for example an orange "partial ban" fill)
or a new ban color still fails loudly; re-check against `BURNBAN.txt` and update `ban_fill` or the adapter.
We don't cross-check the ban count against `BURNBAN.txt` on each run; add that if TFS ever changes colors
without changing the map's meaning. The TFS logo note from 0003 still holds.
