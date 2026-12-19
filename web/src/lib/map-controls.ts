import { type mapLayers, mapValue } from "./layers";
import { categoryName, day } from "./format";

interface Archive {
  counties: string[];
  frames: { date: string; map?: string; values?: (number | null)[] }[];
}
const dateLabel = (date: string) => date.length === 4 ? date : day(date);
function historicalNote(id: string, date: string) {
  const source = {
    change: "Weekly change in D1+ land share, percentage points · U.S. Drought Monitor",
    rain: "7-day county averages · NOAA nClimGrid",
    normal: "30 days vs 1991–2020 · NOAA nClimGrid",
    forage: "Year to date vs 10-year normal · Rangeland Analysis Platform",
  }[id] ?? "Published planted acres · USDA NASS";
  return source + " · " + dateLabel(date) + " · County links open current reports.";
}

const controls = document.querySelector<HTMLElement>(".layers");
if (controls) {
  const layers: ReturnType<typeof mapLayers> = JSON.parse(controls.dataset.layers!);
  const root = controls.closest("section")!;
  const map = root.querySelector<SVGSVGElement>("svg.map")!;
  const originalLabel = map.getAttribute("aria-label")!;
  const select = controls.querySelector("select")!;
  const guide = root.querySelector("p")!;
  const hint = guide.textContent;
  const key = root.querySelector<HTMLElement>(".layer-key")!;
  const timeline = root.querySelector<HTMLElement>("#timeline")!;
  const replay = root.querySelector<HTMLButtonElement>("#replay")!;
  const status = root.querySelector<HTMLElement>(".map-status")!;
  const base = controls.dataset.base!;
  const available: string[] = JSON.parse(controls.dataset.histories!);
  const archives = new Map<string, Archive>();
  if (timeline.dataset.history) {
    archives.set("drought", JSON.parse(timeline.dataset.history));
    available.push("drought");
  }
  const range = timeline.querySelector("input")!;
  const play = timeline.querySelector<HTMLButtonElement>("#play")!;
  const speed = timeline.querySelector<HTMLSelectElement>("#map-speed")!;
  const previous = timeline.querySelector<HTMLButtonElement>("#previous")!;
  const next = timeline.querySelector<HTMLButtonElement>("#next")!;
  let archive: Archive | undefined;
  let pending: AbortController | undefined;
  function playing(active: boolean) {
    play.querySelector("span")!.textContent = active ? "Pause" : "Play";
    play.querySelector("path")!.setAttribute("d", active ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M6 4v16l13-8z");
  }
  const source = root.querySelector<HTMLElement>(".original-key p:last-child")!;
  const credit = source.textContent;
  let timer: number | undefined;
  function pause() {
    clearInterval(timer);
    timer = undefined;
    playing(false);
  }
  const missing = root.querySelector<HTMLElement>(".missing");
  const missingToday = missing && !missing.hidden;
  const patterns = map.querySelectorAll("pattern");
  let activeCounty: Element | undefined;
  const nodes = [...map.querySelectorAll("a")].map((a) => {
    const label = a.getAttribute("aria-label")!;
    a.onfocus = a.onmouseenter = () => {
      activeCounty = a;
      guide.textContent = a.getAttribute("aria-label");
    };
    a.onblur = a.onmouseleave = () => {
      activeCounty = undefined;
      guide.textContent = hint;
    };
    const path = a.querySelector("path")!;
    const overlay = document.createElementNS("http://www.w3.org/2000/svg", "path");
    overlay.setAttribute("d", path.getAttribute("d")!);
    overlay.style.pointerEvents = "none";
    return { a, label, path, overlay, index: -1 };
  });
  function show() {
    replay.hidden = !available.includes(select.value);
    const layer = layers.find((l) => l.id === select.value);
    const frame = archive?.frames[range.valueAsNumber];
    const week = frame?.map;
    if (frame) {
      const date = dateLabel(frame.date);
      timeline.querySelector("output")!.value = date;
      range.setAttribute("aria-valuetext", date);
      previous.disabled = range.value === range.min;
      next.disabled = range.value === range.max;
    }
    source.textContent = frame && week
      ? "U.S. Drought Monitor · " + day(frame.date) + " · County links open current reports."
      : credit;
    map.setAttribute("aria-label", layer ? layer.name + " · Texas counties" : originalLabel);
    root.querySelector<HTMLElement>(".original-key")!.hidden = !!layer;
    key.hidden = !layer;
    map.classList.toggle("thematic", !!layer || !!week);
    guide.textContent = hint;
    if (missing) missing.hidden = week ? !week.includes("?") : !missingToday;
    for (const { a, label, path, index, overlay } of nodes) {
      overlay.remove();
      const value = frame?.values?.[index];
      const v = frame && layer
        ? value == null ? null : mapValue(layer.id, value, frame.date)
        : layer?.values[a.dataset.fips!];
      path.style.fill = layer ? (v ? layer.colors[v.bin] : "var(--paper-3)") : "";
      let text = layer ? a.dataset.name + ": " + (v?.text ?? "No data") : label;
      if (week) {
        const code = week[index] ?? "?";
        path.style.fill =
          code === "?" ? "var(--paper-3)" : "var(--dm-" + (code === "-" ? "none" : code) + ")";
        if (code === "3" || code === "4") {
          overlay.setAttribute("fill", "url(#" + patterns[Number(code) - 3].id + ")");
          a.append(overlay);
        }
        text =
          a.dataset.name + ": " + (code === "?" ? "No data" : categoryName(code === "-" ? -1 : Number(code)));
      }
      a.setAttribute("aria-label", text);
      if (activeCounty === a) guide.textContent = text;
      path.querySelector("title")!.textContent = text;
    }
    if (layer) {
      const labels = [...layer.labels];
      if (frame ? frame.values?.includes(null) : Object.values(layer.values).includes(null)) labels.push("No data");
      key.querySelector("ul")!.replaceChildren(
        ...labels.map((name, i) => {
          const item = document.createElement("li"),
            swatch = document.createElement("span");
          swatch.className = "sw";
          swatch.style.background = layer.colors[i] ?? "var(--paper-3)";
          item.append(swatch, name);
          return item;
        }),
      );
      key.querySelector("p")!.textContent = frame ? historicalNote(layer.id, frame.date) : layer.note;
    }
  }
  const url = new URL(location.href);
  const initial = url.searchParams.get("layer");
  if (initial && layers.some((l) => l.id === initial)) select.value = initial;
  function refresh() {
    const url = new URL(location.href);
    const drought = select.value === "drought";
    if (drought) url.searchParams.delete("layer");
    else url.searchParams.set("layer", select.value);
    url.searchParams.delete("week");
    url.searchParams.delete("date");
    if (archive) url.searchParams.set(drought ? "week" : "date", archive.frames[range.valueAsNumber].date);
    history.replaceState(null, "", url);
    show();
  }
  function closeHistory() {
    pending?.abort();
    pending = undefined;
    pause();
    archive = undefined;
    status.textContent = "";
    timeline.hidden = true;
    replay.setAttribute("aria-expanded", "false");
    refresh();
  }
  async function openHistory(date?: string) {
    const id = select.value;
    let data = archives.get(id);
    if (!data) {
      pending = new AbortController();
      const { signal } = pending;
      status.textContent = "Loading history…";
      try {
        const response = await fetch(base + id + ".json", { signal });
        if (!response.ok) throw new Error();
        const result: Archive = await response.json();
        if (signal.aborted) return;
        if (!result.counties?.length || !(result.frames?.length > 1)) throw new Error();
        data = result;
        archives.set(id, data);
      } catch {
        if (signal.aborted) return;
        closeHistory();
        status.textContent = "History couldn’t load. Select History to try again.";
        return;
      }
      pending = undefined;
      status.textContent = "";
    }
    const index = date ? data.frames.findIndex(f => f.date === date) : data.frames.length - 1;
    if (index < 0) return closeHistory();
    archive = data;
    const positions = new Map(data.counties.map((f, i) => [f, i]));
    for (const node of nodes) node.index = positions.get(node.a.dataset.fips!) ?? -1;
    range.max = String(data.frames.length - 1);
    range.valueAsNumber = index;
    range.setAttribute("aria-label", id === "drought" ? "Weekly drought map" : select.selectedOptions[0].text + " date");
    timeline.querySelector(".extent span")!.textContent = dateLabel(data.frames[0].date);
    timeline.querySelector(".extent span:last-child")!.textContent = dateLabel(data.frames.at(-1)!.date);
    timeline.hidden = false;
    replay.setAttribute("aria-expanded", "true");
    refresh();
  }
  select.onchange = closeHistory;
  replay.onclick = () => archive || pending ? closeHistory() : openHistory();
  function move(step: number) {
    pause();
    if (step) range.stepUp(step);
    refresh();
  }
  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  range.oninput = () => move(0);
  function schedulePlayback() {
    clearInterval(timer);
    timer = window.setInterval(() => {
      range.stepUp();
      refresh();
      if (range.value === range.max) pause();
    }, 800 / Number(speed.value));
  }
  speed.onchange = () => {
    if (timer !== undefined) schedulePlayback();
  };
  play.onclick = () => {
    if (timer !== undefined) return pause();
    if (range.value === range.max) range.value = "0";
    refresh();
    playing(true);
    schedulePlayback();
  };
  window.addEventListener("pagehide", pause);
  const expand = root.querySelector<HTMLButtonElement>("#expand")!;
  expand.hidden = false;
  expand.onclick = () => {
    const big = root.classList.toggle("expanded");
    expand.querySelector("path")!.setAttribute("d", big ? "M4 4l16 16M20 4 4 20" : "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5");
    expand.querySelector("span")!.textContent = big ? "Close" : "Expand";
    expand.setAttribute("aria-pressed", String(big));
    document.body.classList.toggle("map-open", big);
    for (const sibling of document.querySelectorAll<HTMLElement>(
      ".masthead, .foot, main > :not(.overview), .overview > div",
    ))
      sibling.inert = big;
    expand.focus();
  };
  document.addEventListener("keydown", (e) => {
    if (!e.defaultPrevented && e.key === "Escape" && root.classList.contains("expanded")) expand.click();
  });
  controls.hidden = false;
  show();
  const date = url.searchParams.get(select.value === "drought" ? "week" : "date");
  if (date && !replay.hidden) void openHistory(date);
}
