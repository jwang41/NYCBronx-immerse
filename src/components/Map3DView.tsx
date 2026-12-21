import { useEffect, useRef, useState } from "react";
import type { CameraPose, Site } from "@/data/sites";
import { importLibrary, type Camera3D, type Map3DElement, type Maps3DLibrary } from "@/lib/googleMaps";
import { MapNotice } from "./WorldMap";

/** Anything with an id and a location: a heritage site or a single building. */
type Target = Pick<Site, "slug" | "lat" | "lng">;

interface Props {
  site: Target;
  /** Camera pose to fly to; changes animate smoothly (used for scroll-driven storytelling). */
  pose: CameraPose;
  /** Start a slow continuous orbit instead of holding the pose. */
  orbit?: boolean;
  className?: string;
  showControls?: boolean;
}

const toCamera = (site: Target, pose: CameraPose): Camera3D => ({
  center: { lat: site.lat, lng: site.lng, altitude: 0 },
  range: pose.range,
  tilt: pose.tilt,
  heading: pose.heading,
});

/**
 * Google Photorealistic 3D Tiles via the Maps JavaScript API <gmp-map-3d> element.
 * This is the live, interactive counterpart to the pre-rendered Earth Studio flyover.
 */
export function Map3DView({ site, pose, orbit = false, className = "", showControls = true }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map3DElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orbiting, setOrbiting] = useState(orbit);
  const [ready, setReady] = useState(false);

  // Create the 3D element once per site.
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    (async () => {
      try {
        const { Map3DElement } = await importLibrary<Maps3DLibrary>("maps3d");
        if (cancelled || !container.current) return;
        const map = new Map3DElement({ ...toCamera(site, pose), mode: "SATELLITE" });
        map.style.width = "100%";
        map.style.height = "100%";
        container.current.replaceChildren(map);
        mapRef.current = map;
        setReady(true);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.slug]);

  // Fly to each new pose, or orbit.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.stopCameraAnimation();
    const camera = toCamera(site, pose);
    if (orbiting) {
      map.flyCameraAround({ camera, durationMillis: 60_000, rounds: 1 });
    } else {
      map.flyCameraTo({ endCamera: camera, durationMillis: 2500 });
    }
  }, [site, pose, orbiting, ready]);

  // Keep orbiting: restart the orbit each time one finishes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !orbiting) return;
    const restart = () => map.flyCameraAround({ camera: toCamera(site, pose), durationMillis: 60_000, rounds: 1 });
    map.addEventListener("gmp-animationend", restart);
    return () => map.removeEventListener("gmp-animationend", restart);
  }, [site, pose, orbiting, ready]);

  return (
    <div className={`relative overflow-hidden bg-black ${className}`}>
      <div ref={container} className="h-full w-full" />
      {error && <MapNotice message={error} />}
      {showControls && !error && (
        <div className="absolute bottom-12 left-4 flex gap-2">
          <button
            onClick={() => setOrbiting((o) => !o)}
            className="rounded-full bg-ink/80 px-4 py-2 text-xs font-semibold text-gold backdrop-blur hover:bg-gold hover:text-ink"
          >
            {orbiting ? "■ Stop orbit" : "⟳ Orbit"}
          </button>
          <button
            onClick={() => {
              setOrbiting(false);
              mapRef.current?.flyCameraTo({ endCamera: toCamera(site, pose), durationMillis: 1500 });
            }}
            className="rounded-full bg-ink/80 px-4 py-2 text-xs font-semibold text-parchment backdrop-blur hover:bg-parchment hover:text-ink"
          >
            ⌖ Recenter
          </button>
        </div>
      )}
    </div>
  );
}
