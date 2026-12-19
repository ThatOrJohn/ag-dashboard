import type { CountyCard, CountyAnnual, Latest } from "./types";
import { change, day, inches, pct, num } from "./format";

const neutral = "var(--paper-2)";
const blue = "var(--accent)";
const dry = "var(--orange)";
const tint = (color: string, strength: number) => `color-mix(in oklab, ${color} ${strength}%, var(--paper))`;
const diverging = [dry, tint(dry, 50), neutral, tint(blue, 50), blue];
const rain = {
  colors: [neutral, ...[25, 50, 75, 100].map((n) => tint(blue, n))],
  labels: ["0", "<0.25", "0.25–<0.5", "0.5–<1", "1+ in"],
};
function amount(v?: number) {
  return v == null
    ? null
    : { bin: v === 0 ? 0 : v < 0.25 ? 1 : v < 0.5 ? 2 : v < 1 ? 3 : 4, text: inches(v) };
}
/** Keep legend bins and county readouts identical for live and archived observations. */
export function mapValue(id: string, v: number, date: string) {
  if (id === "rain") return amount(v)!;
  if (id === "change") return {
    bin: v <= -10 ? 0 : v < 0 ? 1 : v === 0 ? 2 : v < 10 ? 3 : 4,
    text: change(v, 0),
  };
  if (id === "normal" || id === "forage") return {
    bin: v < 50 ? 0 : v < 90 ? 1 : v <= 110 ? 2 : v < 150 ? 3 : 4,
    text: pct(v) + " of normal" + (id === "forage" ? " through " + day(date) : ""),
  };
  return {
    bin: v === 0 ? 0 : v < 10000 ? 1 : v < 50000 ? 2 : v < 100000 ? 3 : 4,
    text: num(v) + " acres in " + date,
  };
}

interface Layer {
  id: string;
  name: string;
  note: string;
  colors: string[];
  labels: string[];
  value: (c: CountyCard, annual?: CountyAnnual) => { bin: number; text: string } | null;
}
export function mapLayers(
  { sources: s, counties }: Latest,
  annual: Record<string, CountyAnnual | undefined>,
) {
  const layers: Layer[] = [
    {
      id: "change",
      name: "Drought change",
      note:
        "Weekly change in land in drought (D1+), percentage points · U.S. Drought Monitor, " +
        day(s.usdm.as_of),
      colors: [...diverging].reverse(),
      labels: ["−10 or less", "−9 to −1", "0", "+1 to +9", "+10 or more"],
      value: (c) => {
        if (s.usdm.stale || !c.drought || !c.drought_week_ago) return null;
        const v = Math.round(c.drought.d1 - c.drought_week_ago.d1);
        return mapValue("change", v, "");
      },
    },
    {
      id: "rain",
      name: "Rain · 7 days",
      ...rain,
      note: "County averages · NOAA nClimGrid through " + day(s.nclimgrid.as_of),
      value: (c) => (s.nclimgrid.stale ? null : amount(c.last_7d_in)),
    },
    {
      id: "normal",
      name: "Rain vs normal",
      note: "30 days vs 1991–2020 · NOAA nClimGrid through " + day(s.nclimgrid.as_of),
      colors: diverging,
      labels: ["<50%", "50–89%", "90–110%", "111–149%", "150%+"],
      value: (c) => {
        const v = c.rain_vs_normal?.pct;
        return s.nclimgrid.stale || v == null
          ? null
          : mapValue("normal", v, "");
      },
    },
    {
      id: "forecast",
      name: "Forecast",
      ...rain,
      note: "Next 7 days at county centers · NWS forecast, " + day(s.nws?.as_of),
      value: (c) => (s.nws?.stale === false ? amount(c.next_7d_in) : null),
    },
    {
      id: "bans",
      name: "Burn bans",
      note:
        "Texas A&M Forest Service · " + day(s.burn_bans.as_of) + " · Check with the county before burning.",
      colors: [neutral, dry],
      labels: ["No reported ban", "Ban"],
      value: (c) =>
        s.burn_bans.stale || c.burn_ban == null
          ? null
          : { bin: +c.burn_ban, text: c.burn_ban ? "Burn ban" : "No reported ban" },
    },
    {
      id: "forage",
      name: "Forage vs normal",
      note: "Rangeland Analysis Platform · Production year to date vs 10-year normal. Hover or focus for county dates.",
      colors: diverging,
      labels: ["<50%", "50–89%", "90–110%", "111–149%", "150%+"],
      value: (_, a) => {
        const prod = a?.rangeland?.production;
        const v = prod?.pct_of_normal;
        return s.rap?.stale || !prod || v == null
          ? null
          : mapValue("forage", v, prod.through);
      },
    },
    ...(["cotton", "corn", "wheat", "sorghum"] as const).map((crop): Layer => {
      const year = Math.max(...Object.values(annual).map((a) => a?.estimates?.[crop]?.year ?? 0));
      return {
        id: crop,
        name: crop[0].toUpperCase() + crop.slice(1) + " acres",
        note: "USDA NASS · " + year + " planted acres. Only published estimates for this year are shown.",
        colors: [neutral, ...[25, 50, 75, 100].map((n) => tint("var(--green)", n))],
        labels: ["0", "<10k", "10k–<50k", "50k–<100k", "100k+"],
        value: (_, a) => {
          const estimate = a?.estimates?.[crop];
          const v = estimate?.planted_acres;
          return s.nass_county?.stale || estimate?.year !== year || v == null
            ? null
            : mapValue(crop, estimate.planted_acres, String(year));
        },
      };
    }),
  ];
  return layers
    .map(({ value, ...layer }) => ({
      ...layer,
      values: Object.fromEntries(Object.entries(counties).map(([id, c]) => [id, value(c, annual[id])])),
    }))
    .filter((layer) => Object.values(layer.values).some(Boolean));
}
