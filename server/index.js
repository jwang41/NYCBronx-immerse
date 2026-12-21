// Heritage Guide API: a small Express server for Cloud Run that answers visitor
// questions with Gemini on Vertex AI. It runs as the Cloud Run service account,
// so no API key is ever shipped to the browser.
import express from "express";
import { readFileSync } from "node:fs";
import { GoogleGenAI } from "@google/genai";

const PORT = Number(process.env.PORT) || 8081;
const MODEL = process.env.GUIDE_MODEL || "gemini-2.5-flash";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:8080,https://*.lovable.app")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// Copied from ../src/data/sites.json by `npm run sync-data`, so the guide and UI share one source of truth.
const sites = JSON.parse(readFileSync(new URL("./sites.json", import.meta.url), "utf8"));
const siteBySlug = new Map(sites.map((s) => [s.slug, s]));

// Created on first use so the server still boots (and reports a clear error) if config is missing.
let ai;
function genai() {
  if (!process.env.GOOGLE_CLOUD_PROJECT) throw new Error("GOOGLE_CLOUD_PROJECT is not set");
  ai ??= new GoogleGenAI({
    vertexai: true,
    project: process.env.GOOGLE_CLOUD_PROJECT,
    location: process.env.GOOGLE_CLOUD_LOCATION || "us-central1",
  });
  return ai;
}

const app = express();
app.set("trust proxy", true); // Cloud Run sits behind Google's front end; use X-Forwarded-For for req.ip.
app.use(express.json({ limit: "32kb" }));

// --- CORS (supports wildcard entries such as https://*.lovable.app) ---
const originAllowed = (origin) =>
  ALLOWED_ORIGINS.some((pattern) => {
    if (!pattern.includes("*")) return pattern === origin;
    const re = new RegExp("^" + pattern.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\/]/g, "\\$&")).join("[^.]+") + "$");
    return re.test(origin);
  });

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && originAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// --- Naive per-instance rate limit: 20 questions / 10 minutes / IP ---
const WINDOW_MS = 10 * 60 * 1000;
const LIMIT = 20;
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > LIMIT;
}

function systemPrompt(site) {
  const base = `You are the Heritage Guide, a warm and knowledgeable museum-quality tour guide inside an
immersive web app that shows historical sites with Google Earth flyovers and 3D maps.
Rules:
- Answer in at most ~150 words unless the visitor asks for more. Use plain text, no markdown headings.
- Be historically accurate. When scholars disagree or facts are uncertain, say so briefly. Never invent dates or quotes.
- Answer in the visitor's language.
- Politely steer off-topic requests back to history, culture, architecture or travel to these sites.
Sites in this app: ${sites.map((s) => `${s.name} (${s.location}, ${s.period})`).join("; ")}.`;

  if (!site) return base;
  const chapters = site.chapters.map((c) => `- ${c.title}: ${c.body}`).join("\n");
  return `${base}

The visitor is currently viewing ${site.name} (${site.nativeName}), ${site.location}.
Period: ${site.period}, ${site.culture}. Coordinates ${site.lat}, ${site.lng}.
Summary: ${site.summary}
The story chapters they are reading:
${chapters}`;
}

function validMessages(messages) {
  return (
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.length <= 12 &&
    messages.every(
      (m) => (m?.role === "user" || m?.role === "model") && typeof m.text === "string" && m.text.length <= 2000,
    ) &&
    messages.at(-1).role === "user"
  );
}

app.get("/healthz", (_req, res) => res.send("ok"));

app.post("/api/guide", async (req, res) => {
  const { slug, messages } = req.body ?? {};
  if (slug != null && !siteBySlug.has(slug)) return res.status(400).json({ error: "Unknown site." });
  if (!validMessages(messages)) return res.status(400).json({ error: "Invalid conversation." });
  if (rateLimited(req.ip)) return res.status(429).json({ error: "Too many questions. Please wait a few minutes." });

  try {
    const response = await genai().models.generateContent({
      model: MODEL,
      contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
      config: {
        systemInstruction: systemPrompt(siteBySlug.get(slug)),
        temperature: 0.6,
        maxOutputTokens: 1024,
      },
    });
    res.json({ reply: response.text?.trim() || "I'm not sure. Could you rephrase that?" });
  } catch (err) {
    console.error("Gemini error:", err);
    res.status(502).json({ error: "The guide is unavailable right now." });
  }
});

app.listen(PORT, () => console.log(`Heritage guide listening on :${PORT} (model ${MODEL})`));
