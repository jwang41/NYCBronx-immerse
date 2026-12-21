// Builds a "Build with Lovable" link that pre-fills a prompt describing Heritage Immerse,
// writes the prompt to lovable-prompt.txt, and opens the link in your default browser.
//   node lovable-link.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { exec } from "node:child_process";

const sites = JSON.parse(readFileSync(new URL("./src/data/sites.json", import.meta.url), "utf8"));
const list = sites.map((s) => `${s.name} (${s.location}; ${s.period}; ${s.lat}, ${s.lng})`).join("; ");

const prompt = `Build "Heritage Immerse", an immersive website for exploring historical sites (React + Tailwind). Dark theme: background #0f0d0a, parchment text #f3ead8, gold accent #c9a227, serif headings "Cormorant Garamond", body "Inter".

PAGES
1. Home "/": title "Fly through world history"; a Google Map (hybrid satellite) with a gold pin per site; region filter chips (All, North America, South America, Europe, Asia, Africa) synced to ?region=; a grid of site cards (number, period and culture, name and native name, summary, location, "Enter the immersive story").
2. Site page "/site/:slug":
 - Full-screen hero: autoplay muted looping flyover video from {VITE_MEDIA_BASE_URL}/flyovers/{slug}/flyover.mp4 with poster.jpg and a small "Google Earth" attribution. If there is no video, show a live orbiting Google Maps Photorealistic 3D map (Maps JavaScript API v=beta, maps3d library, Map3DElement, mode SATELLITE, flyCameraAround).
 - Scrollytelling: 4 story chapters on the left; a sticky 3D map on the right that flies (flyCameraTo) to each chapter's camera pose {range, tilt, heading} as the chapter scrolls into view; progress dots; Orbit and Recenter buttons.
 - Top bar: Back to map, "Narrate" (reads the active chapter with speechSynthesis), "Auto tour" (auto-scrolls chapters every 10 seconds).
 - Street View section: nearest outdoor panorama within 1500 m (StreetViewService.getPanorama).
 - Footer "Next journey" link to the next site.
3. Floating "Ask the guide" chat with suggested questions that answers questions about the current site using Lovable Cloud AI (edge function). Keep answers under 150 words and historically accurate.

DATA: put all sites in src/data/sites.ts with slug, name, nativeName, period, culture, region, location, lat, lng, summary, camera, and 4 historically accurate chapters each (kicker, title, body, camera). Sites: ${list}.

Read the Google Maps browser key from VITE_GOOGLE_MAPS_API_KEY and show a friendly notice in each map panel when it is missing. On mobile, the 3D map sticks to the top 45% of the screen above the chapters.`;

writeFileSync(new URL("./lovable-prompt.txt", import.meta.url), prompt);
const url = "https://lovable.dev/#prompt=" + encodeURIComponent(prompt);
console.log(`prompt: ${prompt.length} chars, link: ${url.length} chars`);

// cmd.exe treats % specially; double it so the encoded URL survives.
exec(`cmd /c start "" "${url.replace(/%/g, "%%")}"`);
