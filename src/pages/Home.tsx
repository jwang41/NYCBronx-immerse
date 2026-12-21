import { useCallback, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { regions, sites, type Site } from "@/data/sites";
import { WorldMap } from "@/components/WorldMap";
import { SiteCard } from "@/components/SiteCard";
import { GuideChat } from "@/components/GuideChat";

export default function Home() {
  const [params, setParams] = useSearchParams();
  const region = params.get("region");
  const navigate = useNavigate();

  const visible = useMemo(() => (region ? sites.filter((s) => s.region === region) : sites), [region]);
  const usedRegions = regions.filter((r) => sites.some((s) => s.region === r));
  const open = useCallback((s: Site) => navigate(`/site/${s.slug}`), [navigate]);

  return (
    <main className="mx-auto max-w-7xl px-6 pb-24">
      <header className="flex flex-wrap items-end justify-between gap-4 py-10">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-gold">Heritage Immerse</p>
          <h1 className="mt-2 font-serif text-5xl md:text-6xl">Fly through world history</h1>
          <p className="mt-3 max-w-2xl text-parchment/70">
            Cinematic Google Earth flyovers, live photorealistic 3D and street-level panoramas of{" "}
            {sites.length} landmarks, each told as a scrolling documentary.
          </p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <Link
            to="/bronx"
            className="rounded-full border border-gold/60 px-5 py-2 text-sm font-semibold text-gold hover:bg-gold hover:text-ink"
          >
            New: Bronx Housing in 3D →
          </Link>
          <Link
            to="/orbit"
            className="rounded-full border border-parchment/30 px-5 py-2 text-sm font-semibold text-parchment hover:border-gold hover:text-gold"
          >
            🎬 Orbit Studio →
          </Link>
          <p className="text-sm text-parchment/50">
            {sites.length} sites · {usedRegions.length} regions
          </p>
        </div>
      </header>

      <WorldMap sites={visible} onSelect={open} />

      <div className="mt-8 flex flex-wrap gap-2">
        <Chip active={!region} onClick={() => setParams({})} label="All" />
        {usedRegions.map((r) => (
          <Chip key={r} active={region === r} onClick={() => setParams({ region: r })} label={r} />
        ))}
      </div>

      <section className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((site) => (
          <SiteCard key={site.slug} site={site} index={sites.indexOf(site)} />
        ))}
      </section>

      <GuideChat />
    </main>
  );
}

function Chip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-4 py-1.5 text-sm transition ${
        active ? "border-gold bg-gold text-ink" : "border-parchment/20 text-parchment/80 hover:border-gold hover:text-gold"
      }`}
    >
      {label}
    </button>
  );
}
