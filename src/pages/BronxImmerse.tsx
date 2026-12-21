import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Map3DView } from "@/components/Map3DView";
import { StreetView } from "@/components/StreetView";
import { loadBronxStories, type BronxStory, type StorySet } from "@/lib/bronxStories";
import { googleEarthUrl } from "@/lib/earthExport";

const AUTO_TOUR_MS = 12_000;
const fmt = (n: number) => n.toLocaleString("en-US");

function useStories() {
  const [set, setSet] = useState<StorySet | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadBronxStories().then(
      (s) => !cancelled && setSet(s),
      (e: Error) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return { set, error };
}

function Loading({ error }: { error: string | null }) {
  return (
    <main className="grid min-h-screen place-items-center px-6 text-center">
      {error ? (
        <div>
          <p className="font-serif text-3xl">Couldn't load the Bronx data</p>
          <p className="mt-2 text-sm text-parchment/60">{error}</p>
          <button onClick={() => window.location.reload()} className="mt-4 text-gold">
            Try again
          </button>
        </div>
      ) : (
        <div>
          <p className="font-serif text-3xl">Gathering the Bronx…</p>
          <p className="mt-2 text-sm text-parchment/60">
            Loading housing, nonprofits, landmarks, parks and street-safety data from NYC Open Data and the IRS.
          </p>
        </div>
      )}
    </main>
  );
}

/* ================================================================ index */

export function BronxImmerseIndex() {
  const { set, error } = useStories();
  const [sort, setSort] = useState<"name" | "affordable" | "nonprofits" | "injuries">("name");
  const stories = useMemo(() => {
    if (!set) return [];
    const by = {
      name: (a: BronxStory, b: BronxStory) => a.name.localeCompare(b.name),
      affordable: (a: BronxStory, b: BronxStory) => b.summary.affordableUnits - a.summary.affordableUnits,
      nonprofits: (a: BronxStory, b: BronxStory) => b.summary.nonprofits - a.summary.nonprofits,
      injuries: (a: BronxStory, b: BronxStory) => b.summary.pedInjuries - a.summary.pedInjuries,
    }[sort];
    return [...set.stories].sort(by);
  }, [set, sort]);

  if (!set) return <Loading error={error} />;

  return (
    <main className="mx-auto max-w-7xl px-6 py-10">
      <nav className="flex items-center justify-between text-sm">
        <Link to="/bronx" className="text-parchment/70 hover:text-gold">
          ← Bronx map
        </Link>
      </nav>
      <header className="mt-8 max-w-3xl">
        <p className="text-xs uppercase tracking-[0.25em] text-gold">Bronx Immerse</p>
        <h1 className="mt-2 font-serif text-5xl leading-tight">Fly through {set.stories.length} Bronx neighborhoods</h1>
        <p className="mt-4 text-lg text-parchment/70">
          Each story is a guided 3D flight built from public data: affordable housing, hazardous building conditions,
          nonprofits, landmarks and parks, and how safe it is to walk. Scroll to move the camera, or press Auto tour.
        </p>
      </header>

      <div className="mt-8 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-parchment/50">Sort by</span>
        {(
          [
            ["name", "Name"],
            ["affordable", "Most affordable homes"],
            ["nonprofits", "Most nonprofits"],
            ["injuries", "Most pedestrians hurt"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setSort(k)}
            className={`rounded-full px-3 py-1.5 font-semibold ${sort === k ? "bg-gold text-ink" : "bg-parchment/10 hover:text-gold"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stories.map((s) => (
          <li key={s.slug}>
            <Link
              to={`/bronx/immerse/${s.slug}`}
              className="group block h-full rounded-2xl border border-parchment/10 bg-parchment/[0.04] p-5 transition hover:border-gold/50"
            >
              <p className="text-[11px] uppercase tracking-widest text-parchment/40">{s.code}</p>
              <p className="mt-1 font-serif text-2xl group-hover:text-gold">{s.name}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-parchment/70">
                <dt>Affordable homes</dt>
                <dd className="text-right">{fmt(s.summary.affordableUnits)}</dd>
                <dt>Nonprofits</dt>
                <dd className="text-right">{fmt(s.summary.nonprofits)}</dd>
                <dt>Landmarks</dt>
                <dd className="text-right">{fmt(s.summary.landmarks)}</dd>
                <dt>Pedestrians hurt (2 yrs)</dt>
                <dd className="text-right">{fmt(s.summary.pedInjuries)}</dd>
              </dl>
              <p className="mt-4 text-xs font-semibold text-gold">▶ {s.chapters.length} chapters</p>
            </Link>
          </li>
        ))}
      </ul>

      <Footer set={set} />
    </main>
  );
}

/* ================================================================ story */

export function BronxImmerseStory() {
  const { slug } = useParams();
  const { set, error } = useStories();
  const story = set?.stories.find((s) => s.slug === slug);
  const [active, setActive] = useState(0);
  const [autoTour, setAutoTour] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const chapterRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    window.scrollTo(0, 0);
    setActive(0);
    setAutoTour(false);
  }, [slug]);

  // The chapter in the middle of the viewport drives the 3D camera.
  useEffect(() => {
    if (!story) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    chapterRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [story]);

  // Auto tour: glide chapter to chapter, then stop.
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (!autoTour || !story) return;
    const goTo = (i: number) => chapterRefs.current[i]?.scrollIntoView({ behavior: "smooth", block: "center" });
    const startAtTop = window.scrollY < window.innerHeight / 2;
    let step = startAtTop ? 0 : activeRef.current;
    if (startAtTop) goTo(0);
    const id = window.setInterval(() => {
      step += 1;
      if (step >= story.chapters.length) {
        setAutoTour(false);
        return;
      }
      goTo(step);
    }, AUTO_TOUR_MS);
    return () => window.clearInterval(id);
  }, [autoTour, story]);

  // Narration with the browser's text-to-speech.
  useEffect(() => {
    if (!narrate || !story || !("speechSynthesis" in window)) return;
    const c = story.chapters[active];
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(`${c.title}. ${c.body}`));
    return () => window.speechSynthesis.cancel();
  }, [narrate, active, story]);

  // One stable target object per chapter, so the 3D view only flies when the chapter changes.
  const targets = useMemo(
    () => story?.chapters.map((c) => ({ slug: story.slug, lat: c.lat, lng: c.lng })) ?? [],
    [story],
  );

  if (!set) return <Loading error={error} />;
  if (!story)
    return (
      <main className="grid min-h-screen place-items-center text-center">
        <div>
          <p className="font-serif text-4xl">Neighborhood not found</p>
          <Link to="/bronx/immerse" className="mt-4 inline-block text-gold">
            ← All Bronx stories
          </Link>
        </div>
      </main>
    );

  const idx = set.stories.indexOf(story);
  const next = set.stories[(idx + 1) % set.stories.length];
  const chapter = story.chapters[active] ?? story.chapters[0];
  const orbitHref = `/orbit?lat=${story.lat.toFixed(6)}&lng=${story.lng.toFixed(6)}&name=${encodeURIComponent(story.name)}&mode=spiralIn`;

  return (
    <main>
      <nav className="fixed inset-x-0 top-0 z-40 flex items-center justify-between gap-2 bg-gradient-to-b from-ink/85 to-transparent px-6 py-4">
        <Link to="/bronx/immerse" className="text-sm font-semibold text-parchment hover:text-gold">
          ← All neighborhoods
        </Link>
        <div className="flex flex-wrap justify-end gap-2">
          <Link to={orbitHref} className="rounded-full bg-ink/70 px-4 py-2 text-xs font-semibold text-parchment backdrop-blur hover:text-gold">
            🎬 Spiral
          </Link>
          <Toggle on={narrate} onClick={() => setNarrate((n) => !n)} label={narrate ? "🔊 Narrating" : "🔈 Narrate"} />
          <Toggle on={autoTour} onClick={() => setAutoTour((a) => !a)} label={autoTour ? "■ Stop tour" : "▶ Auto tour"} />
        </div>
      </nav>

      {/* Hero: slow 3D orbit over the neighborhood. */}
      <header className="relative h-[100svh] bg-ink">
        {/* Starts below the fixed nav so Google's own 3D control stays uncovered. */}
        <div className="absolute inset-x-0 bottom-0 top-16">
          <Map3DView
            site={{ slug: `${story.slug}-hero`, lat: story.lat, lng: story.lng }}
            pose={{ range: 3200, tilt: 50, heading: 0 }}
            orbit
            showControls={false}
            className="h-full w-full"
          />
        </div>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-ink/40" />
        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-7xl px-6 pb-16">
          <p className="text-xs uppercase tracking-[0.3em] text-gold">Bronx Immerse · {story.code}</p>
          <h1 className="mt-3 font-serif text-6xl leading-none md:text-8xl">{story.name}</h1>
          <p className="mt-5 max-w-xl text-lg text-parchment/80">
            {fmt(story.summary.affordableUnits)} affordable homes · {fmt(story.summary.nonprofits)} nonprofits ·{" "}
            {fmt(story.summary.landmarks)} landmarks · {fmt(story.summary.pedInjuries)} pedestrians hurt in 2 years
          </p>
          <p className="mt-8 text-sm text-parchment/50">Scroll to begin ↓</p>
        </div>
      </header>

      {/* Scrollytelling: chapters on the left, a sticky 3D camera on the right. */}
      <section className="relative mx-auto grid max-w-7xl gap-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:gap-10 md:px-6">
        <div className="sticky top-0 z-10 h-[45vh] md:order-2 md:h-screen md:pb-6 md:pt-20">
          <Map3DView site={targets[active] ?? targets[0]} pose={chapter.pose} className="h-full w-full md:rounded-2xl" />
          <div className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 gap-1.5 md:top-24">
            {story.chapters.map((_, i) => (
              <span key={i} className={`h-1.5 w-6 rounded-full ${i === active ? "bg-gold" : "bg-parchment/30"}`} />
            ))}
          </div>
          <a
            href={googleEarthUrl(chapter.lat, chapter.lng, chapter.pose.range, chapter.pose.heading, chapter.pose.tilt)}
            target="_blank"
            rel="noreferrer"
            className="absolute left-4 top-4 rounded-full bg-ink/80 px-4 py-2 text-xs font-semibold text-parchment backdrop-blur hover:text-gold md:top-24"
          >
            🌍 Google Earth
          </a>
        </div>

        <div className="px-6 md:order-1 md:px-0">
          {story.chapters.map((c, i) => (
            <article
              key={c.kicker}
              ref={(el) => (chapterRefs.current[i] = el)}
              data-index={i}
              className="flex min-h-[80vh] items-center py-16"
            >
              <div
                className={`w-full rounded-2xl border p-8 transition duration-500 ${
                  i === active ? "border-gold/40 bg-parchment/[0.06] opacity-100" : "border-transparent opacity-40"
                }`}
              >
                <p className="text-xs uppercase tracking-[0.25em] text-gold">
                  {i + 1} · {c.kicker}
                </p>
                <h2 className="mt-3 font-serif text-4xl leading-tight">{c.title}</h2>
                <p className="mt-5 text-lg leading-relaxed text-parchment/80">{c.body}</p>
                {c.facts && c.facts.length > 0 && (
                  <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-parchment/10 pt-4 text-sm">
                    {c.facts.map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-parchment/50">{k}</dt>
                        <dd className="text-parchment/90">{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-24">
        <p className="text-xs uppercase tracking-[0.25em] text-gold">On the ground · Street View</p>
        <h2 className="mt-2 font-serif text-4xl">Stand in {story.name}</h2>
        <p className="mt-3 max-w-2xl text-parchment/70">
          Drag to look around in 360°. The view opens at the nearest outdoor panorama to the place in the current chapter.
        </p>
        <div className="mt-8">
          <StreetView site={{ lat: chapter.lat, lng: chapter.lng, camera: { heading: chapter.pose.heading } }} />
        </div>
        <div className="mt-8 flex flex-wrap gap-3 text-sm">
          <Link to="/bronx" className="rounded-full bg-parchment/10 px-4 py-2 font-semibold hover:text-gold">
            Explore it on the Bronx map →
          </Link>
        </div>
      </section>

      <footer className="border-t border-parchment/10">
        <Link to={`/bronx/immerse/${next.slug}`} className="group mx-auto block max-w-7xl px-6 py-16">
          <p className="text-xs uppercase tracking-[0.25em] text-parchment/50">Next neighborhood</p>
          <p className="mt-2 font-serif text-5xl group-hover:text-gold">{next.name} →</p>
        </Link>
        <div className="mx-auto max-w-7xl px-6 pb-10">
          <Footer set={set} />
        </div>
      </footer>
    </main>
  );
}

function Footer({ set }: { set: StorySet }) {
  return (
    <p className="mt-12 border-t border-parchment/10 pt-6 text-[11px] leading-relaxed text-parchment/40">
      Every number and sentence is generated from public data, loaded {set.loadedAt}: NYC Open Data (HPD affordable
      housing since 2014 and open Class C violations, DCP PLUTO buildings with 20+ homes, Facilities Database, 2020
      Neighborhood Tabulation Areas, LPC landmarks, NYC Parks properties, NYPD crashes from the last two years) and the IRS
      Exempt Organizations file (dated {set.irsFileDate}; nonprofits are placed at their mailing address). Places are
      counted in the neighborhood their point falls in; parks by their center. Walking times are straight-line
      estimates, not routed directions. 3D imagery and Street View: Google.
    </p>
  );
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-xs font-semibold backdrop-blur transition ${
        on ? "bg-gold text-ink" : "bg-ink/70 text-parchment hover:text-gold"
      }`}
    >
      {label}
    </button>
  );
}
