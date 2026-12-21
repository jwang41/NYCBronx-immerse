/**
 * Bridges from the web map to Google Earth and Google Earth Studio.
 * Earth Studio has no public API, so the hand-off is file based:
 *  - KML placemarks open in Google Earth (web or Pro) and can serve as a visual reference.
 *  - The Earth Studio shot list (CSV) gives exact coordinates and camera settings for each stop,
 *    for building Fly-To or Orbit projects. Renders then publish via earth-studio/publish-flyover.sh.
 */
import type { RGBA } from "./bronxLayers";

export interface ExportPoint {
  name: string;
  layer: string;
  lat: number;
  lng: number;
  description?: string;
  color: RGBA;
}

export interface ShotStop {
  name: string;
  type: string;
  lat: number;
  lng: number;
  /** Camera distance from the target in metres. */
  range: number;
  heading: number;
  tilt: number;
}

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
/** KML colors are aabbggrr. */
const kmlColor = ([r, g, b, a]: RGBA) => `${hex(a)}${hex(b)}${hex(g)}${hex(r)}`;

/** Google Earth for Web deep link: @lat,lng,altitude a, range d, fov y, heading h, tilt t. */
export const googleEarthUrl = (lat: number, lng: number, range = 600, heading = 0, tilt = 60) =>
  `https://earth.google.com/web/@${lat.toFixed(6)},${lng.toFixed(6)},30a,${Math.round(range)}d,35y,${Math.round(heading)}h,${Math.round(tilt)}t,0r`;

export function buildKml(title: string, points: ExportPoint[]): string {
  const styles = new Map<string, RGBA>();
  for (const p of points) styles.set(p.layer, p.color);
  const styleId = (layer: string) => "s-" + layer.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

  const byLayer = new Map<string, ExportPoint[]>();
  for (const p of points) byLayer.set(p.layer, [...(byLayer.get(p.layer) ?? []), p]);

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>${xml(title)}</name>
  <description>Exported from Bronx Housing in 3D. Data: NYC Open Data.</description>
${[...styles]
  .map(
    ([layer, color]) => `  <Style id="${styleId(layer)}">
    <IconStyle><color>${kmlColor(color)}</color><scale>0.8</scale>
      <Icon><href>https://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle>
    <LabelStyle><scale>0</scale></LabelStyle>
  </Style>`,
  )
  .join("\n")}
${[...byLayer]
  .map(
    ([layer, pts]) => `  <Folder><name>${xml(layer)} (${pts.length})</name>
${pts
  .map(
    (p) => `    <Placemark><name>${xml(p.name)}</name>${p.description ? `<description>${xml(p.description)}</description>` : ""}<styleUrl>#${styleId(layer)}</styleUrl><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`,
  )
  .join("\n")}
  </Folder>`,
  )
  .join("\n")}
</Document>
</kml>`;
}

export function buildShotList(stops: ShotStop[]): string {
  const header = [
    "name",
    "type",
    "latitude",
    "longitude",
    "camera_range_m",
    "camera_altitude_m",
    "heading_deg",
    "tilt_deg",
    "earth_studio_template",
    "google_earth_link",
  ];
  const csv = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = stops.map((s) => [
    s.name,
    s.type,
    s.lat.toFixed(6),
    s.lng.toFixed(6),
    s.range,
    Math.round(s.range * Math.cos((s.tilt * Math.PI) / 180)),
    s.heading,
    s.tilt,
    s.type === "Neighborhood" ? "Fly To" : "Orbit",
    googleEarthUrl(s.lat, s.lng, s.range, s.heading, s.tilt),
  ]);
  return [header, ...rows].map((r) => r.map(csv).join(",")).join("\r\n");
}

export function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
