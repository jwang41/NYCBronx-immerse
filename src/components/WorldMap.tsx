import { useEffect, useRef, useState } from "react";
import type { Site } from "@/data/sites";
import { importLibrary, MAP_ID } from "@/lib/googleMaps";

interface Props {
  sites: Site[];
  onSelect: (site: Site) => void;
}

/** 2D Google Map (hybrid satellite) with a gold pin per historical site. */
export function WorldMap({ sites, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const markers: google.maps.marker.AdvancedMarkerElement[] = [];

    (async () => {
      try {
        const { Map } = await importLibrary<google.maps.MapsLibrary>("maps");
        const { AdvancedMarkerElement } = await importLibrary<google.maps.MarkerLibrary>("marker");
        if (cancelled || !container.current) return;

        const map = new Map(container.current, {
          center: { lat: 20, lng: 20 },
          zoom: 2,
          mapId: MAP_ID,
          mapTypeId: "hybrid",
          streetViewControl: false,
          mapTypeControl: true,
          fullscreenControl: true,
        });

        const bounds = new google.maps.LatLngBounds();
        for (const site of sites) {
          const pin = document.createElement("button");
          pin.className =
            "rounded-full border border-gold/80 bg-ink/85 px-3 py-1 text-xs font-semibold text-gold shadow-lg backdrop-blur hover:bg-gold hover:text-ink transition";
          pin.textContent = site.name;

          const marker = new AdvancedMarkerElement({
            map,
            position: { lat: site.lat, lng: site.lng },
            title: `${site.name} · ${site.period}`,
            content: pin,
            gmpClickable: true,
          });
          marker.addListener("click", () => onSelectRef.current(site));
          markers.push(marker);
          bounds.extend({ lat: site.lat, lng: site.lng });
        }

        if (sites.length > 1) map.fitBounds(bounds, 80);
        else if (sites.length === 1) {
          map.setCenter({ lat: sites[0].lat, lng: sites[0].lng });
          map.setZoom(6);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();

    return () => {
      cancelled = true;
      markers.forEach((m) => (m.map = null));
    };
  }, [sites]);

  return (
    <div className="relative h-[420px] w-full overflow-hidden rounded-2xl border border-parchment/10 bg-black/40">
      <div ref={container} className="h-full w-full" />
      {error && <MapNotice message={error} />}
    </div>
  );
}

export function MapNotice({ message }: { message: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-ink/90 p-6 text-center text-sm text-parchment/70">
      <p className="max-w-sm">{message}</p>
    </div>
  );
}
