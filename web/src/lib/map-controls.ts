import type { mapLayers } from "./layers";
import { categoryName, day } from "./format";
import type { StoryData } from "./types";
const controls = document.querySelector<HTMLElement>(".layers");
if (controls) {
  const layers: ReturnType<typeof mapLayers> = JSON.parse(controls.dataset.layers!);
  const root = controls.closest("section")!;
  const map = root.querySelector("svg")!;
  const title = root.querySelector("h2")!;
  const original = title.textContent!;
  const originalLabel = map.getAttribute("aria-label")!;
  const select = controls.querySelector("select")!;
  const guide = root.querySelector("p")!;
  const hint = guide.textContent;
  const key = root.querySelector<HTMLElement>(".layer-key")!;
  const timeline = root.querySelector<HTMLElement>("#timeline");
  const replay = root.querySelector<HTMLButtonElement>("#replay");
  const archive: StoryData["drought"] = JSON.parse(timeline?.dataset.history ?? "null");
  const range = timeline?.querySelector("input");
  const play = timeline?.querySelector("button");
  const source = root.querySelector<HTMLElement>(".original-key p:last-child")!;
  const credit = source.textContent;
  let timer: number | undefined;
  function pause() {
    clearInterval(timer);
    timer = undefined;
    if (play) play.textContent = "Play";
  }
  const missing = root.querySelector<HTMLElement>(".missing");
  const missingToday = missing && !missing.hidden;
  const patterns = map.querySelectorAll("pattern");
  const nodes = [...map.querySelectorAll("a")].map((a) => {
    const label = a.getAttribute("aria-label")!;
    a.onfocus = a.onmouseenter = () => {
      guide.textContent = a.getAttribute("aria-label");
    };
    a.onblur = a.onmouseleave = () => {
      guide.textContent = hint;
    };
    const path = a.querySelector("path")!;
    const overlay = document.createElementNS("http://www.w3.org/2000/svg", "path");
    overlay.setAttribute("d", path.getAttribute("d")!);
    overlay.style.pointerEvents = "none";
    return { a, label, path, overlay, index: archive?.counties?.indexOf(a.dataset.fips!) ?? -1 };
  });
  function show() {
    const layer = layers.find((l) => l.id === select.value);
    const week = timeline && !timeline.hidden && range ? archive?.weeks[range.valueAsNumber] : null;
    if (week && range && timeline) {
      const date = day(week.date);
      timeline.querySelector("output")!.value = date;
      range.setAttribute("aria-valuetext", date);
    }
    source.textContent = week
      ? "U.S. Drought Monitor · " + day(week.date) + " · County links open current reports."
      : credit;
    title.textContent = layer ? layer.name + " · Texas counties" : original;
    map.setAttribute("aria-label", layer ? title.textContent! : originalLabel);
    root.querySelector<HTMLElement>(".original-key")!.hidden = !!layer;
    key.hidden = !layer;
    map.classList.toggle("thematic", !!layer || !!week);
    guide.textContent = hint;
    if (missing) missing.hidden = week ? !week.map.includes("?") : !missingToday;
    for (const { a, label, path, index, overlay } of nodes) {
      overlay.remove();
      const v = layer?.values[a.dataset.fips!];
      path.style.fill = layer ? (v ? layer.colors[v.bin] : "var(--paper-3)") : "";
      let text = layer ? a.dataset.name + ": " + (v?.text ?? "No data") : label;
      if (week) {
        const code = week.map[index] ?? "?";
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
      path.querySelector("title")!.textContent = text;
    }
    if (layer) {
      const labels = [...layer.labels];
      if (Object.values(layer.values).includes(null)) labels.push("No data");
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
      key.querySelector("p")!.textContent = layer.note;
    }
  }
  const url = new URL(location.href);
  const initial = url.searchParams.get("layer");
  if (initial && layers.some((l) => l.id === initial)) select.value = initial;
  function refresh() {
    const next = new URL(location.href);
    if (select.value === "drought") next.searchParams.delete("layer");
    else next.searchParams.set("layer", select.value);
    if (range && timeline && !timeline.hidden && archive)
      next.searchParams.set("week", archive.weeks[range.valueAsNumber].date);
    else next.searchParams.delete("week");
    history.replaceState(null, "", next);
    show();
  }
  select.onchange = () => {
    pause();
    if (timeline) timeline.hidden = true;
    replay?.setAttribute("aria-expanded", "false");
    refresh();
  };
  if (timeline && replay && archive && range && play) {
    const initialWeek = archive.weeks.findIndex((w) => w.date === url.searchParams.get("week"));
    if (initialWeek >= 0 && select.value === "drought") {
      range.valueAsNumber = initialWeek;
      timeline.hidden = false;
      replay.setAttribute("aria-expanded", "true");
    }
    replay.onclick = () => {
      pause();
      select.value = "drought";
      timeline.hidden = !timeline.hidden;
      replay.setAttribute("aria-expanded", String(!timeline.hidden));
      refresh();
    };
    range.oninput = () => {
      pause();
      refresh();
    };
    play.onclick = () => {
      if (timer !== undefined) return pause();
      if (range.value === range.max) range.value = "0";
      refresh();
      play.textContent = "Pause";
      timer = window.setInterval(() => {
        range.stepUp();
        refresh();
        if (range.value === range.max) pause();
      }, 550);
    };
    window.addEventListener("pagehide", pause);
  }
  const expand = controls.querySelector<HTMLButtonElement>("#expand")!;
  expand.onclick = () => {
    const big = root.classList.toggle("expanded");
    expand.textContent = big ? "Close" : "Expand";
    expand.setAttribute("aria-pressed", String(big));
    document.body.classList.toggle("map-open", big);
    for (const sibling of document.querySelectorAll<HTMLElement>(
      ".masthead, .foot, main > :not(.overview), .overview > div",
    ))
      sibling.inert = big;
    expand.focus();
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && root.classList.contains("expanded")) expand.click();
  });
  controls.hidden = false;
  show();
}
