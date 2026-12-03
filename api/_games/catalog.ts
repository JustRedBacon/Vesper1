import fs from "node:fs";
import path from "node:path";
import type { NormalizedGame, Raw55GmsEntry } from "./types.ts";
import { ORDERED_GAME_CATEGORIES } from "./types.ts";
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

async function fetchChilibowlEntries(): Promise<
  Array<{ name: string; href: string }>
> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const resp = await fetch(`${CHILIBOWL_RAW_BASE}/index.html`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const html = await resp.text();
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
  } catch {
    clearTimeout(timer);
    return [];
  }
}

export async function getCatalog(): Promise<NormalizedGame[]> {
  const now = Date.now();
  if (normalizedCache && now - normalizedCache.fetchedAt < CATALOG_TTL_MS) {
    return normalizedCache.data.map((g) => ({
      ...g,
      plays: playStats[g.slug] || 0,
    }));
  }

  const [rawListRes, chilibowlRes] = await Promise.allSettled([
    getRawCatalog(),
    fetchChilibowlEntries(),
  ]);

  const rawList = rawListRes.status === "fulfilled" ? rawListRes.value : [];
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

  // 0. Custom & proxy-launched games (managed in api/_games/lists/custom.ts)
  for (const custom of CUSTOM_GAMES) {
    registerGame({
      slug: custom.slug,
      name: custom.name,
      author: custom.author,
      category: custom.category,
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
      author: (raw.author || "Arcade Archive").trim(),
      category: classifyGame(raw.name, resolved.folder),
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

  // 2. CBGamesdev/chilibowlflash (HTML, Ruffle Flash, GBA/N64/SNES/DS - deduplicated)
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
      image: "",
      playUrl,
      folder: cleanHref.split("/")[0] || baseSlug,
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 3. Steve-Tech/Offline-Flash-Games (Ruffle SWF archive - managed in api/_games/lists/flash.ts)
  for (const swf of OFFLINE_FLASH_GAMES) {
    const baseSlug = slugify(swf.name);
    registerGame({
      slug: baseSlug,
      name: swf.name,
      author: "Flash Archive",
      category: classifyGame(swf.name, swf.file),
      image: "",
      playUrl: `/api/flash-player?src=${encodeURIComponent(`/_flash/${swf.file}`)}&title=${encodeURIComponent(swf.name)}`,
      folder: "flash",
      featured: FEATURED_SLUGS.has(baseSlug),
      isExternal: false,
    });
  }

  // 4. ellieeet123/ellieeet123.github.io (Ruffle SWF classics - managed in api/_games/lists/flash.ts)
  for (const swf of ELLIEEET_FLASH_GAMES) {
    const baseSlug = slugify(swf.name);
    registerGame({
      slug: baseSlug,
      name: swf.name,
      author: "Ellieeet Archive",
      category: classifyGame(swf.name, swf.file),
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
