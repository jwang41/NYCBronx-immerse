# Heritage Immerse

An immersive web app for exploring historical sites. Each site combines:

| Layer | Powered by | Where |
|---|---|---|
| Cinematic opening flyover | **Google Earth Studio**, rendered and hosted on **Cloud Storage** | `FlyoverHero.tsx`, `earth-studio/` |
| Live 3D camera that moves as you scroll the story | **Google Maps Photorealistic 3D Tiles** (`gmp-map-3d`) | `Map3DView.tsx` |
| 360° panorama at ground level | **Google Street View** | `StreetView.tsx` |
| World map with site pins and region filter | **Maps JavaScript API** | `WorldMap.tsx` |
| "Ask the guide" chat | **Gemini on Vertex AI**, served from **Cloud Run** | `server/`, `GuideChat.tsx` |
| Frontend editing and hosting | **Lovable** (Vite + React + TypeScript + Tailwind) | `src/` |

Each site page also offers **Auto tour**, which scrolls through the chapters automatically, and **Narrate**, which reads them aloud with browser text-to-speech.

```
heritage-immerse/
├─ src/                    React app (Lovable-compatible)
│  ├─ data/sites.json      ← all content: sites, chapters, 3D camera poses
│  ├─ components/          WorldMap, Map3DView, FlyoverHero, StreetView, GuideChat, SiteCard
│  └─ pages/               Home (map + cards), SitePage (scrollytelling)
├─ server/                 Cloud Run API → Gemini (Vertex AI)
└─ earth-studio/           shot list, GCP setup, frames→MP4→Cloud Storage publisher
```

---

## 1. Google Cloud setup (one time)

```bash
gcloud auth login
./earth-studio/setup-gcp.sh <PROJECT_ID> <BUCKET_NAME> us-central1
```

This enables the required APIs, creates a public-read media bucket with CORS, and grants Cloud Run access to Vertex AI. Next, create a **browser API key** under *Google Maps Platform → Keys & Credentials*. Restrict it by HTTP referrer (`localhost:8080/*`, `*.lovable.app/*`, your domain) and by API.

## 2. Make the flyovers in Google Earth Studio

Earth Studio has no API; you create each project in the browser at https://earth.google.com/studio.

```bash
node earth-studio/shotlist.mjs            # coordinates and orbit settings for every site
node earth-studio/shotlist.mjs angkor-wat # one site
```

For each site:
1. **New Project → Quick Start → Orbit**. Paste the coordinates from the shot list and set the radius, altitude and 20 s duration.
2. **Render** at 1920×1080, JPEG frames, with *attribution on*. Unzip the download.
3. Publish it:
   ```bash
   export HERITAGE_BUCKET=<BUCKET_NAME>
   ./earth-studio/publish-flyover.sh angkor-wat ~/Downloads/angkor-wat/footage
   ```
   This encodes a streaming-ready H.264 `flyover.mp4` and a `poster.jpg`, then uploads both to `gs://BUCKET/flyovers/angkor-wat/`. It needs `ffmpeg` and `gcloud`.

Sites without a published flyover automatically fall back to a live orbit over Photorealistic 3D Tiles, so the app works before you render anything.

> Earth Studio terms: footage must keep the on-screen Google Earth attribution. The app also overlays it. Check the current Earth Studio terms before any commercial use.

## 3. Deploy the AI guide to Cloud Run

```bash
cd server
npm install
npm run deploy -- --project <PROJECT_ID> \
  --set-env-vars GOOGLE_CLOUD_PROJECT=<PROJECT_ID>,GOOGLE_CLOUD_LOCATION=us-central1,ALLOWED_ORIGINS="https://*.lovable.app,http://localhost:8080"
```

Optional: `GUIDE_MODEL` sets the Gemini model; the default is `gemini-2.5-flash`. The service only answers about sites in `sites.json`, validates input, and rate-limits each IP address.

Local run: `gcloud auth application-default login`, then `GOOGLE_CLOUD_PROJECT=<id> npm run dev` (port 8081; Vite proxies `/api` to it).

## 4. Run the frontend locally

```bash
cp .env.example .env.local
npm install
npm run dev
```

Fill in the key, bucket URL and guide URL in `.env.local`, then open http://localhost:8080.

## 5. Bring it into Lovable

Lovable projects sync two ways with GitHub:

1. In Lovable, create a project, then go to **Settings → GitHub → Connect** to create its repository.
2. Clone that repository, copy this folder's contents into it (replacing Lovable's starter files), then commit and push. Lovable picks up the code.
3. Set the `VITE_*` values. They are public, build-time values, so you can commit them in a `.env` file. Your Maps key stays protected by its referrer restriction. Never commit server credentials; the guide authenticates on Cloud Run as its service account.
4. Keep iterating in Lovable's chat. For example: *"Add a timeline slider to SitePage that jumps between chapters"* or *"Add Petra, Jordan to sites.json with four chapters and camera poses"*.
5. **Publish** in Lovable. Add your `*.lovable.app` or custom domain to the Maps key referrers, `ALLOWED_ORIGINS` and `earth-studio/cors.json`.

## Bronx Housing in 3D (`/bronx`)

This is a live housing map of the Bronx built from **NYC Open Data**, queried directly from the browser through the Socrata API. No backend is needed.

| Layer | Dataset | How it's drawn |
|---|---|---|
| Affordable housing | HPD *Affordable Housing Production by Building* (`hg8x-zxpr`) | 3D columns; height = affordable homes, gold = new construction, teal = preservation |
| Buildings with 20+ homes | DCP *PLUTO* (`64uk-42ks`) | circles sized by homes, colored by era built |
| Hazardous conditions | HPD *Housing Maintenance Code Violations* (`wvxf-dwi5`), open Class C, grouped per building on the server | red circles sized by violation count |
| Neighborhoods | DCP *2020 NTAs* (`9nt8-h7nd`) | shaded by a chosen metric, computed in the browser by matching each point to its neighborhood |
| Community districts | DCP *Community Districts* (`5crt-au7u`) | gold outlines |
| Community service sites, in 10 categories with All/None and an operator filter | DCP *Facilities Database* (`ji82-xba5`) | colored dots, one color per category |
| Landmarks | LPC *Individual Landmark Sites* (`buis-pvji`) | white markers with an orange ring, plus an info card |
| Parks | NYC Parks *Parks Properties* (`enfh-gkve`) | green polygons |
| ZIP codes by heat vulnerability | DOHMH *Heat Vulnerability Index* (`4mhf-duep`) + *MODZCTA* (`pri4-ifjk`) | shaded 1–5 |

**Walking & pedestrian safety** (NYC Open Data datasets tagged *pedestrian*, plus Vision Zero crash data):

| Layer | Dataset(s) |
|---|---|
| Pedestrians injured or killed, last 2 years | NYPD *Motor Vehicle Collisions – Crashes* (`h9gi-nx95`) |
| Safer crossings: accessible signals, leading pedestrian intervals, Barnes Dance, plazas | DOT `de3m-c5p4`, `xc4v-ntf4`, `8kuj-2n3u`, `5dck-9m6g` |
| Vision Zero priority intersections and corridors | DOT `tmt9-43em`, `36nr-7fbp` |
| Busiest walking streets (demand ranks 1–3) | DOT *Pedestrian Mobility Plan* (`fwpa-qxaf`) |
| Open Streets and park trails | DOT `uiay-nctu`, NYC Parks `vjbm-hsyr` |

Datasets without a borough column are queried by bounding box, then clipped to the Bronx neighborhood boundaries in the browser.

**Nonprofits (IRS 501(c)(3)).** This layer isn't on NYC Open Data. It comes from the IRS *Exempt Organizations Business Master File* (`eo_ny.csv`): every 501(c)(3) with a Bronx ZIP code (104xx). The IRS file has no coordinates, so `scripts/build-bronx-nonprofits.mts` looks up each address with NYC Planning's GeoSearch and keeps only exact matches on a Bronx tax lot. PO boxes and unmatched addresses are counted but not mapped. The result is committed as `public/data/bronx-nonprofits.json` and loaded by the page. Dots are colored by NTEE activity group (religion, human services, education, arts, housing & community development, youth & recreation, health, other), with category checkboxes. Info cards link to ProPublica's Nonprofit Explorer for filings. The IRS updates the file monthly; to refresh:

```
npx tsx scripts/build-bronx-nonprofits.mts
```

**Walk access for low-income households.** Every info card shows *Within a 10-minute walk*: the nearest library, school and landmark with estimated walking minutes, plus counts of safer crossings and pedestrian injuries inside a gold 640 m ring. Neighborhoods can be shaded by *average walk from affordable homes to the nearest library* or by *pedestrians injured*. A one-click *walk access view* preset sets this up. Walking times are estimates (straight-line distance × 1.25 at 80 m/min), not routed directions.

**Bronx Immerse (`/bronx/immerse`).** An immersive story for each of the Bronx's 37 residential neighborhoods, in the style of the heritage site pages: a slow 3D orbit hero, then six scroll-driven chapters (the neighborhood, affordable housing, housing conditions, nonprofits & community, landmarks & parks, getting around on foot) that fly the photorealistic 3D camera to the place each chapter is about: the largest affordable project, the building with the most open hazardous violations, the nonprofit with the largest revenue, the earliest designated landmark, the street where the most pedestrians were hurt. Narrate, Auto tour, a Spiral shot in Orbit Studio, Google Earth links and Street View are included. Every sentence is generated from the same datasets as the map (`src/lib/bronxStories.ts`), so nothing is hand-written; chapters with no data are skipped. The map's sidebar and its info cards link to the story for the neighborhood.

**Google Earth / Earth Studio bridge.** Earth Studio has no API, so the hand-off is file based (`src/lib/earthExport.ts`):
- **KML of visible layers** opens in Google Earth.
- **Earth Studio shot list** (CSV) has coordinates, camera range, altitude, heading, tilt, the suggested Earth Studio template, and a Google Earth link for every neighborhood and landmark. Build the projects in Earth Studio, render them, then publish with `earth-studio/publish-flyover.sh`.
- Every info card has **Open in Google Earth**.

The page also has search (address, project, owner or neighborhood), filters, a neighborhood tour, a reset view, building and neighborhood detail cards with zoning (ZoLa) links, and a photorealistic 3D view of any building. The map is Google's vector map with deck.gl layers drawn on top (`src/pages/BronxHousing.tsx`, `src/lib/nycOpenData.ts`, `src/lib/bronxLayers.ts`).

Optional: set `VITE_NYC_OPEN_DATA_APP_TOKEN` (free from data.cityofnewyork.us) to avoid anonymous rate limits.

## Adding a site

Add an entry to `src/data/sites.json` with `slug`, coordinates, summary and chapters. Each chapter's `camera` sets where the 3D view flies: `range` is distance in metres, `tilt` is 0 for top-down up to about 80 for near-horizon, and `heading` is the compass direction. Then run `npm run sync-data` in `server/` and redeploy the guide so it knows about the new site, and render a flyover with the shot list.
