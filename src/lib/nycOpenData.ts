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
  facilities: { id: "ji82-xba5", name: "Facilities Database", agency: "DCP" },
  landmarks: { id: "buis-pvji", name: "Individual Landmark Sites", agency: "LPC" },
  parks: { id: "enfh-gkve", name: "Parks Properties", agency: "NYC Parks" },
  heat: { id: "4mhf-duep", name: "Heat Vulnerability Index Rankings", agency: "DOHMH" },
  zctas: { id: "pri4-ifjk", name: "Modified ZIP Code Tabulation Areas", agency: "DOHMH" },
  // Pedestrian datasets (NYC Open Data "pedestrian" tag + Vision Zero crash data)
  crashes: { id: "h9gi-nx95", name: "Motor Vehicle Collisions – Crashes", agency: "NYPD" },
  pedDemand: { id: "fwpa-qxaf", name: "Pedestrian Mobility Plan Pedestrian Demand", agency: "DOT" },
  aps: { id: "de3m-c5p4", name: "Accessible Pedestrian Signal Locations", agency: "DOT" },
  lpi: { id: "xc4v-ntf4", name: "VZV Leading Pedestrian Interval Signals", agency: "DOT" },
  barnes: { id: "8kuj-2n3u", name: "Exclusive Pedestrian Signal (Barnes Dance) Locations", agency: "DOT" },
  plazas: { id: "5dck-9m6g", name: "NYC DOT Pedestrian Plazas", agency: "DOT" },
  priorityX: { id: "tmt9-43em", name: "VZV Priority Intersections", agency: "DOT" },
  corridors: { id: "36nr-7fbp", name: "VZV Priority Corridors", agency: "DOT" },
  openStreets: { id: "uiay-nctu", name: "Open Streets Locations", agency: "DOT" },
  trails: { id: "vjbm-hsyr", name: "Parks Trails", agency: "NYC Parks" },
  // Not on NYC Open Data: IRS file, geocoded by scripts/build-bronx-nonprofits.mts
  nonprofits: { id: "irs-eo-bmf", name: "Exempt Organizations Business Master File (501(c)(3))", agency: "IRS" },
} as const;

/** Bronx bounding box for datasets without a borough column (filtered to the real boundary in the app). */
const BRONX_BOX = "40.918, -73.934, 40.785, -73.765";

const EXTERNAL_PAGES: Record<string, string> = {
  "irs-eo-bmf": "https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf",
};
export const datasetPage = (id: string) => EXTERNAL_PAGES[id] ?? `https://data.cityofnewyork.us/d/${id}`;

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

export interface Facility {
  kind: "facility";
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  /** FacDB facility group, e.g. "HEALTH CARE". Mapped to app categories in bronxLayers.ts. */
  group: string;
  subgroup: string;
  type: string;
  operator: string;
  /** "Public" (government-run) or "Non-public" (nonprofit or private). */
  operatorType: string;
  oversight: string;
  capacity: string;
  nta: string;
}

export interface Landmark {
  kind: "landmark";
  id: string;
  name: string;
  alsoKnownAs: string;
  address: string;
  lat: number;
  lng: number;
  lpNumber: string;
  designated: string;
  category: string;
  reportUrl: string;
  nta: string;
}

export interface ParkProps {
  name: string;
  propNum: string;
  acres: number;
  category: string;
  subcategory: string;
  address: string;
}

export interface HeatProps {
  zip: string;
  label: string;
  /** NYC Heat Vulnerability Index: 1 (lowest risk) to 5 (highest). */
  hvi: number;
}

export interface PedCrash {
  kind: "crash";
  id: string;
  date: string;
  lat: number;
  lng: number;
  injured: number;
  killed: number;
  street: string;
  factor: string;
}

export type CrossingType = "aps" | "lpi" | "barnes" | "plaza" | "priority";

export interface Crossing {
  kind: "crossing";
  id: string;
  type: CrossingType;
  name: string;
  detail: string;
  lat: number;
  lng: number;
}

export type WalkLineType = "demand" | "openStreet" | "corridor" | "trail";

export interface WalkLineProps {
  type: WalkLineType;
  name: string;
  detail: string;
  /** Pedestrian demand rank: 1 Global, 2 Regional, 3 Neighborhood (busiest first). */
  rank?: number;
}

export type WalkLines = GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString, WalkLineProps>;

export type HousingFeature = AffordableBuilding | ResidentialBuilding | ViolationBuilding | Facility | Landmark | PedCrash | Crossing;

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

/** Community facilities (FacDB) in the given groups, e.g. schools, health care, human services. */
export async function loadFacilities(groups: string[]): Promise<Facility[]> {
  type Row = Record<string, string | undefined>;
  const list = groups.map((g) => `'${g.replace(/'/g, "''")}'`).join(",");
  const rows = await soda<Row[]>(DATASETS.facilities.id, {
    $select: "uid,facname,address,latitude,longitude,facgroup,facsubgrp,factype,opname,optype,overagency,capacity,captype,nta2020",
    $where: `boro='BRONX' AND facgroup in (${list}) AND latitude IS NOT NULL`,
    $limit: "20000",
  });
  return rows.map((r, i) => ({
    kind: "facility",
    id: r.uid || `f-${i}`,
    name: titleCase(r.facname || "Unnamed facility"),
    address: titleCase(r.address || ""),
    lat: num(r.latitude),
    lng: num(r.longitude),
    group: r.facgroup || "",
    subgroup: titleCase(r.facsubgrp || ""),
    type: titleCase(r.factype || ""),
    operator: r.opname || "",
    operatorType: r.optype || "",
    oversight: r.overagency || "",
    capacity: r.capacity ? `${r.capacity} ${r.captype ?? ""}`.trim() : "",
    nta: r.nta2020 || "",
  }));
}

/* ---------------------------------------------------- IRS nonprofits */

export interface Nonprofit {
  kind: "nonprofit";
  id: string;
  ein: string;
  name: string;
  address: string;
  zip: string;
  /** NTEE code, e.g. "X20"; the first letter is the major group. Empty if the IRS has none. */
  ntee: string;
  rulingYear: number;
  /** IRS foundation code, e.g. "10" church, "15"/"16" public charity, "04" private foundation. */
  foundation: string;
  revenue: number;
  assets: number;
  /** Latest tax period on file, "YYYYMM", or "" if the organization doesn't file a 990. */
  taxPeriod: string;
  lat: number;
  lng: number;
  bbl: string;
  nta: string;
}

export interface NonprofitMeta {
  irsFileDate: string;
  generated: string;
  counts: { bronx501c3: number; mapped: number; poBoxes: number; unmatched: number };
}

/**
 * Bronx IRS 501(c)(3) organizations, pre-geocoded into public/data/bronx-nonprofits.json
 * (the IRS file has no coordinates). Rebuild with `npx tsx scripts/build-bronx-nonprofits.mts`.
 */
export async function loadNonprofits(): Promise<{ items: Nonprofit[]; meta: NonprofitMeta }> {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? "/";
  const res = await fetch(`${base}data/bronx-nonprofits.json`);
  if (!res.ok) throw new Error(`Nonprofit data returned HTTP ${res.status}`);
  const j = (await res.json()) as NonprofitMeta & { fields: string[]; rows: (string | number)[][] };
  const at = Object.fromEntries(j.fields.map((f, i) => [f, i]));
  const items = j.rows.map((r): Nonprofit => {
    const v = (f: string) => r[at[f]];
    return {
      kind: "nonprofit",
      id: `np-${v("ein")}`,
      ein: String(v("ein")),
      name: titleCase(String(v("name"))),
      address: titleCase(String(v("address"))),
      zip: String(v("zip")),
      ntee: String(v("ntee")),
      rulingYear: num(v("rulingYear")),
      foundation: String(v("foundation")),
      revenue: num(v("revenue")),
      assets: num(v("assets")),
      taxPeriod: String(v("taxPeriod") ?? ""),
      lat: num(v("lat")),
      lng: num(v("lng")),
      bbl: String(v("bbl")),
      nta: String(v("nta")),
    };
  });
  return { items, meta: { irsFileDate: j.irsFileDate, generated: j.generated, counts: j.counts } };
}

export async function loadLandmarks(): Promise<Landmark[]> {
  type Row = Record<string, string | undefined>;
  const rows = await soda<Row[]>(DATASETS.landmarks.id, {
    $select: "lpc_name,lpc_lpnumb,lpc_altern,address,desdate,landmarkty,url_report,latitude,longitude,nta2020",
    $where: "borough='BX' AND latitude IS NOT NULL",
    $limit: "2000",
  });
  // A few records (e.g. historic lampposts) have 0,0 instead of a location; leave them off the map.
  return rows.filter((r) => num(r.latitude) !== 0 && num(r.longitude) !== 0).map((r, i) => ({
    kind: "landmark",
    id: r.lpc_lpnumb || `lm-${i}`,
    name: r.lpc_name || "Landmark",
    alsoKnownAs: (r.lpc_altern || "").replace(/^also known as\s*/i, ""),
    address: r.address || "",
    lat: num(r.latitude),
    lng: num(r.longitude),
    lpNumber: r.lpc_lpnumb || "",
    designated: r.desdate?.slice(0, 10) || "",
    category: r.landmarkty || "Individual Landmark",
    reportUrl: r.url_report || "",
    nta: r.nta2020 || "",
  }));
}

export async function loadParks(): Promise<GeoJSON.FeatureCollection<Polygonal, ParkProps>> {
  const fc = await soda<GeoJSON.FeatureCollection<Polygonal, Record<string, string>>>(
    DATASETS.parks.id,
    { borough: "X", $limit: "2000" },
    "geojson",
  );
  return {
    type: "FeatureCollection",
    features: fc.features
      .filter((f) => f.geometry)
      .map((f) => ({
        ...f,
        properties: {
          name: f.properties.signname || f.properties.name311 || "Park",
          propNum: f.properties.gispropnum || "",
          acres: num(f.properties.acres),
          category: f.properties.typecategory || "",
          subcategory: f.properties.subcategory || "",
          address: f.properties.address || f.properties.location || "",
        },
      })),
  };
}

/** Bronx ZIP code areas joined to the Heat Vulnerability Index. */
export async function loadHeat(): Promise<GeoJSON.FeatureCollection<Polygonal, HeatProps>> {
  const [zips, hvi] = await Promise.all([
    soda<GeoJSON.FeatureCollection<Polygonal, Record<string, string>>>(
      DATASETS.zctas.id,
      { $where: "modzcta like '104%'", $limit: "100" },
      "geojson",
    ),
    soda<{ zcta20: string; hvi: string }[]>(DATASETS.heat.id, { $where: "zcta20 like '104%'", $limit: "100" }),
  ]);
  const byZip = new Map(hvi.map((r) => [r.zcta20, num(r.hvi)]));
  return {
    type: "FeatureCollection",
    features: zips.features.map((f) => ({
      ...f,
      properties: { zip: f.properties.modzcta, label: f.properties.label || f.properties.modzcta, hvi: byZip.get(f.properties.modzcta) ?? 0 },
    })),
  };
}

/** Crashes that injured or killed a pedestrian in the Bronx over the last `days` days. */
export async function loadPedCrashes(days = 730): Promise<PedCrash[]> {
  type Row = Record<string, string | undefined>;
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const rows = await soda<Row[]>(DATASETS.crashes.id, {
    $select:
      "collision_id,crash_date,latitude,longitude,on_street_name,cross_street_name,off_street_name,number_of_pedestrians_injured,number_of_pedestrians_killed,contributing_factor_vehicle_1",
    $where: `borough='BRONX' AND (number_of_pedestrians_injured>0 OR number_of_pedestrians_killed>0) AND crash_date>='${since}' AND latitude>40`,
    $limit: "20000",
  });
  return rows.map((r, i) => ({
    kind: "crash",
    id: r.collision_id || `c-${i}`,
    date: r.crash_date?.slice(0, 10) || "",
    lat: num(r.latitude),
    lng: num(r.longitude),
    injured: num(r.number_of_pedestrians_injured),
    killed: num(r.number_of_pedestrians_killed),
    street: titleCase(
      [r.on_street_name?.trim(), r.cross_street_name?.trim()].filter(Boolean).join(" & ") || r.off_street_name?.trim() || "Unknown location",
    ),
    factor: r.contributing_factor_vehicle_1 || "Unspecified",
  }));
}

/** Pedestrian crossing improvements. LPI and priority intersections come from a bounding box. */
export async function loadCrossings(): Promise<Crossing[]> {
  type Row = Record<string, string | undefined> & { the_geom?: GeoJSON.Point };
  const pt = (r: Row): [number, number] => (r.the_geom?.coordinates as [number, number]) ?? [num(r.long), num(r.lat)];
  const [aps, lpi, barnes, plazas, priority] = await Promise.all([
    soda<Row[]>(DATASETS.aps.id, { $where: "boroname='Bronx'", $limit: "5000" }),
    soda<Row[]>(DATASETS.lpi.id, { $where: `within_box(the_geom, ${BRONX_BOX})`, $limit: "5000" }),
    soda<Row[]>(DATASETS.barnes.id, { $where: "boroname='Bronx'", $limit: "5000" }),
    soda<Row[]>(DATASETS.plazas.id, { $where: "boroname='Bronx'", $limit: "100" }),
    soda<Row[]>(DATASETS.priorityX.id, { $where: `within_box(the_geom, ${BRONX_BOX})`, $limit: "1000" }),
  ]);
  const make = (type: CrossingType, r: Row, i: number, name: string, detail: string): Crossing => {
    const [lng, lat] = pt(r);
    return { kind: "crossing", id: `${type}-${i}`, type, name: titleCase(name), detail, lat, lng };
  };
  const year = (d?: string) => (d ? `installed ${d.slice(0, 4)}` : "");
  return [
    ...aps.map((r, i) => make("aps", r, i, r.location || "Signal", year(r.date_insta))),
    ...lpi.map((r, i) => make("lpi", r, i, `${r.main_street ?? ""} & ${r.cross_stree ?? ""}`, year(r.install_da))),
    ...barnes.map((r, i) => make("barnes", r, i, `${r.main_stree ?? ""} & ${r.cross_stre ?? ""}`, "All-way pedestrian phase")),
    ...plazas.map((r, i) => make("plaza", r, i, r.plazaname || "Pedestrian plaza", [r.onstreet, r.partner && `partner: ${r.partner}`].filter(Boolean).join(" · "))),
    ...priority.map((r, i) => make("priority", r, i, `${r.street_1 ?? ""} & ${r.street_2 ?? ""}`, "Vision Zero priority intersection")),
  ].filter((c) => c.lat > 40 && c.lng < -73);
}

/** Walking network: busiest pedestrian streets, Open Streets, Vision Zero corridors and Bronx park trails. */
export async function loadWalkLines(): Promise<WalkLines> {
  type FC = GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString, Record<string, string>>;
  const [demand, open, corridors, trails] = await Promise.all([
    soda<FC>(DATASETS.pedDemand.id, { $select: "the_geom,rank,street,category", $where: "boroname='Bronx' AND rank<='3'", $limit: "20000" }, "geojson"),
    soda<FC>(DATASETS.openStreets.id, { $where: "boroughname='Bronx'", $limit: "500" }, "geojson"),
    soda<FC>(DATASETS.corridors.id, { $where: `within_box(the_geom, ${BRONX_BOX})`, $limit: "500" }, "geojson"),
    soda<FC>(
      DATASETS.trails.id,
      { $select: "shape,park_name,trail_name,surface,difficulty,parkid", $where: "parkid like 'X%'", $limit: "5000" },
      "geojson",
    ),
  ]);
  const days: Record<string, string> = { sun: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" };
  const tag = (fc: FC, f: (p: Record<string, string>) => WalkLineProps) =>
    fc.features.filter((x) => x.geometry).map((x) => ({ ...x, properties: f(x.properties) }));
  return {
    type: "FeatureCollection",
    features: [
      ...tag(demand, (p) => ({
        type: "demand" as const,
        name: titleCase(p.street || "Street"),
        detail: `${p.category} pedestrian demand`,
        rank: num(p.rank),
      })),
      ...tag(open, (p) => ({
        type: "openStreet" as const,
        name: titleCase(p.appronstre || "Open Street"),
        detail: [
          p.apprfromst && p.apprtostre ? `${titleCase(p.apprfromst)} to ${titleCase(p.apprtostre)}` : "",
          p.apprdayswe ? p.apprdayswe.split(/[,; ]+/).map((d) => days[d.toLowerCase()] ?? d).join(", ") : "",
          p.orgname ? `run by ${p.orgname}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      })),
      ...tag(corridors, () => ({ type: "corridor" as const, name: "Vision Zero priority corridor", detail: "Street with a high share of serious pedestrian injuries" })),
      ...tag(trails, (p) => ({
        type: "trail" as const,
        name: p.park_name || "Park trail",
        detail: [p.trail_name, p.surface, p.difficulty?.split(":")[0] && `difficulty ${p.difficulty.split(":")[0]}`].filter(Boolean).join(" · "),
      })),
    ],
  };
}

/* ------------------------------------------------------- walking math */

/** Distance in metres between two lat/lng points (haversine). */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6_371_000;
  const toRad = Math.PI / 180;
  const dLat = (bLat - aLat) * toRad;
  const dLng = (bLng - aLng) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimated walking minutes: straight-line distance × 1.25 for the street grid, at 80 m/min (about 3 mph). */
export const walkMinutes = (m: number) => Math.max(1, Math.round((m * 1.25) / 80));

/** 10-minute walk ≈ 640 m straight-line at the factors above. */
export const TEN_MIN_WALK_M = 640;

export function nearest<T extends { lat: number; lng: number }>(items: T[], lat: number, lng: number) {
  let best: T | null = null;
  let bestD = Infinity;
  for (const it of items) {
    const d = metres(lat, lng, it.lat, it.lng);
    if (d < bestD) {
      bestD = d;
      best = it;
    }
  }
  return best ? { item: best, metres: bestD } : null;
}

export const within = <T extends { lat: number; lng: number }>(items: T[], lat: number, lng: number, m: number) =>
  items.filter((it) => Math.abs(it.lat - lat) < 0.02 && Math.abs(it.lng - lng) < 0.03 && metres(lat, lng, it.lat, it.lng) <= m);

/** True if the point falls inside any of the given areas (e.g. Bronx neighborhoods). */
export function inAreas(areas: AreaCollection, lng: number, lat: number) {
  return areas.features.some((f) => containsPoint(f.geometry, [lng, lat]));
}

/** Adds pedestrian-safety and walk-access metrics to the per-neighborhood stats. */
export function addWalkStats(
  stats: Map<string, AreaStats>,
  areas: AreaCollection,
  crashes: PedCrash[],
  affordable: AffordableBuilding[],
  libraries: { lat: number; lng: number }[],
) {
  const index = areas.features.map((f) => ({ code: f.properties.code, geom: f.geometry, box: bbox(f.geometry) }));
  const locate = (lng: number, lat: number) =>
    index.find((a) => lng >= a.box[0] && lng <= a.box[2] && lat >= a.box[1] && lat <= a.box[3] && containsPoint(a.geom, [lng, lat]))?.code;
  for (const c of crashes) {
    const s = stats.get(locate(c.lng, c.lat) ?? "");
    if (!s) continue;
    s.pedInjuries += c.injured;
    s.pedDeaths += c.killed;
  }
  if (!libraries.length) return stats;
  const sum = new Map<string, { minutes: number; homes: number }>();
  for (const b of affordable) {
    const code = locate(b.lng, b.lat);
    const n = nearest(libraries, b.lat, b.lng);
    if (!code || !n) continue;
    const acc = sum.get(code) ?? { minutes: 0, homes: 0 };
    acc.minutes += walkMinutes(n.metres) * b.totalUnits;
    acc.homes += b.totalUnits;
    sum.set(code, acc);
  }
  for (const [code, acc] of sum) {
    const s = stats.get(code);
    if (s && acc.homes) s.libraryWalkMin = acc.minutes / acc.homes;
  }
  return stats;
}

function titleCase(s: string) {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Ps|Is|Ms|Jhs|Hs|Llc|Inc|Nyc|Ymca|Cuny)\b/g, (w) => w.toUpperCase());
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
  pedInjuries: number;
  pedDeaths: number;
  /** Average walk (minutes) from affordable homes in the area to the nearest public library. */
  libraryWalkMin: number;
}

export const emptyStats = (): AreaStats => ({
  pedInjuries: 0,
  pedDeaths: 0,
  libraryWalkMin: 0,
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
