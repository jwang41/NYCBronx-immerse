/**
 * Immersive Bronx neighborhood stories, generated entirely from the data the /bronx map uses
 * (NYC Open Data + the IRS nonprofit file). Every sentence is filled in from those records,
 * so nothing here is hand-written history; if a dataset has nothing for a neighborhood, that
 * chapter is left out.
 */
import {
  addWalkStats,
  aggregateByArea,
  centroid,
  containsPoint,
  loadAffordable,
  loadFacilities,
  loadLandmarks,
  loadNeighborhoods,
  loadNonprofits,
  loadParks,
  loadPedCrashes,
  loadResidential,
  loadViolations,
  nearest,
  walkMinutes,
  type AffordableBuilding,
  type AreaCollection,
  type AreaStats,
  type Facility,
  type Landmark,
  type Nonprofit,
  type ParkProps,
  type PedCrash,
  type Polygonal,
  type ResidentialBuilding,
  type ViolationBuilding,
} from "./nycOpenData";
import { ALL_FACILITY_GROUPS, categoryOf, nonprofitCategoryOf } from "./bronxLayers";

export interface StoryChapter {
  kicker: string;
  title: string;
  body: string;
  /** Where the 3D camera looks for this chapter. */
  lat: number;
  lng: number;
  pose: { range: number; tilt: number; heading: number };
  /** Small facts shown under the text. */
  facts?: [string, string][];
}

export interface BronxStory {
  slug: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
  chapters: StoryChapter[];
  summary: { affordableUnits: number; nonprofits: number; landmarks: number; pedInjuries: number };
}

export interface StorySet {
  stories: BronxStory[];
  loadedAt: string;
  irsFileDate: string;
}

export const storySlug = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const fmt = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const money = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)} million` : `$${fmt(n)}`;
const listNames = (names: string[], max = 3) =>
  names.length <= max
    ? names.join(names.length === 2 ? " and " : ", ").replace(/, ([^,]*)$/, ", and $1")
    : `${names.slice(0, max).join(", ")} and ${plural(names.length - max, "other")}`;

type Box = [number, number, number, number];
function bboxOf(g: Polygonal): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const poly of polys)
    for (const [x, y] of poly[0]) {
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], y);
    }
  return b;
}

/** Index of which neighborhood each point falls in. */
function makeLocator(areas: AreaCollection) {
  const index = areas.features.map((f) => ({ code: f.properties.code, geom: f.geometry, box: bboxOf(f.geometry) }));
  return (lng: number, lat: number) =>
    index.find((a) => lng >= a.box[0] && lng <= a.box[2] && lat >= a.box[1] && lat <= a.box[3] && containsPoint(a.geom, [lng, lat]))
      ?.code ?? "";
}

function groupBy<T>(items: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  }
  return m;
}

let cached: Promise<StorySet> | null = null;

/** Loads every dataset once per page session and builds all neighborhood stories. */
export function loadBronxStories(): Promise<StorySet> {
  cached ??= build().catch((e) => {
    cached = null; // allow a retry
    throw e;
  });
  return cached;
}

async function build(): Promise<StorySet> {
  const [areas, affordable, residential, violations, facilities, landmarks, parks, nonprofits, crashes] = await Promise.all([
    loadNeighborhoods(),
    loadAffordable(),
    loadResidential(20),
    loadViolations(),
    loadFacilities(ALL_FACILITY_GROUPS),
    loadLandmarks(),
    loadParks(),
    loadNonprofits(),
    loadPedCrashes(730),
  ]);

  const libraries = facilities.filter((f) => f.group === "LIBRARIES");
  const stats = addWalkStats(aggregateByArea(areas, affordable, residential, violations), areas, crashes, affordable, libraries);
  const locate = makeLocator(areas);
  const byArea = {
    affordable: groupBy(affordable, (b) => locate(b.lng, b.lat)),
    residential: groupBy(residential, (b) => locate(b.lng, b.lat)),
    violations: groupBy(violations, (b) => locate(b.lng, b.lat)),
    facilities: groupBy(facilities, (f) => f.nta || locate(f.lng, f.lat)),
    landmarks: groupBy(landmarks, (l) => l.nta || locate(l.lng, l.lat)),
    nonprofits: groupBy(nonprofits.items, (n) => n.nta),
    crashes: groupBy(crashes, (c) => locate(c.lng, c.lat)),
    parks: groupBy(parks.features, (p) => {
      const [lng, lat] = centroid(p.geometry);
      return locate(lng, lat);
    }),
  };

  const residentialAreas = areas.features.filter((f) => f.properties.residential);
  const stories = residentialAreas
    .map((f) => {
      const code = f.properties.code;
      const [lng, lat] = centroid(f.geometry);
      return buildStory({
        code,
        name: f.properties.name,
        lat,
        lng,
        areaCount: residentialAreas.length,
        stats: stats.get(code),
        affordable: byArea.affordable.get(code) ?? [],
        residential: byArea.residential.get(code) ?? [],
        violations: byArea.violations.get(code) ?? [],
        facilities: byArea.facilities.get(code) ?? [],
        landmarks: byArea.landmarks.get(code) ?? [],
        nonprofits: byArea.nonprofits.get(code) ?? [],
        crashes: byArea.crashes.get(code) ?? [],
        parks: (byArea.parks.get(code) ?? []) as GeoJSON.Feature<Polygonal, ParkProps>[],
        libraries,
      });
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return { stories, loadedAt: new Date().toLocaleString(), irsFileDate: nonprofits.meta.irsFileDate };
}

interface AreaData {
  code: string;
  name: string;
  lat: number;
  lng: number;
  areaCount: number;
  stats?: AreaStats;
  affordable: AffordableBuilding[];
  residential: ResidentialBuilding[];
  violations: ViolationBuilding[];
  facilities: Facility[];
  landmarks: Landmark[];
  nonprofits: Nonprofit[];
  crashes: PedCrash[];
  parks: GeoJSON.Feature<Polygonal, ParkProps>[];
  libraries: Facility[];
}

function buildStory(a: AreaData): BronxStory {
  const s = a.stats;
  const chapters: StoryChapter[] = [];
  const sumUnits = (bs: AffordableBuilding[]) => bs.reduce((t, b) => t + b.totalUnits, 0);
  const affordableUnits = sumUnits(a.affordable);
  const homesInLarge = a.residential.reduce((t, b) => t + b.units, 0);
  const pedInjuries = a.crashes.reduce((t, c) => t + c.injured, 0);
  const pedDeaths = a.crashes.reduce((t, c) => t + c.killed, 0);

  // 1. Overview
  chapters.push({
    kicker: "The neighborhood",
    title: a.name,
    body:
      `${a.name} is one of the Bronx's ${a.areaCount} residential neighborhoods, as the city draws them in its 2020 Neighborhood Tabulation Areas (${a.code}). ` +
      `This story walks through what the city's open data and the IRS record here: housing, building conditions, nonprofits, landmarks and parks, and how safe it is to walk.`,
    lat: a.lat,
    lng: a.lng,
    pose: { range: 2600, tilt: 45, heading: 0 },
    facts: [
      ["Buildings with 20+ homes", a.residential.length ? `${fmt(a.residential.length)} (${fmt(homesInLarge)} homes)` : "none"],
      ...(s?.medianYearBuilt ? ([["Their median year built", String(s.medianYearBuilt)]] as [string, string][]) : []),
      ["Affordable homes since 2014", fmt(affordableUnits)],
      ["Nonprofits (501(c)(3))", fmt(a.nonprofits.length)],
      ["Landmarks · parks", `${fmt(a.landmarks.length)} · ${fmt(a.parks.length)}`],
    ],
  });

  // 2. Affordable housing
  if (a.affordable.length) {
    const top = [...a.affordable].sort((x, y) => y.totalUnits - x.totalUnits)[0];
    const newBuild = sumUnits(a.affordable.filter((b) => b.constructionType === "New Construction"));
    const preserved = sumUnits(a.affordable.filter((b) => b.constructionType === "Preservation"));
    const extremelyLow = a.affordable.reduce((t, b) => t + b.extremelyLow, 0);
    const started = top.startDate ? `, started in ${top.startDate.slice(0, 4)}` : "";
    const split =
      newBuild && preserved
        ? `${fmt(newBuild)} in new buildings and ${fmt(preserved)} preserved in existing ones.`
        : newBuild
          ? "All of them are in new buildings."
          : "All of them were preserved in existing buildings rather than newly built.";
    const elis = extremelyLow
      ? ` ${plural(extremelyLow, "home")} ${extremelyLow === 1 ? "is" : "are"} set aside for extremely low-income households.`
      : "";
    chapters.push({
      kicker: "Affordable housing",
      title: `${fmt(affordableUnits)} affordable homes`,
      body:
        `Since 2014, the city's housing agency (HPD) has counted ${plural(affordableUnits, "affordable home")} here in ${plural(a.affordable.length, "building")}. ` +
        `${split}${elis} ` +
        `The camera is on the largest, ${nice(top.projectName)} at ${nice(top.address)}, with ${plural(top.totalUnits, "affordable home")}${started}.`,
      lat: top.lat,
      lng: top.lng,
      pose: { range: 450, tilt: 65, heading: 40 },
      facts: [
        ["Largest project", nice(top.projectName)],
        ["Address", nice(top.address)],
        ["Type", top.constructionType],
      ],
    });
  }

  // 3. Housing conditions
  if (a.violations.length) {
    const worst = [...a.violations].sort((x, y) => y.openClassC - x.openClassC)[0];
    const total = a.violations.reduce((t, b) => t + b.openClassC, 0);
    chapters.push({
      kicker: "Housing conditions",
      title: `${fmt(total)} open hazardous violations`,
      body:
        `${plural(a.violations.length, "building")} here ${a.violations.length === 1 ? "has" : "have"} open Class C violations, the city's "immediately hazardous" category ` +
        `(for example lead paint, no heat or hot water, or vermin), ${fmt(total)} in all. ` +
        `The camera is on the building with the most: ${nice(worst.address)}, with ${plural(worst.openClassC, "open Class C violation")}.`,
      lat: worst.lat,
      lng: worst.lng,
      pose: { range: 380, tilt: 62, heading: 120 },
      facts: [
        ["Buildings with open Class C", fmt(a.violations.length)],
        ["Most at one building", `${fmt(worst.openClassC)} · ${nice(worst.address)}`],
      ],
    });
  }

  // 4. Nonprofits and community services
  if (a.nonprofits.length || a.facilities.length) {
    const byCat = new Map<string, number>();
    for (const n of a.nonprofits) {
      const label = nonprofitCategoryOf(n).label;
      byCat.set(label, (byCat.get(label) ?? 0) + 1);
    }
    const topCats = [...byCat].filter(([l]) => !l.startsWith("Other")).sort((x, y) => y[1] - x[1]).slice(0, 3);
    const biggest = [...a.nonprofits].filter((n) => n.revenue > 0).sort((x, y) => y.revenue - x.revenue)[0];
    const schools = a.facilities.filter((f) => f.group === "SCHOOLS (K-12)").length;
    const libs = a.facilities.filter((f) => f.group === "LIBRARIES").length;
    const focus = biggest ?? a.facilities[0];
    const parts: string[] = [];
    if (a.nonprofits.length)
      parts.push(
        `${plural(a.nonprofits.length, "IRS-registered 501(c)(3) organization")} ${a.nonprofits.length === 1 ? "lists" : "list"} a mailing address here.` +
          (topCats.length ? ` The most common kinds: ${topCats.map(([l, n]) => `${l.toLowerCase()} (${fmt(n)})`).join(", ")}.` : ""),
      );
    if (biggest)
      parts.push(`The camera is on the one with the largest reported revenue, ${biggest.name} at ${biggest.address} (${money(biggest.revenue)}).`);
    if (a.facilities.length)
      parts.push(
        `The city also lists ${plural(a.facilities.length, "community service site")} here, including ${plural(schools, "school")} and ${plural(libs, "public library", "public libraries")}.`,
      );
    const topFac = [...new Set(a.facilities.map((f) => categoryOf(f)?.label).filter(Boolean))].slice(0, 3) as string[];
    chapters.push({
      kicker: "Nonprofits & community",
      title: `${fmt(a.nonprofits.length)} nonprofits`,
      body: parts.join(" "),
      lat: focus?.lat ?? a.lat,
      lng: focus?.lng ?? a.lng,
      pose: { range: 520, tilt: 60, heading: 200 },
      facts: [
        ["Community service sites", fmt(a.facilities.length)],
        ...(topFac.length ? ([["Kinds of sites", topFac.join(", ")]] as [string, string][]) : []),
      ],
    });
  }

  // 5. Landmarks and parks
  if (a.landmarks.length || a.parks.length) {
    const lms = [...a.landmarks].sort((x, y) => x.designated.localeCompare(y.designated));
    const park = [...a.parks].sort((x, y) => y.properties.acres - x.properties.acres)[0];
    const first = lms[0];
    const parts: string[] = [];
    if (lms.length)
      parts.push(
        `${plural(lms.length, "place")} here ${lms.length === 1 ? "is a" : "are"} designated New York City ${lms.length === 1 ? "landmark" : "landmarks"}: ${listNames(lms.map((l) => l.name))}. ` +
          `The earliest designated is ${first.name}, in ${first.designated.slice(0, 4)}.`,
      );
    if (park)
      parts.push(
        `${plural(a.parks.length, "park property", "park properties")} ${a.parks.length === 1 ? "lies" : "lie"} mostly within the neighborhood; the largest is ${park.properties.name} (${park.properties.acres.toFixed(1)} acres).`,
      );
    const [plng, plat] = park ? centroid(park.geometry) : [a.lng, a.lat];
    chapters.push({
      kicker: "Landmarks & parks",
      title: first ? first.name : park!.properties.name,
      body: parts.join(" "),
      lat: first?.lat ?? plat,
      lng: first?.lng ?? plng,
      pose: first ? { range: 320, tilt: 66, heading: 300 } : { range: 1200, tilt: 55, heading: 300 },
      facts: [
        ["Landmarks", fmt(lms.length)],
        ...(park ? ([["Largest park", `${park.properties.name} · ${park.properties.acres.toFixed(1)} acres`]] as [string, string][]) : []),
      ],
    });
  }

  // 6. Walking
  {
    const streets = groupBy(a.crashes, (c) => c.street);
    const hot = [...streets].map(([street, cs]) => ({ street, cs, hurt: cs.reduce((t, c) => t + c.injured + c.killed, 0) })).sort((x, y) => y.hurt - x.hurt)[0];
    const lib = nearest(a.libraries, a.lat, a.lng);
    const libItem = lib?.item;
    const libMin = lib ? walkMinutes(lib.metres) : 0;
    const focus = hot ? { lat: avg(hot.cs.map((c) => c.lat)), lng: avg(hot.cs.map((c) => c.lng)) } : { lat: a.lat, lng: a.lng };
    const parts: string[] = [
      `In the last two years, ${plural(pedInjuries, "pedestrian")} ${pedInjuries === 1 ? "was" : "were"} injured and ${fmt(pedDeaths)} killed in traffic crashes here.`,
    ];
    if (hot?.street && hot.hurt > 1)
      parts.push(`The camera is on ${hot.street}, where the most pedestrians were hurt (${fmt(hot.hurt)}).`);
    if (s?.libraryWalkMin)
      parts.push(`From affordable homes here, the nearest public library is about ${Math.round(s.libraryWalkMin)} minutes away on foot, on average.`);
    if (libItem) parts.push(`From the middle of the neighborhood, the closest is ${libItem.name}, about ${libMin} minutes on foot.`);
    chapters.push({
      kicker: "Getting around on foot",
      title: `${fmt(pedInjuries)} pedestrians hurt`,
      body: parts.join(" "),
      lat: focus.lat,
      lng: focus.lng,
      pose: { range: 420, tilt: 60, heading: 80 },
      facts: [
        ["Injured · killed (2 yrs)", `${fmt(pedInjuries)} · ${fmt(pedDeaths)}`],
        ...(s?.libraryWalkMin ? ([["Avg. walk to a library", `≈ ${Math.round(s.libraryWalkMin)} min`]] as [string, string][]) : []),
      ],
    });
  }

  return {
    slug: storySlug(a.name),
    code: a.code,
    name: a.name,
    lat: a.lat,
    lng: a.lng,
    chapters,
    summary: { affordableUnits, nonprofits: a.nonprofits.length, landmarks: a.landmarks.length, pedInjuries },
  };
}

/** Agency records are often ALL CAPS; make them readable. Program codes like "COOP CITY.HRP.FY20" stay as recorded. */
function nice(s: string) {
  if (!s || /[a-z]/.test(s) || /\.\w/.test(s)) return s;
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n, suf) => n + suf.toLowerCase());
}

const avg = (xs: number[]) => xs.reduce((t, x) => t + x, 0) / xs.length;
