import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_RAW_BASE = "https://raw.githubusercontent.com/55gms/55GMS/main/static";
const ASSETS_CDN_BASE =
  process.env.GAME_ASSETS_BASE ||
  "https://cdn.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/";

const IS_VERCEL = Boolean(process.env.VERCEL);
const CACHE_DIR = IS_VERCEL
  ? "/tmp/.vesper-cache"
  : path.resolve(__dirname, ".cache");
const CATALOG_CACHE_FILE = path.join(CACHE_DIR, "g.json");
const STATS_FILE = path.join(CACHE_DIR, "stats.json");
const CATALOG_TTL_MS = 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 15_000;
const VERCEL_MAX_PROXY_BYTES = 3_500_000;

interface Raw55GmsEntry {
  name: string;
  url?: string;
  image: string;
  preview?: string;
  author?: string;
  usesProxy?: boolean;
}

interface NormalizedGame {
  slug: string;
  name: string;
  author: string;
  category: string;
  image: string;
  preview?: string;
  playUrl: string;
  folder: string;
  featured: boolean;
  isExternal: boolean;
  externalUrl?: string;
  plays: number;
}

const FEATURED_SLUGS = new Set([
  "slope",
  "2048",
  "retro-bowl",
  "polytrack",
  "monkey-mart",
  "subway-surfers",
  "drive-mad",
  "moto-x3m",
  "ovo",
  "basket-random",
  "a-dance-of-fire-ice",
  "cookie-clicker",
  "run-3",
  "stickman-hook",
  "bitlife",
  "tunnel-rush",
  "smash-karts",
  "tiny-fishing",
]);

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".swf": "application/x-shockwave-flash",
  ".data": "application/octet-stream",
  ".unityweb": "application/octet-stream",
};

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || "application/octet-stream";
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "game";
}

function classifyGame(name: string, folder: string): string {
  const hay = `${name} ${folder}`.toLowerCase();

  if (
    /(race|racer|racing|drift|car|moto|bike|truck|rally|polytrack|drive|driving|parking|highway|stunt|speed|hill climb|offroad|kart|wheelie|monster track|snow plow|escape road)/.test(
      hay,
    )
  ) {
    return "Racing & Driving";
  }

  if (
    /(soccer|football|basket|bowl|tennis|golf|volley|pingpong|baseball|hockey|boxing|wrestle|pool|8 ball|penalty|skate|ski|snowboard|archery|billiard|fifa|nfl|nba)/.test(
      hay,
    )
  ) {
    return "Sports";
  }

  if (
    /(2048|chess|wordle|sudoku|tetris|sandtris|sandtrix|stack|merge|tower|defense|bloons|btd|pvz|kingdom|stateio|territorial|minesweeper|cut the rope|sort|screw|match|mahjong|solitaire|checkers|riddle|thereisnogame|there is no game|puzzle|brain|quiz|who is|block|hexa)/.test(
      hay,
    )
  ) {
    return "Puzzle & Strategy";
  }

  if (
    /(shoot|sniper|gun|bullet|war|battle|zombie|doom|ultrakill|shellshock|1v1|krunker|combat|rooftop|tank|pirate|ninja|fighter|sword|archer|ragdoll|superhot|time shooter|counter|strike|recoil|temple of boom|templeofboom|halo|call of)/.test(
      hay,
    )
  ) {
    return "Shooter & Combat";
  }

  if (
    /(run|slope|vex|ovo|geometry|dash|mario|subway|temple|parkour|climb|jump|flappy|bunny|stickman|hook|tunnel|space waves|duck life|fireboy|fancy pants|rolling|ball|bouncy|glide|swing|flappy)/.test(
      hay,
    )
  ) {
    return "Platformer & Runner";
  }

  if (
    /(clicker|tycoon|idle|mart|hotel|papa|pizza|burger|cookie|craft|minecraft|eagler|sandbox|factory|farm|bitlife|life|simulator|zoo|fishing|cleaner|paperclips|alchemy|shop|restaurant|cooking)/.test(
      hay,
    )
  ) {
    return "Simulation & Idle";
  }

  return "Action & Arcade";
}

function resolve55GmsPlayUrl(raw: Raw55GmsEntry): {
  playUrl: string;
  folder: string;
  isExternal: boolean;
  externalUrl?: string;
} {
  if (raw.usesProxy) {
    return {
      playUrl: "",
      folder: slugify(raw.name),
      isExternal: true,
      externalUrl: raw.url,
    };
  }

  if (raw.url && raw.url.startsWith("/misc/play/")) {
    const queryIndex = raw.url.indexOf("?");
    const params = new URLSearchParams(
      queryIndex >= 0 ? raw.url.slice(queryIndex + 1) : "",
    );
    const link = (params.get("link") || "").replace(/^\/+|\/+$/g, "");
    const [linkPath, linkQuery] = link.split(/\?(.*)/s);
    const cleanPath = (linkPath || "").replace(/^\/+|\/+$/g, "");
    const lastPart = cleanPath.split("/").pop() || "";
    const targetPath = `/misc/${cleanPath}${lastPart.includes(".") ? "" : "/index.html"}${linkQuery ? `?${linkQuery}` : ""}`;
    const folder = cleanPath.split("/")[0] || slugify(raw.name);
    return { playUrl: targetPath, folder, isExternal: false };
  }

  if (raw.author && !raw.url) {
    const parts = raw.image.split("/").filter(Boolean);
    const gameLink = parts.length >= 2 ? parts[parts.length - 2] : slugify(raw.name);
    return {
      playUrl: `/misc/${gameLink}/index.html`,
      folder: gameLink,
      isExternal: false,
    };
  }

  if (raw.url && raw.url.startsWith("/misc/")) {
    const [p, q] = raw.url.split(/\?(.*)/s);
    const clean = p.endsWith("/") ? `${p}index.html` : p;
    const folder = clean.replace(/^\/misc\//, "").split("/")[0] || slugify(raw.name);
    return {
      playUrl: `${clean}${q ? `?${q}` : ""}`,
      folder,
      isExternal: false,
    };
  }

  if (raw.url && /^https?:\/\//i.test(raw.url)) {
    return {
      playUrl: "",
      folder: slugify(raw.name),
      isExternal: true,
      externalUrl: raw.url,
    };
  }

  return {
    playUrl: "",
    folder: slugify(raw.name),
    isExternal: true,
    externalUrl: raw.url,
  };
}

let rawCatalogCache: { data: Raw55GmsEntry[]; fetchedAt: number } | null = null;
let normalizedCache: { data: NormalizedGame[]; fetchedAt: number } | null = null;
let playStats: Record<string, number> = {};

function ensureCacheDir() {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch {
    // Ignore read-only fs errors
  }
}

function loadPlayStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATS_FILE, "utf8"));
      if (parsed && typeof parsed === "object") {
        playStats = parsed as Record<string, number>;
      }
    }
  } catch {
    playStats = {};
  }
}

function savePlayStats() {
  try {
    ensureCacheDir();
    fs.writeFileSync(STATS_FILE, JSON.stringify(playStats, null, 2), "utf8");
  } catch {
    // Ignore disk write errors
  }
}

loadPlayStats();

async function getRawCatalog(): Promise<Raw55GmsEntry[]> {
  const now = Date.now();
  if (rawCatalogCache && now - rawCatalogCache.fetchedAt < CATALOG_TTL_MS) {
    return rawCatalogCache.data;
  }

  // Try disk cache if fresh
  try {
    if (fs.existsSync(CATALOG_CACHE_FILE)) {
      const stat = fs.statSync(CATALOG_CACHE_FILE);
      if (now - stat.mtimeMs < CATALOG_TTL_MS) {
        const disk = JSON.parse(
          fs.readFileSync(CATALOG_CACHE_FILE, "utf8"),
        ) as Raw55GmsEntry[];
        rawCatalogCache = { data: disk, fetchedAt: stat.mtimeMs };
        return disk;
      }
    }
  } catch {
    // Continue to network fetch
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    const resp = await fetch(`${REPO_RAW_BASE}/assets/json/load/g.json`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      throw new Error(`Upstream catalog failed: ${resp.status}`);
    }

    const parsed = (await resp.json()) as Raw55GmsEntry[];
    rawCatalogCache = { data: parsed, fetchedAt: now };

    try {
      ensureCacheDir();
      fs.writeFileSync(CATALOG_CACHE_FILE, JSON.stringify(parsed), "utf8");
    } catch {
      // Ignore cache write errors
    }

    return parsed;
  } catch (err) {
    // Stale disk cache fallback
    try {
      if (fs.existsSync(CATALOG_CACHE_FILE)) {
        const fallback = JSON.parse(
          fs.readFileSync(CATALOG_CACHE_FILE, "utf8"),
        ) as Raw55GmsEntry[];
        rawCatalogCache = { data: fallback, fetchedAt: now };
        return fallback;
      }
    } catch {
      // Ignore
    }
    throw err;
  }
}

async function getCatalog(): Promise<NormalizedGame[]> {
  const now = Date.now();
  if (normalizedCache && now - normalizedCache.fetchedAt < CATALOG_TTL_MS) {
    return normalizedCache.data.map((g) => ({
      ...g,
      plays: playStats[g.slug] || 0,
    }));
  }

  const rawList = await getRawCatalog();
  const seenSlugs = new Set<string>();
  const normalized: NormalizedGame[] = [];

  for (const raw of rawList) {
    if (!raw?.name) continue;
    // Skip non-game Google Form link entry
    if (
      raw.name.includes("Request A Game") ||
      raw.url?.includes("docs.google.com/forms")
    ) {
      continue;
    }

    const resolved = resolve55GmsPlayUrl(raw);
    if (!resolved.playUrl && !resolved.externalUrl) continue;

    let baseSlug = slugify(raw.name);
    let uniqueSlug = baseSlug;
    let suffix = 2;
    while (seenSlugs.has(uniqueSlug)) {
      uniqueSlug = `${baseSlug}-${suffix++}`;
    }
    seenSlugs.add(uniqueSlug);

    normalized.push({
      slug: uniqueSlug,
      name: raw.name.trim(),
      author: (raw.author || "Arcade Archive").trim(),
      category: classifyGame(raw.name, resolved.folder),
      image: raw.image.replace(
        /^https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/i,
        "/_assets_cdn/",
      ),
      preview: raw.preview,
      playUrl: resolved.playUrl,
      folder: resolved.folder,
      featured: FEATURED_SLUGS.has(uniqueSlug),
      isExternal: resolved.isExternal,
      externalUrl: resolved.externalUrl,
      plays: playStats[uniqueSlug] || 0,
    });
  }

  normalized.sort((a, b) => a.name.localeCompare(b.name));
  normalizedCache = { data: normalized, fetchedAt: now };
  return normalized;
}

// Bounded in-memory text/html cache for fast game booting
const textFileCache = new Map<string, { body: string; contentType: string; at: number }>();
const TEXT_CACHE_MAX = 400;

async function fetchRepoText(
  repoRelativePath: string,
  contentType: string,
): Promise<{ body: string; contentType: string } | null> {
  const cached = textFileCache.get(repoRelativePath);
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) {
    return { body: cached.body, contentType: cached.contentType };
  }

  const targetUrl = `${REPO_RAW_BASE}/${repoRelativePath.replace(/^\/+/, "")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const resp = await fetch(targetUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const body = await resp.text();
    if (textFileCache.size >= TEXT_CACHE_MAX) {
      const oldestKey = textFileCache.keys().next().value;
      if (oldestKey) textFileCache.delete(oldestKey);
    }
    textFileCache.set(repoRelativePath, { body, contentType, at: Date.now() });
    return { body, contentType };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function streamUpstream(
  targetUrl: string,
  req: Request,
  res: Response,
  fallbackMime: string,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  res.on("close", () => controller.abort());

  try {
    const headers: Record<string, string> = { "accept-encoding": "identity" };
    if (req.headers.range) headers.range = String(req.headers.range);

    const upstream = await fetch(targetUrl, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (upstream.status !== 200 && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      return false;
    }

    // Vercel serverless functions cap response bodies at 4.5 MB; redirect large game binaries directly to CDN
    const contentLength = Number(upstream.headers.get("content-length") || 0);
    if (IS_VERCEL && contentLength > VERCEL_MAX_PROXY_BYTES) {
      await upstream.body?.cancel().catch(() => {});
      res.redirect(302, targetUrl);
      return true;
    }

    res.status(upstream.status);
    const passHeaders = [
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified",
    ];
    for (const h of passHeaders) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    // Use accurate local MIME type because raw.githubusercontent serves text/plain
    res.setHeader("Content-Type", fallbackMime);
    res.setHeader("Cache-Control", "public, max-age=3600");

    if (req.method === "HEAD" || !upstream.body) {
      res.end();
      return true;
    }

    await pipeline(
      Readable.fromWeb(upstream.body as unknown as import("node:stream/web").ReadableStream),
      res,
    );
    return true;
  } catch {
    clearTimeout(timer);
    if (!res.headersSent) return false;
    res.destroy();
    return true;
  }
}

const CLEAN_SCRIPT_JS_SHIM = `
// Clean Arcade runtime shim: preserves local API helpers without ad scripts or panic redirects.
(function () {
  window.adChoices = function () {
    return { partner: false, adsense: false, banners: false };
  };
  window.isPremium = function () {
    return true;
  };
})();
`;

const CLEAN_AD_JS_SHIM = `/* Clean Arcade mode: ads disabled */`;

const CLEAN_SDK_SHIM = `
// Clean non-blocking game SDK shim for Poki, CrazyGames, and GameDistribution compatibility
(function () {
  if (!window.PokiSDK) {
    window.PokiSDK = {
      init: function () { return Promise.resolve(); },
      initWithVideoHB: function () { return Promise.resolve(); },
      gameLoadingStart: function () {},
      gameLoadingFinished: function () {},
      gameLoadingProgress: function () {},
      gameplayStart: function () {},
      gameplayStop: function () {},
      commercialBreak: function () { return Promise.resolve(); },
      rewardedBreak: function () { return Promise.resolve(true); },
      happyTime: function () {},
      customEvent: function () {},
      setDebug: function () {},
      setPlayerAge: function () {},
      measure: function () {},
      shareableURL: function () { return Promise.resolve(location.href); },
      getURLParam: function (k) { return new URLSearchParams(location.search).get(k); },
    };
  }
  if (!window.CrazyGames) {
    window.CrazyGames = {
      SDK: {
        init: function () { return Promise.resolve(); },
        ad: {
          requestAd: function (_type, cb) {
            if (cb && cb.adStarted) cb.adStarted();
            if (cb && cb.adFinished) cb.adFinished();
          },
          hasAdblock: function () { return Promise.resolve(false); },
        },
        game: {
          gameplayStart: function () {},
          gameplayStop: function () {},
          happytime: function () {},
          loadingStart: function () {},
          loadingStop: function () {},
        },
        user: {
          getUser: function () { return Promise.resolve(null); },
        },
      },
    };
  }
  if (!window.gdsdk) {
    window.gdsdk = {
      showAd: function () { return Promise.resolve(); },
      preloadAd: function () { return Promise.resolve(); },
    };
  }
})();
`;

const VESPER_LOADER_CSS = `
.loader-ui :where(*) {
  all: revert;
  box-sizing: border-box;
}
.loader-ui {
  --loader-bg: #12111d;
  --loader-text: #eceaf8;
  --loader-muted: #9e9bb8;
  --loader-surface: rgba(255, 255, 255, 0.08);
  --loader-accent: #c4b5fd;
  --loader-ease: cubic-bezier(0.16, 1, 0.3, 1);
}
html:has(.loader-ui:not([hidden])),
html:has(.loader-ui:not([hidden])) body {
  overflow: hidden !important;
}
.loader-ui:is(#game-loading, #unity-cdn-loading) {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
  color: var(--loader-text);
  background: radial-gradient(circle at 55% 35%, #221f35 0%, #171525 55%, #100f1a 100%);
}
.loader-ui[hidden] {
  display: none !important;
}
.loader-ui .loader {
  width: min(360px, 100%);
  padding: 28px 24px;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(26, 24, 41, 0.85);
  backdrop-filter: blur(20px);
  text-align: center;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}
.loader-ui .loader[hidden] {
  display: block !important;
}
.loader-ui .loader-cover {
  width: 112px;
  height: 112px;
  margin: 0 auto 18px;
  border-radius: 20px;
  overflow: hidden;
  background: var(--loader-surface);
  border: 1px solid rgba(255, 255, 255, 0.18);
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}
.loader-ui .loader-initial {
  font-size: 26px;
  font-weight: 700;
  color: var(--loader-accent);
}
.loader-ui.loader-has-art .loader-initial {
  display: none;
}
.loader-ui .loader-art {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: none;
}
.loader-ui.loader-has-art .loader-art {
  display: block;
}
.loader-ui .loader-title {
  margin: 0 0 16px;
  font-size: 18px;
  font-weight: 600;
  color: var(--loader-text);
  line-height: 1.3;
}
.loader-ui .loader-progress {
  margin-bottom: 12px;
}
.loader-ui .loader-track {
  width: 100%;
  height: 6px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}
.loader-ui .loader-fill {
  height: 100%;
  width: 0%;
  border-radius: 9999px;
  background: linear-gradient(90deg, #a78bfa, #e0d7ff);
  transition: width 150ms ease;
}
.loader-ui .loader-meta {
  margin: 8px 0 0;
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--loader-muted);
  font-variant-numeric: tabular-nums;
}
.loader-ui .loader-line {
  margin: 0;
  font-size: 12px;
  color: var(--loader-muted);
}
.loader-ui .loader-detail,
.loader-ui .loader-reload {
  display: none;
}
.loader-ui[data-state="error"] .loader-detail {
  display: block;
  margin: 12px 0 14px;
  font-size: 12px;
  color: #fda4af;
}
.loader-ui[data-state="error"] .loader-reload {
  display: inline-block;
  padding: 8px 16px;
  border-radius: 9999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
`;

function rewriteGameHtml(html: string): string {
  return html
    // Route jsDelivr 55gms/assets through our same-origin /_assets_cdn proxy
    .replace(/https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/gi, "/_assets_cdn/")
    // Replace third-party ad SDK script with instant non-blocking local shim
    .replace(
      /<script\b[^>]*src=["']https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/gms-ads@[^"']+["'][^>]*>\s*<\/script>/gi,
      '<script src="/assets/js/sdk-shim.js"></script>',
    )
    // Remove external Google Analytics tags inside game frames
    .replace(
      /<script\b[^>]*src=["']https:\/\/www\.googletagmanager\.com\/gtag\/js[^"']*["'][^>]*>\s*<\/script>/gi,
      "",
    );
}

export function createApp() {
  const app = express();
  const isProduction = process.env.NODE_ENV === "production";
  const distDir = path.resolve(__dirname, "dist");

  app.use(express.json());

  // 1. Arcade API Routes
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post("/api/1v1/token", (_req: Request, res: Response) => {
    res.json({ token: null, handle: "Guest" });
  });

  app.get("/api/games", async (req: Request, res: Response) => {
    try {
      const games = await getCatalog();
      const hostedGames = games.filter((g) => !g.isExternal);

      const categoryCounts = new Map<string, number>();
      for (const g of hostedGames) {
        categoryCounts.set(g.category, (categoryCounts.get(g.category) || 0) + 1);
      }

      const orderedCategories = [
        "All",
        "Action & Arcade",
        "Platformer & Runner",
        "Racing & Driving",
        "Sports",
        "Puzzle & Strategy",
        "Shooter & Combat",
        "Simulation & Idle",
      ];

      const categories = orderedCategories.map((name) => ({
        name,
        count: name === "All" ? hostedGames.length : categoryCounts.get(name) || 0,
      }));

      const q = String(req.query.q || "").trim().toLowerCase();
      const category = String(req.query.category || "All");
      const includeExternal = req.query.includeExternal === "1";

      let filtered = includeExternal ? games : hostedGames;
      if (category && category !== "All") {
        filtered = filtered.filter((g) => g.category === category);
      }
      if (q) {
        filtered = filtered.filter(
          (g) =>
            g.name.toLowerCase().includes(q) ||
            g.author.toLowerCase().includes(q) ||
            g.category.toLowerCase().includes(q),
        );
      }

      res.json({
        games: filtered,
        total: games.length,
        hostedCount: hostedGames.length,
        categories,
        sourceRepo: "catalog",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to load catalog";
      res.status(502).json({ error: message });
    }
  });

  app.get("/api/games/:slug", async (req: Request, res: Response) => {
    try {
      const games = await getCatalog();
      const game = games.find((g) => g.slug === req.params.slug);
      if (!game) {
        return res.status(404).json({ error: "Game not found" });
      }
      const related = games
        .filter((g) => !g.isExternal && g.slug !== game.slug && g.category === game.category)
        .slice(0, 6);
      res.json({ game, related });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to load game";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/games/:slug/play", async (req: Request, res: Response) => {
    const slug = String(req.params.slug || "");
    if (!slug) return res.status(400).json({ error: "Missing slug" });
    playStats[slug] = (playStats[slug] || 0) + 1;
    savePlayStats();
    res.json({ slug, plays: playStats[slug] });
  });

  // 2. Same-origin Game Assets CDN Proxy (eliminates CORS / Web Worker blocks)
  app.use("/_assets_cdn", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const slashIdx = rel.indexOf("/");
    if (slashIdx <= 0) return next();

    const commit = rel.slice(0, slashIdx);
    const filePath = rel.slice(slashIdx + 1);
    const mime = getMimeType(filePath);

    const mirrors = [
      `https://cdn.jsdelivr.net/gh/55gms/assets@${commit}/${filePath}`,
      `https://fastly.jsdelivr.net/gh/55gms/assets@${commit}/${filePath}`,
      `https://gcore.jsdelivr.net/gh/55gms/assets@${commit}/${filePath}`,
      `https://raw.githubusercontent.com/55gms/assets/${commit}/${filePath}`,
    ];

    for (const target of mirrors) {
      const ok = await streamUpstream(target, req, res, mime);
      if (ok) return;
      if (res.headersSent) return;
    }
    next();
  });

  // 3. Core Game Hosting Routes (/misc/*, /assets/*, /img/*)
  app.get("/assets/json/load/g.json", async (_req: Request, res: Response) => {
    try {
      const raw = await getRawCatalog();
      const rewritten = raw.map((item) => ({
        ...item,
        image:
          typeof item.image === "string"
            ? item.image.replace(
                /^https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/i,
                "/_assets_cdn/",
              )
            : item.image,
      }));
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=300");
      res.json(rewritten);
    } catch {
      res.status(502).json({ error: "Catalog unavailable" });
    }
  });

  app.get("/assets/js/script.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_SCRIPT_JS_SHIM);
  });

  app.get("/assets/js/ad.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_AD_JS_SHIM);
  });

  app.get("/assets/js/sdk-shim.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_SDK_SHIM);
  });

  app.get("/assets/css/loader-ui.css", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/css; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(VESPER_LOADER_CSS);
  });

  // Serve Vite production assets if present in dist/assets; otherwise serve static/assets/*
  app.use("/assets", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();

    if (isProduction) {
      const localDistAsset = path.join(distDir, "assets", rel);
      if (fs.existsSync(localDistAsset) && fs.statSync(localDistAsset).isFile()) {
        return next();
      }
    }

    const mime = getMimeType(rel);
    if (mime.startsWith("text/") || mime.includes("javascript") || mime.includes("json")) {
      const fetched = await fetchRepoText(`assets/${rel}`, mime);
      if (fetched) {
        res.setHeader("Content-Type", fetched.contentType);
        res.setHeader("Cache-Control", "public, max-age=3600");
        return res.status(200).send(fetched.body);
      }
      return next();
    }

    const ok = await streamUpstream(
      `${REPO_RAW_BASE}/assets/${rel}`,
      req,
      res,
      mime,
    );
    if (!ok && !res.headersSent) next();
  });

  app.use("/img", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();

    const ok = await streamUpstream(
      `${REPO_RAW_BASE}/img/${rel}`,
      req,
      res,
      getMimeType(rel),
    );
    if (!ok && !res.headersSent) next();
  });

  app.use("/misc", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";

    const isHtml = /\.html?$/i.test(rel);
    if (isHtml) {
      const htmlAsset = await fetchRepoText(`misc/${rel}`, "text/html; charset=utf-8");
      if (!htmlAsset) {
        return res.status(404).send("Game entry not found.");
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=600");
      return res.status(200).send(rewriteGameHtml(htmlAsset.body));
    }

    // First try 55gms/assets jsDelivr mirror
    const mime = getMimeType(rel);
    const cdnTarget = `${ASSETS_CDN_BASE}${rel}`;
    const cdnOk = await streamUpstream(cdnTarget, req, res, mime);
    if (cdnOk) return;

    // Fallback to static/misc/* directly
    const repoOk = await streamUpstream(`${REPO_RAW_BASE}/misc/${rel}`, req, res, mime);
    if (!repoOk && !res.headersSent) next();
  });

  return app;
}

const app = createApp();
export default app;

async function startLocalServer() {
  const port = Number(process.env.PORT || 3000);
  const isProduction = process.env.NODE_ENV === "production";
  const distDir = path.resolve(__dirname, "dist");

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Vesper Arcade running on http://0.0.0.0:${port}`);
  });
}

if (!IS_VERCEL) {
  startLocalServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
