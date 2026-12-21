import { ColumnLayer, GeoJsonLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Layer } from "@deck.gl/core";
import type {
  AffordableBuilding,
  AreaCollection,
  AreaProps,
  AreaStats,
  Polygonal,
  ResidentialBuilding,
  ViolationBuilding,
} from "./nycOpenData";

export type RGBA = [number, number, number, number];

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
  | "medianYearBuilt";

export const SHADE_OPTIONS: { value: ShadeMetric; label: string; format: (v: number) => string }[] = [
  { value: "none", label: "No shading", format: String },
  { value: "affordableUnits", label: "Affordable homes created or preserved", format: (v) => v.toLocaleString() },
  { value: "extremelyLowUnits", label: "Extremely-low-income homes", format: (v) => v.toLocaleString() },
  { value: "hazardousViolations", label: "Open hazardous (Class C) violations", format: (v) => v.toLocaleString() },
  { value: "hazardsPer100Units", label: "Hazardous violations per 100 homes*", format: (v) => v.toFixed(1) },
  { value: "medianYearBuilt", label: "Median year built (20+ home buildings)", format: (v) => (v ? String(Math.round(v)) : "—") },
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

export interface LayerInputs {
  visible: Record<"affordable" | "residential" | "violations" | "neighborhoods" | "districts", boolean>;
  affordable: AffordableBuilding[];
  residential: ResidentialBuilding[];
  violations: ViolationBuilding[];
  neighborhoods: AreaCollection | null;
  districts: AreaCollection | null;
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
