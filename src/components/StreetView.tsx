import { useEffect, useRef, useState } from "react";
/** Anything with a location; `camera.heading` (optional) sets the initial look direction. */
type Spot = { lat: number; lng: number; camera?: { heading: number } };
import { importLibrary } from "@/lib/googleMaps";
import { MapNotice } from "./WorldMap";

/** Ground-level 360° panorama: the nearest outdoor Street View image to the site. */
export function StreetView({ site }: { site: Spot }) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const lib = await importLibrary<google.maps.StreetViewLibrary>("streetView");
        const service = new lib.StreetViewService();
        const { data } = await service.getPanorama({
          location: { lat: site.lat, lng: site.lng },
          radius: 1500,
          preference: lib.StreetViewPreference.NEAREST,
          sources: [lib.StreetViewSource.OUTDOOR],
        });
        if (cancelled || !container.current || !data.location?.pano) return;
        new lib.StreetViewPanorama(container.current, {
          pano: data.location.pano,
          pov: { heading: site.camera?.heading ?? 0, pitch: 5 },
          addressControl: false,
          motionTracking: true,
        });
      } catch (e) {
        if (!cancelled) {
          const msg = (e as Error).message ?? "";
          setError(msg.includes("ZERO_RESULTS") ? "No Street View imagery near this site." : msg);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [site.lat, site.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-[480px] overflow-hidden rounded-2xl border border-parchment/10 bg-black">
      <div ref={container} className="h-full w-full" />
      {error && <MapNotice message={error} />}
    </div>
  );
}
