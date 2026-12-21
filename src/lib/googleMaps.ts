/**
 * Loads the Google Maps JavaScript API once and exposes importLibrary().
 * The "beta" channel is used because it includes the photorealistic 3D map element.
 */
let loading: Promise<void> | null = null;

export const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
export const MAP_ID = (import.meta.env.VITE_GOOGLE_MAP_ID as string | undefined) || "DEMO_MAP_ID";

function load(): Promise<void> {
  // The typings declare `google` as always present; at runtime it only exists after the script loads.
  if (typeof (window as { google?: typeof google }).google?.maps?.importLibrary === "function") {
    return Promise.resolve();
  }
  if (loading) return loading;

  loading = new Promise<void>((resolve, reject) => {
    if (!MAPS_KEY) {
      reject(new Error("Set VITE_GOOGLE_MAPS_API_KEY to enable maps and 3D views."));
      return;
    }
    const callback = "__heritageMapsReady";
    (window as unknown as Record<string, () => void>)[callback] = () => resolve();

    const params = new URLSearchParams({ key: MAPS_KEY, v: "beta", loading: "async", callback });
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    script.onerror = () => {
      loading = null;
      reject(new Error("Google Maps failed to load. Check the API key and referrer restrictions."));
    };
    document.head.append(script);
  });
  return loading;
}

export async function importLibrary<T = unknown>(name: string): Promise<T> {
  await load();
  return (await google.maps.importLibrary(name)) as T;
}

/* ---- Minimal typings for the 3D map element (maps3d library). ---- */
export interface LatLngAltitudeLiteral {
  lat: number;
  lng: number;
  altitude: number;
}
export interface Camera3D {
  center: LatLngAltitudeLiteral;
  range: number;
  tilt: number;
  heading: number;
}
export interface Map3DElement extends HTMLElement, Partial<Camera3D> {
  mode?: string;
  flyCameraTo(opts: { endCamera: Camera3D; durationMillis?: number }): void;
  flyCameraAround(opts: { camera: Camera3D; durationMillis?: number; rounds?: number }): void;
  stopCameraAnimation(): void;
}
export interface Maps3DLibrary {
  Map3DElement: new (opts: Partial<Camera3D> & { mode?: string; defaultUIHidden?: boolean }) => Map3DElement;
}
