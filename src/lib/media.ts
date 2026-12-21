/**
 * Google Earth Studio flyovers are rendered offline, encoded with
 * earth-studio/publish-flyover.sh and stored in Cloud Storage as:
 *   gs://<bucket>/flyovers/<slug>/flyover.mp4
 *   gs://<bucket>/flyovers/<slug>/poster.jpg
 */
const base = ((import.meta.env.VITE_MEDIA_BASE_URL as string | undefined) || "").replace(/\/$/, "");

export const hasMedia = Boolean(base);

export const flyoverUrl = (slug: string) => `${base}/flyovers/${slug}/flyover.mp4`;
export const posterUrl = (slug: string) => `${base}/flyovers/${slug}/poster.jpg`;

const guideBase = ((import.meta.env.VITE_GUIDE_API_URL as string | undefined) || "").replace(/\/$/, "");
export const guideEndpoint = `${guideBase}/api/guide`;
