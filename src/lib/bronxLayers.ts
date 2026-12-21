import { ColumnLayer, GeoJsonLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Layer } from "@deck.gl/core";
import type {
  AffordableBuilding,
  AreaCollection,
  AreaProps,
  AreaStats,
  Crossing,
  CrossingType,
  Facility,
  HeatProps,
  Nonprofit,
  Landmark,
  ParkProps,
  PedCrash,
  Polygonal,
  ResidentialBuilding,
  ViolationBuilding,
  WalkLineProps,
  WalkLines,
} from "./nycOpenData";

/* ------------------------------------------------------ pedestrian */

export const CROSSING_TYPES: { type: CrossingType; label: string; color: RGBA }[] = [
  { type: "aps", label: "Accessible signals (audible/vibrating)", color: [90, 170, 255, 255] },
  { type: "lpi", label: "Leading pedestrian intervals", color: [70, 215, 195, 255] },
  { type: "barnes", label: "Barnes Dance (all-way walk)", color: [255, 215, 80, 255] },
  { type: "plaza", label: "Pedestrian plazas", color: [190, 120, 255, 255] },
];
export const crossingColor = (t: CrossingType): RGBA => CROSSING_TYPES.find((c) => c.type === t)?.color ?? [255, 255, 255, 255];
export const PRIORITY_COLOR: RGBA = [255, 96, 40, 255];
export const CRASH_COLOR: RGBA = [255, 70, 110, 200];
export const DEATH_COLOR: RGBA = [20, 20, 20, 255];

export const WALK_LINE_STYLE: Record<WalkLineProps["type"], { color: RGBA; width: number; label: string }> = {
  demand: { color: [255, 200, 90, 220], width: 3, label: "Busiest walking streets" },
  openStreet: { color: [80, 225, 120, 255], width: 5, label: "Open Streets (car-free hours)" },
  corridor: { color: [255, 96, 40, 230], width: 5, label: "Vision Zero priority corridors" },
  trail: { color: [170, 235, 120, 220], width: 2, label: "Park trails" },
};
const DEMAND_BY_RANK: Record<number, { color: RGBA; width: number }> = {
  1: { color: [255, 255, 255, 255], width: 5 },
  2: { color: [255, 225, 120, 240], width: 4 },
  3: { color: [255, 185, 80, 200], width: 2.5 },
};

export type RGBA = [number, number, number, number];

/* ------------------------------------------ community-service categories */

/** App categories built from NYC Facilities Database (FacDB) facility groups. */
export const CATEGORIES: { key: string; label: string; groups: string[]; color: RGBA }[] = [
  { key: "schools", label: "Schools (K–12)", groups: ["SCHOOLS (K-12)"], color: [66, 133, 244, 255] },
  { key: "daycare", label: "Day care & pre-K", groups: ["DAY CARE AND PRE-KINDERGARTEN"], color: [52, 199, 140, 255] },
  { key: "youth", label: "Youth services & camps", groups: ["YOUTH SERVICES", "CAMPS"], color: [34, 200, 230, 255] },
  { key: "child", label: "Child & family welfare", groups: ["CHILD SERVICES AND WELFARE"], color: [236, 72, 153, 255] },
  { key: "health", label: "Health care", groups: ["HEALTH CARE"], color: [239, 68, 68, 255] },
  { key: "human", label: "Human services", groups: ["HUMAN SERVICES"], color: [168, 85, 247, 255] },
  {
    key: "adult",
    label: "Adult & higher education",
    groups: ["ADULT SERVICES", "HIGHER EDUCATION", "VOCATIONAL AND PROPRIETARY SCHOOLS"],
    color: [234, 179, 8, 255],
  },
  { key: "culture", label: "Libraries & culture", groups: ["LIBRARIES", "CULTURAL INSTITUTIONS"], color: [249, 115, 22, 255] },
  { key: "historic", label: "Historical sites", groups: ["HISTORICAL SITES"], color: [176, 137, 90, 255] },
  { key: "safety", label: "Emergency & public safety", groups: ["EMERGENCY SERVICES", "PUBLIC SAFETY"], color: [148, 163, 184, 255] },
];
export const ALL_FACILITY_GROUPS = CATEGORIES.flatMap((c) => c.groups);
const GROUP_TO_CATEGORY = new Map(CATEGORIES.flatMap((c) => c.groups.map((g) => [g, c] as const)));
export const categoryOf = (f: Facility) => GROUP_TO_CATEGORY.get(f.group);

/* --------------------------------------------- IRS nonprofit categories */

/** App categories built from NTEE major groups (first letter of the IRS NTEE code). */
export const NONPROFIT_CATEGORIES: { key: string; label: string; letters: string; color: RGBA }[] = [
  { key: "religion", label: "Religion", letters: "X", color: [167, 139, 250, 255] },
  { key: "human", label: "Human services, jobs & food", letters: "PIJKM", color: [244, 114, 182, 255] },
  { key: "education", label: "Education", letters: "B", color: [96, 165, 250, 255] },
  { key: "arts", label: "Arts & culture", letters: "A", color: [251, 146, 60, 255] },
  { key: "housing", label: "Housing & community development", letters: "LS", color: [250, 204, 21, 255] },
  { key: "youth", label: "Youth, sports & recreation", letters: "ON", color: [45, 212, 191, 255] },
  { key: "health", label: "Health & mental health", letters: "EFGH", color: [248, 113, 113, 255] },
  { key: "other", label: "Other or not classified", letters: "", color: [214, 211, 209, 255] },
];
const OTHER_NONPROFIT = NONPROFIT_CATEGORIES[NONPROFIT_CATEGORIES.length - 1];
export const nonprofitCategoryOf = (n: Nonprofit) =>
  (n.ntee && NONPROFIT_CATEGORIES.find((c) => c.letters.includes(n.ntee[0]) && c.letters)) || OTHER_NONPROFIT;

const NTEE_MAJOR: Record<string, string> = {
  A: "Arts, culture & humanities", B: "Education", C: "Environment", D: "Animal-related", E: "Health care",
  F: "Mental health & crisis intervention", G: "Diseases & disorders", H: "Medical research", I: "Crime & legal",
  J: "Employment", K: "Food, agriculture & nutrition", L: "Housing & shelter", M: "Public safety & disaster relief",
  N: "Recreation & sports", O: "Youth development", P: "Human services", Q: "International affairs",
  R: "Civil rights & advocacy", S: "Community improvement", T: "Philanthropy & grantmaking", U: "Science & technology",
  V: "Social science", W: "Public & societal benefit", X: "Religion-related", Y: "Mutual & membership benefit", Z: "Unknown",
};
export const nteeLabel = (code: string) => (code ? `${NTEE_MAJOR[code[0]] ?? "Other"} (${code})` : "Not classified by the IRS");

const FOUNDATION_TYPES: Record<string, string> = {
  "00": "Not classified", "02": "Private operating foundation", "03": "Private operating foundation",
  "04": "Private non-operating foundation", "09": "Suspense", "10": "Church", "11": "School",
  "12": "Hospital or medical research", "13": "Supports a government college", "14": "Government unit",
  "15": "Public charity (broad public support)", "16": "Public charity (gross receipts)", "17": "Supporting organization",
  "18": "Public safety testing", "21": "Supporting organization (type I)", "22": "Supporting organization (type II)",
  "23": "Supporting organization (type III)", "24": "Supporting organization (type III)",
};
export const foundationLabel = (code: string) => FOUNDATION_TYPES[code] ?? (code ? `IRS code ${code}` : "—");

export const LANDMARK_RING: RGBA = [214, 120, 24, 255];
export const PARK_FILL: RGBA = [46, 160, 67, 150];

/** Heat Vulnerability Index 1 (low) to 5 (high). */
export const HEAT_COLORS: RGBA[] = [
  [255, 237, 160, 110],
  [254, 204, 92, 130],
  [253, 141, 60, 150],
  [240, 59, 32, 165],
  [189, 0, 38, 180],
];

/* ----------------------------------------------------------- color keys */

export const AFFORDABLE_COLORS: Record<string, RGBA> = {
  "New Construction": [201, 162, 39, 235],
  Preservation: [64, 190, 180, 235],
};
const AFFORDABLE_OTHER: RGBA = [200, 200, 200, 220];

export const ERA_BUCKETS: { label: string; max: number; color: RGBA }[] = [
  { label: "Before 1930", max: 1929, color: [190, 90, 60, 200] },
  { label: "1930–1959", max: 1959, color: [235, 150, 70, 200] },
  { label: "1960–1989", max: 1989, color: [130, 150, 220, 200] },
  { label: "1990 or later", max: 9999, color: [140, 215, 140, 200] },
];
export const eraColor = (year: number): RGBA =>
  year > 1700 ? (ERA_BUCKETS.find((b) => year <= b.max) ?? ERA_BUCKETS[3]).color : [160, 160, 160, 160];

export const VIOLATION_COLOR: RGBA = [235, 64, 74, 190];

/* ------------------------------------------------------- choropleth */

export type ShadeMetric =
  | "none"
  | "affordableUnits"
  | "extremelyLowUnits"
  | "hazardousViolations"
  | "hazardsPer100Units"
  | "medianYearBuilt"
  | "pedInjuries"
  | "libraryWalkMin";

export const SHADE_OPTIONS: { value: ShadeMetric; label: string; format: (v: number) => string }[] = [
  { value: "none", label: "No shading", format: String },
  { value: "affordableUnits", label: "Affordable homes created or preserved", format: (v) => v.toLocaleString() },
  { value: "extremelyLowUnits", label: "Extremely-low-income homes", format: (v) => v.toLocaleString() },
  { value: "hazardousViolations", label: "Open hazardous (Class C) violations", format: (v) => v.toLocaleString() },
  { value: "hazardsPer100Units", label: "Hazardous violations per 100 homes*", format: (v) => v.toFixed(1) },
  { value: "medianYearBuilt", label: "Median year built (20+ home buildings)", format: (v) => (v ? String(Math.round(v)) : "—") },
  { value: "pedInjuries", label: "Pedestrians injured (last 2 years)", format: (v) => v.toLocaleString() },
  { value: "libraryWalkMin", label: "Walk from affordable homes to nearest library (min)", format: (v) => (v ? `${v.toFixed(0)} min` : "—") },
];

export function metricValue(s: AreaStats | undefined, metric: ShadeMetric): number {
  if (!s || metric === "none") return 0;
  if (metric === "hazardsPer100Units") return s.residentialUnits ? (s.hazardousViolations / s.residentialUnits) * 100 : 0;
  return s[metric];
}

// Light-to-deep ramp that reads on both satellite and dark basemaps.
const RAMP: RGBA[] = [
  [255, 245, 200, 90],
  [254, 205, 120, 120],
  [245, 140, 70, 150],
  [210, 70, 60, 175],
  [130, 20, 60, 200],
];
export const RAMP_COLORS = RAMP;

/** Quintile breaks for the chosen metric across residential neighborhoods. */
export function quantileBreaks(values: number[]): number[] {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (!v.length) return [];
  return [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.min(v.length - 1, Math.floor(q * v.length))]);
}

export function rampColor(value: number, breaks: number[]): RGBA {
  if (!breaks.length || value <= 0) return [0, 0, 0, 0];
  const i = breaks.findIndex((b) => value <= b);
  return RAMP[i === -1 ? RAMP.length - 1 : i];
}

/* ------------------------------------------------------------ layers */

export type LayerKey =
  | "nonprofits"
  | "facilities"
  | "landmarks"
  | "parks"
  | "neighborhoods"
  | "districts"
  | "heat"
  | "affordable"
  | "residential"
  | "violations"
  | "pedCrashes"
  | "crossings"
  | "visionZero"
  | "pedDemand"
  | "walkRoutes";

export interface LayerInputs {
  visible: Record<LayerKey, boolean>;
  affordable: AffordableBuilding[];
  residential: ResidentialBuilding[];
  violations: ViolationBuilding[];
  facilities: Facility[];
  nonprofits: Nonprofit[];
  landmarks: Landmark[];
  parks: GeoJSON.FeatureCollection<Polygonal, ParkProps> | null;
  heat: GeoJSON.FeatureCollection<Polygonal, HeatProps> | null;
  neighborhoods: AreaCollection | null;
  districts: AreaCollection | null;
  crashes: PedCrash[];
  crossings: Crossing[];
  walkLines: WalkLines | null;
  /** Centre + radius of the "10-minute walk" ring around the selected place. */
  walkRing: { lat: number; lng: number; radius: number } | null;
  stats: Map<string, AreaStats>;
  metric: ShadeMetric;
  breaks: number[];
  selectedId: string | null;
}

export function buildLayers(i: LayerInputs): Layer[] {
  const layers: Layer[] = [];
  const shading = i.metric !== "none";

  if (i.neighborhoods && i.visible.neighborhoods) {
    layers.push(
      new GeoJsonLayer<AreaProps>({
        id: "neighborhoods",
        data: i.neighborhoods as GeoJSON.FeatureCollection<Polygonal, AreaProps>,
        pickable: true,
        filled: true,
        stroked: true,
        getFillColor: (f) =>
          shading && f.properties.residential
            ? rampColor(metricValue(i.stats.get(f.properties.code), i.metric), i.breaks)
            : f.properties.code === i.selectedId
              ? [201, 162, 39, 60]
              : [0, 0, 0, 0],
        getLineColor: (f) => (f.properties.code === i.selectedId ? [201, 162, 39, 255] : [255, 255, 255, 140]),
        getLineWidth: (f) => (f.properties.code === i.selectedId ? 4 : 1.5),
        lineWidthUnits: "pixels",
        updateTriggers: {
          getFillColor: [i.metric, i.breaks.join(","), i.selectedId],
          getLineColor: i.selectedId,
          getLineWidth: i.selectedId,
        },
      }),
    );
  }

  if (i.heat && i.visible.heat) {
    layers.push(
      new GeoJsonLayer<HeatProps>({
        id: "heat",
        data: i.heat,
        pickable: true,
        filled: true,
        stroked: true,
        getFillColor: (f) => (f.properties.hvi ? HEAT_COLORS[f.properties.hvi - 1] : [0, 0, 0, 0]),
        getLineColor: [255, 255, 255, 120],
        getLineWidth: 1,
        lineWidthUnits: "pixels",
      }),
    );
  }

  if (i.parks && i.visible.parks) {
    layers.push(
      new GeoJsonLayer<ParkProps>({
        id: "parks",
        data: i.parks,
        pickable: true,
        filled: true,
        stroked: true,
        getFillColor: PARK_FILL,
        getLineColor: [120, 220, 130, 200],
        getLineWidth: 1,
        lineWidthUnits: "pixels",
        autoHighlight: true,
        highlightColor: [140, 240, 150, 120],
      }),
    );
  }

  if (i.districts && i.visible.districts) {
    layers.push(
      new GeoJsonLayer<AreaProps>({
        id: "districts",
        data: i.districts as GeoJSON.FeatureCollection<Polygonal, AreaProps>,
        filled: false,
        stroked: true,
        getLineColor: [201, 162, 39, 220],
        getLineWidth: 3,
        lineWidthUnits: "pixels",
      }),
    );
  }

  if (i.walkLines) {
    const show = (t: WalkLineProps["type"]) =>
      t === "demand" ? i.visible.pedDemand : t === "corridor" ? i.visible.visionZero : i.visible.walkRoutes;
    layers.push(
      new GeoJsonLayer<WalkLineProps>({
        id: "walkLines",
        data: i.walkLines,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        stroked: true,
        filled: false,
        lineWidthUnits: "pixels",
        lineCapRounded: true,
        getLineColor: (f) =>
          !show(f.properties.type)
            ? [0, 0, 0, 0]
            : f.properties.type === "demand"
              ? (DEMAND_BY_RANK[f.properties.rank ?? 3] ?? DEMAND_BY_RANK[3]).color
              : WALK_LINE_STYLE[f.properties.type].color,
        getLineWidth: (f) =>
          !show(f.properties.type)
            ? 0
            : f.properties.type === "demand"
              ? (DEMAND_BY_RANK[f.properties.rank ?? 3] ?? DEMAND_BY_RANK[3]).width
              : WALK_LINE_STYLE[f.properties.type].width,
        updateTriggers: {
          getLineColor: [i.visible.pedDemand, i.visible.visionZero, i.visible.walkRoutes],
          getLineWidth: [i.visible.pedDemand, i.visible.visionZero, i.visible.walkRoutes],
        },
      }),
    );
  }

  if (i.walkRing) {
    layers.push(
      new ScatterplotLayer<{ lat: number; lng: number; radius: number }>({
        id: "walkRing",
        data: [i.walkRing],
        getPosition: (d) => [d.lng, d.lat],
        getRadius: (d) => d.radius,
        radiusUnits: "meters",
        filled: true,
        getFillColor: [201, 162, 39, 28],
        stroked: true,
        getLineColor: [201, 162, 39, 230],
        lineWidthUnits: "pixels",
        getLineWidth: 2,
      }),
    );
  }

  if (i.visible.pedCrashes) {
    layers.push(
      new ScatterplotLayer<PedCrash>({
        id: "pedCrashes",
        data: i.crashes,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        getPosition: (d) => [d.lng, d.lat],
        radiusUnits: "pixels",
        getRadius: (d) => (d.killed ? 7 : 2.5 + Math.min(d.injured, 4)),
        getFillColor: (d) => (d.killed ? DEATH_COLOR : CRASH_COLOR),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: (d) => (d.killed ? 2.5 : 0.5),
        getLineColor: (d) => (d.killed ? [255, 70, 110, 255] : [120, 0, 30, 200]),
      }),
    );
  }

  const crossingsShown = i.crossings.filter((c) => (c.type === "priority" ? i.visible.visionZero : i.visible.crossings));
  if (crossingsShown.length) {
    layers.push(
      new ScatterplotLayer<Crossing>({
        id: "crossings",
        data: crossingsShown,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        getPosition: (d) => [d.lng, d.lat],
        radiusUnits: "pixels",
        // Priority intersections are hollow warning rings; improvements are small solid dots.
        getRadius: (d) => (d.type === "priority" ? 8 : d.type === "plaza" ? 6 : 3.5),
        filled: true,
        getFillColor: (d) => (d.type === "priority" ? [0, 0, 0, 0] : crossingColor(d.type)),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: (d) => (d.type === "priority" ? 3 : 1),
        getLineColor: (d) => (d.type === "priority" ? PRIORITY_COLOR : [15, 13, 10, 220]),
      }),
    );
  }

  if (i.visible.residential) {
    layers.push(
      new ScatterplotLayer<ResidentialBuilding>({
        id: "residential",
        data: i.residential,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 220],
        getPosition: (d) => [d.lng, d.lat],
        getRadius: (d) => 8 + Math.sqrt(d.units) * 2.2,
        radiusUnits: "meters",
        radiusMinPixels: 1.5,
        getFillColor: (d) => eraColor(d.yearBuilt),
      }),
    );
  }

  if (i.visible.violations) {
    layers.push(
      new ScatterplotLayer<ViolationBuilding>({
        id: "violations",
        data: i.violations,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 230],
        getPosition: (d) => [d.lng, d.lat],
        getRadius: (d) => 6 + Math.sqrt(d.openClassC) * 9,
        radiusUnits: "meters",
        radiusMinPixels: 2,
        stroked: true,
        getLineColor: [120, 0, 10, 220],
        lineWidthMinPixels: 0.5,
        getFillColor: VIOLATION_COLOR,
      }),
    );
  }

  if (i.visible.nonprofits) {
    // Smaller dots with a dark outline, so they read differently from city service sites (white outline).
    layers.push(
      new ScatterplotLayer<Nonprofit>({
        id: "nonprofits",
        data: i.nonprofits,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        getPosition: (d) => [d.lng, d.lat],
        radiusUnits: "pixels",
        getRadius: (d) => (d.id === i.selectedId ? 8 : 4),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: 1,
        getLineColor: [20, 16, 10, 230],
        getFillColor: (d) => nonprofitCategoryOf(d).color,
        updateTriggers: { getRadius: i.selectedId },
      }),
    );
  }

  if (i.visible.facilities) {
    layers.push(
      new ScatterplotLayer<Facility>({
        id: "facilities",
        data: i.facilities,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        getPosition: (d) => [d.lng, d.lat],
        radiusUnits: "pixels",
        getRadius: (d) => (d.id === i.selectedId ? 9 : 5),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: 1.5,
        getLineColor: [255, 255, 255, 230],
        getFillColor: (d) => categoryOf(d)?.color ?? [200, 200, 200, 255],
        updateTriggers: { getRadius: i.selectedId },
      }),
    );
  }

  if (i.visible.landmarks) {
    // White disc with an orange ring, drawn on top of everything else.
    layers.push(
      new ScatterplotLayer<Landmark>({
        id: "landmarks",
        data: i.landmarks,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 220, 150, 255],
        getPosition: (d) => [d.lng, d.lat],
        radiusUnits: "pixels",
        getRadius: (d) => (d.id === i.selectedId ? 12 : 8),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: 3,
        getLineColor: LANDMARK_RING,
        getFillColor: [255, 255, 255, 255],
        updateTriggers: { getRadius: i.selectedId },
      }),
    );
  }

  if (i.visible.affordable) {
    layers.push(
      new ColumnLayer<AffordableBuilding>({
        id: "affordable",
        data: i.affordable,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        extruded: true,
        diskResolution: 12,
        radius: 28,
        // 1 home = 1.5 m of height, so a 200-home project rises ~300 m above the skyline.
        elevationScale: 1.5,
        getPosition: (d) => [d.lng, d.lat],
        getElevation: (d) => Math.max(d.totalUnits, 4),
        getFillColor: (d) => (d.id === i.selectedId ? [255, 255, 255, 255] : (AFFORDABLE_COLORS[d.constructionType] ?? AFFORDABLE_OTHER)),
        updateTriggers: { getFillColor: i.selectedId },
        material: { ambient: 0.6, diffuse: 0.6, shininess: 32 },
      }),
    );
  }

  return layers;
}
