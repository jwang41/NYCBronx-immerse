import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GoogleMapsOverlay } from "@deck.gl/google-maps";
import type { PickingInfo } from "@deck.gl/core";
import { importLibrary, MAP_ID } from "@/lib/googleMaps";
import {
  aggregateByArea,
  centroid,
  containsPoint,
  DATASETS,
  datasetPage,
  loadAffordable,
  loadCommunityDistricts,
  loadFacilities,
  loadHeat,
  loadLandmarks,
  loadNeighborhoods,
  loadParks,
  loadResidential,
  loadViolations,
  loadPedCrashes,
  loadCrossings,
  loadWalkLines,
  loadNonprofits,
  addWalkStats,
  inAreas,
  nearest,
  within,
  walkMinutes,
  TEN_MIN_WALK_M,
  type AffordableBuilding,
  type AreaCollection,
  type AreaProps,
  type AreaStats,
  type Crossing,
  type CrossingType,
  type Facility,
  type HeatProps,
  type Landmark,
  type Nonprofit,
  type NonprofitMeta,
  type ParkProps,
  type PedCrash,
  type Polygonal,
  type ResidentialBuilding,
  type ViolationBuilding,
  type WalkLineProps,
  type WalkLines,
} from "@/lib/nycOpenData";
import {
  AFFORDABLE_COLORS,
  ALL_FACILITY_GROUPS,
  buildLayers,
  CATEGORIES,
  categoryOf,
  CRASH_COLOR,
  CROSSING_TYPES,
  crossingColor,
  DEATH_COLOR,
  ERA_BUCKETS,
  HEAT_COLORS,
  LANDMARK_RING,
  foundationLabel,
  metricValue,
  NONPROFIT_CATEGORIES,
  nonprofitCategoryOf,
  nteeLabel,
  PARK_FILL,
  PRIORITY_COLOR,
  quantileBreaks,
  RAMP_COLORS,
  SHADE_OPTIONS,
  VIOLATION_COLOR,
  WALK_LINE_STYLE,
  type LayerKey,
  type RGBA,
  type ShadeMetric,
} from "@/lib/bronxLayers";
import { buildKml, buildShotList, download, googleEarthUrl, type ExportPoint, type ShotStop } from "@/lib/earthExport";
import { Map3DView } from "@/components/Map3DView";
import { MapNotice } from "@/components/WorldMap";
import { storySlug } from "@/lib/bronxStories";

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

type AreaFeature = GeoJSON.Feature<Polygonal, AreaProps>;
type ParkFeature = GeoJSON.Feature<Polygonal, ParkProps>;
type HeatFeature = GeoJSON.Feature<Polygonal, HeatProps>;

type Selection =
  | { kind: "affordable"; item: AffordableBuilding }
  | { kind: "residential"; item: ResidentialBuilding }
  | { kind: "violations"; item: ViolationBuilding }
  | { kind: "facility"; item: Facility }
  | { kind: "nonprofit"; item: Nonprofit }
  | { kind: "landmark"; item: Landmark }
  | { kind: "area"; item: AreaFeature }
  | { kind: "park"; item: ParkFeature }
  | { kind: "heat"; item: HeatFeature }
  | { kind: "crash"; item: PedCrash }
  | { kind: "crossing"; item: Crossing }
  | { kind: "walkLine"; item: WalkLineFeature };

type WalkLineFeature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, WalkLineProps>;

interface Loaded {
  crashes: PedCrash[];
  crossings: Crossing[];
  walkLines: WalkLines | null;
  affordable: AffordableBuilding[];
  residential: ResidentialBuilding[];
  violations: ViolationBuilding[];
  facilities: Facility[];
  nonprofits: Nonprofit[];
  nonprofitMeta: NonprofitMeta | null;
  landmarks: Landmark[];
  parks: GeoJSON.FeatureCollection<Polygonal, ParkProps> | null;
  heat: GeoJSON.FeatureCollection<Polygonal, HeatProps> | null;
  neighborhoods: AreaCollection | null;
  districts: AreaCollection | null;
}

const PLACE_LAYERS: { key: LayerKey; label: string; source: keyof typeof DATASETS }[] = [
  { key: "nonprofits", label: "Nonprofits (IRS 501(c)(3))", source: "nonprofits" },
  { key: "facilities", label: "Community service sites", source: "facilities" },
  { key: "landmarks", label: "Landmarks (LPC)", source: "landmarks" },
  { key: "parks", label: "Parks", source: "parks" },
  { key: "neighborhoods", label: "Neighborhoods (2020 NTAs)", source: "ntas" },
  { key: "districts", label: "Community districts", source: "districts" },
  { key: "heat", label: "ZIP codes by heat vulnerability", source: "heat" },
];
const HOUSING_LAYERS: { key: LayerKey; label: string; source: keyof typeof DATASETS }[] = [
  { key: "affordable", label: "Affordable housing (2014–today)", source: "affordable" },
  { key: "residential", label: "Buildings with 20+ homes", source: "pluto" },
  { key: "violations", label: "Open hazardous violations (Class C)", source: "violations" },
];
const WALK_LAYERS: { key: LayerKey; label: string; source: keyof typeof DATASETS }[] = [
  { key: "pedCrashes", label: "Pedestrians injured or killed (2 yrs)", source: "crashes" },
  { key: "crossings", label: "Safer crossings & plazas", source: "aps" },
  { key: "visionZero", label: "Vision Zero priority streets", source: "priorityX" },
  { key: "pedDemand", label: "Busiest walking streets", source: "pedDemand" },
  { key: "walkRoutes", label: "Open Streets & park trails", source: "openStreets" },
];

/** Walk-access snapshot around a point (used on every info card). */
interface WalkSummary {
  library: { name: string; minutes: number } | null;
  school: { name: string; minutes: number } | null;
  landmark: { name: string; minutes: number } | null;
  librariesNear: number;
  schoolsNear: number;
  landmarksNear: number;
  saferCrossings: number;
  priorityIntersections: number;
  pedInjured: number;
  pedKilled: number;
}

type Operator = "all" | "Non-public" | "Public";

const TOUR_MS = 7000;
const rgb = (c: RGBA, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const fmt = (n: number) => n.toLocaleString();
const itemId = (s: Selection): string =>
  s.kind === "area"
    ? s.item.properties.code
    : s.kind === "park"
      ? s.item.properties.propNum
      : s.kind === "heat"
        ? s.item.properties.zip
        : s.kind === "walkLine"
          ? `${s.item.properties.type}:${s.item.properties.name}`
          : s.item.id;

/* ============================================================== page */

export default function BronxHousing() {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const overlayRef = useRef<GoogleMapsOverlay | null>(null);

  const [mapError, setMapError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [data, setData] = useState<Loaded>({
    crashes: [],
    crossings: [],
    walkLines: null,
    affordable: [],
    residential: [],
    violations: [],
    facilities: [],
    nonprofits: [],
    nonprofitMeta: null,
    landmarks: [],
    parks: null,
    heat: null,
    neighborhoods: null,
    districts: null,
  });
  const [loading, setLoading] = useState<Partial<Record<LayerKey, "loading" | "error" | "ok">>>({});
  const [loadedAt, setLoadedAt] = useState("");

  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({
    nonprofits: true,
    facilities: true,
    landmarks: true,
    parks: true,
    neighborhoods: true,
    districts: false,
    heat: false,
    affordable: true,
    residential: false,
    violations: false,
    pedCrashes: false,
    crossings: false,
    visionZero: false,
    pedDemand: false,
    walkRoutes: false,
  });
  const [crossingOn, setCrossingOn] = useState<Record<CrossingType, boolean>>({
    aps: true,
    lpi: true,
    barnes: true,
    plaza: true,
    priority: true,
  });
  const [categoryOn, setCategoryOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CATEGORIES.map((c) => [c.key, true])),
  );
  const [nonprofitOn, setNonprofitOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NONPROFIT_CATEGORIES.map((c) => [c.key, true])),
  );
  const [operator, setOperator] = useState<Operator>("all");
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
      track("landmarks", loadLandmarks(), (landmarks) => ({ landmarks })),
      track("parks", loadParks(), (parks) => ({ parks })),
      track("heat", loadHeat(), (heat) => ({ heat })),
      track("facilities", loadFacilities(ALL_FACILITY_GROUPS), (facilities) => ({ facilities })),
      track("nonprofits", loadNonprofits(), ({ items, meta }) => ({ nonprofits: items, nonprofitMeta: meta })),
      track("affordable", loadAffordable(), (affordable) => ({ affordable })),
      track("violations", loadViolations(), (violations) => ({ violations })),
      track("residential", loadResidential(20), (residential) => ({ residential })),
      track("pedCrashes", loadPedCrashes(730), (crashes) => ({ crashes })),
      track("crossings", loadCrossings(), (crossings) => ({ crossings })),
      track("pedDemand", loadWalkLines(), (walkLines) => ({ walkLines })),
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
  const libraries = useMemo(() => data.facilities.filter((f) => f.group === "LIBRARIES"), [data.facilities]);
  const schools = useMemo(() => data.facilities.filter((f) => f.group === "SCHOOLS (K-12)"), [data.facilities]);

  // Some pedestrian datasets have no borough field and come from a bounding box: keep only points/lines in the Bronx.
  const bronxCrossings = useMemo(
    () =>
      data.neighborhoods
        ? data.crossings.filter((c) => (c.type === "lpi" || c.type === "priority" ? inAreas(data.neighborhoods!, c.lng, c.lat) : true))
        : data.crossings.filter((c) => c.type !== "lpi" && c.type !== "priority"),
    [data.crossings, data.neighborhoods],
  );
  const bronxWalkLines = useMemo<WalkLines | null>(() => {
    if (!data.walkLines || !data.neighborhoods) return null;
    const first = (g: WalkLineFeature["geometry"]) => (g.type === "LineString" ? g.coordinates[0] : g.coordinates[0]?.[0]);
    return {
      ...data.walkLines,
      features: data.walkLines.features.filter((f) => {
        if (f.properties.type !== "corridor") return true;
        const p = first(f.geometry);
        return p ? inAreas(data.neighborhoods!, p[0], p[1]) : false;
      }),
    };
  }, [data.walkLines, data.neighborhoods]);

  const stats = useMemo(() => {
    if (!data.neighborhoods) return new Map<string, AreaStats>();
    const s = aggregateByArea(data.neighborhoods, data.affordable, data.residential, data.violations);
    return addWalkStats(s, data.neighborhoods, data.crashes, data.affordable, libraries);
  }, [data.neighborhoods, data.affordable, data.residential, data.violations, data.crashes, libraries]);

  const walkSummary = useCallback(
    (lat: number, lng: number): WalkSummary => {
      const near = <T extends { name: string; lat: number; lng: number }>(list: T[]) => {
        const n = nearest(list, lat, lng);
        return n ? { name: n.item.name, minutes: walkMinutes(n.metres) } : null;
      };
      const crashesNear = within(data.crashes, lat, lng, TEN_MIN_WALK_M);
      const crossingsNear = within(bronxCrossings, lat, lng, TEN_MIN_WALK_M);
      return {
        library: near(libraries),
        school: near(schools),
        landmark: near(data.landmarks),
        librariesNear: within(libraries, lat, lng, TEN_MIN_WALK_M).length,
        schoolsNear: within(schools, lat, lng, TEN_MIN_WALK_M).length,
        landmarksNear: within(data.landmarks, lat, lng, TEN_MIN_WALK_M).length,
        saferCrossings: crossingsNear.filter((c) => c.type !== "priority").length,
        priorityIntersections: crossingsNear.filter((c) => c.type === "priority").length,
        pedInjured: crashesNear.reduce((s, c) => s + c.injured, 0),
        pedKilled: crashesNear.reduce((s, c) => s + c.killed, 0),
      };
    },
    [data.crashes, data.landmarks, bronxCrossings, libraries, schools],
  );

  const ntaName = useMemo(
    () => new Map((data.neighborhoods?.features ?? []).map((f) => [f.properties.code, f.properties.name])),
    [data.neighborhoods],
  );

  const residentialAreas = useMemo(
    () => (data.neighborhoods?.features ?? []).filter((f) => f.properties.residential),
    [data.neighborhoods],
  );

  const breaks = useMemo(
    () => quantileBreaks(residentialAreas.map((f) => metricValue(stats.get(f.properties.code), metric))),
    [residentialAreas, stats, metric],
  );

  const operatorFacilities = useMemo(
    () => (operator === "all" ? data.facilities : data.facilities.filter((f) => f.operatorType === operator)),
    [data.facilities, operator],
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of operatorFacilities) {
      const c = categoryOf(f);
      if (c) counts.set(c.key, (counts.get(c.key) ?? 0) + 1);
    }
    return counts;
  }, [operatorFacilities]);

  const nonprofitCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of data.nonprofits) {
      const k = nonprofitCategoryOf(n).key;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return counts;
  }, [data.nonprofits]);

  const filtered = useMemo(
    () => ({
      nonprofits: data.nonprofits.filter((n) => nonprofitOn[nonprofitCategoryOf(n).key]),
      facilities: operatorFacilities.filter((f) => categoryOn[categoryOf(f)?.key ?? ""]),
      affordable: data.affordable.filter(
        (b) => b.totalUnits >= minAffordable && (types[b.constructionType as keyof typeof types] ?? true),
      ),
      violations: data.violations.filter((b) => b.openClassC >= minHazards),
      residential: data.residential.filter((b) => b.units >= minHomes),
    }),
    [data.nonprofits, nonprofitOn, operatorFacilities, categoryOn, data.affordable, data.violations, data.residential, minAffordable, types, minHazards, minHomes],
  );

  const totals = useMemo(
    () => ({
      projects: filtered.affordable.length,
      affordableUnits: filtered.affordable.reduce((s, b) => s + b.totalUnits, 0),
      hazards: data.violations.reduce((s, b) => s + b.openClassC, 0),
      sites: filtered.facilities.length,
      pedInjured: data.crashes.reduce((s, c) => s + c.injured, 0),
      pedKilled: data.crashes.reduce((s, c) => s + c.killed, 0),
      libraries: libraries.length,
    }),
    [filtered, data.violations, data.crashes, libraries],
  );

  const shownCrossings = useMemo(() => bronxCrossings.filter((c) => crossingOn[c.type]), [bronxCrossings, crossingOn]);
  const crossingCounts = useMemo(() => {
    const m = new Map<CrossingType, number>();
    for (const c of bronxCrossings) m.set(c.type, (m.get(c.type) ?? 0) + 1);
    return m;
  }, [bronxCrossings]);
  const walkLineCount = (t: WalkLineProps["type"]) => bronxWalkLines?.features.filter((f) => f.properties.type === t).length;

  const layerCount: Partial<Record<LayerKey, number>> = {
    nonprofits: filtered.nonprofits.length,
    facilities: filtered.facilities.length,
    landmarks: data.landmarks.length,
    parks: data.parks?.features.length,
    neighborhoods: data.neighborhoods?.features.length,
    districts: data.districts?.features.length,
    heat: data.heat?.features.length,
    affordable: filtered.affordable.length,
    residential: filtered.residential.length,
    violations: filtered.violations.length,
    pedCrashes: data.crashes.length,
    crossings: bronxCrossings.filter((c) => c.type !== "priority").length,
    visionZero: (crossingCounts.get("priority") ?? 0) + (walkLineCount("corridor") ?? 0),
    pedDemand: walkLineCount("demand"),
    walkRoutes: bronxWalkLines ? (walkLineCount("openStreet") ?? 0) + (walkLineCount("trail") ?? 0) : undefined,
  };

  const selectedId = selected ? itemId(selected) : null;

  /** The residential neighborhood a selection belongs to, for its "Immerse" story link. */
  const storyFor = (s: Selection): { slug: string; name: string } | undefined => {
    const areas = data.neighborhoods?.features ?? [];
    let area: AreaFeature | undefined;
    if (s.kind === "area") area = s.item;
    else if ("nta" in s.item && s.item.nta) {
      const code = s.item.nta;
      area = areas.find((f) => f.properties.code === code);
    } else {
      const p = pointOf(s);
      area = areas.find((f) => containsPoint(f.geometry, [p.lng, p.lat]));
    }
    return area?.properties.residential ? { slug: storySlug(area.properties.name), name: area.properties.name } : undefined;
  };
  const selectedPoint = selected && selected.kind !== "area" && selected.kind !== "heat" ? pointOf(selected) : null;

  /* -------------------------------------------- selection + camera */
  const select = useCallback((s: Selection | null, fly = true) => {
    setSelected(s);
    setShow3D(false);
    const map = mapRef.current;
    if (!s || !map || !fly) return;
    const heading = (map.getHeading() ?? 0) + 30;
    const center = pointOf(s);
    if (s.kind === "area" || s.kind === "park" || s.kind === "heat") {
      flyTo(map, { center, zoom: s.kind === "park" ? 15.5 : 14.2, tilt: 55, heading });
    } else {
      flyTo(map, { center, zoom: s.kind === "walkLine" ? 16 : 16.5, tilt: 60, heading });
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
        facilities: filtered.facilities,
        nonprofits: filtered.nonprofits,
        landmarks: data.landmarks,
        parks: data.parks,
        heat: data.heat,
        neighborhoods: data.neighborhoods,
        districts: data.districts,
        crashes: data.crashes,
        crossings: shownCrossings,
        walkLines: bronxWalkLines,
        walkRing: selectedPoint ? { ...selectedPoint, radius: TEN_MIN_WALK_M } : null,
        stats,
        metric,
        breaks,
        selectedId,
      }),
      getTooltip: (info: PickingInfo) => tooltip(info, stats, metric),
      onClick: (info: PickingInfo) => {
        const o = info.object as never;
        if (!o) return;
        const kinds: Record<string, Selection["kind"]> = {
          neighborhoods: "area",
          affordable: "affordable",
          residential: "residential",
          violations: "violations",
          facilities: "facility",
          nonprofits: "nonprofit",
          landmarks: "landmark",
          parks: "park",
          heat: "heat",
          pedCrashes: "crash",
          crossings: "crossing",
          walkLines: "walkLine",
        };
        const kind = kinds[info.layer?.id ?? ""];
        if (kind) select({ kind, item: o } as Selection, false);
      },
    });
  }, [visible, filtered, data, stats, metric, breaks, selectedId, select, mapReady, shownCrossings, bronxWalkLines]);

  /* ------------------------------------- low-income walk-access preset */
  const walkAccessPreset = () => {
    setVisible((v) => ({
      ...v,
      affordable: true,
      facilities: true,
      landmarks: true,
      parks: true,
      neighborhoods: true,
      crossings: true,
      visionZero: true,
      pedCrashes: true,
      pedDemand: false,
      walkRoutes: true,
      residential: false,
      violations: false,
      heat: false,
    }));
    setCategoryOn(Object.fromEntries(CATEGORIES.map((c) => [c.key, ["schools", "culture", "adult", "historic"].includes(c.key)])));
    setMetric("libraryWalkMin");
    setTypes({ "New Construction": true, Preservation: true });
    setMinAffordable(0);
  };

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
    const has = (...s: string[]) => s.some((x) => x.toLowerCase().includes(q));
    for (const f of data.neighborhoods?.features ?? [])
      if (has(f.properties.name)) out.push({ label: f.properties.name, sub: "Neighborhood", sel: { kind: "area", item: f } });
    for (const l of data.landmarks)
      if (has(l.name, l.address, l.alsoKnownAs)) out.push({ label: l.name, sub: `Landmark · ${l.address}`, sel: { kind: "landmark", item: l } });
    for (const p of data.parks?.features ?? [])
      if (has(p.properties.name)) out.push({ label: p.properties.name, sub: `Park · ${p.properties.acres.toFixed(1)} acres`, sel: { kind: "park", item: p } });
    for (const f of data.facilities)
      if (has(f.name, f.address)) out.push({ label: f.name, sub: `${categoryOf(f)?.label ?? f.group} · ${f.address}`, sel: { kind: "facility", item: f } });
    for (const n of data.nonprofits)
      if (has(n.name, n.address, n.ein))
        out.push({ label: n.name, sub: `Nonprofit · ${nonprofitCategoryOf(n).label} · ${n.address}`, sel: { kind: "nonprofit", item: n } });
    for (const b of data.affordable)
      if (has(b.projectName, b.address)) out.push({ label: b.address, sub: `Affordable · ${b.projectName}`, sel: { kind: "affordable", item: b } });
    for (const b of data.residential)
      if (has(b.address, b.owner)) out.push({ label: b.address, sub: `${b.units} homes · built ${b.yearBuilt || "?"}`, sel: { kind: "residential", item: b } });
    for (const c of bronxCrossings)
      if ((c.type === "plaza" || c.type === "priority") && has(c.name))
        out.push({ label: c.name, sub: c.type === "plaza" ? "Pedestrian plaza" : "Vision Zero priority intersection", sel: { kind: "crossing", item: c } });
    for (const f of bronxWalkLines?.features ?? [])
      if (f.properties.type === "openStreet" && has(f.properties.name, f.properties.detail))
        out.push({ label: f.properties.name, sub: `Open Street · ${f.properties.detail}`, sel: { kind: "walkLine", item: f } });
    return out.slice(0, 12);
  }, [query, data, bronxCrossings, bronxWalkLines]);

  /* ------------------------------------------------------- export */
  const exportKml = () => {
    const pts: ExportPoint[] = [];
    if (visible.landmarks)
      for (const l of data.landmarks)
        pts.push({ name: l.name, layer: "Landmarks (LPC)", lat: l.lat, lng: l.lng, color: LANDMARK_RING, description: `${l.address} · designated ${l.designated} (${l.lpNumber})` });
    if (visible.facilities)
      for (const f of filtered.facilities) {
        const c = categoryOf(f);
        pts.push({ name: f.name, layer: c?.label ?? "Community sites", lat: f.lat, lng: f.lng, color: c?.color ?? [200, 200, 200, 255], description: `${f.type} · ${f.address}` });
      }
    if (visible.nonprofits)
      for (const n of filtered.nonprofits) {
        const c = nonprofitCategoryOf(n);
        pts.push({ name: n.name, layer: `Nonprofits – ${c.label}`, lat: n.lat, lng: n.lng, color: c.color, description: `${n.address} · EIN ${n.ein} · ${nteeLabel(n.ntee)}` });
      }
    if (visible.affordable)
      for (const b of filtered.affordable)
        pts.push({ name: b.address, layer: `Affordable housing – ${b.constructionType}`, lat: b.lat, lng: b.lng, color: AFFORDABLE_COLORS[b.constructionType] ?? [200, 200, 200, 255], description: `${b.projectName} · ${b.totalUnits} affordable homes` });
    if (visible.violations)
      for (const b of filtered.violations)
        pts.push({ name: b.address, layer: "Open hazardous violations", lat: b.lat, lng: b.lng, color: VIOLATION_COLOR, description: `${b.openClassC} open Class C violations` });
    for (const c of shownCrossings)
      if (c.type === "priority" ? visible.visionZero : visible.crossings)
        pts.push({
          name: c.name,
          layer: c.type === "priority" ? "Vision Zero priority intersections" : CROSSING_TYPES.find((t) => t.type === c.type)!.label,
          lat: c.lat,
          lng: c.lng,
          color: c.type === "priority" ? PRIORITY_COLOR : crossingColor(c.type),
          description: c.detail,
        });
    if (visible.pedCrashes)
      for (const c of data.crashes)
        pts.push({ name: `${c.date} · ${c.street}`, layer: "Pedestrian injuries & deaths", lat: c.lat, lng: c.lng, color: c.killed ? DEATH_COLOR : CRASH_COLOR, description: `${c.injured} injured, ${c.killed} killed · ${c.factor}` });
    download("bronx-layers.kml", buildKml("Bronx Housing in 3D", pts), "application/vnd.google-earth.kml+xml");
  };

  const exportShotList = () => {
    const stops: ShotStop[] = [];
    if (selected && selectedPoint)
      stops.push({ name: describe(selected, stats, ntaName).title, type: "Selected", ...selectedPoint, range: 350, heading: 30, tilt: 65 });
    residentialAreas.forEach((f, i) => {
      const [lng, lat] = centroid(f.geometry);
      stops.push({ name: f.properties.name, type: "Neighborhood", lat, lng, range: 1800, heading: (i * 35) % 360, tilt: 55 });
    });
    for (const l of data.landmarks) stops.push({ name: l.name, type: "Landmark", lat: l.lat, lng: l.lng, range: 300, heading: 0, tilt: 65 });
    download("bronx-earth-studio-shotlist.csv", buildShotList(stops), "text/csv");
  };

  const tourArea = touring && tourIndex >= 0 ? residentialAreas[tourIndex] : null;
  const metricOpt = SHADE_OPTIONS.find((o) => o.value === metric)!;

  /* ============================================================ UI */
  return (
    <div className="flex h-[100svh] flex-col overflow-hidden md:flex-row">
      {/* ------------------------------------------------ sidebar */}
      {!collapsed && (
        <aside className="order-2 max-h-[52svh] w-full shrink-0 space-y-6 overflow-y-auto border-parchment/10 bg-ink p-5 text-sm md:order-1 md:max-h-none md:w-[380px] md:border-r">
          <Link
            to="/bronx/immerse"
            className="block rounded-xl border border-gold/40 bg-gradient-to-r from-gold/20 to-transparent px-4 py-3 hover:border-gold"
          >
            <span className="block text-[11px] uppercase tracking-widest text-gold">Bronx Immerse</span>
            <span className="block font-serif text-lg">▶ Fly through each neighborhood's story</span>
          </Link>
          <header className="flex items-start justify-between gap-2">
            <div>
              <Link to="/" className="text-xs text-parchment/60 hover:text-gold">
                ← Heritage Immerse
              </Link>
              <h1 className="mt-2 font-serif text-3xl uppercase leading-tight tracking-wide">Bronx in 3D</h1>
              <p className="mt-1 text-parchment/60">
                Housing, nonprofits, landmarks, parks and community services, from NYC Open Data and the IRS.
              </p>
            </div>
            <button onClick={() => setCollapsed(true)} title="Collapse panel" className="rounded border border-parchment/20 px-2 py-1 text-parchment/60 hover:text-gold">
              ⇤
            </button>
          </header>

          <section className="grid grid-cols-2 gap-2">
            <Stat label="Affordable homes" value={fmt(totals.affordableUnits)} />
            <Stat label="Affordable projects" value={fmt(totals.projects)} />
            <Stat label="Community sites shown" value={fmt(totals.sites)} />
            <Stat label="Open hazardous violations" value={fmt(totals.hazards)} tone="red" />
            <Stat label="Pedestrians injured (2 yrs)" value={fmt(totals.pedInjured)} tone="red" />
            <Stat label="Pedestrians killed (2 yrs)" value={fmt(totals.pedKilled)} tone="red" />
          </section>

          {/* Low-income walk access */}
          <section className="rounded-xl border border-gold/40 bg-gold/[0.07] p-4">
            <SectionTitle>Walk access for low-income households</SectionTitle>
            <p className="text-xs text-parchment/70">
              Can residents of affordable housing walk to a library, school or landmark, and how safe is the walk? Click any
              place to see what's within a 10-minute walk (gold ring).
            </p>
            <button onClick={walkAccessPreset} className="mt-3 rounded-full bg-gold px-4 py-2 text-xs font-semibold text-ink hover:brightness-110">
              Show walk access view
            </button>
            <p className="mt-2 text-[11px] text-parchment/45">
              Shows affordable housing, schools, libraries, landmarks, safer crossings and pedestrian injuries, with
              neighborhoods shaded by the average walk to a library. {fmt(totals.libraries)} libraries in the Bronx.
            </p>
          </section>

          {/* Search */}
          <section>
            <SectionTitle>Search</SectionTitle>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Landmark, park, school, address, neighborhood…"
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
            <LayerList items={PLACE_LAYERS} visible={visible} setVisible={setVisible} loading={loading} counts={layerCount} />
            <p className="mb-1.5 mt-4 text-[11px] uppercase tracking-widest text-parchment/40">Housing</p>
            <LayerList items={HOUSING_LAYERS} visible={visible} setVisible={setVisible} loading={loading} counts={layerCount} />
            <p className="mb-1.5 mt-4 text-[11px] uppercase tracking-widest text-parchment/40">Walking & pedestrian safety</p>
            <LayerList
              items={WALK_LAYERS}
              visible={visible}
              setVisible={setVisible}
              loading={{
                ...loading,
                visionZero: loading.crossings === "ok" ? loading.pedDemand : loading.crossings,
                walkRoutes: loading.pedDemand,
              }}
              counts={layerCount}
            />
          </section>

          {/* Crossing types */}
          <section className={visible.crossings ? "" : "opacity-50"}>
            <SectionTitle>Safer crossing types</SectionTitle>
            <div className="space-y-1.5">
              {CROSSING_TYPES.map((c) => (
                <label key={c.type} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={crossingOn[c.type]}
                    onChange={() => setCrossingOn((s) => ({ ...s, [c.type]: !s[c.type] }))}
                    className="accent-[#c9a227]"
                  />
                  <Swatch color={c.color} round />
                  <span className="flex-1">{c.label}</span>
                  <span className="text-xs text-parchment/40">({fmt(crossingCounts.get(c.type) ?? 0)})</span>
                </label>
              ))}
            </div>
          </section>

          {/* Nonprofit categories */}
          <section className={visible.nonprofits ? "" : "opacity-50"}>
            <SectionTitle>Nonprofit categories</SectionTitle>
            <div className="mb-2 flex items-center gap-2">
              <button onClick={() => setNonprofitOn(Object.fromEntries(NONPROFIT_CATEGORIES.map((c) => [c.key, true])))} className="rounded-lg bg-parchment/10 px-3 py-1 text-xs hover:text-gold">
                All
              </button>
              <button onClick={() => setNonprofitOn(Object.fromEntries(NONPROFIT_CATEGORIES.map((c) => [c.key, false])))} className="rounded-lg bg-parchment/10 px-3 py-1 text-xs hover:text-gold">
                None
              </button>
            </div>
            <div className="space-y-1.5">
              {NONPROFIT_CATEGORIES.map((c) => (
                <label key={c.key} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={nonprofitOn[c.key]}
                    onChange={() => setNonprofitOn((s) => ({ ...s, [c.key]: !s[c.key] }))}
                    className="accent-[#c9a227]"
                  />
                  <Swatch color={c.color} round />
                  <span className="flex-1">{c.label}</span>
                  <span className="text-xs text-parchment/40">({fmt(nonprofitCounts.get(c.key) ?? 0)})</span>
                </label>
              ))}
            </div>
            {data.nonprofitMeta && (
              <p className="mt-2 text-[11px] text-parchment/45">
                {fmt(data.nonprofitMeta.counts.mapped)} of {fmt(data.nonprofitMeta.counts.bronx501c3)} Bronx 501(c)(3) organizations
                are on the map. The rest list a PO box ({fmt(data.nonprofitMeta.counts.poBoxes)}) or an address the city's
                address directory couldn't match ({fmt(data.nonprofitMeta.counts.unmatched)}). Locations are the mailing address
                the IRS has on file. IRS file dated {data.nonprofitMeta.irsFileDate}.
              </p>
            )}
          </section>

          {/* Categories */}
          <section className={visible.facilities ? "" : "opacity-50"}>
            <SectionTitle>Community service categories</SectionTitle>
            <div className="mb-2 flex items-center gap-2">
              <button onClick={() => setCategoryOn(Object.fromEntries(CATEGORIES.map((c) => [c.key, true])))} className="rounded-lg bg-parchment/10 px-3 py-1 text-xs hover:text-gold">
                All
              </button>
              <button onClick={() => setCategoryOn(Object.fromEntries(CATEGORIES.map((c) => [c.key, false])))} className="rounded-lg bg-parchment/10 px-3 py-1 text-xs hover:text-gold">
                None
              </button>
              <select
                value={operator}
                onChange={(e) => setOperator(e.target.value as Operator)}
                className="ml-auto rounded-lg bg-parchment/10 px-2 py-1 text-xs outline-none"
                title="Who runs the site"
              >
                <option value="all" className="bg-ink">All operators</option>
                <option value="Non-public" className="bg-ink">Nonprofit & private</option>
                <option value="Public" className="bg-ink">Government-run</option>
              </select>
            </div>
            {!data.facilities.length && loading.facilities !== "error" && (
              <p className="text-xs text-parchment/40">Categories appear once community sites load.</p>
            )}
            <div className="space-y-1.5">
              {CATEGORIES.map((c) => (
                <label key={c.key} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={categoryOn[c.key]}
                    onChange={() => setCategoryOn((s) => ({ ...s, [c.key]: !s[c.key] }))}
                    className="accent-[#c9a227]"
                  />
                  <Swatch color={c.color} round />
                  <span className="flex-1">{c.label}</span>
                  <span className="text-xs text-parchment/40">({fmt(categoryCounts.get(c.key) ?? 0)})</span>
                </label>
              ))}
            </div>
          </section>

          {/* Housing filters */}
          <section className="space-y-4">
            <SectionTitle>Housing filters</SectionTitle>
            <div className="flex gap-4">
              {(Object.keys(types) as (keyof typeof types)[]).map((t) => (
                <label key={t} className="flex items-center gap-2">
                  <input type="checkbox" checked={types[t]} onChange={() => setTypes((s) => ({ ...s, [t]: !s[t] }))} className="accent-[#c9a227]" />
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
                    <span key={i} className="flex-1" style={{ background: rgb(c) }} />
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
                  <p className="mt-1 text-[11px] text-parchment/40">*Homes counted only in buildings with 20+ homes.</p>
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

          {/* Google Earth / Earth Studio */}
          <section>
            <SectionTitle>Google Earth & Earth Studio</SectionTitle>
            <div className="flex flex-wrap gap-2">
              <button onClick={exportKml} className="rounded-full bg-parchment/10 px-4 py-2 text-xs font-semibold hover:text-gold">
                ⬇ KML of visible layers
              </button>
              <button onClick={exportShotList} className="rounded-full bg-parchment/10 px-4 py-2 text-xs font-semibold hover:text-gold">
                ⬇ Earth Studio shot list
              </button>
            </div>
            <p className="mt-2 text-[11px] text-parchment/40">
              Open the KML in Google Earth. The shot list (CSV) has coordinates and camera settings for every neighborhood and
              landmark, for building Earth Studio Fly-To and Orbit projects.
            </p>
          </section>

          {/* Legend */}
          <section className="space-y-1.5 text-xs text-parchment/70">
            <SectionTitle>Legend</SectionTitle>
            <p>
              <span className="inline-block h-3 w-3 rounded-full border-[3px] bg-white align-middle" style={{ borderColor: rgb(LANDMARK_RING) }} /> Landmark ·{" "}
              <Swatch color={PARK_FILL} /> Park
            </p>
            <p>
              <Swatch color={AFFORDABLE_COLORS["New Construction"]} /> <Swatch color={AFFORDABLE_COLORS.Preservation} /> Column height = affordable homes
            </p>
            <p>
              <Swatch color={VIOLATION_COLOR} round /> Circle size = open Class C violations
            </p>
            <p className="flex flex-wrap gap-x-3">
              {ERA_BUCKETS.map((b) => (
                <span key={b.label}>
                  <Swatch color={b.color} round /> {b.label}
                </span>
              ))}
            </p>
            <p>
              <Swatch color={CRASH_COLOR} round /> Pedestrian injured · <Swatch color={DEATH_COLOR} round /> killed ·{" "}
              <span className="inline-block h-2.5 w-2.5 rounded-full border-2 align-middle" style={{ borderColor: rgb(PRIORITY_COLOR) }} /> Vision Zero priority intersection
            </p>
            <p className="flex flex-wrap gap-x-3">
              {(Object.keys(WALK_LINE_STYLE) as WalkLineProps["type"][]).map((t) => (
                <span key={t}>
                  <span className="inline-block h-1 w-4 align-middle" style={{ background: rgb(WALK_LINE_STYLE[t].color) }} /> {WALK_LINE_STYLE[t].label}
                </span>
              ))}
            </p>
            <p className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded-full border-2 border-gold bg-gold/10" /> 10-minute walk around the selected place
            </p>
            <p className="flex items-center gap-1">
              Heat vulnerability: low
              {HEAT_COLORS.map((c, i) => (
                <span key={i} className="inline-block h-2.5 w-4" style={{ background: rgb(c) }} />
              ))}
              high
            </p>
          </section>

          <footer className="border-t border-parchment/10 pt-4 text-[11px] text-parchment/40">
            Data: NYC Open Data (HPD, DCP, LPC, NYC Parks, DOHMH, DOT, NYPD), queried live, and the IRS Exempt Organizations file (nonprofits){loadedAt && ` at ${loadedAt}`}. Map:
            Google. Affordable housing covers projects started since 2014; some addresses are withheld for safety. Walking
            times are estimates (straight-line distance × 1.25 at 3 mph), not routed directions.
          </footer>
        </aside>
      )}

      {/* ------------------------------------------------- map */}
      <main className="relative order-1 min-h-0 flex-1 md:order-2">
        <div ref={mapEl} className="h-full w-full" />
        {mapError && <MapNotice message={mapError} />}

        {collapsed && (
          <button onClick={() => setCollapsed(false)} className="absolute left-4 top-4 z-10 rounded-lg bg-ink/90 px-3 py-2 text-xs font-semibold text-parchment hover:text-gold">
            ☰ Explore the Bronx
          </button>
        )}

        {tourArea && (
          <div className={`pointer-events-none absolute top-4 rounded-xl bg-ink/85 px-4 py-3 backdrop-blur ${collapsed ? "left-44" : "left-4"}`}>
            <p className="text-[11px] uppercase tracking-widest text-gold">
              Tour · {tourIndex + 1}/{residentialAreas.length}
            </p>
            <p className="font-serif text-2xl">{tourArea.properties.name}</p>
          </div>
        )}

        {selected && (
          <InfoCard
            info={describe(selected, stats, ntaName)}
            walk={selectedPoint ? walkSummary(selectedPoint.lat, selectedPoint.lng) : null}
            onClose={() => setSelected(null)}
            onFly={() => select(selected)}
            on3D={selected.kind === "area" || selected.kind === "heat" ? undefined : () => setShow3D(true)}
            story={storyFor(selected)}
          />
        )}

        {show3D && selected && (
          <div className="absolute inset-0 z-20 bg-ink/80 p-4 backdrop-blur md:p-10">
            <div className="relative h-full overflow-hidden rounded-2xl border border-gold/30">
              <Map3DView site={{ slug: String(selectedId), ...pointOf(selected) }} pose={{ range: 350, tilt: 65, heading: 30 }} orbit className="h-full w-full" />
              <button onClick={() => setShow3D(false)} className="absolute right-4 top-4 rounded-full bg-ink/80 px-4 py-2 text-xs font-semibold text-parchment hover:text-gold">
                ✕ Close 3D
              </button>
              <p className="pointer-events-none absolute left-4 top-4 rounded-lg bg-ink/80 px-3 py-2 font-serif text-lg">
                {describe(selected, stats, ntaName).title}
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/* ========================================================= helpers */

function pointOf(s: Selection): { lat: number; lng: number } {
  if (s.kind === "area" || s.kind === "park" || s.kind === "heat") {
    const [lng, lat] = centroid(s.item.geometry);
    return { lat, lng };
  }
  if (s.kind === "walkLine") {
    const g = s.item.geometry;
    const line = g.type === "LineString" ? g.coordinates : g.coordinates.flat();
    const [lng, lat] = line[Math.floor(line.length / 2)];
    return { lat, lng };
  }
  return { lat: s.item.lat, lng: s.item.lng };
}

interface Info {
  kicker: string;
  title: string;
  description?: string;
  rows: [string, string][];
  links: { label: string; href: string }[];
  source: keyof typeof DATASETS;
  point: { lat: number; lng: number };
}

function zolaUrl(bbl?: string) {
  const b = (bbl ?? "").split(".")[0];
  return /^\d{10}$/.test(b) ? `https://zola.planning.nyc.gov/l/lot/${b[0]}/${Number(b.slice(1, 6))}/${Number(b.slice(6, 10))}` : null;
}

function describe(s: Selection, stats: Map<string, AreaStats>, ntaName: Map<string, string>): Info {
  const point = pointOf(s);
  const zola = (bbl?: string) => {
    const u = zolaUrl(bbl);
    return u ? [{ label: "Zoning & lot (ZoLa)", href: u }] : [];
  };
  switch (s.kind) {
    case "landmark": {
      const l = s.item;
      return {
        kicker: "Landmark",
        title: l.name,
        description: `Designated a New York City landmark on ${l.designated} (${l.lpNumber}).`,
        rows: [
          ["Category", l.category],
          ["Address", l.address],
          ["Neighborhood", ntaName.get(l.nta) ?? l.nta],
          ["Year designated", l.designated.slice(0, 4)],
          ...(l.alsoKnownAs ? ([["Also known as", l.alsoKnownAs]] as [string, string][]) : []),
        ],
        links: l.reportUrl ? [{ label: "Designation report", href: l.reportUrl }] : [],
        source: "landmarks",
        point,
      };
    }
    case "facility": {
      const f = s.item;
      return {
        kicker: categoryOf(f)?.label ?? f.group,
        title: f.name,
        description: f.type,
        rows: [
          ["Address", f.address],
          ["Category", f.subgroup],
          ["Operator", f.operator || "—"],
          ["Operator type", f.operatorType === "Non-public" ? "Nonprofit or private" : f.operatorType === "Public" ? "Government" : f.operatorType],
          ["Oversight agency", f.oversight || "—"],
          ...(f.capacity ? ([["Capacity", f.capacity]] as [string, string][]) : []),
          ["Neighborhood", ntaName.get(f.nta) ?? f.nta],
        ],
        links: [],
        source: "facilities",
        point,
      };
    }
    case "nonprofit": {
      const n = s.item;
      const money = (v: number) => (v ? `$${fmt(v)}` : "—");
      const filed = n.taxPeriod.length === 6 ? `${n.taxPeriod.slice(4)}/${n.taxPeriod.slice(0, 4)}` : "";
      return {
        kicker: `Nonprofit · ${nonprofitCategoryOf(n).label}`,
        title: n.name,
        description: `IRS 501(c)(3) tax-exempt organization${n.rulingYear ? `, recognized in ${n.rulingYear}` : ""}.`,
        rows: [
          ["Address", `${n.address}, Bronx, NY ${n.zip}`],
          ["Activity (NTEE)", nteeLabel(n.ntee)],
          ["Type", foundationLabel(n.foundation)],
          ["Revenue", filed ? `${money(n.revenue)} (tax year ending ${filed})` : "No Form 990 on file"],
          ["Assets", filed ? money(n.assets) : "—"],
          ["EIN", `${n.ein.slice(0, 2)}-${n.ein.slice(2)}`],
          ["Neighborhood", ntaName.get(n.nta) ?? n.nta ?? "—"],
        ],
        links: [
          { label: "Filings (ProPublica Nonprofit Explorer)", href: `https://projects.propublica.org/nonprofits/organizations/${Number(n.ein)}` },
          ...zola(n.bbl),
        ],
        source: "nonprofits",
        point,
      };
    }
    case "park": {
      const p = s.item.properties;
      return {
        kicker: "Park",
        title: p.name,
        rows: [
          ["Type", p.category || "—"],
          ["Subcategory", p.subcategory || "—"],
          ["Size", `${p.acres.toFixed(2)} acres`],
          ["Location", p.address || "—"],
        ],
        links: p.propNum ? [{ label: "NYC Parks page", href: `https://www.nycgovparks.org/parks/${p.propNum}` }] : [],
        source: "parks",
        point,
      };
    }
    case "heat": {
      const h = s.item.properties;
      return {
        kicker: "Heat vulnerability",
        title: `ZIP ${h.label}`,
        description: "NYC Heat Vulnerability Index combines surface temperature, green space, air-conditioning access, income and race.",
        rows: [["Heat Vulnerability Index", h.hvi ? `${h.hvi} of 5` : "—"]],
        links: [],
        source: "heat",
        point,
      };
    }
    case "area": {
      const p = s.item.properties;
      const st = stats.get(p.code);
      return {
        kicker: `Neighborhood · ${p.code}`,
        title: p.name,
        description: p.residential ? undefined : "Park, cemetery or other non-residential area.",
        rows: st
          ? [
              ["Affordable projects", fmt(st.affordableProjects)],
              ["Affordable homes", fmt(st.affordableUnits)],
              ["Extremely-low-income homes", fmt(st.extremelyLowUnits)],
              ["Buildings with 20+ homes", fmt(st.largeBuildings)],
              ["Homes in those buildings", fmt(st.residentialUnits)],
              ["Median year built", st.medianYearBuilt ? String(st.medianYearBuilt) : "—"],
              ["Open hazardous violations", fmt(st.hazardousViolations)],
            ]
          : [],
        links: [],
        source: "ntas",
        point,
      };
    }
    case "affordable": {
      const b = s.item;
      return {
        kicker: `Affordable housing · ${b.constructionType}`,
        title: b.address,
        description: b.projectName,
        rows: [
          ["Affordable homes", fmt(b.totalUnits)],
          ["Extremely low income", fmt(b.extremelyLow)],
          ["Very low / low income", `${fmt(b.veryLow)} / ${fmt(b.low)}`],
          ["Moderate / middle", `${fmt(b.moderate)} / ${fmt(b.middle)}`],
          ["Project start", b.startDate ?? "—"],
          ["Building completed", b.completionDate ?? "In progress"],
        ],
        links: zola(b.bbl),
        source: "affordable",
        point,
      };
    }
    case "residential": {
      const b = s.item;
      return {
        kicker: `Building · class ${b.buildingClass}`,
        title: b.address,
        rows: [
          ["Homes", fmt(b.units)],
          ["Floors", String(b.floors || "—")],
          ["Year built", String(b.yearBuilt || "—")],
          ["Owner of record", b.owner || "—"],
        ],
        links: zola(b.id),
        source: "pluto",
        point,
      };
    }
    case "violations": {
      const b = s.item;
      return {
        kicker: "HPD housing conditions",
        title: b.address,
        rows: [
          ["Open Class C violations", fmt(b.openClassC)],
          ["Neighborhood (HPD)", b.nta || "—"],
        ],
        links: zola(b.id),
        source: "violations",
        point,
      };
    }
    case "crash": {
      const c = s.item;
      return {
        kicker: c.killed ? "Pedestrian killed" : "Pedestrian injured",
        title: c.street,
        description: `Crash on ${c.date}.`,
        rows: [
          ["Pedestrians injured", fmt(c.injured)],
          ["Pedestrians killed", fmt(c.killed)],
          ["Main contributing factor", c.factor],
        ],
        links: [],
        source: "crashes",
        point,
      };
    }
    case "crossing": {
      const c = s.item;
      const label =
        c.type === "priority" ? "Vision Zero priority intersection" : CROSSING_TYPES.find((t) => t.type === c.type)?.label ?? "Crossing";
      const explain: Record<CrossingType, string> = {
        aps: "Signal with audible and vibrating cues, so blind and low-vision pedestrians know when to cross.",
        lpi: "Walk signal turns on a few seconds before cars get a green light, so pedestrians are more visible.",
        barnes: "All traffic stops so pedestrians can cross in every direction, including diagonally.",
        plaza: "Street space converted to a car-free public plaza.",
        priority: "Intersection with a high number of pedestrians killed or seriously injured; prioritized for safety work.",
      };
      const source: Record<CrossingType, keyof typeof DATASETS> = { aps: "aps", lpi: "lpi", barnes: "barnes", plaza: "plazas", priority: "priorityX" };
      return {
        kicker: label,
        title: c.name,
        description: explain[c.type],
        rows: c.detail ? [["Details", c.detail]] : [],
        links: [],
        source: source[c.type],
        point,
      };
    }
    case "walkLine": {
      const p = s.item.properties;
      const source: Record<WalkLineProps["type"], keyof typeof DATASETS> = {
        demand: "pedDemand",
        openStreet: "openStreets",
        corridor: "corridors",
        trail: "trails",
      };
      return {
        kicker: WALK_LINE_STYLE[p.type].label,
        title: p.name,
        description: p.detail,
        rows: p.type === "demand" && p.rank ? [["Demand rank", `${p.rank} of 5 (1 = busiest)`]] : [],
        links: [],
        source: source[p.type],
        point,
      };
    }
  }
}

function tooltip({ object, layer }: PickingInfo, stats: Map<string, AreaStats>, metric: ShadeMetric) {
  if (!object || !layer) return null;
  const style = { background: "rgba(15,13,10,0.92)", color: "#f3ead8", borderRadius: "10px", padding: "8px 10px", fontSize: "12px", maxWidth: "260px" };
  const o = object as never;
  const html = (() => {
    switch (layer.id) {
      case "landmarks": {
        const l = o as Landmark;
        return `<b>${esc(l.name)}</b><br/>Landmark · ${esc(l.designated.slice(0, 4))}`;
      }
      case "facilities": {
        const f = o as Facility;
        return `<b>${esc(f.name)}</b><br/>${esc(categoryOf(f)?.label ?? f.group)} · ${esc(f.type)}`;
      }
      case "nonprofits": {
        const n = o as Nonprofit;
        return `<b>${esc(n.name)}</b><br/>Nonprofit · ${esc(nonprofitCategoryOf(n).label)}<br/>${esc(n.address)}`;
      }
      case "parks": {
        const p = (o as ParkFeature).properties;
        return `<b>${esc(p.name)}</b><br/>Park · ${p.acres.toFixed(1)} acres`;
      }
      case "heat": {
        const h = (o as HeatFeature).properties;
        return `<b>ZIP ${esc(h.label)}</b><br/>Heat vulnerability ${h.hvi} of 5`;
      }
      case "affordable": {
        const b = o as AffordableBuilding;
        return `<b>${esc(b.address)}</b><br/>${esc(b.projectName)}<br/>${b.totalUnits} affordable homes · ${esc(b.constructionType)}`;
      }
      case "residential": {
        const b = o as ResidentialBuilding;
        return `<b>${esc(b.address)}</b><br/>${b.units} homes · ${b.floors} floors · built ${b.yearBuilt || "?"}`;
      }
      case "violations": {
        const b = o as ViolationBuilding;
        return `<b>${esc(b.address)}</b><br/>${b.openClassC} open hazardous violations`;
      }
      case "pedCrashes": {
        const c = o as PedCrash;
        return `<b>${esc(c.street)}</b><br/>${c.date} · ${c.killed ? `${c.killed} pedestrian killed` : `${c.injured} pedestrian${c.injured > 1 ? "s" : ""} injured`}`;
      }
      case "crossings": {
        const c = o as Crossing;
        const label = c.type === "priority" ? "Vision Zero priority intersection" : CROSSING_TYPES.find((t) => t.type === c.type)?.label;
        return `<b>${esc(c.name)}</b><br/>${esc(label ?? "")}`;
      }
      case "walkLines": {
        const p = (o as WalkLineFeature).properties;
        return `<b>${esc(p.name)}</b><br/>${esc(WALK_LINE_STYLE[p.type].label)}${p.detail ? ` · ${esc(p.detail)}` : ""}`;
      }
      case "neighborhoods": {
        const f = o as AreaFeature;
        const opt = SHADE_OPTIONS.find((x) => x.value === metric)!;
        const v = metric === "none" ? "" : `<br/>${opt.label}: ${opt.format(metricValue(stats.get(f.properties.code), metric))}`;
        return `<b>${esc(f.properties.name)}</b>${v}`;
      }
    }
    return null;
  })();
  return html ? { html, style } : null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* ---------------------------------------------------------- pieces */

function WalkPanel({ w }: { w: WalkSummary }) {
  const near = (x: { name: string; minutes: number } | null) =>
    x ? (
      <>
        {x.name} <span className={x.minutes <= 10 ? "text-emerald-300" : x.minutes <= 20 ? "text-amber-300" : "text-red-300"}>· ~{x.minutes} min</span>
      </>
    ) : (
      "—"
    );
  return (
    <div className="mt-4 rounded-lg border border-gold/30 bg-gold/[0.06] p-3 text-sm">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-gold">Within a 10-minute walk</p>
      <ul className="mt-2 space-y-1">
        <li>📚 Nearest library: {near(w.library)}</li>
        <li>🏫 Nearest school: {near(w.school)}</li>
        <li>🏛️ Nearest landmark: {near(w.landmark)}</li>
      </ul>
      <p className="mt-2 text-xs text-parchment/70">
        In the gold ring: {w.librariesNear} libraries · {w.schoolsNear} schools · {w.landmarksNear} landmarks · {w.saferCrossings} safer
        crossings
        {w.priorityIntersections > 0 && ` · ${w.priorityIntersections} Vision Zero priority intersections`}.
      </p>
      <p className={`mt-1 text-xs ${w.pedKilled ? "text-red-300" : "text-parchment/70"}`}>
        Pedestrian crashes nearby (last 2 years): {w.pedInjured} injured{w.pedKilled ? `, ${w.pedKilled} killed` : ""}.
      </p>
    </div>
  );
}

function InfoCard({
  info,
  walk,
  onClose,
  onFly,
  on3D,
  story,
}: {
  info: Info;
  walk: WalkSummary | null;
  onClose: () => void;
  onFly: () => void;
  on3D?: () => void;
  /** Immersive story of the residential neighborhood this place is in. */
  story?: { slug: string; name: string };
}) {
  const ds = DATASETS[info.source];
  return (
    <div className="absolute right-4 top-4 z-10 max-h-[calc(100%-2rem)] w-[min(420px,calc(100%-2rem))] overflow-y-auto rounded-xl border border-parchment/15 bg-ink/95 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-3 border-b border-parchment/10 bg-parchment/[0.06] px-4 py-3">
        <span className="text-[11px] uppercase tracking-widest text-gold">{info.kicker}</span>
        <button onClick={onClose} className="ml-auto text-parchment/60 hover:text-gold" aria-label="Close">
          ✕
        </button>
      </div>
      <div className="p-4">
        <h2 className="font-serif text-2xl leading-tight">{info.title}</h2>
        {info.description && <p className="mt-2 text-sm text-parchment/80">{info.description}</p>}
        {info.rows.length > 0 && (
          <table className="mt-3 w-full border-separate border-spacing-y-1 text-sm">
            <tbody>
              {info.rows.map(([k, v]) => (
                <tr key={k}>
                  <th className="w-[42%] rounded-l bg-parchment/[0.07] px-2 py-1.5 text-left font-medium text-parchment/70">{k}</th>
                  <td className="rounded-r bg-parchment/[0.04] px-2 py-1.5">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {walk && <WalkPanel w={walk} />}
        <p className="mt-3 text-xs text-parchment/60">
          {info.links.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="mr-2 underline hover:text-gold">
              {l.label}
            </a>
          ))}
          Source:{" "}
          <a href={datasetPage(ds.id)} target="_blank" rel="noreferrer" className="underline hover:text-gold">
            {ds.agency} · {ds.name}
            {ds.agency === "IRS" ? "" : " (NYC Open Data)"}
          </a>
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {story && (
            <Link
              to={`/bronx/immerse/${story.slug}`}
              className="rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-ink hover:brightness-110"
            >
              ▶ Immerse: {story.name}
            </Link>
          )}
          <button onClick={onFly} className="rounded-full bg-parchment/10 px-3 py-1.5 text-xs font-semibold hover:text-gold">
            ⌖ Fly here
          </button>
          {on3D && (
            <button onClick={on3D} className="rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-ink hover:brightness-110">
              ◈ Photorealistic 3D
            </button>
          )}
          <Link
            to={`/orbit?lat=${info.point.lat.toFixed(6)}&lng=${info.point.lng.toFixed(6)}&name=${encodeURIComponent(info.title)}`}
            className="rounded-full bg-parchment/10 px-3 py-1.5 text-xs font-semibold hover:text-gold"
          >
            🎬 Orbit Studio
          </Link>
          <a
            href={googleEarthUrl(info.point.lat, info.point.lng, 600, 20, 60)}
            target="_blank"
            rel="noreferrer"
            className="rounded-full bg-parchment/10 px-3 py-1.5 text-xs font-semibold hover:text-gold"
          >
            🌍 Open in Google Earth
          </a>
        </div>
      </div>
    </div>
  );
}

function LayerList({
  items,
  visible,
  setVisible,
  loading,
  counts,
}: {
  items: { key: LayerKey; label: string; source: keyof typeof DATASETS }[];
  visible: Record<LayerKey, boolean>;
  setVisible: React.Dispatch<React.SetStateAction<Record<LayerKey, boolean>>>;
  loading: Partial<Record<LayerKey, "loading" | "error" | "ok">>;
  counts: Partial<Record<LayerKey, number>>;
}) {
  return (
    <div className="space-y-2">
      {items.map(({ key, label, source }) => (
        <label key={key} className="flex items-start gap-2">
          <input type="checkbox" checked={visible[key]} onChange={() => setVisible((v) => ({ ...v, [key]: !v[key] }))} className="mt-0.5 accent-[#c9a227]" />
          <span className="flex-1">
            {label}{" "}
            <span className="text-xs text-parchment/40">
              {loading[key] === "loading" ? "loading…" : loading[key] === "error" ? <span className="text-red-400">failed to load</span> : counts[key] != null ? `(${fmt(counts[key]!)})` : ""}
            </span>
            <a href={datasetPage(DATASETS[source].id)} target="_blank" rel="noreferrer" className="block text-[11px] text-parchment/40 hover:text-gold">
              {DATASETS[source].agency} · {DATASETS[source].name} ↗
            </a>
          </span>
        </label>
      ))}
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
  return <span className={`inline-block h-2.5 w-2.5 align-middle ${round ? "rounded-full" : "rounded-sm"}`} style={{ background: rgb(color) }} />;
}

function Range(props: { label: string; unit: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-parchment/70">
        <span>{props.label}</span>
        <span className="text-gold">
          {props.value} {props.unit}
        </span>
      </span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} className="w-full accent-[#c9a227]" />
    </label>
  );
}
