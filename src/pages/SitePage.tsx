import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getSite, nextSite } from "@/data/sites";
import { FlyoverHero } from "@/components/FlyoverHero";
import { Map3DView } from "@/components/Map3DView";
import { StreetView } from "@/components/StreetView";
import { GuideChat } from "@/components/GuideChat";

const AUTO_TOUR_MS = 10_000;

export default function SitePage() {
  const { slug } = useParams();
  const site = getSite(slug);
  const [active, setActive] = useState(0);
  const [autoTour, setAutoTour] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const chapterRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    window.scrollTo(0, 0);
    setActive(0);
    setAutoTour(false);
  }, [slug]);

  // Track which chapter is in the middle of the viewport. That chapter drives the 3D camera.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    chapterRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [slug]);

  // Auto tour: glide from chapter to chapter on a timer, then stop at the end.
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    if (!autoTour || !site) return;
    const goTo = (i: number) => chapterRefs.current[i]?.scrollIntoView({ behavior: "smooth", block: "center" });
    const startAtTop = window.scrollY < window.innerHeight / 2;
    let step = startAtTop ? 0 : activeRef.current;
    if (startAtTop) goTo(0);
    const id = window.setInterval(() => {
      step += 1;
      if (step >= site.chapters.length) {
        setAutoTour(false);
        return;
      }
      goTo(step);
    }, AUTO_TOUR_MS);
    return () => window.clearInterval(id);
  }, [autoTour, site]);

  // Narration: read the active chapter aloud with the browser's text-to-speech.
  useEffect(() => {
    if (!narrate || !site || !("speechSynthesis" in window)) return;
    const chapter = site.chapters[active];
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(`${chapter.title}. ${chapter.body}`));
    return () => window.speechSynthesis.cancel();
  }, [narrate, active, site]);

  if (!site) {
    return (
      <main className="grid min-h-screen place-items-center">
        <div className="text-center">
          <p className="font-serif text-4xl">Site not found</p>
          <Link to="/" className="mt-4 inline-block text-gold">
            ← Back to the map
          </Link>
        </div>
      </main>
    );
  }

  const next = nextSite(site.slug);

  return (
    <main>
      <nav className="fixed inset-x-0 top-0 z-40 flex items-center justify-between bg-gradient-to-b from-ink/80 to-transparent px-6 py-4">
        <Link to="/" className="text-sm font-semibold text-parchment hover:text-gold">
          ← Back to map
        </Link>
        <div className="flex gap-2">
          <Link
            to={`/orbit?site=${site.slug}`}
            className="rounded-full bg-ink/70 px-4 py-2 text-xs font-semibold text-parchment backdrop-blur hover:text-gold"
          >
            🎬 Orbit
          </Link>
          <Toggle on={narrate} onClick={() => setNarrate((n) => !n)} label={narrate ? "🔊 Narrating" : "🔈 Narrate"} />
          <Toggle on={autoTour} onClick={() => setAutoTour((a) => !a)} label={autoTour ? "■ Stop tour" : "▶ Auto tour"} />
        </div>
      </nav>

      <FlyoverHero site={site} />

      {/* Scrollytelling: chapters on the left, a sticky live 3D camera on the right. */}
      <section className="relative mx-auto grid max-w-7xl gap-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:gap-10 md:px-6">
        <div className="sticky top-0 z-10 h-[45vh] md:order-2 md:h-screen md:py-6">
          <Map3DView site={site} pose={site.chapters[active].camera} className="h-full w-full md:rounded-2xl" />
          <div className="pointer-events-none absolute right-4 top-4 flex gap-1.5 md:right-4 md:top-10">
            {site.chapters.map((_, i) => (
              <span key={i} className={`h-1.5 w-6 rounded-full ${i === active ? "bg-gold" : "bg-parchment/30"}`} />
            ))}
          </div>
        </div>

        <div className="px-6 md:order-1 md:px-0">
          {site.chapters.map((chapter, i) => (
            <article
              key={chapter.title}
              ref={(el) => (chapterRefs.current[i] = el)}
              data-index={i}
              className="flex min-h-[80vh] items-center py-16"
            >
              <div
                className={`rounded-2xl border p-8 transition duration-500 ${
                  i === active ? "border-gold/40 bg-parchment/[0.06] opacity-100" : "border-transparent opacity-40"
                }`}
              >
                <p className="text-xs uppercase tracking-[0.25em] text-gold">{chapter.kicker}</p>
                <h2 className="mt-3 font-serif text-4xl leading-tight">{chapter.title}</h2>
                <p className="mt-5 text-lg leading-relaxed text-parchment/80">{chapter.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-24">
        <p className="text-xs uppercase tracking-[0.25em] text-gold">On the ground · Street View</p>
        <h2 className="mt-2 font-serif text-4xl">Stand at {site.name}</h2>
        <p className="mt-3 max-w-2xl text-parchment/70">
          Drag to look around in 360°. The view opens at the nearest outdoor panorama to the monument.
        </p>
        <div className="mt-8">
          <StreetView site={site} />
        </div>
      </section>

      <footer className="border-t border-parchment/10">
        <Link to={`/site/${next.slug}`} className="group mx-auto block max-w-7xl px-6 py-16">
          <p className="text-xs uppercase tracking-[0.25em] text-parchment/50">Next journey</p>
          <p className="mt-2 font-serif text-5xl group-hover:text-gold">{next.name} →</p>
          <p className="mt-2 text-parchment/60">
            {next.period} · {next.location}
          </p>
        </Link>
      </footer>

      <GuideChat site={site} />
    </main>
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
