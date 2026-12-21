import { Link } from "react-router-dom";
import type { Site } from "@/data/sites";
import { hasMedia, posterUrl } from "@/lib/media";

export function SiteCard({ site, index }: { site: Site; index: number }) {
  return (
    <Link
      to={`/site/${site.slug}`}
      className="group overflow-hidden rounded-2xl border border-parchment/10 bg-parchment/[0.03] transition hover:-translate-y-1 hover:border-gold/50"
    >
      <div className="relative aspect-video overflow-hidden bg-gradient-to-br from-clay/60 to-ink">
        {hasMedia && (
          <img
            src={posterUrl(site.slug)}
            alt={site.name}
            loading="lazy"
            className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
            onError={(e) => (e.currentTarget.style.display = "none")}
          />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-ink/70 px-2 py-0.5 text-xs text-gold">
          {String(index + 1).padStart(2, "0")}
        </span>
      </div>
      <div className="p-5">
        <p className="text-xs uppercase tracking-widest text-gold/90">
          {site.period} · {site.culture}
        </p>
        <h3 className="mt-1 font-serif text-2xl">
          {site.name} <span className="text-base text-parchment/50">{site.nativeName}</span>
        </h3>
        <p className="mt-2 line-clamp-2 text-sm text-parchment/70">{site.summary}</p>
        <p className="mt-3 text-xs text-parchment/50">📍 {site.location}</p>
        <p className="mt-4 text-sm font-semibold text-gold">Enter the immersive story →</p>
      </div>
    </Link>
  );
}
