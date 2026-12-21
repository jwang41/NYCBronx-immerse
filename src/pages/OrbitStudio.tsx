import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { sites } from "@/data/sites";
import { importLibrary, type Map3DElement, type Maps3DLibrary } from "@/lib/googleMaps";
import { centroid, loadLandmarks, loadNeighborhoods } from "@/lib/nycOpenData";
import { download, googleEarthUrl } from "@/lib/earthExport";
import { MapNotice } from "@/components/WorldMap";

/**
 * Orbit Studio: Earth Studio-style "Orbit" and "Spiral" shots over Google Photorealistic 3D Tiles.
 * The camera is driven frame by frame (not flyCameraAround) so the timeline can play,
 * pause and scrub deterministically, and shots can be recorded to video.
 */

interface Target {
  id: string;
  name: string;
  group: string;
  lat: number;
  lng: number;
  range: number;
  tilt: number;
  heading: number;
}

type ShotMode = "orbit" | "spiralIn" | "spiralOut";

const MODES: { value: ShotMode; label: string; template: string; hint: string }[] = [
  { value: "orbit", label: "◯ Orbit", template: "Orbit", hint: "Circle the site at a constant height." },
  { value: "spiralIn", label: "🌀 Spiral in", template: "Spiral", hint: "Start high and look down, then sweep in and down while circling." },
  { value: "spiralOut", label: "🌀 Spiral out", template: "Spiral", hint: "Start close at eye level, then rise and pull away while circling." },
];

interface Shot {
  mode: ShotMode;
  range: number;
  rangeEnd: number;
  tilt: number;
  tiltEnd: number;
  heading: number;
  degrees: number;
  direction: 1 | -1;
  duration: number;
  easing: "linear" | "ease";
}

const EASE = {
  linear: (t: number) => t,
  ease: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
};

const heritageTargets: Target[] = sites.map((s) => ({
  id: s.slug,
  name: s.name,
  group: "Heritage sites",
  lat: s.lat,
  lng: s.lng,
  ...s.camera,
}));

/** Default shot for a target. Spirals scale from the site's normal viewing distance. */
function makeShot(mode: ShotMode, t: Target): Shot {
  const base = { mode, heading: t.heading, direction: 1 as const };
  const high = Math.min(Math.max(t.range * 6, 2500), 12000); // far, near top-down
  const close = Math.max(Math.round(t.range * 0.55), 120); // close, near eye level
  switch (mode) {
    case "orbit":
      return { ...base, range: t.range, rangeEnd: t.range, tilt: t.tilt, tiltEnd: t.tilt, degrees: 360, duration: 20, easing: "linear" };
    case "spiralIn":
      return { ...base, range: high, rangeEnd: close, tilt: 15, tiltEnd: 72, degrees: 540, duration: 24, easing: "ease" };
    case "spiralOut":
      return { ...base, range: close, rangeEnd: high, tilt: 72, tiltEnd: 15, degrees: 540, duration: 24, easing: "ease" };
  }
}

/** Same shot type and timing on a new target (used by the playlist and the target picker). */
const retarget = (s: Shot, t: Target): Shot => ({
  ...makeShot(s.mode, t),
  degrees: s.degrees,
  duration: s.duration,
  direction: s.direction,
  easing: s.easing,
});

/** Camera pose at normalized time p (0–1). */
function poseAt(t: Target, s: Shot, p: number) {
  const e = EASE[s.easing](Math.min(1, Math.max(0, p)));
  return {
    center: { lat: t.lat, lng: t.lng, altitude: 0 },
    // Geometric interpolation keeps big height changes feeling even (no slow crawl near the ground).
    range: s.range * Math.pow(s.rangeEnd / s.range, e),
    tilt: s.tilt + (s.tiltEnd - s.tilt) * e,
    heading: (((s.heading + s.direction * s.degrees * e) % 360) + 360) % 360,
  };
}

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(1).padStart(4, "0")}`;

export default function OrbitStudio() {
  const [params, setParams] = useSearchParams();
  const viewport = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map3DElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const [bronx, setBronx] = useState<Target[]>([]);
  const targets = useMemo(() => [...heritageTargets, ...bronx], [bronx]);

  // A target can also come from the URL (?lat=&lng=&name=), e.g. from the Bronx map.
  const urlTarget = useMemo<Target | null>(() => {
    const lat = Number(params.get("lat"));
    const lng = Number(params.get("lng"));
    if (!params.get("lat") || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { id: `url-${lat},${lng}`, name: params.get("name") || "Custom target", group: "Linked", lat, lng, range: 400, tilt: 65, heading: 0 };
  }, [params]);

  const [targetId, setTargetId] = useState<string>(() => params.get("site") || heritageTargets[0].id);
  const target = urlTarget && targetId === urlTarget.id ? urlTarget : targets.find((t) => t.id === targetId) ?? heritageTargets[0];
  useEffect(() => {
    if (urlTarget) setTargetId(urlTarget.id);
  }, [urlTarget]);

  const [shot, setShot] = useState<Shot>(() =>
    makeShot((["orbit", "spiralIn", "spiralOut"] as ShotMode[]).find((m) => m === params.get("mode")) ?? "orbit", target),
  );
  const [time, setTime] = useState(0); // seconds
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [playlist, setPlaylist] = useState<string | null>(null); // group name being auto-played
  const [recording, setRecording] = useState(false);
  const [showGuides, setShowGuides] = useState(true);

  const timeRef = useRef(time);
  timeRef.current = time;

  /* -------------------------------------------- Bronx targets (live) */
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadLandmarks(), loadNeighborhoods()])
      .then(([landmarks, ntas]) => {
        if (cancelled) return;
        setBronx([
          ...landmarks
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((l) => ({ id: `lpc-${l.id}`, name: l.name, group: "Bronx landmarks", lat: l.lat, lng: l.lng, range: 320, tilt: 65, heading: 0 })),
          ...ntas.features
            .filter((f) => f.properties.residential)
            .sort((a, b) => a.properties.name.localeCompare(b.properties.name))
            .map((f) => {
              const [lng, lat] = centroid(f.geometry);
              return { id: `nta-${f.properties.code}`, name: f.properties.name, group: "Bronx neighborhoods", lat, lng, range: 1800, tilt: 55, heading: 20 };
            }),
        ]);
      })
      .catch((e) => console.error(e));
    return () => {
      cancelled = true;
    };
  }, []);

  /* --------------------------------------------------- 3D viewport */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { Map3DElement } = await importLibrary<Maps3DLibrary>("maps3d");
        if (cancelled || !viewport.current) return;
        const map = new Map3DElement({ ...poseAt(target, shot, 0), mode: "SATELLITE", defaultUIHidden: true });
        map.style.width = "100%";
        map.style.height = "100%";
        viewport.current.replaceChildren(map);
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
  }, []);

  /** Apply the pose for a given time directly to the camera. */
  const render = useCallback(
    (sec: number) => {
      const map = mapRef.current;
      if (!map) return;
      const p = poseAt(target, shot, sec / shot.duration);
      map.center = p.center;
      map.range = p.range;
      map.tilt = p.tilt;
      map.heading = p.heading;
    },
    [target, shot],
  );

  // Scrubbing or editing settings while paused updates the frame immediately.
  useEffect(() => {
    if (!playing) render(time);
  }, [time, playing, render, ready]);

  /* ---------------------------------------------------- playback */
  const nextInPlaylist = useCallback(() => {
    if (!playlist) return false;
    const group = targets.filter((t) => t.group === playlist);
    const i = group.findIndex((t) => t.id === target.id);
    const next = group[(i + 1) % group.length];
    if (!next) return false;
    setTargetId(next.id);
    setShot((s) => retarget(s, next));
    setTime(0);
    return true;
  }, [playlist, targets, target.id]);

  useEffect(() => {
    if (!playing || !ready) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      let t = timeRef.current + dt;
      if (t >= shot.duration) {
        if (playlist && nextInPlaylist()) return; // next target restarts playback via deps
        if (loop && !recording) t = t % shot.duration;
        else {
          t = shot.duration;
          render(t);
          setTime(t);
          setPlaying(false);
          return;
        }
      }
      render(t);
      setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, ready, shot.duration, loop, recording, playlist, render, nextInPlaylist]);

  const pickTarget = (id: string) => {
    const t = targets.find((x) => x.id === id) ?? (urlTarget?.id === id ? urlTarget : null);
    if (!t) return;
    setPlaylist(null);
    setTargetId(id);
    setShot((s) => retarget(s, t));
    setTime(0);
    if (params.get("lat")) setParams({}, { replace: true });
  };

  /* ------------------------------------------------------ record */
  const record = async () => {
    const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia?: MediaDevices["getDisplayMedia"] };
    if (!md?.getDisplayMedia) {
      alert("Recording needs a desktop browser that supports screen capture (Chrome or Edge).");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await md.getDisplayMedia({ video: { frameRate: 30 }, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions);
    } catch {
      return; // user cancelled the share prompt
    }
    // Crop to just the viewport where Region Capture is supported (Chrome/Edge).
    const track = stream.getVideoTracks()[0] as MediaStreamTrack & { cropTo?: (t: unknown) => Promise<void> };
    const CropTarget = (window as unknown as { CropTarget?: { fromElement: (e: Element) => Promise<unknown> } }).CropTarget;
    if (CropTarget && track.cropTo && viewport.current) {
      try {
        await track.cropTo(await CropTarget.fromElement(viewport.current));
      } catch {
        /* fall back to full tab */
      }
    }
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `${target.id}-orbit.webm` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setRecording(false);
    };
    track.addEventListener("ended", () => recorder.state === "recording" && recorder.stop());

    setPlaylist(null);
    setRecording(true);
    setTime(0);
    render(0);
    // Give the tiles a moment to settle on frame 0 before rolling.
    await new Promise((r) => setTimeout(r, 1200));
    recorder.start(1000);
    setPlaying(true);
    const stopAt = shot.duration * 1000 + 300;
    setTimeout(() => recorder.state === "recording" && recorder.stop(), stopAt);
  };

  /* ------------------------------------------------------ export */
  const exportSettings = () => {
    const geom = (range: number, tilt: number) => ({
      radius_m: Math.round(range * Math.sin((tilt * Math.PI) / 180)),
      camera_altitude_above_target_m: Math.round(range * Math.cos((tilt * Math.PI) / 180)),
      camera_range_m: range,
      tilt_deg: tilt,
    });
    const template = MODES.find((m) => m.value === shot.mode)!.template;
    download(
      `${target.id}-${shot.mode}.json`,
      JSON.stringify(
        {
          note: `Earth Studio > New Project > Quick Start > ${template}. Enter these values; Earth Studio has no import API.`,
          shot_type: shot.mode,
          target: { name: target.name, latitude: target.lat, longitude: target.lng },
          orbit: {
            start: geom(shot.range, shot.tilt),
            end: geom(shot.rangeEnd, shot.tiltEnd),
            start_heading_deg: shot.heading,
            rotation_deg: shot.degrees * shot.direction,
            duration_s: shot.duration,
            easing: shot.easing,
          },
          render: { width: 1920, height: 1080, fps: 30, frames: Math.round(shot.duration * 30) },
          google_earth: googleEarthUrl(target.lat, target.lng, shot.range, shot.heading, shot.tilt),
        },
        null,
        2,
      ),
      "application/json",
    );
  };

  const set = <K extends keyof Shot>(k: K, v: Shot[K]) => setShot((s) => ({ ...s, [k]: v }));
  const groups = [...new Set([...(urlTarget ? [urlTarget.group] : []), ...targets.map((t) => t.group)])];
  const p = poseAt(target, shot, time / shot.duration);
  const altitude = Math.round(p.range * Math.cos((p.tilt * Math.PI) / 180));
  const radius = Math.round(p.range * Math.sin((p.tilt * Math.PI) / 180));

  return (
    <div className="flex h-[100svh] flex-col bg-[#1b1b1f] text-parchment">
      {/* Top bar */}
      <header className="flex items-center gap-4 border-b border-white/10 px-4 py-2 text-sm">
        <Link to="/" className="text-parchment/60 hover:text-gold">
          ← Heritage Immerse
        </Link>
        <span className="font-semibold tracking-wide">Orbit Studio</span>
        <span className="truncate text-parchment/50">{target.name}</span>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-parchment/60">
            <input type="checkbox" checked={showGuides} onChange={() => setShowGuides((g) => !g)} className="accent-[#c9a227]" /> Guides
          </label>
          <button onClick={exportSettings} className="rounded bg-white/10 px-3 py-1.5 text-xs hover:text-gold">
            ⬇ Earth Studio settings
          </button>
          <a
            href={googleEarthUrl(target.lat, target.lng, shot.range, shot.heading, shot.tilt)}
            target="_blank"
            rel="noreferrer"
            className="rounded bg-white/10 px-3 py-1.5 text-xs hover:text-gold"
          >
            🌍 Google Earth
          </a>
          <button
            onClick={record}
            disabled={recording || !ready}
            className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
          >
            {recording ? "● Recording…" : "● Record"}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Settings panel */}
        <aside className="w-[300px] shrink-0 space-y-5 overflow-y-auto border-r border-white/10 p-4 text-sm">
          <Group title="Target">
            <select
              value={target.id}
              onChange={(e) => pickTarget(e.target.value)}
              className="w-full rounded bg-white/10 px-2 py-1.5 outline-none"
            >
              {groups.map((g) => (
                <optgroup key={g} label={g} className="bg-[#1b1b1f]">
                  {(g === "Linked" && urlTarget ? [urlTarget] : targets.filter((t) => t.group === g)).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className="mt-1 font-mono text-[11px] text-parchment/50">
              {target.lat.toFixed(5)}, {target.lng.toFixed(5)}
            </p>
            {!bronx.length && <p className="text-[11px] text-parchment/40">Loading Bronx landmarks and neighborhoods…</p>}
          </Group>

          <Group title="Shot type">
            <div className="flex flex-wrap gap-2">
              {MODES.map((m) => (
                <Toggle
                  key={m.value}
                  on={shot.mode === m.value}
                  onClick={() => {
                    setShot(makeShot(m.value, target));
                    setTime(0);
                  }}
                >
                  {m.label}
                </Toggle>
              ))}
            </div>
            <p className="text-[11px] text-parchment/50">{MODES.find((m) => m.value === shot.mode)!.hint}</p>
          </Group>

          <Group title="Camera">
            {shot.mode === "orbit" ? (
              <>
                <Slider label="Range (distance)" unit="m" value={shot.range} min={80} max={6000} step={10} onChange={(v) => setShot((s) => ({ ...s, range: v, rangeEnd: s.rangeEnd === s.range ? v : s.rangeEnd }))} />
                <Slider label="Push-in to" unit="m" value={shot.rangeEnd} min={80} max={6000} step={10} onChange={(v) => set("rangeEnd", v)} />
                <Slider label="Tilt" unit="°" value={shot.tilt} min={0} max={85} step={1} onChange={(v) => setShot((s) => ({ ...s, tilt: v, tiltEnd: v }))} />
              </>
            ) : (
              <>
                <Slider label="Start distance" unit="m" value={shot.range} min={80} max={12000} step={20} onChange={(v) => set("range", v)} />
                <Slider label="End distance" unit="m" value={shot.rangeEnd} min={80} max={12000} step={20} onChange={(v) => set("rangeEnd", v)} />
                <Slider label="Start tilt" unit="°" value={shot.tilt} min={0} max={85} step={1} onChange={(v) => set("tilt", v)} />
                <Slider label="End tilt" unit="°" value={shot.tiltEnd} min={0} max={85} step={1} onChange={(v) => set("tiltEnd", v)} />
              </>
            )}
            <Slider label="Start heading" unit="°" value={shot.heading} min={0} max={359} step={1} onChange={(v) => set("heading", v)} />
            <p className="font-mono text-[11px] text-parchment/50">
              now: radius ≈ {radius} m · altitude ≈ {altitude} m
            </p>
          </Group>

          <Group title={shot.mode === "orbit" ? "Orbit" : "Spiral"}>
            <Slider label="Rotation" unit="°" value={shot.degrees} min={30} max={720} step={15} onChange={(v) => set("degrees", v)} />
            <div className="flex gap-2">
              <Toggle on={shot.direction === 1} onClick={() => set("direction", 1)}>
                ↻ Clockwise
              </Toggle>
              <Toggle on={shot.direction === -1} onClick={() => set("direction", -1)}>
                ↺ Counter
              </Toggle>
            </div>
            <Slider label="Duration" unit="s" value={shot.duration} min={5} max={90} step={1} onChange={(v) => setShot((s) => ({ ...s, duration: v }))} />
            <div className="flex gap-2">
              <Toggle on={shot.easing === "linear"} onClick={() => set("easing", "linear")}>
                Linear
              </Toggle>
              <Toggle on={shot.easing === "ease"} onClick={() => set("easing", "ease")}>
                Ease in/out
              </Toggle>
            </div>
            <button onClick={() => setShot((s) => makeShot(s.mode, target))} className="text-xs text-parchment/50 underline hover:text-gold">
              Reset to site defaults
            </button>
          </Group>

          <Group title="Playlist">
            <p className="text-[11px] text-parchment/50">Play the current shot on every site in a group, one after another.</p>
            <div className="flex flex-wrap gap-2">
              {[...new Set(targets.map((t) => t.group))].map((g) => (
                <Toggle
                  key={g}
                  on={playlist === g}
                  onClick={() => {
                    if (playlist === g) {
                      setPlaylist(null);
                      return;
                    }
                    const first = targets.find((t) => t.group === g)!;
                    setPlaylist(g);
                    setTargetId(first.id);
                    setShot((s) => retarget(s, first));
                    setTime(0);
                    setPlaying(true);
                  }}
                >
                  {playlist === g ? "■ " : "▶ "}
                  {g} ({targets.filter((t) => t.group === g).length})
                </Toggle>
              ))}
            </div>
          </Group>
        </aside>

        {/* Viewport + timeline */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 place-items-center bg-black p-4">
            {/* 16:9 frame: the 3D element fills `viewport`; guides sit on top (excluded from crop-recording via `recording`). */}
            <div className="relative aspect-video w-full" style={{ maxWidth: "calc((100svh - 230px) * 16 / 9)" }}>
              <div ref={viewport} className="absolute inset-0 overflow-hidden bg-[#0b0b0d]" />
              {showGuides && !recording && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-[5%] border border-white/25" />
                  <div className="absolute inset-[10%] border border-dashed border-white/15" />
                  <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2">
                    <div className="absolute left-1/2 h-full w-px bg-white/50" />
                    <div className="absolute top-1/2 h-px w-full bg-white/50" />
                  </div>
                </div>
              )}
              {!recording && (
                <span className="pointer-events-none absolute left-3 top-2 font-mono text-[11px] text-white/70 drop-shadow">
                  {target.name}
                </span>
              )}
              {error && <MapNotice message={error} />}
            </div>
          </div>

          <footer className="border-t border-white/10 bg-[#232328] px-4 py-3">
            <div className="flex items-center gap-3">
              <button onClick={() => setTime(0)} className="rounded bg-white/10 px-2.5 py-1.5 text-xs hover:text-gold" title="Go to start">
                ⏮
              </button>
              <button
                onClick={() => {
                  if (!playing && time >= shot.duration) setTime(0);
                  setPlaying((pl) => !pl);
                }}
                disabled={!ready || recording}
                className="w-20 rounded bg-gold px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-50"
              >
                {playing ? "❚❚ Pause" : "▶ Play"}
              </button>
              <button onClick={() => setTime(shot.duration)} className="rounded bg-white/10 px-2.5 py-1.5 text-xs hover:text-gold" title="Go to end">
                ⏭
              </button>
              <label className="flex items-center gap-1 text-xs text-parchment/60">
                <input type="checkbox" checked={loop} onChange={() => setLoop((l) => !l)} className="accent-[#c9a227]" /> Loop
              </label>
              <span className="ml-auto font-mono text-xs text-parchment/70">
                {fmtTime(time)} / {fmtTime(shot.duration)} · frame {Math.round(time * 30)} / {Math.round(shot.duration * 30)} @30fps
              </span>
            </div>

            {/* Timeline track with keyframes */}
            <div className="relative mt-3 h-10 select-none">
              <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded bg-white/10" />
              <div className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded bg-gold/60" style={{ width: `${(time / shot.duration) * 100}%` }} />
              {[0, 1].map((k) => (
                <span
                  key={k}
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-gold bg-[#232328]"
                  style={{ left: `${k * 100}%` }}
                  title={k ? "End keyframe" : "Start keyframe"}
                />
              ))}
              {Array.from({ length: Math.floor(shot.duration) + 1 }, (_, s) => (
                <span key={s} className="absolute bottom-0 h-1.5 w-px bg-white/20" style={{ left: `${(s / shot.duration) * 100}%` }} />
              ))}
              <input
                type="range"
                min={0}
                max={shot.duration}
                step={1 / 30}
                value={time}
                onChange={(e) => {
                  setPlaying(false);
                  setTime(Number(e.target.value));
                }}
                className="absolute inset-0 w-full cursor-pointer opacity-0"
                aria-label="Timeline"
              />
              <span className="pointer-events-none absolute top-0 h-full w-0.5 bg-white" style={{ left: `${(time / shot.duration) * 100}%` }} />
            </div>
            <p className="mt-1 font-mono text-[11px] text-parchment/40">
              heading {p.heading.toFixed(1)}° · tilt {p.tilt}° · range {Math.round(p.range)} m
            </p>
          </footer>
        </main>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">{title}</h3>
      {children}
    </section>
  );
}

function Slider(props: { label: string; unit: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-parchment/70">
        <span>{props.label}</span>
        <span className="font-mono text-gold">
          {props.value}
          {props.unit}
        </span>
      </span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} className="w-full accent-[#c9a227]" />
    </label>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`rounded px-2.5 py-1 text-xs ${on ? "bg-gold text-ink" : "bg-white/10 hover:text-gold"}`}>
      {children}
    </button>
  );
}
