// Builds public/data/bronx-nonprofits.json: every IRS 501(c)(3) organization with a Bronx
// mailing address (ZIP 104xx), placed on the map with NYC Planning's free geosearch.
//
//   npx tsx scripts/build-bronx-nonprofits.mts
//
// Sources:
//   IRS Exempt Organizations Business Master File, New York extract
//     https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf
//   NYC Planning Labs GeoSearch (Pelias on PAD, the city's address directory)
//     https://geosearch.planninglabs.nyc/
//
// Only exact address matches inside the Bronx are kept (same house number, a real Bronx
// tax lot). PO boxes and addresses the city can't match are counted and left off the map.
// Geocoding results are cached in the OS temp folder, so re-runs only look up new addresses.

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadNeighborhoods, containsPoint } from "../src/lib/nycOpenData.ts";

const IRS_URL = "https://www.irs.gov/pub/irs-soi/eo_ny.csv";
const GEOSEARCH = "https://geosearch.planninglabs.nyc/v2/search";
const OUT = new URL("../public/data/bronx-nonprofits.json", import.meta.url);
const CACHE = join(tmpdir(), "bronx-nonprofits-geocache.json");
const CONCURRENCY = 6;

type Hit = { lat: number; lng: number; bbl: string } | null;

// ---------------------------------------------------------------- IRS file
console.log("Downloading IRS EO BMF (NY)…");
const res = await fetch(IRS_URL);
if (!res.ok) throw new Error(`IRS download failed: ${res.status}`);
const irsUpdated = new Date(res.headers.get("last-modified") ?? Date.now()).toISOString().slice(0, 10);
const lines = (await res.text()).split(/\r?\n/).filter(Boolean);
const header = lines[0].split(",");
const col = (name: string) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`IRS file has no ${name} column`);
  return i;
};
const C = {
  ein: col("EIN"), name: col("NAME"), street: col("STREET"), zip: col("ZIP"), sub: col("SUBSECTION"),
  ruling: col("RULING"), foundation: col("FOUNDATION"), status: col("STATUS"), ntee: col("NTEE_CD"),
  revenue: col("REVENUE_AMT"), assets: col("ASSET_AMT"), taxPeriod: col("TAX_PERIOD"),
};
// The IRS file has no quoted fields, so a plain split is safe; guard anyway.
const rows = lines.slice(1).map((l) => l.split(",")).filter((r) => r.length === header.length);
const bronx = rows.filter((r) => r[C.zip].startsWith("104") && r[C.sub] === "03");
console.log(`  ${bronx.length} Bronx 501(c)(3) records (IRS file dated ${irsUpdated})`);

// ---------------------------------------------------------------- geocode
const cache: Record<string, Hit> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
const UNIT = /\s+(APT|APARTMENT|STE|SUITE|FL|FLR|FLOOR|RM|ROOM|UNIT|BSMT|BASEMENT|DEPT|BLDG|LOWR|UPPR|FRNT|REAR|#)\b.*$/i;
const PO_BOX = /\b(P\.?\s*O\.?\s*BOX|POB|BOX\s+\d)/i;

const cleanStreet = (s: string) => s.replace(/\s+/g, " ").replace(UNIT, "").replace(/\s+#\s*\S+$/, "").trim();
const houseNumber = (s: string) => (s.match(/^(\d+)/)?.[1] ?? "").replace(/^0+/, "");

async function geocode(street: string, zip: string): Promise<Hit> {
  const key = `${street}|${zip}`;
  if (key in cache) return cache[key];
  const num = houseNumber(street);
  let hit: Hit = null;
  if (num) {
    const url = `${GEOSEARCH}?size=1&text=${encodeURIComponent(`${street}, Bronx, NY ${zip}`)}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(String(r.status));
        const f = (await r.json()).features?.[0];
        const p = f?.properties;
        const bbl = p?.addendum?.pad?.bbl as string | undefined;
        const sameNumber = String(p?.housenumber ?? "").match(/^(\d+)/)?.[1]?.replace(/^0+/, "") === num;
        if (p?.borough === "Bronx" && bbl?.startsWith("2") && sameNumber) {
          const [lng, lat] = f.geometry.coordinates;
          hit = { lat: +lat.toFixed(6), lng: +lng.toFixed(6), bbl };
        }
        break;
      } catch (e) {
        if (attempt === 2) {
          console.warn(`  lookup failed for "${street}": ${(e as Error).message}`);
          return null; // not cached, so a re-run tries again
        }
        await new Promise((s) => setTimeout(s, 1500 * (attempt + 1)));
      }
    }
  }
  cache[key] = hit;
  return hit;
}

const todo = bronx.map((r) => ({ r, street: cleanStreet(r[C.street]), zip: r[C.zip].slice(0, 5) }));
const hits: Hit[] = new Array(todo.length).fill(null);
let next = 0, done = 0, poBoxes = 0;
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (next < todo.length) {
      const i = next++;
      const t = todo[i];
      if (PO_BOX.test(t.street)) { poBoxes++; done++; continue; }
      hits[i] = await geocode(t.street, t.zip);
      if (++done % 250 === 0) {
        console.log(`  geocoded ${done}/${todo.length}`);
        writeFileSync(CACHE, JSON.stringify(cache));
      }
    }
  }),
);
writeFileSync(CACHE, JSON.stringify(cache));

// ---------------------------------------------------------------- neighborhoods
const ntas = await loadNeighborhoods();
const ntaOf = (lng: number, lat: number) =>
  ntas.features.find((f) => containsPoint(f.geometry, [lng, lat]))?.properties.code ?? "";

// ---------------------------------------------------------------- write
const FIELDS = ["ein", "name", "address", "zip", "ntee", "rulingYear", "foundation", "revenue", "assets", "taxPeriod", "lat", "lng", "bbl", "nta"] as const;
const out: (string | number)[][] = [];
todo.forEach(({ r, street, zip }, i) => {
  const h = hits[i];
  if (!h) return;
  out.push([
    r[C.ein], r[C.name].trim(), street, zip, r[C.ntee].trim(), Number(r[C.ruling].slice(0, 4)) || 0,
    r[C.foundation], Number(r[C.revenue]) || 0, Number(r[C.assets]) || 0, r[C.taxPeriod],
    h.lat, h.lng, h.bbl, ntaOf(h.lng, h.lat),
  ]);
});

mkdirSync(new URL("../public/data/", import.meta.url), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify({
    source: "IRS Exempt Organizations Business Master File (eo_ny.csv), geocoded with NYC Planning GeoSearch",
    sourceUrl: "https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf",
    irsFileDate: irsUpdated,
    generated: new Date().toISOString().slice(0, 10),
    counts: { bronx501c3: bronx.length, mapped: out.length, poBoxes, unmatched: bronx.length - out.length - poBoxes },
    fields: FIELDS,
    rows: out,
  }),
);
console.log(
  `Wrote ${out.length} mapped nonprofits (${poBoxes} PO boxes, ${bronx.length - out.length - poBoxes} unmatched addresses) → public/data/bronx-nonprofits.json`,
);
