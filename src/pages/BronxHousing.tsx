import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GoogleMapsOverlay } from "@deck.gl/google-maps";
import type { PickingInfo } from "@deck.gl/core";
import { importLibrary, MAP_ID } from "@/lib/googleMaps";
import {
  aggregateByArea,
  centroid,
  DATASETS,
  datasetPage,
  loadAffordable,
  loadCommunityDistricts,
  loadNeighborhoods,
  loadResidential,
  loadViolations,
  type AffordableBuilding,
  type AreaCollection,
  type AreaProps,
  type AreaStats,
  type Polygonal,
  type ResidentialBuilding,
  type ViolationBuilding,
} from "@/lib/nycOpenData";
import {
  AFFORDABLE_COLORS,
  buildLayers,
  ERA_BUCKETS,
  metricValue,
  quantileBreaks,
  RAMP_COLORS,
  SHADE_OPTIONS,
  VIOLATION_COLOR,
  type RGBA,
  type ShadeMetric,
} from "@/lib/bronxLayers";
import { Map3DView } from "@/components/Map3DView";
import { MapNotice } from "@/components/WorldMap";

/* ------------------------------------------------------------ camera */

interface Cam {
  center: google.maps.LatLngLiteral;
  zoom: number;
  tilt: number;
  heading: number;
}
const HOME: Cam = { center: { lat: 40.8448, lng: -73.8648 }, zoom: 12.4, tilt: 45, heading: 20 };

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function flyTo(map: google.maps.Map, to: Cam, ms = 1800) {
  const from: Cam = {
    center: map.getCenter()?.toJSON() ?? HOME.center,
    zoom: map.getZoom() ?? HOME.zoom,
    tilt: map.getTilt() ?? 0,
    heading: map.getHeading() ?? 0,
  };
  const dh = ((to.heading - from.heading + 540) % 360) - 180; // shortest turn
  const start = performance.now();
  const step = (now: number) => {
    const t = ease(Math.min(1, (now - start) / ms));
    map.moveCamera({
      center: {
        lat: from.center.lat + (to.center.lat - from.center.lat) * t,
        lng: from.center.lng + (to.center.lng - from.center.lng) * t,
      },
      zoom: from.zoom + (to.zoom - from.zoom) * t,
      tilt: from.tilt + (to.tilt - from.tilt) * t,
      heading: from.heading + dh * t,
    });
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ------------------------------------------------------------- types */

type LayerKey = "affordable" | "residential" | "violations" | "neighborhoods" | "districts";
type AreaFeature = GeoJSON.Feature<Polygonal, AreaProps>;
type Selection =
  | { kind: "affordable"; item: AffordableBuilding }
  | { kind: "residential"; item: ResidentialBuilding }
  | { kind: "violations"; item: ViolationBuilding }
  | { kind: "area"; item: AreaFeature };

interface Loaded {
  affordable: AffordableBuilding[];
  residential: ResidentialBuilding[];
  violations: ViolationBuilding[];
  neighborhoods: AreaCollection | null;
  districts: AreaCollection | null;
}

const LAYER_META: { key: LayerKey; label: string; source: keyof typeof DATASETS }[] = [
  { key: "affordable", label: "Affordable housing (HPD, 2014–today)", source: "affordable" },
  { key: "residential", label: "Buildings with 20+ homes (PLUTO)", source: "pluto" },
  { key: "violations", label: "Open hazardous violations (HPD Class C)", source: "violations" },
  { key: "neighborhoods", label: "Neighborhoods (2020 NTAs)", source: "ntas" },
  { key: "districts", label: "Community districts", source: "districts" },
];

const TOUR_MS = 7000;
const rgb = (c: RGBA) => `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})`;
const fmt = (n: number) => n.toLocaleString();

/* ============================================================== page */

export default function BronxHousing() {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const overlayRef = useRef<GoogleMapsOverlay | null>(null);

  const [mapError, setMapError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [data, setData] = useState<Loaded>({ affordable: [], residential: [], violations: [], neighborhoods: null, districts: null });
  const [loading, setLoading] = useState<Partial<Record<LayerKey, "loading" | "error" | "ok">>>({});
  const [loadedAt, setLoadedAt] = useState<string>("");

  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({
    affordable: true,
    residential: false,
    violations: true,
    neighborhoods: true,
    districts: false,
  });
  const [metric, setMetric] = useState<ShadeMetric>("affordableUnits");
  const [types, setTypes] = useState({ "New Construction": true, Preservation: true });
  const [minAffordable, setMinAffordable] = useState(0);
  const [minHazards, setMinHazards] = useState(5);
  const [minHomes, setMinHomes] = useState(50);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Selection | null>(null);
  const [touring, setTouring] = useState(false);
  const [tourIndex, setTourIndex] = useState(-1);
  const [show3D, setShow3D] = useState(false);

  /* -------------------------------------------------- load open data */
  useEffect(() => {
    let cancelled = false;
    const track = <T,>(key: LayerKey, p: Promise<T>, apply: (v: T) => Partial<Loaded>) => {
      setLoading((l) => ({ ...l, [key]: "loading" }));
      return p.then(
        (v) => {
          if (cancelled) return;
          setData((d) => ({ ...d, ...apply(v) }));
          setLoading((l) => ({ ...l, [key]: "ok" }));
        },
        (e) => {
          console.error(e);
          if (!cancelled) setLoading((l) => ({ ...l, [key]: "error" }));
        },
      );
    };
    Promise.all([
      track("neighborhoods", loadNeighborhoods(), (neighborhoods) => ({ neighborhoods })),
      track("districts", loadCommunityDistricts(), (districts) => ({ districts })),
      track("affordable", loadAffordable(), (affordable) => ({ affordable })),
      track("violations", loadViolations(), (violations) => ({ violations })),
      track("residential", loadResidential(20), (residential) => ({ residential })),
    ]).then(() => !cancelled && setLoadedAt(new Date().toLocaleTimeString()));
    return () => {
      cancelled = true;
    };
  }, []);

  /* --------------------------------------------- map + deck overlay */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { Map, RenderingType } = await importLibrary<google.maps.MapsLibrary>("maps");
        if (cancelled || !mapEl.current) return;
        const map = new Map(mapEl.current, {
          ...HOME,
          mapId: MAP_ID,
          renderingType: RenderingType.VECTOR,
          mapTypeId: "hybrid",
          gestureHandling: "greedy",
          streetViewControl: false,
          fullscreenControl: false,
          mapTypeControl: true,
          mapTypeControlOptions: { position: google.maps.ControlPosition.TOP_RIGHT },
        });
        const overlay = new GoogleMapsOverlay({ interleaved: true, layers: [] });
        overlay.setMap(map);
        mapRef.current = map;
        overlayRef.current = overlay;
        setMapReady(true);
      } catch (e) {
        if (!cancelled) setMapError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      overlayRef.current?.finalize();
      overlayRef.current = null;
      mapRef.current = null;
    };
  }, []);

  /* ----------------------------------------------------- derived */
  const stats = useMemo(
    () =>
      data.neighborhoods
        ? aggregateByArea(data.neighborhoods, data.affordable, data.residential, data.violations)
        : new Map<string, AreaStats>(),
    [data],
  );

  const residentialAreas = useMemo(
    () => (data.neighborhoods?.features ?? []).filter((f) => f.properties.residential),
    [data.neighborhoods],
  );

  const breaks = useMemo(
    () => quantileBreaks(residentialAreas.map((f) => metricValue(stats.get(f.properties.code), metric))),
    [residentialAreas, stats, metric],
  );

  const filtered = useMemo(
    () => ({
      affordable: data.affordable.filter(
        (b) => b.totalUnits >= minAffordable && (types[b.constructionType as keyof typeof types] ?? true),
      ),
      violations: data.violations.filter((b) => b.openClassC >= minHazards),
      residential: data.residential.filter((b) => b.units >= minHomes),
    }),
    [data, minAffordable, types, minHazards, minHomes],
  );

  const totals = useMemo(
    () => ({
      projects: filtered.affordable.length,
      affordableUnits: filtered.affordable.reduce((s, b) => s + b.totalUnits, 0),
      eli: filtered.affordable.reduce((s, b) => s + b.extremelyLow, 0),
      hazardBuildings: data.violations.length,
      hazards: data.violations.reduce((s, b) => s + b.openClassC, 0),
      bigBuildings: filtered.residential.length,
      bigUnits: filtered.residential.reduce((s, b) => s + b.units, 0),
    }),
    [filtered, data.violations],
  );

  const selectedId =
    selected?.kind === "area" ? selected.item.properties.code : selected ? selected.item.id : null;

  /* -------------------------------------------- selection + camera */
  const select = useCallback((s: Selection | null, fly = true) => {
    setSelected(s);
    const map = mapRef.current;
    if (!s || !map || !fly) return;
    if (s.kind === "area") {
      const [lng, lat] = centroid(s.item.geometry);
      flyTo(map, { center: { lat, lng }, zoom: 14.2, tilt: 55, heading: (map.getHeading() ?? 0) + 35 });
    } else {
      flyTo(map, { center: { lat: s.item.lat, lng: s.item.lng }, zoom: 17, tilt: 60, heading: (map.getHeading() ?? 0) + 25 });
    }
  }, []);

  const resetView = useCallback(() => {
    setTouring(false);
    setTourIndex(-1);
    setSelected(null);
    if (mapRef.current) flyTo(mapRef.current, HOME);
  }, []);

  /* ------------------------------------------------- push layers */
  useEffect(() => {
    overlayRef.current?.setProps({
      layers: buildLayers({
        visible,
        affordable: filtered.affordable,
        residential: filtered.residential,
        violations: filtered.violations,
        neighborhoods: data.neighborhoods,
        districts: data.districts,
        stats,
        metric,
        breaks,
        selectedId,
      }),
      getTooltip: (info: PickingInfo) => tooltip(info, stats, metric),
      onClick: (info: PickingInfo) => {
        const o = info.object as unknown;
        if (!o) return;
        const id = info.layer?.id;
        if (id === "neighborhoods") select({ kind: "area", item: o as AreaFeature }, false);
        else if (id === "affordable") select({ kind: "affordable", item: o as AffordableBuilding }, false);
        else if (id === "residential") select({ kind: "residential", item: o as ResidentialBuilding }, false);
        else if (id === "violations") select({ kind: "violations", item: o as ViolationBuilding }, false);
      },
    });
  }, [visible, filtered, data.neighborhoods, data.districts, stats, metric, breaks, selectedId, select, mapReady]);

  /* ---------------------------------------------- neighborhood tour */
  const tourIndexRef = useRef(tourIndex);
  tourIndexRef.current = tourIndex;
  useEffect(() => {
    if (!touring || !residentialAreas.length) return;
    let i = tourIndexRef.current;
    const advance = () => {
      i = (i + 1) % residentialAreas.length;
      setTourIndex(i);
      select({ kind: "area", item: residentialAreas[i] });
    };
    advance();
    const id = window.setInterval(advance, TOUR_MS);
    return () => window.clearInterval(id);
  }, [touring, residentialAreas, select]);

  /* ------------------------------------------------------- search */
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: { label: string; sub: string; sel: Selection }[] = [];
    for (const f of data.neighborhoods?.features ?? [])
      if (f.properties.name.toLowerCase().includes(q))
        out.push({ label: f.properties.name, sub: "Neighborhood", sel: { kind: "area", item: f } });
    for (const b of data.affordable)
      if (b.projectName.toLowerCase().includes(q) || b.address.toLowerCase().includes(q))
        out.push({ label: b.address, sub: `Affordable · ${b.projectName}`, sel: { kind: "affordable", item: b } });
    for (const b of data.residential)
      if (b.address.toLowerCase().includes(q) || b.owner.toLowerCase().includes(q))
        out.push({ label: b.address, sub: `${b.units} homes · built ${b.yearBuilt || "?"}`, sel: { kind: "residential", item: b } });
    for (const b of data.violations)
      if (b.address.toLowerCase().includes(q))
        out.push({ label: b.address, sub: `${b.openClassC} open hazardous violations`, sel: { kind: "violations", item: b } });
    return out.slice(0, 10);
  }, [query, data]);

  const tourArea = touring && tourIndex >= 0 ? residentialAreas[tourIndex] : null;
  const metricOpt = SHADE_OPTIONS.find((o) => o.value === metric)!;

  /* ============================================================ UI */
  return (
    <div className="flex h-[100svh] flex-col overflow-hidden md:flex-row">
      {/* ------------------------------------------------ sidebar */}
      <aside className="order-2 max-h-[52svh] w-full shrink-0 space-y-6 overflow-y-auto border-parchment/10 bg-ink p-5 text-sm md:order-1 md:max-h-none md:w-[380px] md:border-r">
        <header>
          <Link to="/" className="text-xs text-parchment/60 hover:text-gold">
            ← Heritage Immerse
          </Link>
          <h1 className="mt-2 font-serif text-3xl leading-tight">Bronx Housing in 3D</h1>
          <p className="mt-1 text-parchment/60">
            Live NYC Open Data on affordable housing, building stock and housing conditions, drawn on a tilted Google map.
          </p>
        </header>

        {/* Borough totals */}
        <section className="grid grid-cols-2 gap-2">
          <Stat label="Affordable projects" value={fmt(totals.projects)} />
          <Stat label="Affordable homes" value={fmt(totals.affordableUnits)} />
          <Stat label="Extremely-low-income" value={fmt(totals.eli)} />
          <Stat label="Open hazardous violations" value={fmt(totals.hazards)} tone="red" />
        </section>

        {/* Search */}
        <section>
          <SectionTitle>Search</SectionTitle>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Address, project, owner or neighborhood"
            className="w-full rounded-lg bg-parchment/10 px-3 py-2 outline-none placeholder:text-parchment/40 focus:ring-1 focus:ring-gold"
          />
          {results.length > 0 && (
            <ul className="mt-2 divide-y divide-parchment/10 rounded-lg border border-parchment/10">
              {results.map((r, i) => (
                <li key={i}>
                  <button
                    onClick={() => {
                      select(r.sel);
                      setQuery("");
                    }}
                    className="block w-full px-3 py-2 text-left hover:bg-parchment/5"
                  >
                    <span className="block">{r.label}</span>
                    <span className="block text-xs text-parchment/50">{r.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Layers */}
        <section>
          <SectionTitle>Layers</SectionTitle>
          <div className="space-y-2">
            {LAYER_META.map(({ key, label, source }) => (
              <label key={key} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={visible[key]}
                  onChange={() => setVisible((v) => ({ ...v, [key]: !v[key] }))}
                  className="mt-0.5 accent-[#c9a227]"
                />
                <span className="flex-1">
                  {label}
                  <span className="ml-1 text-xs text-parchment/40">
                    {loading[key] === "loading" && "loading…"}
                    {loading[key] === "error" && <span className="text-red-400">failed to load</span>}
                  </span>
                  <a
                    href={datasetPage(DATASETS[source].id)}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-[11px] text-parchment/40 hover:text-gold"
                  >
                    {DATASETS[source].agency} · {DATASETS[source].name} ↗
                  </a>
                </span>
              </label>
            ))}
          </div>
        </section>

        {/* Filters */}
        <section className="space-y-4">
          <SectionTitle>Filters</SectionTitle>
          <div className="flex gap-4">
            {(Object.keys(types) as (keyof typeof types)[]).map((t) => (
              <label key={t} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={types[t]}
                  onChange={() => setTypes((s) => ({ ...s, [t]: !s[t] }))}
                  className="accent-[#c9a227]"
                />
                <Swatch color={AFFORDABLE_COLORS[t]} /> {t}
              </label>
            ))}
          </div>
          <Range label="Affordable project size" unit="homes or more" value={minAffordable} min={0} max={300} step={10} onChange={setMinAffordable} />
          <Range label="Hazardous violations per building" unit="or more" value={minHazards} min={1} max={100} step={1} onChange={setMinHazards} />
          <Range label="Large buildings" unit="homes or more" value={minHomes} min={20} max={500} step={10} onChange={setMinHomes} />
        </section>

        {/* Choropleth */}
        <section>
          <SectionTitle>Shade neighborhoods by</SectionTitle>
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as ShadeMetric)}
            className="w-full rounded-lg bg-parchment/10 px-3 py-2 outline-none focus:ring-1 focus:ring-gold"
          >
            {SHADE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value} className="bg-ink">
                {o.label}
              </option>
            ))}
          </select>
          {metric !== "none" && breaks.length > 0 && (
            <div className="mt-2">
              <div className="flex h-2 overflow-hidden rounded">
                {RAMP_COLORS.map((c, i) => (
                  <span key={i} className="flex-1" style={{ background: rgb([c[0], c[1], c[2], 255]) }} />
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-parchment/50">
                <span>low</span>
                {breaks.map((b, i) => (
                  <span key={i}>{metricOpt.format(b)}</span>
                ))}
                <span>high</span>
              </div>
              {metric === "hazardsPer100Units" && (
                <p className="mt-1 text-[11px] text-parchment/40">
                  *Homes counted from buildings with 20+ homes only, so smaller-building areas score higher.
                </p>
              )}
            </div>
          )}
        </section>

        {/* Tour + reset */}
        <section>
          <SectionTitle>Neighborhood tour</SectionTitle>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTouring((t) => !t)}
              disabled={!residentialAreas.length}
              className={`rounded-full px-4 py-2 text-xs font-semibold ${touring ? "bg-gold text-ink" : "bg-parchment/10 hover:text-gold"}`}
            >
              {touring ? "■ Stop" : "▶ Play"}
            </button>
            <button onClick={resetView} className="rounded-full bg-parchment/10 px-4 py-2 text-xs font-semibold hover:text-gold">
              ⟲ Reset view
            </button>
            <span className="text-xs text-parchment/50">{residentialAreas.length} residential neighborhoods</span>
          </div>
        </section>

        {/* Legend */}
        <section className="space-y-1.5 text-xs text-parchment/70">
          <SectionTitle>Legend</SectionTitle>
          <p>
            <Swatch color={AFFORDABLE_COLORS["New Construction"]} /> <Swatch color={AFFORDABLE_COLORS.Preservation} /> Column
            height = affordable homes in the building
          </p>
          <p>
            <Swatch color={VIOLATION_COLOR} round /> Circle size = open Class C (immediately hazardous) violations
          </p>
          <p className="flex flex-wrap gap-x-3">
            {ERA_BUCKETS.map((b) => (
              <span key={b.label}>
                <Swatch color={b.color} round /> {b.label}
              </span>
            ))}
          </p>
        </section>

        <footer className="border-t border-parchment/10 pt-4 text-[11px] text-parchment/40">
          Data: NYC Open Data (HPD, DCP), queried live{loadedAt && ` at ${loadedAt}`}. Map: Google. Affordable housing
          covers Housing New York / Housing Our Neighbors projects started since 2014, and some addresses are withheld for
          safety.
        </footer>
      </aside>

      {/* ------------------------------------------------- map */}
      <main className="relative order-1 min-h-0 flex-1 md:order-2">
        <div ref={mapEl} className="h-full w-full" />
        {mapError && <MapNotice message={mapError} />}

        {tourArea && (
          <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-ink/85 px-4 py-3 backdrop-blur">
            <p className="text-[11px] uppercase tracking-widest text-gold">
              Tour · {tourIndex + 1}/{residentialAreas.length}
            </p>
            <p className="font-serif text-2xl">{tourArea.properties.name}</p>
          </div>
        )}

        {selected && (
          <DetailCard
            selection={selected}
            stats={stats}
            onClose={() => setSelected(null)}
            onFly={() => select(selected)}
            on3D={() => setShow3D(true)}
          />
        )}

        {show3D && selected && selected.kind !== "area" && (
          <div className="absolute inset-0 z-20 bg-ink/80 p-4 backdrop-blur md:p-10">
            <div className="relative h-full overflow-hidden rounded-2xl border border-gold/30">
              <Map3DView
                site={{ slug: selected.item.id, lat: selected.item.lat, lng: selected.item.lng }}
                pose={{ range: 320, tilt: 65, heading: 30 }}
                orbit
                className="h-full w-full"
              />
              <button
                onClick={() => setShow3D(false)}
                className="absolute right-4 top-4 rounded-full bg-ink/80 px-4 py-2 text-xs font-semibold text-parchment hover:text-gold"
              >
                ✕ Close 3D
              </button>
              <p className="pointer-events-none absolute left-4 top-4 rounded-lg bg-ink/80 px-3 py-2 font-serif text-lg">
                {selected.item.address}
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/* ========================================================= helpers */

function tooltip({ object, layer }: PickingInfo, stats: Map<string, AreaStats>, metric: ShadeMetric) {
  if (!object || !layer) return null;
  const style = {
    background: "rgba(15,13,10,0.92)",
    color: "#f3ead8",
    borderRadius: "10px",
    padding: "8px 10px",
    fontSize: "12px",
    maxWidth: "260px",
  };
  const o = object as Record<string, unknown>;
  switch (layer.id) {
    case "affordable": {
      const b = o as unknown as AffordableBuilding;
      return { html: `<b>${esc(b.address)}</b><br/>${esc(b.projectName)}<br/>${b.totalUnits} affordable homes · ${esc(b.constructionType)}`, style };
    }
    case "residential": {
      const b = o as unknown as ResidentialBuilding;
      return { html: `<b>${esc(b.address)}</b><br/>${b.units} homes · ${b.floors} floors · built ${b.yearBuilt || "?"}`, style };
    }
    case "violations": {
      const b = o as unknown as ViolationBuilding;
      return { html: `<b>${esc(b.address)}</b><br/>${b.openClassC} open hazardous violations`, style };
    }
    case "neighborhoods": {
      const f = o as unknown as AreaFeature;
      const opt = SHADE_OPTIONS.find((x) => x.value === metric)!;
      const v = metric === "none" ? "" : `<br/>${opt.label}: ${opt.format(metricValue(stats.get(f.properties.code), metric))}`;
      return { html: `<b>${esc(f.properties.name)}</b>${v}`, style };
    }
  }
  return null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function DetailCard({
  selection,
  stats,
  onClose,
  onFly,
  on3D,
}: {
  selection: Selection;
  stats: Map<string, AreaStats>;
  onClose: () => void;
  onFly: () => void;
  on3D: () => void;
}) {
  let title = "";
  let kicker = "";
  let rows: [string, string][] = [];
  let bbl: string | undefined;

  if (selection.kind === "area") {
    const p = selection.item.properties;
    const s = stats.get(p.code);
    kicker = `Neighborhood · ${p.code}`;
    title = p.name;
    rows = s
      ? [
          ["Affordable projects", fmt(s.affordableProjects)],
          ["Affordable homes", fmt(s.affordableUnits)],
          ["Extremely-low-income homes", fmt(s.extremelyLowUnits)],
          ["Buildings with 20+ homes", fmt(s.largeBuildings)],
          ["Homes in those buildings", fmt(s.residentialUnits)],
          ["Median year built", s.medianYearBuilt ? String(s.medianYearBuilt) : "—"],
          ["Open hazardous violations", fmt(s.hazardousViolations)],
          ["Buildings with hazards", fmt(s.buildingsWithHazards)],
        ]
      : [];
    if (!p.residential) rows.unshift(["Type", "Park, cemetery or other non-residential area"]);
  } else if (selection.kind === "affordable") {
    const b = selection.item;
    kicker = `Affordable housing · ${b.constructionType}`;
    title = b.address;
    bbl = b.bbl;
    rows = [
      ["Project", b.projectName],
      ["Affordable homes", fmt(b.totalUnits)],
      ["Extremely low income", fmt(b.extremelyLow)],
      ["Very low income", fmt(b.veryLow)],
      ["Low income", fmt(b.low)],
      ["Moderate / middle", `${fmt(b.moderate)} / ${fmt(b.middle)}`],
      ["Project start", b.startDate ?? "—"],
      ["Building completed", b.completionDate ?? "In progress"],
    ];
  } else if (selection.kind === "residential") {
    const b = selection.item;
    kicker = `Building · class ${b.buildingClass}`;
    title = b.address;
    bbl = b.id;
    rows = [
      ["Homes", fmt(b.units)],
      ["Floors", String(b.floors || "—")],
      ["Year built", String(b.yearBuilt || "—")],
      ["Owner of record", b.owner || "—"],
    ];
  } else {
    const b = selection.item;
    kicker = "HPD housing conditions";
    title = b.address;
    bbl = b.id;
    rows = [
      ["Open Class C violations", fmt(b.openClassC)],
      ["Neighborhood (HPD)", b.nta || "—"],
    ];
  }

  const zola = bbl && /^\d{10}/.test(bbl) ? `https://zola.planning.nyc.gov/l/lot/${bbl[0]}/${Number(bbl.slice(1, 6))}/${Number(bbl.slice(6, 10))}` : null;

  return (
    <div className="absolute bottom-4 right-4 z-10 w-[min(360px,calc(100%-2rem))] rounded-2xl border border-gold/30 bg-ink/90 p-5 shadow-2xl backdrop-blur">
      <button onClick={onClose} className="absolute right-3 top-3 text-parchment/50 hover:text-gold" aria-label="Close">
        ✕
      </button>
      <p className="text-[11px] uppercase tracking-widest text-gold">{kicker}</p>
      <h2 className="mt-1 pr-6 font-serif text-2xl leading-tight">{title}</h2>
      <dl className="mt-3 space-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-parchment/55">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={onFly} className="rounded-full bg-parchment/10 px-3 py-1.5 text-xs font-semibold hover:text-gold">
          ⌖ Fly here
        </button>
        {selection.kind !== "area" && (
          <button onClick={on3D} className="rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-ink hover:brightness-110">
            ◈ Photorealistic 3D
          </button>
        )}
        {zola && (
          <a href={zola} target="_blank" rel="noreferrer" className="rounded-full bg-parchment/10 px-3 py-1.5 text-xs font-semibold hover:text-gold">
            Zoning (ZoLa) ↗
          </a>
        )}
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">{children}</h3>;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "red" }) {
  return (
    <div className="rounded-xl border border-parchment/10 bg-parchment/[0.04] p-3">
      <p className={`font-serif text-2xl ${tone === "red" ? "text-red-400" : "text-parchment"}`}>{value === "0" ? "…" : value}</p>
      <p className="text-[11px] text-parchment/55">{label}</p>
    </div>
  );
}

function Swatch({ color, round }: { color: RGBA; round?: boolean }) {
  return (
    <span
      className={`inline-block h-2.5 w-2.5 align-middle ${round ? "rounded-full" : "rounded-sm"}`}
      style={{ background: rgb([color[0], color[1], color[2], 255]) }}
    />
  );
}

function Range(props: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-parchment/70">
        <span>{props.label}</span>
        <span className="text-gold">
          {props.value} {props.unit}
        </span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full accent-[#c9a227]"
      />
    </label>
  );
}
