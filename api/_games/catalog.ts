import fs from "node:fs";
import path from "node:path";
import type { GameSource, NormalizedGame, Raw55GmsEntry } from "./types.ts";
import { ORDERED_GAME_CATEGORIES, ORDERED_GAME_SOURCES } from "./types.ts";
import { FEATURED_SLUGS } from "./lists/featured.ts";
import { CUSTOM_GAMES } from "./lists/custom.ts";
import {
  CHILIBOWL_RAW_BASE,
  ELLIEEET_FLASH_GAMES,
  OFFLINE_FLASH_GAMES,
} from "./lists/flash.ts";
import {
  canonicalGameKey,
  classifyGame,
  inferCoverPlatformBadge,
  resolve55GmsPlayUrl,
  slugify,
} from "./categorizer.ts";
import {
  CACHE_DIR,
  CATALOG_TTL_MS,
  REPO_RAW_BASE,
  UPSTREAM_TIMEOUT_MS,
  ensureCacheDir,
} from "./upstream.ts";

const CATALOG_CACHE_FILE = path.join(CACHE_DIR, "g.json");
const STATS_FILE = path.join(CACHE_DIR, "stats.json");

let rawCatalogCache: { data: Raw55GmsEntry[]; fetchedAt: number } | null = null;
let normalizedCache: { data: NormalizedGame[]; fetchedAt: number } | null = null;
let playStats: Record<string, number> = {};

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

export function recordGamePlay(slug: string): number {
  playStats[slug] = (playStats[slug] || 0) + 1;
  savePlayStats();
  return playStats[slug];
}

async function fetchJsonWithMirrors<T>(urls: string[], timeoutMs = 9_000): Promise<T | null> {
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "VesperArcade/3.0" },
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      return (await resp.json()) as T;
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchTextWithMirrors(urls: string[], timeoutMs = 9_000): Promise<string | null> {
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "VesperArcade/3.0" },
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      return await resp.text();
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

function formatDisplayTitle(raw: string): string {
  const clean = raw
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  // Only auto-title-case strings that are entirely lowercase (e.g., Seraph)
  if (clean === clean.toLowerCase()) {
    return clean.replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return clean;
}

function mapExternalCategory(rawCat: string | undefined, name: string, folder: string): string {
  const c = String(rawCat || "").trim().toLowerCase();
  if (c === "driving" || c === "racing") return "Racing & Driving";
  if (c === "fps" || c === "shooter" || c === "combat" || c === "fighting") return "Shooter & Combat";
  if (c === "puzzle" || c === "strategy" || c === "board" || c === "card") return "Puzzle & Strategy";
  if (c === "platformer" || c === "runner" || c === "parkour") return "Platformer & Runner";
  if (c === "sports") return "Sports";
  if (c === "idle" || c === "sandbox" || c === "simulation" || c === "tycoon" || c === "clicker") {
    return "Simulation & Idle";
  }
  return classifyGame(name, folder);
}

export async function getRawCatalog(): Promise<Raw55GmsEntry[]> {
  const now = Date.now();
  if (rawCatalogCache && now - rawCatalogCache.fetchedAt < CATALOG_TTL_MS) {
    return rawCatalogCache.data;
  }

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

interface RawGnMathEntry {
  id: number;
  name: string;
  cover?: string;
  url?: string;
  author?: string;
  special?: string[];
}

async function fetchGnMathEntries(): Promise<RawGnMathEntry[]> {
  const data = await fetchJsonWithMirrors<RawGnMathEntry[]>([
    "https://cdn.jsdelivr.net/gh/gn-math/assets@main/zones.json",
    "https://fastly.jsdelivr.net/gh/gn-math/assets@main/zones.json",
    "https://raw.githubusercontent.com/gn-math/assets/main/zones.json",
  ]);
  if (!Array.isArray(data)) return [];
  return data.filter((item) => {
    if (!item || typeof item !== "object") return false;
    if (typeof item.id === "number" && item.id < 0) return false;
    const name = String(item.name || "").trim();
    const url = String(item.url || "").trim();
    if (!name || !url) return false;
    if (/^\[\!\]|suggest games|discord\.gg/i.test(name)) return false;
    if (/^https?:\/\//i.test(url) && !url.includes("{HTML_URL}")) return false;
    return url.includes("{HTML_URL}/");
  });
}

interface RawSeraphEntry {
  name: string;
  href: string;
  thumb: string;
  genre: string;
}

async function fetchSeraphEntries(): Promise<RawSeraphEntry[]> {
  const html = await fetchTextWithMirrors([
    "https://cdn.jsdelivr.net/gh/a456pur/seraph@main/games/index.html",
    "https://fastly.jsdelivr.net/gh/a456pur/seraph@main/games/index.html",
    "https://raw.githubusercontent.com/a456pur/seraph/main/games/index.html",
  ]);
  if (!html) return [];

  const out: RawSeraphEntry[] = [];
  const cardRe =
    /<a\b[^>]*href="([^"]+)"[^>]*>\s*<div\b[^>]*class="button"[^>]*style="[^"]*background-image:\s*url\(['"]?([^'")]+)['"]?\)[^"]*"[^>]*>[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>/gi;
  let m: RegExpExecArray | null;
  while ((m = cardRe.exec(html)) !== null) {
    const href = (m[1] || "").trim().replace(/^\.?\//, "");
    const rawThumb = (m[2] || "").trim();
    const rawName = (m[3] || "").replace(/<[^>]+>/g, "").trim();
    if (!href || !rawName || href.includes("..") || /^https?:/i.test(href)) continue;

    const genreMatch = /data-genre="([^"]+)"/i.exec(m[0]);
    const genre = genreMatch ? genreMatch[1].trim() : "";

    let thumb = "";
    if (rawThumb.startsWith("../")) {
      thumb = `/_seraph/${rawThumb.replace(/^\.\.\//, "")}`;
    } else if (rawThumb.startsWith("/")) {
      thumb = `/_seraph${rawThumb}`;
    } else if (rawThumb && !/^https?:/i.test(rawThumb)) {
      thumb = `/_seraph/games/${rawThumb}`;
    }

    out.push({
      name: formatDisplayTitle(rawName),
      href,
      thumb,
      genre,
    });
  }
  return out;
}

interface RawTglscEntry {
  id: string;
  title: string;
  category?: string;
  slug: string;
  thumbnail?: string;
  game_url?: string;
  embed_url?: string;
}

async function fetchTglscEntries(): Promise<RawTglscEntry[]> {
  const data = await fetchJsonWithMirrors<{ success?: boolean; data?: RawTglscEntry[] }>([
    "https://glseries.net/api/cdn",
  ]);
  if (!data || !Array.isArray(data.data)) return [];
  return data.data.filter(
    (item) =>
      item &&
      typeof item.title === "string" &&
      item.title.trim().length > 0 &&
      typeof item.game_url === "string" &&
      item.game_url.startsWith("/assets/"),
  );
}

async function fetchChilibowlEntries(): Promise<
  Array<{ name: string; href: string }>
> {
  const html = await fetchTextWithMirrors(
    [`${CHILIBOWL_RAW_BASE}/index.html`],
    7_000,
  );
  if (!html) return [];
  const out: Array<{ name: string; href: string }> = [];
  for (const m of html.matchAll(/<a\s+href="([^"]+)"[^>]*>([^<]+)<\/a>/gi)) {
    const href = (m[1] || "").trim().replace(/^\/+/, "");
    const name = (m[2] || "").replace(/\s+/g, " ").trim();
    if (
      !href ||
      !name ||
      href.includes("..") ||
      /^https?:/i.test(href) ||
      /^mailto:/i.test(href) ||
      /credits\.html|mediamisc|github/i.test(href)
    ) {
      continue;
    }
    out.push({ name, href });
  }
  return out;
}

export async function getCatalog(): Promise<NormalizedGame[]> {
  const now = Date.now();
  if (normalizedCache && now - normalizedCache.fetchedAt < CATALOG_TTL_MS) {
    return normalizedCache.data.map((g) => ({
      ...g,
      plays: playStats[g.slug] || 0,
    }));
  }

  const [
    rawListRes,
    gnMathRes,
    seraphRes,
    tglscRes,
    chilibowlRes,
  ] = await Promise.allSettled([
    getRawCatalog(),
    fetchGnMathEntries(),
    fetchSeraphEntries(),
    fetchTglscEntries(),
    fetchChilibowlEntries(),
  ]);

  const rawList = rawListRes.status === "fulfilled" ? rawListRes.value : [];
  const gnMathList = gnMathRes.status === "fulfilled" ? gnMathRes.value : [];
  const seraphList = seraphRes.status === "fulfilled" ? seraphRes.value : [];
  const tglscList = tglscRes.status === "fulfilled" ? tglscRes.value : [];
  const chilibowlList = chilibowlRes.status === "fulfilled" ? chilibowlRes.value : [];

  const seenSlugs = new Set<string>();
  const seenKeys = new Set<string>();
  const normalized: NormalizedGame[] = [];

  const registerGame = (entry: Omit<NormalizedGame, "plays">): boolean => {
    const cleanName = entry.name.trim();
    if (!cleanName) return false;
    const canon = canonicalGameKey(cleanName);
    if (!canon || seenKeys.has(canon)) return false;

    const baseSlug = slugify(entry.slug || cleanName);
    if (seenSlugs.has(baseSlug)) return false;

    const resolvedImage = entry.image.trim()
      ? entry.image.trim()
      : `/api/game-cover/${encodeURIComponent(baseSlug)}.svg?t=${encodeURIComponent(cleanName)}&c=${encodeURIComponent(entry.category)}&b=${encodeURIComponent(inferCoverPlatformBadge(cleanName, entry.playUrl))}`;

    seenKeys.add(canon);
    seenSlugs.add(baseSlug);
    normalized.push({
      ...entry,
      slug: baseSlug,
      name: cleanName,
      image: resolvedImage,
      plays: playStats[baseSlug] || 0,
    });
    return true;
  };

  // 0. Vesper Modded & Custom Games (dedicated Modded section)
  for (const custom of CUSTOM_GAMES) {
    registerGame({
      slug: custom.slug,
      name: custom.name,
      author: custom.author,
      category: custom.category,
      source: custom.source ?? "modded",
      isModded: custom.isModded ?? true,
      modBadge: custom.modBadge,
      image: custom.image,
      preview: custom.preview,
      playUrl: custom.playUrl,
      proxyUrl: custom.proxyUrl,
      folder: custom.folder,
      featured: custom.featured ?? FEATURED_SLUGS.has(custom.slug),
      isExternal: custom.isExternal ?? false,
      externalUrl: custom.externalUrl,
    });
  }

  // 1. Primary 55GMS curated catalog
  for (const raw of rawList) {
    if (!raw?.name) continue;
    if (
      raw.name.includes("Request A Game") ||
      raw.url?.includes("docs.google.com/forms")
    ) {
      continue;
    }

    const resolved = resolve55GmsPlayUrl(raw);
    if (!resolved.playUrl && !resolved.externalUrl) continue;

    const baseSlug = slugify(raw.name);
    registerGame({
      slug: baseSlug,
      name: raw.name.trim(),
      author: (raw.author || "55GMS Archive").trim(),
      category: classifyGame(raw.name, resolved.folder),
      source: "55gms",
      image: (raw.image || "").replace(
        /^https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/i,
        "/_assets_cdn/",
      ),
      preview: raw.preview,
      playUrl: resolved.playUrl,
      folder: resolved.folder,
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: resolved.isExternal,
      externalUrl: resolved.externalUrl,
    });
  }

  // 2. gn-math library (800+ ports, deduplicated against 55GMS)
  for (const item of gnMathList) {
    const cleanName = formatDisplayTitle(item.name);
    const htmlRel = String(item.url || "")
      .replace(/^\{HTML_URL\}\/+/i, "")
      .replace(/^\/+/, "");
    if (!htmlRel || htmlRel.includes("..")) continue;

    const rawCover = String(item.cover || "").trim();
    const coverUrl = rawCover.includes("{COVER_URL}/")
      ? `/_gn_covers/${rawCover.replace(/^\{COVER_URL\}\/+/i, "").replace(/^\/+/, "")}`
      : "";

    const baseSlug = slugify(cleanName);
    registerGame({
      slug: baseSlug,
      name: cleanName,
      author: (item.author || "gn-math").trim(),
      category: classifyGame(cleanName, htmlRel),
      source: "gn-math",
      image: coverUrl,
      playUrl: `/_gn_html/${htmlRel}`,
      folder: `gn-${item.id}`,
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 3. Seraph library (~472 games, deduplicated)
  for (const item of seraphList) {
    const baseSlug = slugify(item.name);
    registerGame({
      slug: baseSlug,
      name: item.name,
      author: "Seraph Archive",
      category: mapExternalCategory(item.genre, item.name, item.href),
      source: "seraph",
      image: item.thumb,
      playUrl: `/_seraph/games/${item.href}`,
      folder: item.href.split("/")[0] || baseSlug,
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 4. TGLSC-CDN library (~201 games, deduplicated)
  for (const item of tglscList) {
    const cleanName = formatDisplayTitle(item.title);
    const gameRel = String(item.game_url || "").replace(/^\/+/, "");
    if (!gameRel || gameRel.includes("..")) continue;
    const playPath = gameRel.endsWith("/") ? `${gameRel}index.html` : gameRel;
    const thumbRel = String(item.thumbnail || "").trim();
    const coverUrl = thumbRel.startsWith("/assets/")
      ? `/_tglsc${thumbRel}`
      : "";

    const baseSlug = slugify(item.slug || cleanName);
    registerGame({
      slug: baseSlug,
      name: cleanName,
      author: "TGLSC CDN",
      category: mapExternalCategory(item.category, cleanName, baseSlug),
      source: "tglsc",
      image: coverUrl,
      playUrl: `/_tglsc/${playPath}`,
      folder: baseSlug,
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 5. CBGamesdev/chilibowlflash (HTML, Ruffle Flash, GBA/N64/SNES/DS - deduplicated)
  for (const item of chilibowlList) {
    const cleanHref = item.href.replace(/^\/+/, "");
    const isSwf = /\.swf$/i.test(cleanHref);
    const baseSlug = slugify(item.name);
    const playUrl = isSwf
      ? `/api/flash-player?src=${encodeURIComponent(`/_chilibowl/${cleanHref}`)}&title=${encodeURIComponent(item.name)}`
      : `/_chilibowl/${cleanHref}`;
    registerGame({
      slug: baseSlug,
      name: item.name,
      author: "ChiliBowl Flash",
      category: classifyGame(item.name, cleanHref),
      source: "flash",
      image: "",
      playUrl,
      folder: cleanHref.split("/")[0] || baseSlug,
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 6. Steve-Tech/Offline-Flash-Games (Ruffle SWF archive - deduplicated)
  for (const swf of OFFLINE_FLASH_GAMES) {
    const baseSlug = slugify(swf.name);
    registerGame({
      slug: baseSlug,
      name: swf.name,
      author: "Flash Archive",
      category: classifyGame(swf.name, swf.file),
      source: "flash",
      image: "",
      playUrl: `/api/flash-player?src=${encodeURIComponent(`/_flash/${swf.file}`)}&title=${encodeURIComponent(swf.name)}`,
      folder: "flash",
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 7. ellieeet123/ellieeet123.github.io (Ruffle SWF classics - deduplicated)
  for (const swf of ELLIEEET_FLASH_GAMES) {
    const baseSlug = slugify(swf.name);
    registerGame({
      slug: baseSlug,
      name: swf.name,
      author: "Ellieeet Archive",
      category: classifyGame(swf.name, swf.file),
      source: "flash",
      image: "",
      playUrl: `/api/flash-player?src=${encodeURIComponent(`/_ellieeet/ruffle-demo/swfs/${swf.file}`)}&title=${encodeURIComponent(swf.name)}`,
      folder: "ellieeet",
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  normalized.sort((a, b) => a.name.localeCompare(b.name));
  normalizedCache = { data: normalized, fetchedAt: now };
  return normalized;
}

export function getCategoryCounts(games: NormalizedGame[]) {
  const categoryCounts = new Map<string, number>();
  for (const g of games) {
    categoryCounts.set(g.category, (categoryCounts.get(g.category) || 0) + 1);
  }
  return ORDERED_GAME_CATEGORIES.map((name) => ({
    name,
    count: name === "All" ? games.length : categoryCounts.get(name) || 0,
  }));
}

export function getSourceCounts(games: NormalizedGame[]) {
  const counts = new Map<GameSource, number>();
  for (const g of games) {
    counts.set(g.source, (counts.get(g.source) || 0) + 1);
  }
  return ORDERED_GAME_SOURCES.map((s) => ({
    id: s.id,
    label: s.label,
    count: counts.get(s.id) || 0,
  })).filter((s) => s.count > 0 || s.id === "modded");
}
