/**
 * Live Bronx housing data from NYC Open Data (https://opendata.cityofnewyork.us),
 * via the Socrata SODA API at data.cityofnewyork.us. No key is needed. An optional
 * app token (VITE_NYC_OPEN_DATA_APP_TOKEN) raises the anonymous rate limit.
 */
const BASE = "https://data.cityofnewyork.us/resource";
const TOKEN = import.meta.env?.VITE_NYC_OPEN_DATA_APP_TOKEN as string | undefined;

export const DATASETS = {
  affordable: { id: "hg8x-zxpr", name: "Affordable Housing Production by Building", agency: "HPD" },
  violations: { id: "wvxf-dwi5", name: "Housing Maintenance Code Violations", agency: "HPD" },
  pluto: { id: "64uk-42ks", name: "Primary Land Use Tax Lot Output (PLUTO)", agency: "DCP" },
  ntas: { id: "9nt8-h7nd", name: "2020 Neighborhood Tabulation Areas", agency: "DCP" },
  districts: { id: "5crt-au7u", name: "Community Districts", agency: "DCP" },
} as const;

export const datasetPage = (id: string) => `https://data.cityofnewyork.us/d/${id}`;

async function soda<T>(id: string, params: Record<string, string>, ext: "json" | "geojson" = "json"): Promise<T> {
  const url = `${BASE}/${id}.${ext}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: TOKEN ? { "X-App-Token": TOKEN } : {} });
  if (!res.ok) throw new Error(`NYC Open Data ${id} returned HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ types */

export interface AffordableBuilding {
  kind: "affordable";
  id: string;
  projectName: string;
  address: string;
  lat: number;
  lng: number;
  totalUnits: number;
  extremelyLow: number;
  veryLow: number;
  low: number;
  moderate: number;
  middle: number;
  constructionType: "New Construction" | "Preservation" | string;
  startDate?: string;
  completionDate?: string;
  bbl?: string;
}

export interface ResidentialBuilding {
  kind: "residential";
  id: string;
  address: string;
  lat: number;
  lng: number;
  units: number;
  floors: number;
  yearBuilt: number;
  owner: string;
  buildingClass: string;
}

export interface ViolationBuilding {
  kind: "violations";
  id: string;
  address: string;
  lat: number;
  lng: number;
  openClassC: number;
  nta: string;
}

export type HousingFeature = AffordableBuilding | ResidentialBuilding | ViolationBuilding;

export interface AreaProps {
  code: string;
  name: string;
  /** NTA type "0" = residential; others are parks, cemeteries, airports, etc. */
  residential: boolean;
}

export type Polygonal = GeoJSON.Polygon | GeoJSON.MultiPolygon;
export type AreaCollection = GeoJSON.FeatureCollection<Polygonal, AreaProps>;

/* ---------------------------------------------------------------- loaders */

export async function loadAffordable(): Promise<AffordableBuilding[]> {
  type Row = Record<string, string | undefined>;
  const rows = await soda<Row[]>(DATASETS.affordable.id, {
    $select:
      "building_id,project_name,house_number,street_name,latitude,longitude,total_units,extremely_low_income_units,very_low_income_units,low_income_units,moderate_income_units,middle_income_units,reporting_construction_type,project_start_date,building_completion_date,bbl",
    $where: "borough='Bronx' AND latitude IS NOT NULL",
    $limit: "10000",
  });
  return rows.map((r, i) => ({
    kind: "affordable",
    id: r.building_id || `ah-${i}`,
    projectName: (r.project_name || "Unnamed project").trim(),
    address: [r.house_number, r.street_name].filter(Boolean).join(" ") || "Address withheld",
    lat: num(r.latitude),
    lng: num(r.longitude),
    totalUnits: num(r.total_units),
    extremelyLow: num(r.extremely_low_income_units),
    veryLow: num(r.very_low_income_units),
    low: num(r.low_income_units),
    moderate: num(r.moderate_income_units),
    middle: num(r.middle_income_units),
    constructionType: r.reporting_construction_type || "Unknown",
    startDate: r.project_start_date?.slice(0, 10),
    completionDate: r.building_completion_date?.slice(0, 10),
    bbl: r.bbl,
  }));
}

/** Multifamily buildings (20+ homes) from PLUTO. */
export async function loadResidential(minUnits = 20): Promise<ResidentialBuilding[]> {
  type Row = Record<string, string | undefined>;
  const rows = await soda<Row[]>(DATASETS.pluto.id, {
    $select: "bbl,address,latitude,longitude,unitsres,numfloors,yearbuilt,ownername,bldgclass",
    $where: `borough='BX' AND unitsres>=${minUnits} AND latitude IS NOT NULL`,
    $limit: "20000",
  });
  return rows.map((r) => ({
    kind: "residential",
    id: r.bbl || r.address || "",
    address: r.address || "",
    lat: num(r.latitude),
    lng: num(r.longitude),
    units: num(r.unitsres),
    floors: Math.round(num(r.numfloors)),
    yearBuilt: num(r.yearbuilt),
    owner: r.ownername || "",
    buildingClass: r.bldgclass || "",
  }));
}

/** Buildings with OPEN Class C ("immediately hazardous") HPD violations, aggregated per building. */
export async function loadViolations(): Promise<ViolationBuilding[]> {
  type Row = Record<string, string | undefined>;
  const rows = await soda<Row[]>(DATASETS.violations.id, {
    $select: "bbl,housenumber,streetname,nta,latitude,longitude,count(*) as c",
    $where: "boro='BRONX' AND violationstatus='Open' AND class='C' AND latitude IS NOT NULL",
    $group: "bbl,housenumber,streetname,nta,latitude,longitude",
    $order: "c DESC",
    $limit: "50000",
  });
  return rows.map((r, i) => ({
    kind: "violations",
    id: r.bbl || `v-${i}`,
    address: [r.housenumber, r.streetname].filter(Boolean).join(" "),
    lat: num(r.latitude),
    lng: num(r.longitude),
    openClassC: num(r.c),
    nta: r.nta || "",
  }));
}

export async function loadNeighborhoods(): Promise<AreaCollection> {
  const fc = await soda<GeoJSON.FeatureCollection<Polygonal, Record<string, string>>>(
    DATASETS.ntas.id,
    { boroname: "Bronx", $limit: "500" },
    "geojson",
  );
  return {
    type: "FeatureCollection",
    features: fc.features.map((f) => ({
      ...f,
      properties: { code: f.properties.nta2020, name: f.properties.ntaname, residential: f.properties.ntatype === "0" },
    })),
  };
}

export async function loadCommunityDistricts(): Promise<AreaCollection> {
  const fc = await soda<GeoJSON.FeatureCollection<Polygonal, Record<string, string>>>(
    DATASETS.districts.id,
    // Bronx districts are 201–212; 226–228 are large parks ("joint interest areas").
    { $where: "boro_cd >= 201 AND boro_cd <= 212", $limit: "50" },
    "geojson",
  );
  return {
    type: "FeatureCollection",
    features: fc.features.map((f) => ({
      ...f,
      properties: { code: f.properties.boro_cd, name: `Bronx CD ${Number(f.properties.boro_cd) - 200}`, residential: true },
    })),
  };
}

/* --------------------------------------------------- spatial aggregation */

type Ring = number[][];

function inRing([x, y]: [number, number], ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function polygons(g: Polygonal): Ring[][] {
  return g.type === "Polygon" ? [g.coordinates] : g.coordinates;
}

function bbox(g: Polygonal) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of polygons(g))
    for (const [x, y] of poly[0]) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  return [minX, minY, maxX, maxY] as const;
}

export function containsPoint(g: Polygonal, p: [number, number]) {
  return polygons(g).some((poly) => inRing(p, poly[0]) && !poly.slice(1).some((hole) => inRing(p, hole)));
}

/** Area-weighted centroid of the largest outer ring. */
export function centroid(g: Polygonal): [number, number] {
  let best: Ring = [];
  let bestArea = 0;
  for (const poly of polygons(g)) {
    const ring = poly[0];
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    if (Math.abs(a) > bestArea) {
      bestArea = Math.abs(a);
      best = ring;
    }
  }
  let cx = 0;
  let cy = 0;
  let area = 0;
  for (let i = 0, j = best.length - 1; i < best.length; j = i++) {
    const f = best[j][0] * best[i][1] - best[i][0] * best[j][1];
    cx += (best[j][0] + best[i][0]) * f;
    cy += (best[j][1] + best[i][1]) * f;
    area += f;
  }
  return area ? [cx / (3 * area), cy / (3 * area)] : [best[0][0], best[0][1]];
}

export interface AreaStats {
  affordableProjects: number;
  affordableUnits: number;
  extremelyLowUnits: number;
  largeBuildings: number;
  residentialUnits: number;
  medianYearBuilt: number;
  hazardousViolations: number;
  buildingsWithHazards: number;
}

export const emptyStats = (): AreaStats => ({
  affordableProjects: 0,
  affordableUnits: 0,
  extremelyLowUnits: 0,
  largeBuildings: 0,
  residentialUnits: 0,
  medianYearBuilt: 0,
  hazardousViolations: 0,
  buildingsWithHazards: 0,
});

/** Assign every point to its neighborhood polygon and roll up the housing metrics. */
export function aggregateByArea(
  areas: AreaCollection,
  affordable: AffordableBuilding[],
  residential: ResidentialBuilding[],
  violations: ViolationBuilding[],
): Map<string, AreaStats> {
  const index = areas.features.map((f) => ({ code: f.properties.code, geom: f.geometry, box: bbox(f.geometry) }));
  const locate = (lng: number, lat: number) =>
    index.find(
      (a) => lng >= a.box[0] && lng <= a.box[2] && lat >= a.box[1] && lat <= a.box[3] && containsPoint(a.geom, [lng, lat]),
    )?.code;

  const stats = new Map(index.map((a) => [a.code, emptyStats()]));
  const years = new Map<string, number[]>(index.map((a) => [a.code, []]));

  for (const b of affordable) {
    const s = stats.get(locate(b.lng, b.lat) ?? "");
    if (!s) continue;
    s.affordableProjects += 1;
    s.affordableUnits += b.totalUnits;
    s.extremelyLowUnits += b.extremelyLow;
  }
  for (const b of residential) {
    const code = locate(b.lng, b.lat) ?? "";
    const s = stats.get(code);
    if (!s) continue;
    s.largeBuildings += 1;
    s.residentialUnits += b.units;
    if (b.yearBuilt > 1700) years.get(code)!.push(b.yearBuilt);
  }
  for (const b of violations) {
    const s = stats.get(locate(b.lng, b.lat) ?? "");
    if (!s) continue;
    s.hazardousViolations += b.openClassC;
    s.buildingsWithHazards += 1;
  }
  for (const [code, ys] of years) {
    if (!ys.length) continue;
    ys.sort((a, b) => a - b);
    stats.get(code)!.medianYearBuilt = ys[Math.floor(ys.length / 2)];
  }
  return stats;
}
