import raw from "./sites.json";

/** Camera pose for the photorealistic 3D map, relative to the site's lat/lng. */
export interface CameraPose {
  /** Distance from camera to the site centre, in metres. */
  range: number;
  /** 0 = looking straight down, 90 = horizon. */
  tilt: number;
  /** Compass heading in degrees. */
  heading: number;
}

export interface Chapter {
  kicker: string;
  title: string;
  body: string;
  camera: CameraPose;
}

export type Region = "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania";

export interface Site {
  slug: string;
  name: string;
  nativeName: string;
  period: string;
  culture: string;
  region: Region;
  location: string;
  lat: number;
  lng: number;
  summary: string;
  camera: CameraPose;
  chapters: Chapter[];
}

// sites.json is shared with the Cloud Run guide server (server/), so it stays plain JSON.
export const sites = raw as Site[];

export const regions: Region[] = ["North America", "South America", "Europe", "Asia", "Africa", "Oceania"];

export const getSite = (slug: string | undefined) => sites.find((s) => s.slug === slug);

export const nextSite = (slug: string) => {
  const i = sites.findIndex((s) => s.slug === slug);
  return sites[(i + 1) % sites.length];
};
