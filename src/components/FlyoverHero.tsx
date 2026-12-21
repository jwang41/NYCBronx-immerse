import { useState } from "react";
import type { Site } from "@/data/sites";
import { flyoverUrl, hasMedia, posterUrl } from "@/lib/media";
import { Map3DView } from "./Map3DView";

/**
 * Full-screen opening shot.
 * 1. Plays the cinematic Google Earth Studio flyover hosted on Cloud Storage.
 * 2. If none has been published for this site yet, falls back to a live
 *    orbit over Google Photorealistic 3D Tiles.
 */
export function FlyoverHero({ site }: { site: Site }) {
  const [videoFailed, setVideoFailed] = useState(false);
  const useVideo = hasMedia && !videoFailed;

  return (
    <section className="relative h-[100svh] w-full overflow-hidden">
      {useVideo ? (
        <>
          <video
            key={site.slug}
            className="absolute inset-0 h-full w-full object-cover"
            src={flyoverUrl(site.slug)}
            poster={posterUrl(site.slug)}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            onError={() => setVideoFailed(true)}
          />
          {/* Google Earth Studio terms require visible attribution on rendered footage. */}
          <span className="absolute bottom-3 right-4 z-10 text-[11px] text-white/80 drop-shadow">Google Earth</span>
        </>
      ) : (
        <Map3DView site={site} pose={site.camera} orbit showControls={false} className="absolute inset-0 h-full w-full" />
      )}

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink/70 via-transparent to-ink" />

      <div className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto max-w-5xl px-6 pb-20">
        <p className="text-xs uppercase tracking-[0.3em] text-gold">
          {site.period} · {site.culture}
        </p>
        <h1 className="mt-3 font-serif text-6xl font-bold leading-none md:text-8xl">{site.name}</h1>
        <p className="mt-2 font-serif text-2xl text-parchment/70">{site.nativeName}</p>
        <p className="mt-6 max-w-2xl text-lg text-parchment/85">{site.summary}</p>
        <p className="mt-4 text-sm text-parchment/60">
          📍 {site.location} · {site.lat.toFixed(4)}°, {site.lng.toFixed(4)}°
        </p>
        <p className="mt-10 animate-bounce text-sm text-parchment/60">Scroll to begin the journey ↓</p>
      </div>
    </section>
  );
}
