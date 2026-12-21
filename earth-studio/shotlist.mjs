#!/usr/bin/env node
// Prints a Google Earth Studio shot list for every site (or one slug):
//   node earth-studio/shotlist.mjs [slug]
// Earth Studio has no public API, so you build each project in the browser
// (https://earth.google.com/studio). This gives you the exact values to type in.
import { readFileSync } from "node:fs";

const sites = JSON.parse(readFileSync(new URL("../src/data/sites.json", import.meta.url), "utf8"));
const only = process.argv[2];

for (const s of sites.filter((x) => !only || x.slug === only)) {
  const { range, tilt, heading } = s.camera;
  console.log(`
━━ ${s.name} (${s.slug}) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Quick-Start template : Orbit
Location             : ${s.lat}, ${s.lng}   (paste into the search box)
Orbit radius         : ~${Math.round(range * Math.sin((tilt * Math.PI) / 180))} m
Camera altitude      : ~${Math.round(range * Math.cos((tilt * Math.PI) / 180))} m above the site
Starting heading     : ${heading}°
Duration / FPS       : 20 s @ 30 fps   (600 frames)
Render               : 1920x1080, JPEG frames, attribution ON
Publish              : ./earth-studio/publish-flyover.sh ${s.slug} <unzipped-frames-dir>`);
}
