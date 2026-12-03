import express from "express";
import type { NextFunction, Request, Response } from "express";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { GoogleGenAI } from "@google/genai";
import {
  chatStore,
  ChatServiceError,
  type ChatUserProfile,
} from "./_chatStore.ts";

const gzipAsync = promisify(zlib.gzip);

const REPO_RAW_BASE = "https://raw.githubusercontent.com/55gms/55GMS/main/static";
const ASSETS_CDN_BASE =
  process.env.GAME_ASSETS_BASE ||
  "https://cdn.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/";

const IS_VERCEL = Boolean(process.env.VERCEL);
const ROOT_DIR = process.cwd();
const CACHE_DIR = IS_VERCEL
  ? "/tmp/.vesper-cache"
  : path.resolve(ROOT_DIR, ".cache");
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
  proxyUrl?: string;
  folder: string;
  featured: boolean;
  isExternal: boolean;
  externalUrl?: string;
  plays: number;
}

const FEATURED_SLUGS = new Set([
  "nowgg-fun",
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
  return (
    input
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "game"
  );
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
    const parts = (raw.image || "").split("/").filter(Boolean);
    const gameLink =
      parts.length >= 2 ? parts[parts.length - 2] : slugify(raw.name);
    return {
      playUrl: `/misc/${gameLink}/index.html`,
      folder: gameLink,
      isExternal: false,
    };
  }

  if (raw.url && raw.url.startsWith("/misc/")) {
    const [p, q] = raw.url.split(/\?(.*)/s);
    const clean = p.endsWith("/") ? `${p}index.html` : p;
    const folder =
      clean.replace(/^\/misc\//, "").split("/")[0] || slugify(raw.name);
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

const CHILIBOWL_RAW_BASE =
  "https://raw.githubusercontent.com/CBGamesdev/chilibowlflash/main";

const OFFLINE_FLASH_GAMES: { file: string; name: string }[] = [
  { file: "2048.swf", name: "2048 Flash" },
  { file: "Chess3.swf", name: "Chess 3" },
  { file: "Doom.swf", name: "Doom" },
  { file: "DuckLife.swf", name: "Duck Life" },
  { file: "DuckLife2.swf", name: "Duck Life 2" },
  { file: "DuckLife3.swf", name: "Duck Life 3" },
  { file: "DuckLife4.swf", name: "Duck Life 4" },
  { file: "EarnToDie-2012-2.swf", name: "Earn to Die 2012 Part 2" },
  { file: "EarnToDie-2012.swf", name: "Earn to Die 2012" },
  { file: "EarnToDie.swf", name: "Earn to Die" },
  { file: "EarnToDie2.swf", name: "Earn to Die 2" },
  { file: "FireboyWatergirl-CrystalTemple.swf", name: "Fireboy and Watergirl: Crystal Temple" },
  { file: "FireboyWatergirl-ForestTemple.swf", name: "Fireboy and Watergirl: Forest Temple" },
  { file: "FireboyWatergirl-IceTemple.swf", name: "Fireboy and Watergirl: Ice Temple" },
  { file: "FireboyWatergirl-LightTemple.swf", name: "Fireboy and Watergirl: Light Temple" },
  { file: "Minicraft.swf", name: "Minicraft" },
  { file: "NyanCat-LostInSpace.swf", name: "Nyan Cat: Lost in Space" },
  { file: "PACMAN.swf", name: "Pac-Man" },
  { file: "Run.swf", name: "Run" },
  { file: "Run2.swf", name: "Run 2" },
  { file: "Run3.swf", name: "Run 3" },
  { file: "Tetris.swf", name: "Tetris" },
];

const ELLIEEET_FLASH_GAMES: { file: string; name: string }[] = [
  { file: "alien_hominid.swf", name: "Alien Hominid" },
  { file: "bitey1.swf", name: "Brackenwood: Bitey" },
  { file: "flyguy.swf", name: "Fly Guy" },
  { file: "marvin_spectrum.swf", name: "Marvin Spectrum" },
  { file: "saturday_morning_watchmen.swf", name: "Saturday Morning Watchmen" },
  { file: "synj1.swf", name: "Synj 1" },
  { file: "synj2.swf", name: "Synj 2" },
  { file: "wasted_sky.swf", name: "Wasted Sky" },
];

function canonicalGameKey(rawName: string): string {
  const cleaned = rawName
    .replace(/&amp;/gi, " and ")
    .replace(/&#39;|&apos;/gi, "")
    .toLowerCase()
    .replace(/\((flash|html5?|ruffle|web|old|new|remastered)\)/gi, " ")
    .replace(/['’`]/g, "")
    .replace(/^the\s+/i, "")
    .replace(/&/g, " and ")
    .replace(/\./g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const aliases: Record<string, string> = {
    "bloons tower defense": "bloonstd",
    "bloons tower defense 1": "bloonstd",
    btd: "bloonstd",
    "moto x3m 2": "motox3m2",
    "moto x3m 3": "motox3m3",
    "moto x3m 4 winter": "motox3mwinter",
    "moto x3m 5 pool party": "motox3mpoolparty",
    "moto x3m 6 spooky land": "motox3mspooky",
    "moto x3m spooky land": "motox3mspooky",
    fnaf: "fivenightsatfreddys",
    "fnaf 1": "fivenightsatfreddys",
    "fnaf 2": "fivenightsatfreddys2",
    "fnaf 3": "fivenightsatfreddys3",
    "fnaf 4": "fivenightsatfreddys4",
    adofai: "adanceoffireandice",
  };
  const resolved = (aliases[cleaned] || cleaned).replace(/\s+/g, "");
  return aliases[resolved] || resolved;
}

function inferCoverPlatformBadge(name: string, playUrl: string): string {
  const m = /\((GBA|NES|N64|SNES|DS)\)/i.exec(name);
  if (m) {
    const tag = m[1].toUpperCase();
    return tag === "DS" ? "NDS" : tag;
  }
  if (
    playUrl.includes("/api/flash-player") ||
    playUrl.includes("/_flash/") ||
    playUrl.includes("/_ellieeet/")
  ) {
    return "FLASH";
  }
  return "ARCADE";
}

function escapeCoverXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hashCoverSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function wrapCoverLines(rawTitle: string): string[] {
  const cleaned = rawTitle
    .replace(/\s*\((?:GBA|NES|N64|SNES|DS)\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim() || rawTitle.trim();
  const words = cleaned.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length <= 18) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === 1 && cur.length > 18) {
        cur = `${cur.slice(0, 17)}…`;
        break;
      }
    }
  }
  if (cur && lines.length < 2) lines.push(cur);
  if (lines.length > 2) lines.length = 2;
  return lines;
}

function renderGameCoverSvg(opts: {
  slug: string;
  title: string;
  category: string;
  badge: string;
}): string {
  const key = `${opts.slug} ${opts.title}`.toLowerCase();
  const seed = hashCoverSeed(`${opts.slug}:${opts.title}`);

  type Palette = { bg1: string; bg2: string; accent: string; glow: string; rim: string };
  const palettes: Palette[] = [
    { bg1: "#2d1238", bg2: "#100818", accent: "#f472b6", glow: "#c084fc", rim: "#fbcfe8" },
    { bg1: "#0f2747", bg2: "#07101f", accent: "#38bdf8", glow: "#6366f1", rim: "#bae6fd" },
    { bg1: "#3b1419", bg2: "#14070b", accent: "#ef4444", glow: "#fb923c", rim: "#fecaca" },
    { bg1: "#0e312a", bg2: "#061412", accent: "#34d399", glow: "#2dd4bf", rim: "#a7f3d0" },
    { bg1: "#352110", bg2: "#140c06", accent: "#fbbf24", glow: "#f97316", rim: "#fde68a" },
    { bg1: "#211d49", bg2: "#0b0a1d", accent: "#a78bfa", glow: "#ec4899", rim: "#ddd6fe" },
  ];

  let pal = palettes[seed % palettes.length];
  let motif = "";

  if (/emerald|pokemon/.test(key)) {
    pal = { bg1: "#0c3b2a", bg2: "#051711", accent: "#34d399", glow: "#10b981", rim: "#a7f3d0" };
    motif = `
      <polygon points="200,56 244,98 244,148 200,190 156,148 156,98" fill="#10b981" fill-opacity="0.28" stroke="#6ee7b7" stroke-width="3"/>
      <polygon points="200,74 228,104 228,142 200,172 172,142 172,104" fill="#34d399" fill-opacity="0.55" stroke="#ecfdf5" stroke-width="2"/>
      <line x1="156" y1="123" x2="244" y2="123" stroke="#ecfdf5" stroke-width="4" stroke-opacity="0.75"/>
      <circle cx="200" cy="123" r="14" fill="#064e3b" stroke="#ecfdf5" stroke-width="3.5"/>
      <circle cx="200" cy="123" r="5" fill="#a7f3d0"/>`;
  } else if (/mario kart/.test(key)) {
    pal = { bg1: "#3c1322", bg2: "#120713", accent: "#ef4444", glow: "#facc15", rim: "#fde047" };
    motif = `
      <circle cx="200" cy="122" r="52" fill="#18181b" stroke="#f8fafc" stroke-width="6"/>
      <circle cx="200" cy="122" r="34" fill="#27272a" stroke="#ef4444" stroke-width="4"/>
      <circle cx="200" cy="122" r="14" fill="#facc15"/>
      <path d="M166 122 L148 122 M252 122 L234 122 M200 70 L200 88 M200 156 L200 174" stroke="#f8fafc" stroke-width="4" stroke-linecap="round"/>`;
  } else if (/mario|mari0/.test(key)) {
    pal =
      seed % 2 === 0
        ? { bg1: "#451319", bg2: "#14070b", accent: "#ef4444", glow: "#f59e0b", rim: "#fecaca" }
        : { bg1: "#182854", bg2: "#090f24", accent: "#f87171", glow: "#38bdf8", rim: "#fde047" };
    motif = `
      <path d="M144 128 C144 84 256 84 256 128 Z" fill="#ef4444" stroke="#fecaca" stroke-width="3"/>
      <path d="M138 128 Q200 118 266 134 Q256 148 144 142 Z" fill="#b91c1c"/>
      <circle cx="200" cy="105" r="20" fill="#ffffff"/>
      <path d="M189 114 L189 96 L200 107 L211 96 L211 114" fill="none" stroke="#dc2626" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  } else if (/donkey kong/.test(key)) {
    pal = { bg1: "#42210b", bg2: "#140b05", accent: "#f59e0b", glow: "#ef4444", rim: "#fde68a" };
    motif = `
      <rect x="156" y="72" width="88" height="100" rx="22" fill="#92400e" stroke="#f59e0b" stroke-width="3.5"/>
      <line x1="158" y1="96" x2="242" y2="96" stroke="#fde68a" stroke-width="5"/>
      <line x1="158" y1="148" x2="242" y2="148" stroke="#fde68a" stroke-width="5"/>
      <text x="200" y="131" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="26" fill="#fef3c7">DK</text>`;
  } else if (/sonic/.test(key)) {
    pal = { bg1: "#102e63", bg2: "#061026", accent: "#38bdf8", glow: "#facc15", rim: "#bae6fd" };
    motif = `
      <circle cx="200" cy="122" r="46" fill="none" stroke="#facc15" stroke-width="12"/>
      <circle cx="200" cy="122" r="46" fill="none" stroke="#fef08a" stroke-width="3" stroke-dasharray="22 14"/>
      <polygon points="154,104 128,116 150,126 124,142 158,144" fill="#38bdf8"/>`;
  } else if (/portal/.test(key)) {
    pal = { bg1: "#11253a", bg2: "#080d18", accent: "#38bdf8", glow: "#f97316", rim: "#e0f2fe" };
    motif = `
      <ellipse cx="164" cy="124" rx="22" ry="44" fill="#0284c7" fill-opacity="0.28" stroke="#38bdf8" stroke-width="5"/>
      <ellipse cx="236" cy="124" rx="22" ry="44" fill="#ea580c" fill-opacity="0.28" stroke="#fb923c" stroke-width="5"/>
      <rect x="184" y="108" width="32" height="32" rx="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2.5"/>
      <circle cx="200" cy="124" r="6" fill="#f472b6"/>`;
  } else if (/bloxorz/.test(key)) {
    pal = { bg1: "#2c1e16", bg2: "#0e0a08", accent: "#f97316", glow: "#fbbf24", rim: "#fed7aa" };
    motif = `
      <polygon points="200,72 246,96 200,120 154,96" fill="#fb923c" stroke="#fed7aa" stroke-width="2.5"/>
      <polygon points="154,96 200,120 200,174 154,150" fill="#c2410c" stroke="#fed7aa" stroke-width="2.5"/>
      <polygon points="246,96 200,120 200,174 246,150" fill="#ea580c" stroke="#fed7aa" stroke-width="2.5"/>`;
  } else if (/2048/.test(key)) {
    pal = { bg1: "#3a2a0b", bg2: "#130f06", accent: "#facc15", glow: "#f59e0b", rim: "#fef08a" };
    motif = `
      <rect x="148" y="72" width="48" height="48" rx="9" fill="#fde047"/>
      <rect x="204" y="72" width="48" height="48" rx="9" fill="#fb923c"/>
      <rect x="148" y="128" width="48" height="48" rx="9" fill="#f59e0b"/>
      <rect x="204" y="128" width="48" height="48" rx="9" fill="#ef4444"/>
      <text x="172" y="104" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#422006">2</text>
      <text x="228" y="104" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#ffffff">0</text>
      <text x="172" y="160" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#ffffff">4</text>
      <text x="228" y="160" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="22" fill="#ffffff">8</text>`;
  } else if (/fireboy|watergirl/.test(key)) {
    const isCrystal = /crystal/.test(key);
    const isForest = /forest/.test(key);
    const isIce = /ice/.test(key);
    pal = isCrystal
      ? { bg1: "#2b1644", bg2: "#0d0819", accent: "#c084fc", glow: "#38bdf8", rim: "#e9d5ff" }
      : isForest
        ? { bg1: "#113322", bg2: "#07130d", accent: "#4ade80", glow: "#fb923c", rim: "#bbf7d0" }
        : isIce
          ? { bg1: "#0f2e49", bg2: "#07121e", accent: "#7dd3fc", glow: "#f97316", rim: "#e0f2fe" }
          : { bg1: "#3b2c10", bg2: "#130f07", accent: "#fde047", glow: "#38bdf8", rim: "#fef9c3" };
    motif = `
      <path d="M168 164 C144 164 142 132 162 110 C164 94 176 80 174 68 C192 84 196 104 190 116 C198 106 202 126 196 144 C192 158 182 164 168 164 Z" fill="#f97316" stroke="#fed7aa" stroke-width="2.5"/>
      <path d="M234 74 C252 104 260 124 260 140 C260 156 248 166 234 166 C220 166 208 156 208 140 C208 124 216 104 234 74 Z" fill="#38bdf8" stroke="#bae6fd" stroke-width="2.5"/>`;
  } else if (/earn to die/.test(key)) {
    const variant = /2012 part 2/.test(key) ? 3 : /2012/.test(key) ? 2 : /2/.test(key) ? 1 : 0;
    const accents = ["#fb923c", "#ef4444", "#eab308", "#f43f5e"];
    pal = { bg1: "#3b1c0e", bg2: "#120906", accent: accents[variant], glow: "#fbbf24", rim: "#fed7aa" };
    motif = `
      <path d="M132 140 L152 104 L214 104 L244 124 L268 128 L264 148 L132 148 Z" fill="#3f3f46" stroke="${accents[variant]}" stroke-width="3"/>
      <circle cx="164" cy="152" r="19" fill="#18181b" stroke="#f4f4f5" stroke-width="4"/>
      <circle cx="238" cy="152" r="19" fill="#18181b" stroke="#f4f4f5" stroke-width="4"/>
      <circle cx="164" cy="152" r="7" fill="${accents[variant]}"/>
      <circle cx="238" cy="152" r="7" fill="${accents[variant]}"/>
      <polygon points="244,104 276,94 262,118" fill="#fbbf24"/>`;
  } else if (/nyan cat/.test(key)) {
    pal = { bg1: "#12214f", bg2: "#05091d", accent: "#f472b6", glow: "#38bdf8", rim: "#fbcfe8" };
    motif = `
      <rect x="116" y="98" width="70" height="8" fill="#ef4444"/>
      <rect x="116" y="106" width="70" height="8" fill="#fb923c"/>
      <rect x="116" y="114" width="70" height="8" fill="#facc15"/>
      <rect x="116" y="122" width="70" height="8" fill="#4ade80"/>
      <rect x="116" y="130" width="70" height="8" fill="#38bdf8"/>
      <rect x="116" y="138" width="70" height="8" fill="#a855f7"/>
      <rect x="176" y="96" width="66" height="50" rx="10" fill="#fde68a"/>
      <rect x="183" y="102" width="52" height="38" rx="7" fill="#f472b6"/>
      <circle cx="242" cy="126" r="18" fill="#94a3b8"/>
      <circle cx="237" cy="123" r="3" fill="#0f172a"/>
      <circle cx="249" cy="123" r="3" fill="#0f172a"/>`;
  } else if (/shark/.test(key)) {
    const isMiami = /miami/.test(key);
    pal = isMiami
      ? { bg1: "#143547", bg2: "#07111d", accent: "#2dd4bf", glow: "#f472b6", rim: "#99f6e4" }
      : { bg1: "#192647", bg2: "#080d1a", accent: "#60a5fa", glow: "#f43f5e", rim: "#bfdbfe" };
    motif = `
      <path d="M168 148 Q186 78 228 74 Q212 114 234 148 Z" fill="#94a3b8" stroke="#f8fafc" stroke-width="3"/>
      <path d="M126 150 Q150 138 174 150 Q198 162 222 150 Q246 138 274 150" fill="none" stroke="${pal.accent}" stroke-width="5" stroke-linecap="round"/>`;
  } else if (/chess/.test(key)) {
    pal = { bg1: "#1f2437", bg2: "#0b0d15", accent: "#e2e8f0", glow: "#818cf8", rim: "#f8fafc" };
    motif = `
      <rect x="150" y="72" width="100" height="100" rx="14" fill="#1e293b" stroke="#94a3b8" stroke-width="2.5"/>
      <path d="M180 156 L224 156 L218 134 C216 118 228 106 222 92 C214 82 192 86 184 98 L174 114 L188 120 L196 112 C194 128 182 138 180 156 Z" fill="#f8fafc"/>`;
  } else if (/blackjack/.test(key)) {
    pal = { bg1: "#103524", bg2: "#06140d", accent: "#4ade80", glow: "#ef4444", rim: "#f8fafc" };
    motif = `
      <g transform="rotate(-10 186 122)"><rect x="158" y="80" width="54" height="80" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/></g>
      <g transform="rotate(8 214 122)"><rect x="188" y="80" width="54" height="80" rx="8" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/><text x="215" y="130" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="30" fill="#111827">21</text></g>`;
  } else if (/doom|wolfenstein|contra|commando|goldeneye|wasted sky|synj/.test(key)) {
    pal = { bg1: "#421114", bg2: "#130608", accent: "#ef4444", glow: "#f59e0b", rim: "#fecaca" };
    motif = `
      <circle cx="200" cy="122" r="46" fill="none" stroke="#ef4444" stroke-width="4" stroke-dasharray="18 10"/>
      <circle cx="200" cy="122" r="24" fill="none" stroke="#fca5a5" stroke-width="2.5"/>
      <line x1="200" y1="66" x2="200" y2="96" stroke="#fef2f2" stroke-width="3.5"/>
      <line x1="200" y1="148" x2="200" y2="178" stroke="#fef2f2" stroke-width="3.5"/>
      <line x1="144" y1="122" x2="174" y2="122" stroke="#fef2f2" stroke-width="3.5"/>
      <line x1="226" y1="122" x2="256" y2="122" stroke="#fef2f2" stroke-width="3.5"/>
      <circle cx="200" cy="122" r="5" fill="#facc15"/>`;
  } else if (/papa|pastaria/.test(key)) {
    pal = { bg1: "#421e10", bg2: "#170a06", accent: "#fbbf24", glow: "#ef4444", rim: "#fef3c7" };
    motif = `
      <path d="M168 118 C154 114 154 90 172 86 C178 70 222 70 228 86 C246 90 246 114 232 118 L230 144 L170 144 Z" fill="#ffffff" stroke="#fde68a" stroke-width="2.5"/>
      <rect x="168" y="144" width="64" height="14" rx="4" fill="#ef4444"/>`;
  } else if (/batman|watchmen/.test(key)) {
    pal = { bg1: "#252136", bg2: "#0a0910", accent: "#facc15", glow: "#818cf8", rim: "#fef08a" };
    motif = `
      <ellipse cx="200" cy="122" rx="56" ry="38" fill="#facc15"/>
      <path d="M160 122 Q178 96 192 112 L200 94 L208 112 Q222 96 240 122 Q222 134 212 126 L200 144 L188 126 Q178 134 160 122 Z" fill="#09090b"/>`;
  } else if (/street fighter|mortal kombat|punch out|wwf|bloody rage|hobo|dad n|electricman|color combat/.test(key)) {
    pal = { bg1: "#3d122d", bg2: "#11060f", accent: "#f43f5e", glow: "#facc15", rim: "#fecdd3" };
    motif = `
      <polygon points="212,68 172,126 198,126 186,174 230,114 202,114" fill="#facc15" stroke="#fef08a" stroke-width="2.5"/>
      <circle cx="200" cy="122" r="50" fill="none" stroke="#f43f5e" stroke-width="3" stroke-opacity="0.6"/>`;
  } else if (/minicraft|voxel/.test(key)) {
    pal = { bg1: "#14351e", bg2: "#061209", accent: "#4ade80", glow: "#a3e635", rim: "#dcfce7" };
    motif = `
      <rect x="160" y="82" width="80" height="80" rx="10" fill="#78350f" stroke="#bbf7d0" stroke-width="2.5"/>
      <path d="M160 82 H240 V106 L226 114 L214 104 L200 116 L186 104 L172 114 L160 106 Z" fill="#22c55e"/>`;
  } else if (/dinosaur|duck|fly guy|yeti|pingu/.test(key)) {
    pal = { bg1: "#142c44", bg2: "#07101b", accent: "#38bdf8", glow: "#fde047", rim: "#e0f2fe" };
    motif = `
      <path d="M150 132 C164 100 198 86 234 94 C218 112 222 126 244 128 C218 148 184 156 150 132 Z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="3"/>
      <circle cx="212" cy="108" r="4" fill="#0f172a"/>`;
  } else if (/nba|mini putt|apple shooter/.test(key)) {
    pal = { bg1: "#3b1c0e", bg2: "#120906", accent: "#fb923c", glow: "#4ade80", rim: "#fed7aa" };
    motif = `
      <circle cx="200" cy="122" r="42" fill="#ea580c" stroke="#fed7aa" stroke-width="3"/>
      <path d="M158 122 H242 M200 80 V164 M170 92 Q200 122 170 152 M230 92 Q200 122 230 152" fill="none" stroke="#431407" stroke-width="3"/>`;
  } else if (/prison|diamond/.test(key)) {
    pal = { bg1: "#112f42", bg2: "#06111a", accent: "#38bdf8", glow: "#a5f3fc", rim: "#ecfeff" };
    motif = `
      <polygon points="174,84 226,84 248,112 200,166 152,112" fill="#38bdf8" fill-opacity="0.7" stroke="#ecfeff" stroke-width="3"/>
      <line x1="152" y1="112" x2="248" y2="112" stroke="#ecfeff" stroke-width="2.5"/>
      <polyline points="174,84 200,112 226,84" fill="none" stroke="#ecfeff" stroke-width="2"/>`;
  } else {
    motif = `
      <polygon points="200,72 246,98 246,146 200,172 154,146 154,98" fill="${pal.accent}" fill-opacity="0.24" stroke="${pal.rim}" stroke-width="3"/>
      <polygon points="186,102 226,122 186,142" fill="${pal.rim}"/>`;
  }

  const lines = wrapCoverLines(opts.title);
  const badgeText = escapeCoverXml(opts.badge.slice(0, 8));
  const categoryText = escapeCoverXml(opts.category.slice(0, 22));
  const line1 = escapeCoverXml(lines[0] || opts.title);
  const line2 = lines[1] ? escapeCoverXml(lines[1]) : "";
  const titleY1 = line2 ? 236 : 252;
  const gradId = `g_${seed.toString(36)}`;
  const glowId = `r_${seed.toString(36)}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
  <defs>
    <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${pal.bg1}"/>
      <stop offset="100%" stop-color="${pal.bg2}"/>
    </linearGradient>
    <radialGradient id="${glowId}" cx="50%" cy="40%" r="55%">
      <stop offset="0%" stop-color="${pal.glow}" stop-opacity="0.42"/>
      <stop offset="100%" stop-color="${pal.bg2}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="scrim_${seed.toString(36)}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#05040a" stop-opacity="0"/>
      <stop offset="55%" stop-color="#05040a" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#05040a" stop-opacity="0.96"/>
    </linearGradient>
  </defs>
  <rect width="400" height="300" fill="url(#${gradId})"/>
  <rect width="400" height="300" fill="url(#${glowId})"/>
  <g opacity="0.14" stroke="#ffffff" stroke-width="1">
    <line x1="0" y1="60" x2="400" y2="60"/>
    <line x1="0" y1="120" x2="400" y2="120"/>
    <line x1="0" y1="180" x2="400" y2="180"/>
    <line x1="80" y1="0" x2="80" y2="210"/>
    <line x1="160" y1="0" x2="160" y2="210"/>
    <line x1="240" y1="0" x2="240" y2="210"/>
    <line x1="320" y1="0" x2="320" y2="210"/>
  </g>
  <circle cx="200" cy="122" r="66" fill="${pal.accent}" fill-opacity="0.12" stroke="${pal.accent}" stroke-opacity="0.32" stroke-width="1.5"/>
  ${motif}
  <rect x="0" y="164" width="400" height="136" fill="url(#scrim_${seed.toString(36)})"/>
  <rect x="18" y="16" width="${Math.max(54, badgeText.length * 9 + 20)}" height="24" rx="12" fill="#09080f" fill-opacity="0.72" stroke="${pal.accent}" stroke-opacity="0.65" stroke-width="1"/>
  <text x="${18 + Math.max(54, badgeText.length * 9 + 20) / 2}" y="32" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="700" font-size="11" letter-spacing="1.2" fill="${pal.rim}">${badgeText}</text>
  <text x="200" y="${titleY1}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="22" fill="#ffffff">${line1}</text>
  ${line2 ? `<text x="200" y="262" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="22" fill="#ffffff">${line2}</text>` : ""}
  <text x="200" y="284" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="600" font-size="11" letter-spacing="0.6" fill="#cbd5e1" fill-opacity="0.82">${categoryText}</text>
</svg>`;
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

async function getCatalog(): Promise<NormalizedGame[]> {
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

    const baseSlug = slugify(cleanName);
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

  // 0. Proxy-launched cloud gaming & web portals
  registerGame({
    slug: "nowgg-fun",
    name: "nowgg.fun",
    author: "Frogie's Arcade",
    category: "Action & Arcade",
    image: `/api/proxy?url=${encodeURIComponent("https://nowgg.fun/img/logo.png")}`,
    playUrl: "",
    proxyUrl: "https://nowgg.fun/",
    folder: "nowgg-fun",
    featured: true,
    isExternal: false,
  });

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
    const playUrl = isSwf
      ? `/api/flash-player?src=${encodeURIComponent(`/_chilibowl/${cleanHref}`)}&title=${encodeURIComponent(item.name)}`
      : `/_chilibowl/${cleanHref}`;
    registerGame({
      slug: slugify(item.name),
      name: item.name,
      author: "ChiliBowl Flash",
      category: classifyGame(item.name, cleanHref),
      image: "",
      playUrl,
      folder: cleanHref.split("/")[0] || slugify(item.name),
      featured: false,
      isExternal: false,
    });
  }

  // 3. Steve-Tech/Offline-Flash-Games (Ruffle SWF archive - deduplicated)
  for (const swf of OFFLINE_FLASH_GAMES) {
    registerGame({
      slug: slugify(swf.name),
      name: swf.name,
      author: "Flash Archive",
      category: classifyGame(swf.name, swf.file),
      image: "",
      playUrl: `/api/flash-player?src=${encodeURIComponent(`/_flash/${swf.file}`)}&title=${encodeURIComponent(swf.name)}`,
      folder: "flash",
      featured: false,
      isExternal: false,
    });
  }

  // 4. ellieeet123/ellieeet123.github.io (Ruffle SWF classics - deduplicated)
  for (const swf of ELLIEEET_FLASH_GAMES) {
    registerGame({
      slug: slugify(swf.name),
      name: swf.name,
      author: "Ellieeet Archive",
      category: classifyGame(swf.name, swf.file),
      image: "",
      playUrl: `/api/flash-player?src=${encodeURIComponent(`/_ellieeet/ruffle-demo/swfs/${swf.file}`)}&title=${encodeURIComponent(swf.name)}`,
      folder: "ellieeet",
      featured: false,
      isExternal: false,
    });
  }

  normalized.sort((a, b) => a.name.localeCompare(b.name));
  normalizedCache = { data: normalized, fetchedAt: now };
  return normalized;
}

const textFileCache = new Map<
  string,
  { body: string; contentType: string; at: number }
>();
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

    // Guard against CDN rate-limit error pages served as HTTP 200 for binary game chunks
    const contentLength = Number(upstream.headers.get("content-length") || 0);
    const upstreamCt = (upstream.headers.get("content-type") || "").toLowerCase();
    if (
      contentLength > 0 &&
      contentLength <= 1024 &&
      upstreamCt.startsWith("text/") &&
      !fallbackMime.startsWith("text/")
    ) {
      await upstream.body?.cancel().catch(() => {});
      return false;
    }

    // Vercel serverless functions cap response bodies at 4.5 MB; redirect large game binaries directly to CDN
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

    res.setHeader("Content-Type", fallbackMime);
    res.setHeader("Cache-Control", "public, max-age=3600");

    if (req.method === "HEAD" || !upstream.body) {
      res.end();
      return true;
    }

    await pipeline(
      Readable.fromWeb(
        upstream.body as unknown as import("node:stream/web").ReadableStream,
      ),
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
  background: radial-gradient(circle at 55% 35%, var(--loader-bg-top, #221f35) 0%, var(--loader-bg-mid, #171525) 55%, var(--loader-bg-deep, #100f1a) 100%);
}
.loader-ui[hidden] {
  display: none !important;
}
.loader-ui .loader {
  width: min(360px, 100%);
  padding: 28px 24px;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(24, 22, 38, 0.88);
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
  height: 8px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.13);
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
  position: relative;
}
.loader-ui .loader-fill {
  height: 100%;
  width: calc(var(--loader-value, 0) * 100%);
  min-width: 0%;
  max-width: 100%;
  border-radius: 9999px;
  background: linear-gradient(90deg, var(--loader-accent, #a78bfa), #f3eeff);
  box-shadow: 0 0 12px var(--loader-glow, rgba(167, 139, 250, 0.55));
  transition: width 120ms linear;
}
.loader-ui[data-state="loading"] .loader-fill,
.loader-ui[data-state="preparing"] .loader-fill {
  width: 42% !important;
  animation: vesper-loader-slide 1.15s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}
@keyframes vesper-loader-slide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(250%); }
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

const CLEAN_SAVE_SHIM = `
// Vesper Save Persistence Shim: captures Unity/Emscripten FS & game writers and keeps saves flushed across refreshes
(function () {
  if (window.__vesperSaveShimInstalled) return;
  window.__vesperSaveShimInstalled = true;

  // Match in-game loader theme palette with active Vesper theme
  function syncLoaderTheme() {
    try {
      var bgRaw = localStorage.getItem("vesper.background.v1");
      var parsed = bgRaw ? JSON.parse(bgRaw) : null;
      var pid = parsed && parsed.palette ? parsed.palette : "vesper";
      var map = {
        vesper: { top: "#221f35", mid: "#171525", deep: "#100f1a", accent: "#a78bfa", glow: "rgba(167,139,250,0.55)" },
        indigo: { top: "#192544", mid: "#121931", deep: "#0c101f", accent: "#60a5fa", glow: "rgba(96,165,250,0.55)" },
        rose: { top: "#351d2e", mid: "#22131f", deep: "#130b12", accent: "#f472b6", glow: "rgba(244,114,182,0.55)" },
        emerald: { top: "#142d2a", mid: "#0f201e", deep: "#091413", accent: "#34d399", glow: "rgba(52,211,153,0.55)" },
        amber: { top: "#302218", mid: "#1f1611", deep: "#130e0b", accent: "#fbbf24", glow: "rgba(251,191,36,0.55)" },
        mario: { top: "#3a1820", mid: "#231018", deep: "#130910", accent: "#ef4444", glow: "rgba(239,68,68,0.55)" },
        sonic: { top: "#162b54", mid: "#0f1d3b", deep: "#081024", accent: "#38bdf8", glow: "rgba(56,189,248,0.55)" },
        link: { top: "#173324", mid: "#102219", deep: "#09140f", accent: "#22c55e", glow: "rgba(34,197,94,0.55)" },
        kirby: { top: "#3b1b34", mid: "#261224", deep: "#150a15", accent: "#f472b6", glow: "rgba(244,114,182,0.55)" },
        pacman: { top: "#222048", mid: "#151432", deep: "#0b0a1c", accent: "#facc15", glow: "rgba(250,204,21,0.55)" }
      };
      var pal = map[pid] || map.vesper;
      var els = document.querySelectorAll("#game-loading, #unity-cdn-loading");
      for (var i = 0; i < els.length; i++) {
        els[i].style.setProperty("--loader-bg-top", pal.top);
        els[i].style.setProperty("--loader-bg-mid", pal.mid);
        els[i].style.setProperty("--loader-bg-deep", pal.deep);
        els[i].style.setProperty("--loader-accent", pal.accent);
        els[i].style.setProperty("--loader-glow", pal.glow);
      }
    } catch (_) {}
  }
  syncLoaderTheme();
  document.addEventListener("DOMContentLoaded", syncLoaderTheme);

  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(function () {});
    }
  } catch (_) {}

  var capturedUnityInstances = [];
  function trackUnityInstance(inst) {
    if (inst && typeof inst === "object" && capturedUnityInstances.indexOf(inst) === -1) {
      capturedUnityInstances.push(inst);
    }
    return inst;
  }

  function wrapUnityFactory(fn) {
    if (typeof fn !== "function" || fn.__vesperWrapped) return fn;
    var wrapped = function () {
      var res = fn.apply(this, arguments);
      if (res && typeof res.then === "function") {
        res.then(trackUnityInstance, function () {});
      } else {
        trackUnityInstance(res);
      }
      return res;
    };
    wrapped.__vesperWrapped = true;
    return wrapped;
  }

  function installUnityHook() {
    try {
      if (typeof window.createUnityInstance === "function" && !window.createUnityInstance.__vesperWrapped) {
        window.createUnityInstance = wrapUnityFactory(window.createUnityInstance);
      }
    } catch (_) {}
  }

  installUnityHook();
  document.addEventListener("load", function (ev) {
    if (ev.target && ev.target.tagName === "SCRIPT") {
      installUnityHook();
    }
  }, true);
  window.addEventListener("DOMContentLoaded", installUnityHook);
  window.addEventListener("load", installUnityHook);

  var syncing = false;
  function flushAllSaves(source) {
    var urgent = source === "visibility" || source === "pagehide" || source === "beforeunload" || source === "freeze" || source === "manual" || source === "lifecycle";
    if (syncing && !urgent) return;
    syncing = true;
    var finished = false;
    var done = function () {
      if (finished) return;
      finished = true;
      syncing = false;
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(
            { type: "vesper-save-flushed", ts: Date.now(), source: source || "auto" },
            window.location.origin
          );
        }
      } catch (_) {}
    };

    try {
      if (window.Game && typeof window.Game.WriteSave === "function") {
        window.Game.WriteSave();
      }
    } catch (_) {}

    try {
      if (window.__gmsSaveAgent && typeof window.__gmsSaveAgent.flush === "function") {
        window.__gmsSaveAgent.flush();
      }
    } catch (_) {}

    try {
      var fsCandidates = [];
      var pushFs = function (fs) {
        if (fs && typeof fs.syncfs === "function" && fsCandidates.indexOf(fs) === -1) {
          fsCandidates.push(fs);
        }
      };
      pushFs(window.FS);
      pushFs(window.Module && window.Module.FS);
      pushFs(window.unityInstance && window.unityInstance.Module && window.unityInstance.Module.FS);
      pushFs(window.unityGame && window.unityGame.Module && window.unityGame.Module.FS);
      pushFs(window.gameInstance && window.gameInstance.Module && window.gameInstance.Module.FS);
      for (var k = 0; k < capturedUnityInstances.length; k++) {
        var u = capturedUnityInstances[k];
        pushFs(u && u.Module && u.Module.FS);
      }

      if (fsCandidates.length > 0) {
        var pending = fsCandidates.length;
        for (var i = 0; i < fsCandidates.length; i++) {
          try {
            fsCandidates[i].syncfs(false, function () {
              pending--;
              if (pending <= 0) done();
            });
          } catch (_) {
            pending--;
            if (pending <= 0) done();
          }
        }
        setTimeout(done, 450);
        return;
      }
    } catch (_) {}

    done();
  }

  window.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flushAllSaves("visibility");
  });
  document.addEventListener("freeze", function () {
    flushAllSaves("freeze");
  });
  window.addEventListener("pagehide", function () {
    flushAllSaves("pagehide");
  });
  window.addEventListener("beforeunload", function () {
    flushAllSaves("beforeunload");
  });
  window.setInterval(function () {
    if (!document.hidden) flushAllSaves("interval");
  }, 5000);

  window.addEventListener("message", function (event) {
    if (event.origin !== window.location.origin) return;
    if (event.data && event.data.type === "vesper-flush-save") {
      flushAllSaves(event.data.source || "manual");
    }
  });
})();
`;

function rewriteGameHtml(html: string): string {
  const rewritten = html
    .replace(
      /https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/assets@/gi,
      "/_assets_cdn/",
    )
    .replace(
      /<script\b[^>]*src=["']https:\/\/cdn\.jsdelivr\.net\/gh\/55gms\/gms-ads@[^"']+["'][^>]*>\s*<\/script>/gi,
      '<script src="/assets/js/sdk-shim.js"></script>',
    )
    .replace(
      /<script\b[^>]*src=["']https:\/\/www\.googletagmanager\.com\/gtag\/js[^"']*["'][^>]*>\s*<\/script>/gi,
      "",
    );

  const saveTag = '<script src="/assets/js/save-shim.js"></script>';
  if (rewritten.includes("/assets/js/save-shim.js")) return rewritten;
  if (/<\/head>/i.test(rewritten)) {
    return rewritten.replace(/<\/head>/i, `${saveTag}\n</head>`);
  }
  if (/<body[^>]*>/i.test(rewritten)) {
    return rewritten.replace(/(<body[^>]*>)/i, `$1\n${saveTag}`);
  }
  return `${saveTag}\n${rewritten}`;
}

function isBlockedIp(rawIp: string): boolean {
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (/^fe[89ab]/i.test(ip)) return true;
    if (ip.startsWith("ff")) return true;
    return false;
  }
  return true;
}

async function validateProxyUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are allowed");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Embedded URL credentials are not allowed");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("Destination host is blocked");
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Destination IP address is blocked");
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error("Unable to resolve host");
  }
  for (const entry of resolved) {
    if (isBlockedIp(entry.address)) {
      throw new Error("Resolved destination IP is blocked");
    }
  }
  return parsed;
}

function toProxyEndpoint(
  rawTarget: string,
  base: URL,
  proxyOrigin = "",
): string {
  const trimmed = rawTarget.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    /^(javascript:|data:|blob:|mailto:|tel:|about:)/i.test(trimmed)
  ) {
    return trimmed;
  }
  try {
    const resolved = new URL(trimmed, base);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return trimmed;
    }
    return `${proxyOrigin}/api/proxy?url=${encodeURIComponent(resolved.href)}`;
  } catch {
    return trimmed;
  }
}

function rewriteProxyCss(css: string, base: URL, proxyOrigin = ""): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, q, assetUrl) => {
    const next = toProxyEndpoint(assetUrl, base, proxyOrigin);
    return `url(${q}${next}${q})`;
  });
}

function rewriteLocationAssignments(code: string): string {
  if (!code || !code.includes("location")) return code;
  const hasLocalLocationShadow =
    /\b(?:var|let|const)\s+location\b|\bfunction\s*[a-zA-Z0-9_$]*\s*\([^)]*\blocation\b/.test(
      code,
    );
  let out = "";
  let i = 0;
  const n = code.length;
  let canStartRegex = true;

  const isIdentStart = (ch: string) => /[a-zA-Z_$]/.test(ch);
  const isIdentChar = (ch: string) => /[a-zA-Z0-9_$]/.test(ch);
  const regexPrevKeywords = new Set([
    "return",
    "case",
    "throw",
    "else",
    "do",
    "typeof",
    "void",
    "delete",
    "in",
    "of",
    "instanceof",
    "new",
    "yield",
    "await",
  ]);

  while (i < n) {
    const ch = code[i];

    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      out += ch;
      i++;
      continue;
    }

    if (ch === "/" && code[i + 1] === "/") {
      const end = code.indexOf("\n", i);
      if (end === -1) {
        out += code.slice(i);
        break;
      }
      out += code.slice(i, end);
      i = end;
      continue;
    }

    if (ch === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      if (end === -1) {
        out += code.slice(i);
        break;
      }
      out += code.slice(i, end + 2);
      i = end + 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (code[j] === "\\") {
          j += 2;
          continue;
        }
        if (code[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      out += code.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    if (ch === "`") {
      let j = i + 1;
      while (j < n) {
        if (code[j] === "\\") {
          j += 2;
          continue;
        }
        if (code[j] === "`") {
          j++;
          break;
        }
        j++;
      }
      out += code.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    if (ch === "/" && canStartRegex) {
      let j = i + 1;
      let inClass = false;
      while (j < n) {
        const c = code[j];
        if (c === "\\") {
          j += 2;
          continue;
        }
        if (c === "[") {
          inClass = true;
          j++;
          continue;
        }
        if (c === "]") {
          inClass = false;
          j++;
          continue;
        }
        if (c === "/" && !inClass) {
          j++;
          break;
        }
        if (c === "\n" || c === "\r") break;
        j++;
      }
      while (j < n && /[a-z]/i.test(code[j])) j++;
      out += code.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && isIdentChar(code[j])) j++;
      const ident = code.slice(i, j);
      const prevNonWs = out.replace(/[ \t\r\n]+$/, "");
      const prevChar = prevNonWs ? prevNonWs[prevNonWs.length - 1] : "";

      if (
        prevChar !== "." &&
        (ident === "window" || (ident === "location" && !hasLocalLocationShadow))
      ) {
        const rest = code.slice(j);
        let matchLen = 0;
        let kind: "" | "href" | "call" = "";
        if (ident === "window") {
          const mHref = rest.match(/^\s*\.\s*location\s*\.\s*href\b/);
          const mCall = rest.match(/^\s*\.\s*location\s*\.\s*(assign|replace)\s*\(/);
          if (mHref) {
            const after = rest.slice(mHref[0].length);
            if (/^\s*=(?![=>])/.test(after)) {
              matchLen = mHref[0].length;
              kind = "href";
            }
          } else if (mCall) {
            matchLen = mCall[0].length;
            kind = "call";
          }
        } else {
          const mHref = rest.match(/^\s*\.\s*href\b/);
          const mCall = rest.match(/^\s*\.\s*(assign|replace)\s*\(/);
          if (mHref) {
            const after = rest.slice(mHref[0].length);
            if (/^\s*=(?![=>])/.test(after)) {
              matchLen = mHref[0].length;
              kind = "href";
            }
          } else if (mCall) {
            matchLen = mCall[0].length;
            kind = "call";
          }
        }

        if (kind === "href") {
          out += "window.__vesperHref";
          i = j + matchLen;
          canStartRegex = false;
          continue;
        }
        if (kind === "call") {
          out += "window.__vesperGo(";
          i = j + matchLen;
          canStartRegex = true;
          continue;
        }
      }

      out += ident;
      i = j;
      canStartRegex = regexPrevKeywords.has(ident);
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[0-9a-zA-Z._]/.test(code[j])) j++;
      out += code.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    out += ch;
    i++;
    canStartRegex = "([=,!&|?:;{}".includes(ch);
  }
  return out;
}

function rewriteProxyHtml(html: string, base: URL, proxyOrigin = ""): string {
  const navShim = `
<script>
(function () {
  var BASE_URL = ${JSON.stringify(base.href).replace(/</g, "\\u003c")};
  var PROXY_ORIGIN = ${JSON.stringify(proxyOrigin).replace(/</g, "\\u003c")};
  var DOWNLOAD_EXT_RE = /\\.(zip|7z|rar|tar|gz|tgz|bz2|xz|exe|msi|dmg|pkg|deb|rpm|appimage|apk|ipa|iso|bin|rom|nes|snes|gba|nds|pdf|docx?|xlsx?|pptx?|csv|mp3|wav|ogg|flac|mp4|webm|mov)(\\?|$|#)/i;
  var DOWNLOAD_PATH_RE = /\\/(download|downloads)(\\/|$|\\?)/i;
  var rawFetch = window.fetch ? window.fetch.bind(window) : null;
  function getOriginPrefix() {
    if (PROXY_ORIGIN) return PROXY_ORIGIN;
    try {
      if (window.location.origin && window.location.origin !== "null") {
        return window.location.origin;
      }
    } catch (e) {}
    return "";
  }
  function stripOwnOrigin(u) {
    if (!u || typeof u !== "string") return u;
    if (u.indexOf("/api/proxy?") !== -1) return u;
    var prefix = getOriginPrefix();
    if (prefix && u.indexOf(prefix + "/") === 0) {
      return u.slice(prefix.length);
    }
    try {
      if (window.location.origin && window.location.origin !== "null" && u.indexOf(window.location.origin + "/") === 0) {
        return u.slice(window.location.origin.length);
      }
    } catch (e) {}
    if (u.indexOf("about:srcdoc") === 0) {
      return u.slice("about:srcdoc".length) || "/";
    }
    return u;
  }
  function toAbs(u) {
    try { return new URL(stripOwnOrigin(u), BASE_URL).href; } catch (e) { return u; }
  }
  function unwrapProxyUrl(u) {
    if (!u || typeof u !== "string") return u;
    if (u.indexOf("/api/proxy?") !== -1) {
      try {
        var p = new URL(u, getOriginPrefix() || BASE_URL);
        var inner = p.searchParams.get("url");
        if (inner) return inner;
      } catch (e) {}
    }
    return toAbs(u);
  }
  function looksDownloadable(absUrl) {
    if (!absUrl || typeof absUrl !== "string") return false;
    if (/^(blob:|data:)/i.test(absUrl)) return true;
    try {
      var u = new URL(absUrl);
      if (DOWNLOAD_EXT_RE.test(u.pathname) || DOWNLOAD_PATH_RE.test(u.pathname)) return true;
      if (u.searchParams.get("dl") === "1" || u.searchParams.has("download")) return true;
    } catch (e) {
      if (DOWNLOAD_EXT_RE.test(absUrl) || DOWNLOAD_PATH_RE.test(absUrl)) return true;
    }
    return false;
  }
  function toProxied(u, isDownload, includeRef) {
    if (!u || typeof u !== "string") return u;
    var trimmed = u.trim();
    if (!trimmed || /^(#|javascript:|data:|blob:|mailto:|tel:|about:blank)/i.test(trimmed)) return u;
    if (trimmed.indexOf("/api/proxy?") !== -1) {
      if (trimmed.startsWith("/")) return getOriginPrefix() + trimmed;
      return trimmed;
    }
    try {
      var parsed = new URL(stripOwnOrigin(trimmed), BASE_URL);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return u;
      var out = getOriginPrefix() + "/api/proxy?url=" + encodeURIComponent(parsed.href);
      if (isDownload) out += "&dl=1";
      if (includeRef) {
        try {
          if (new URL(BASE_URL).origin === parsed.origin) {
            out += "&ref=" + encodeURIComponent(BASE_URL);
          }
        } catch (err) {}
      }
      return out;
    } catch (e) {
      return u;
    }
  }
  function triggerDownload(rawUrl, filename) {
    var absUrl = unwrapProxyUrl(rawUrl);
    if (!absUrl) return;
    if (/^blob:/i.test(absUrl)) {
      try {
        if (rawFetch) {
          rawFetch(absUrl).then(function (r) { return r.blob(); }).then(function (blob) {
            if (blob.size > 16 * 1024 * 1024) return;
            var reader = new FileReader();
            reader.onload = function () {
              try {
                window.parent.postMessage({ type: "vesper-proxy-download", dataUrl: String(reader.result || ""), filename: filename || "" }, "*");
              } catch (e) {}
            };
            reader.readAsDataURL(blob);
          }).catch(function () {});
          return;
        }
      } catch (e) {}
    }
    if (/^data:/i.test(absUrl)) {
      try {
        window.parent.postMessage({ type: "vesper-proxy-download", dataUrl: absUrl, filename: filename || "" }, "*");
      } catch (e) {}
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      try {
        window.parent.postMessage({ type: "vesper-proxy-download", url: absUrl, ref: BASE_URL, filename: filename || "" }, "*");
        return;
      } catch (e) {}
      location.href = toProxied(absUrl, true, true);
    }
  }
  window.__vesperGo = function (u) {
    if (typeof u !== "string") return;
    var trimmed = u.trim();
    if (!trimmed || /^javascript:/i.test(trimmed)) return;
    if (trimmed.charAt(0) === "#") {
      try { location.hash = trimmed; } catch (e) {}
      return;
    }
    var absUrl = unwrapProxyUrl(trimmed);
    if (looksDownloadable(absUrl)) {
      triggerDownload(absUrl, "");
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      try {
        window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
        return;
      } catch (e) {}
      location.href = toProxied(absUrl);
    }
  };
  try {
    Object.defineProperty(window, "__vesperHref", {
      configurable: true,
      get: function () { return BASE_URL; },
      set: function (val) { window.__vesperGo(String(val == null ? "" : val)); return val; }
    });
  } catch (e) {}
  function rewriteSrcset(val) {
    if (!val || typeof val !== "string") return val;
    return val.split(",").map(function (part) {
      var pieces = part.trim().split(/\\s+/);
      if (!pieces[0]) return part;
      pieces[0] = toProxied(pieces[0]);
      return pieces.join(" ");
    }).join(", ");
  }
  function makeMemoryStorage() {
    var map = Object.create(null);
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem: function (k, v) { map[String(k)] = String(v); },
      removeItem: function (k) { delete map[String(k)]; },
      clear: function () { map = Object.create(null); },
      key: function (i) { return Object.keys(map)[i] || null; },
      get length() { return Object.keys(map).length; }
    };
  }
  try { void window.localStorage.length; } catch (e) {
    try { Object.defineProperty(window, "localStorage", { value: makeMemoryStorage(), configurable: true }); } catch (err) {}
  }
  try { void window.sessionStorage.length; } catch (e) {
    try { Object.defineProperty(window, "sessionStorage", { value: makeMemoryStorage(), configurable: true }); } catch (err) {}
  }
  try { void document.cookie; } catch (e) {
    try {
      var memCookie = "";
      Object.defineProperty(document, "cookie", {
        get: function () { return memCookie; },
        set: function (v) { memCookie = String(v || ""); },
        configurable: true
      });
    } catch (err) {}
  }
  try {
    if (navigator && !navigator.serviceWorker) {
      Object.defineProperty(navigator, "serviceWorker", {
        value: {
          register: function () { return Promise.resolve({ scope: BASE_URL, active: null, unregister: function () { return Promise.resolve(true); } }); },
          getRegistration: function () { return Promise.resolve(undefined); },
          getRegistrations: function () { return Promise.resolve([]); },
          addEventListener: function () {},
          removeEventListener: function () {},
          ready: new Promise(function () {})
        },
        configurable: true
      });
    }
  } catch (e) {}
  try {
    var origPush = history.pushState.bind(history);
    var origReplace = history.replaceState.bind(history);
    history.pushState = function (s, t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        try { window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*"); } catch (e) {}
      }
      try { return origPush(s, t, toProxied(typeof u === "string" ? u : BASE_URL)); } catch (e) {}
    };
    history.replaceState = function (s, t, u) {
      if (typeof u === "string") {
        BASE_URL = toAbs(u);
        try { window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*"); } catch (e) {}
      }
      try { return origReplace(s, t, toProxied(typeof u === "string" ? u : BASE_URL)); } catch (e) {}
    };
  } catch (e) {}

  // Intercept dynamic element URL setters (script.src, img.src, link.href, iframe.src, setAttribute)
  try {
    function patchUrlProp(Proto, prop) {
      if (!Proto) return;
      var desc = Object.getOwnPropertyDescriptor(Proto, prop);
      if (!desc || !desc.set || !desc.get) return;
      Object.defineProperty(Proto, prop, {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () { return desc.get.call(this); },
        set: function (val) { return desc.set.call(this, typeof val === "string" ? toProxied(val) : val); }
      });
    }
    patchUrlProp(window.HTMLScriptElement && HTMLScriptElement.prototype, "src");
    patchUrlProp(window.HTMLImageElement && HTMLImageElement.prototype, "src");
    patchUrlProp(window.HTMLIFrameElement && HTMLIFrameElement.prototype, "src");
    patchUrlProp(window.HTMLSourceElement && HTMLSourceElement.prototype, "src");
    patchUrlProp(window.HTMLMediaElement && HTMLMediaElement.prototype, "src");
    patchUrlProp(window.HTMLLinkElement && HTMLLinkElement.prototype, "href");
    if (window.HTMLImageElement) {
      var imgSrcset = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "srcset");
      if (imgSrcset && imgSrcset.set && imgSrcset.get) {
        Object.defineProperty(HTMLImageElement.prototype, "srcset", {
          configurable: true,
          enumerable: imgSrcset.enumerable,
          get: function () { return imgSrcset.get.call(this); },
          set: function (val) { return imgSrcset.set.call(this, rewriteSrcset(val)); }
        });
      }
    }
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      var lower = String(name || "").toLowerCase();
      if (typeof value === "string") {
        if (lower === "src" || lower === "poster" || lower === "data-src" || lower === "action") {
          value = toProxied(value);
        } else if (lower === "srcset") {
          value = rewriteSrcset(value);
        } else if (lower === "href" && (this.tagName === "LINK" || this.tagName === "AREA")) {
          value = toProxied(value);
        }
      }
      return origSetAttr.call(this, name, value);
    };
  } catch (e) {}

  try {
    window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
  } catch (e) {}
  document.addEventListener("DOMContentLoaded", function () {
    try {
      window.parent.postMessage({ type: "vesper-proxy-nav", url: BASE_URL, title: document.title || "" }, "*");
    } catch (e) {}
  });
  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!el) return;
    var rawHref = el.getAttribute("href");
    if (!rawHref || rawHref.startsWith("#") || /^javascript:/i.test(rawHref)) return;
    var tAttr = (el.getAttribute("target") || "").toLowerCase();
    if (tAttr === "_blank" || tAttr === "_top" || tAttr === "_parent") {
      el.removeAttribute("target");
    }
    var absUrl = unwrapProxyUrl(rawHref);
    if (el.hasAttribute("download") || looksDownloadable(absUrl)) {
      ev.preventDefault();
      triggerDownload(absUrl, el.getAttribute("download") || "");
      return;
    }
    if (/^https?:/i.test(absUrl)) {
      ev.preventDefault();
      try {
        window.parent.postMessage({ type: "vesper-proxy-nav", url: absUrl, title: "", navigate: true }, "*");
      } catch (e) {
        location.href = toProxied(absUrl);
      }
    }
  }, true);
  try {
    if (window.HTMLAnchorElement && HTMLAnchorElement.prototype && HTMLAnchorElement.prototype.click) {
      var origAnchorClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        var raw = this.getAttribute ? this.getAttribute("href") : "";
        if (raw && !raw.startsWith("#") && !/^javascript:/i.test(raw)) {
          var abs = unwrapProxyUrl(raw);
          if ((this.hasAttribute && this.hasAttribute("download")) || looksDownloadable(abs)) {
            triggerDownload(abs, (this.getAttribute && this.getAttribute("download")) || "");
            return;
          }
          if (/^https?:/i.test(abs)) {
            try {
              window.parent.postMessage({ type: "vesper-proxy-nav", url: abs, title: "", navigate: true }, "*");
              return;
            } catch (e) {}
          }
        }
        return origAnchorClick.apply(this, arguments);
      };
    }
  } catch (e) {}
  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || form.tagName !== "FORM") return;
    var rawAction = form.getAttribute("action") || BASE_URL;
    var actionAbs = unwrapProxyUrl(rawAction);
    var method = (form.getAttribute("method") || "GET").toUpperCase();
    if (method === "GET") {
      ev.preventDefault();
      try {
        var target = new URL(actionAbs);
        var fd = new FormData(form);
        fd.forEach(function (v, k) {
          if (typeof v === "string") target.searchParams.set(k, v);
        });
        window.parent.postMessage({ type: "vesper-proxy-nav", url: target.href, title: "", navigate: true }, "*");
      } catch (e) {}
    } else {
      form.setAttribute("action", toProxied(actionAbs, false, true));
    }
  }, true);
  if (rawFetch) {
    window.fetch = function (input, init) {
      if (typeof input === "string") {
        input = toProxied(input, false, true);
      } else if (typeof URL !== "undefined" && input instanceof URL) {
        input = toProxied(input.href, false, true);
      } else if (input && typeof Request !== "undefined" && input instanceof Request) {
        input = new Request(toProxied(input.url, false, true), input);
      }
      return rawFetch(input, init);
    };
  }
  if (window.XMLHttpRequest) {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === "string") args[1] = toProxied(url, false, true);
      return origOpen.apply(this, args);
    };
  }
  if (navigator && navigator.sendBeacon) {
    navigator.sendBeacon = function (url, data) {
      try {
        if (window.fetch) {
          window.fetch(toProxied(String(url)), { method: "POST", body: data, keepalive: true }).catch(function () {});
        }
      } catch (e) {}
      return true;
    };
  }
  window.open = function (u) {
    if (typeof u === "string") {
      var abs = unwrapProxyUrl(u);
      if (looksDownloadable(abs)) {
        triggerDownload(abs, "");
        return null;
      }
      try {
        window.parent.postMessage({ type: "vesper-proxy-nav", url: abs, title: "", navigate: true }, "*");
      } catch (e) {
        location.href = toProxied(abs);
      }
    }
    return null;
  };
})();
</script>`;

  let effectiveBase = base;
  const baseMatch = html.match(/<base\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (baseMatch?.[1]) {
    try {
      effectiveBase = new URL(baseMatch[1], base);
    } catch {
      effectiveBase = base;
    }
  }

  const preservedScripts: string[] = [];
  const tokenized = html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (_m, attrs, body) => {
      const idx = preservedScripts.length;
      const rewrittenAttrs = String(attrs || "").replace(
        /\b(src)=["']([^"']+)["']/gi,
        (_a, attr, val) => `${attr}="${toProxyEndpoint(val, effectiveBase, proxyOrigin)}"`,
      );
      const hasSrc = /\bsrc\s*=/i.test(String(attrs || ""));
      const typeMatch = String(attrs || "").match(/\btype\s*=\s*["']([^"']+)["']/i);
      const isJsScript =
        !hasSrc &&
        (!typeMatch ||
          /^(text\/javascript|application\/javascript|module)$/i.test(typeMatch[1].trim()));
      const nextBody = isJsScript
        ? rewriteLocationAssignments(String(body || ""))
        : String(body || "");
      preservedScripts.push(`<script${rewrittenAttrs}>${nextBody}</script>`);
      return `__VESPER_SCRIPT_SLOT_${idx}__`;
    },
  );

  let out = tokenized
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv=["']content-security-policy["'][^>]*>/gi, "")
    .replace(/\s+(integrity|crossorigin)=["'][^"']*["']/gi, "")
    .replace(
      /<meta\b([^>]*http-equiv=["']refresh["'][^>]*content=["']\s*\d+\s*;\s*url=)([^"']+)(["'][^>]*)>/gi,
      (_m, pre, targetUrl, post) =>
        `<meta${pre}${toProxyEndpoint(targetUrl, effectiveBase, proxyOrigin)}${post}>`,
    )
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open, css, close) => {
      const rewrittenCss = String(css).replace(
        /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
        (_u, q, assetUrl) => `url(${q}${toProxyEndpoint(assetUrl, effectiveBase, proxyOrigin)}${q})`,
      );
      return `${open}${rewrittenCss}${close}`;
    })
    .replace(/\b(href|src|action|poster|data-src)=["']([^"']+)["']/gi, (_m, attr, val) => {
      const next = toProxyEndpoint(val, effectiveBase, proxyOrigin);
      return `${attr}="${next}"`;
    })
    .replace(/\bsrcset=["']([^"']+)["']/gi, (_m, val) => {
      const rewritten = String(val)
        .split(",")
        .map((part) => {
          const pieces = part.trim().split(/\s+/);
          if (!pieces[0]) return part;
          pieces[0] = toProxyEndpoint(pieces[0], effectiveBase, proxyOrigin);
          return pieces.join(" ");
        })
        .join(", ");
      return `srcset="${rewritten}"`;
    })
    .replace(/\b(on[a-z]+)=(["'])([\s\S]*?)\2/gi, (_m, attr, quote, handler) => {
      const code = String(handler || "");
      if (!code.includes("location")) return `${attr}=${quote}${code}${quote}`;
      const rewritten = rewriteLocationAssignments(code);
      return `${attr}=${quote}${rewritten}${quote}`;
    });

  out = out.replace(/__VESPER_SCRIPT_SLOT_(\d+)__/g, (_m, n) => {
    const idx = Number(n);
    return preservedScripts[idx] ?? "";
  });

  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}${navShim}`);
  } else {
    out = `${navShim}${out}`;
  }
  return out;
}

function escapeSearchHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeHtmlEntitiesQuick(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#183;|&middot;/gi, "·")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function unwrapSearchRedirectHref(rawHref: string): string {
  const unescaped = rawHref.replace(/&amp;/gi, "&").trim();
  try {
    const parsed = new URL(unescaped);
    if (parsed.hostname.endsWith("bing.com") && parsed.pathname.startsWith("/ck/a")) {
      const b64 = parsed.searchParams.get("u");
      if (b64 && b64.startsWith("a1")) {
        const norm = b64.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const decoded = Buffer.from(norm, "base64").toString("utf8");
        if (/^https?:\/\//i.test(decoded)) {
          return decoded;
        }
      }
    }
    if (
      parsed.hostname.endsWith("duckduckgo.com") &&
      parsed.pathname.startsWith("/l/")
    ) {
      const uddg = parsed.searchParams.get("uddg");
      if (uddg && /^https?:\/\//i.test(uddg)) {
        return uddg;
      }
    }
  } catch {
    // Keep original if parsing fails
  }
  return unescaped;
}

interface FallbackSearchResult {
  title: string;
  url: string;
  snippet: string;
}

async function fetchFallbackSearchResults(
  query: string,
  signal?: AbortSignal,
): Promise<FallbackSearchResult[]> {
  const results: FallbackSearchResult[] = [];

  // 1. Try Bing Web Search HTML
  try {
    const resp = await fetch(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
      {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
        signal,
      },
    );
    if (resp.ok) {
      const html = await resp.text();
      for (const m of html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)) {
        const block = m[0];
        const linkMatch = block.match(
          /<h2[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
        );
        if (!linkMatch) continue;
        const url = unwrapSearchRedirectHref(linkMatch[1]);
        if (!/^https?:\/\//i.test(url)) continue;
        const title = decodeHtmlEntitiesQuick(
          linkMatch[2].replace(/<[^>]+>/g, "").trim(),
        );
        if (!title) continue;
        const snipMatch =
          block.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
          block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        const snippet = snipMatch
          ? decodeHtmlEntitiesQuick(snipMatch[1].replace(/<[^>]+>/g, "").trim())
          : "";
        results.push({ title, url, snippet });
        if (results.length >= 12) break;
      }
    }
  } catch {
    // Fall through to Wikipedia API fallback
  }

  if (results.length > 0) return results;

  // 2. Wikipedia OpenSearch / Query API fallback
  try {
    const resp = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=10&format=json`,
      {
        headers: {
          "user-agent": "VesperWorkspace/2.0 (Browser Search Fallback)",
          "accept": "application/json",
        },
        signal,
      },
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        query?: {
          search?: Array<{ title?: string; snippet?: string; pageid?: number }>;
        };
      };
      for (const item of data.query?.search || []) {
        if (!item.title) continue;
        results.push({
          title: item.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, "_"))}`,
          snippet: decodeHtmlEntitiesQuick(
            String(item.snippet || "").replace(/<[^>]+>/g, "").trim(),
          ),
        });
      }
    }
  } catch {
    // Return whatever results exist
  }

  return results;
}

function renderFallbackSearchHtml(
  query: string,
  results: FallbackSearchResult[],
): string {
  const safeQuery = escapeSearchHtml(query);
  const cards = results
    .map((item) => {
      let displayHost = item.url;
      try {
        const u = new URL(item.url);
        displayHost = `${u.hostname.replace(/^www\./, "")}${u.pathname !== "/" ? u.pathname : ""}`;
      } catch {
        // Keep raw URL
      }
      return `<article class="res"><a class="title" href="${escapeSearchHtml(item.url)}">${escapeSearchHtml(item.title)}</a><div class="url">${escapeSearchHtml(displayHost)}</div>${item.snippet ? `<p class="snip">${escapeSearchHtml(item.snippet)}</p>` : ""}</article>`;
    })
    .join("");

  const bodySection = !query
    ? `<div class="empty"><h2>Web Search</h2><p>Enter any query above to search the web privately through Vesper.</p></div>`
    : results.length > 0
      ? `<div class="meta">Showing ${results.length} results for &ldquo;${safeQuery}&rdquo;</div>${cards}`
      : `<div class="empty"><h2>No results for &ldquo;${safeQuery}&rdquo;</h2><p>Try a different search term or enter a full website URL like wikipedia.org in the address bar.</p></div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeQuery ? `${safeQuery} - Search` : "Web Search"}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;background:#100f1a;color:#eceaf8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5}
  .top{position:sticky;top:0;z-index:10;background:rgba(20,18,32,.94);backdrop-filter:blur(12px);border-bottom:1px solid rgba(255,255,255,.09);padding:14px 20px}
  .wrap{max-width:760px;margin:0 auto}
  form{display:flex;gap:8px;max-width:760px;margin:0 auto}
  input{flex:1;height:40px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:#fff;font-size:14px;outline:none}
  input:focus{border-color:#a78bfa}
  button{height:40px;padding:0 18px;border-radius:999px;border:1px solid rgba(167,139,250,.4);background:rgba(167,139,250,.24);color:#fff;font-size:13px;font-weight:600;cursor:pointer}
  button:hover{background:rgba(167,139,250,.36)}
  main{max-width:760px;margin:0 auto;padding:22px 20px 60px}
  .meta{font-size:12px;color:#9e9bb8;margin-bottom:16px}
  .res{padding:14px 16px;margin-bottom:12px;border-radius:14px;border:1px solid rgba(255,255,255,.08);background:rgba(24,22,38,.78);transition:border-color .15s,background .15s}
  .res:hover{border-color:rgba(167,139,250,.4);background:rgba(30,27,48,.94)}
  .title{display:inline-block;font-size:16px;font-weight:600;color:#c4b5fd;text-decoration:none;margin-bottom:2px}
  .title:hover{text-decoration:underline;color:#fff}
  .url{font-size:12px;color:#7ee787;word-break:break-all;margin-bottom:6px}
  .snip{margin:0;font-size:13px;color:#cbc7e3}
  .empty{margin:40px auto;max-width:460px;padding:28px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:rgba(24,22,38,.84);text-align:center}
  .empty h2{margin:0 0 8px;font-size:18px}
  .empty p{margin:0;font-size:13px;color:#a5a1c0}
</style></head>
<body>
  <header class="top">
    <form action="https://www.bing.com/search" method="GET">
      <input type="text" name="q" value="${safeQuery}" placeholder="Search the web..." />
      <button type="submit">Search</button>
    </form>
  </header>
  <main>${bodySection}</main>
</body></html>`;
}

export function createApp() {
  const app = express();
  const isProduction = process.env.NODE_ENV === "production";
  const distDir = path.resolve(ROOT_DIR, "dist");

  app.use(express.json());

  // 1. Arcade & Proxy API Routes
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, runtime: IS_VERCEL ? "vercel" : "node" });
  });

  app.get("/api/game-cover/:slug.svg", (req: Request, res: Response) => {
    const rawSlug = String(req.params.slug || "game").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "game";
    const title = typeof req.query.t === "string" && req.query.t.trim()
      ? req.query.t.trim().slice(0, 80)
      : rawSlug.replace(/-/g, " ");
    const category = typeof req.query.c === "string" && req.query.c.trim()
      ? req.query.c.trim().slice(0, 40)
      : "Arcade Classic";
    const badge = typeof req.query.b === "string" && req.query.b.trim()
      ? req.query.b.trim().slice(0, 12)
      : "ARCADE";

    const svg = renderGameCoverSvg({ slug: rawSlug, title, category, badge });
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).send(svg);
  });

  app.get("/api/proxy/info", (_req: Request, res: Response) => {
    res.json({
      epoxyTls: true,
      wispAvailable: !IS_VERCEL,
      wispPath: "/wisp/",
      chatWsAvailable: !IS_VERCEL,
      chatWsPath: "/ws/chat",
    });
  });

  // 1a. Custom Vesper Accounts & Chat API (No Firebase required)
  const extractBearerToken = (req: Request): string => {
    const authHeader = String(req.headers.authorization || "").trim();
    if (!authHeader.toLowerCase().startsWith("bearer ")) return "";
    return authHeader.slice(7).trim();
  };

  const requireChatAuth = (req: Request, res: Response): ChatUserProfile | null => {
    const token = extractBearerToken(req);
    const user = chatStore.verifyToken(token);
    if (!user) {
      res.status(401).json({ error: "Sign in to your Vesper account to continue." });
      return null;
    }
    return user;
  };

  const handleChatError = (res: Response, error: unknown) => {
    if (error instanceof ChatServiceError) {
      return res.status(error.status).json({ error: error.message });
    }
    const message = error instanceof Error ? error.message : "Chat request failed";
    return res.status(500).json({ error: message });
  };

  app.post("/api/auth/signup", async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        username?: string;
        password?: string;
        displayName?: string;
        avatarColor?: string;
        bio?: string;
      };
      const result = await chatStore.signup({
        username: String(body.username || ""),
        password: String(body.password || ""),
        displayName: typeof body.displayName === "string" ? body.displayName : undefined,
        avatarColor: typeof body.avatarColor === "string" ? body.avatarColor : undefined,
        bio: typeof body.bio === "string" ? body.bio : undefined,
      });
      return res.status(201).json(result);
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/auth/signin", async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as { username?: string; password?: string };
      const rateKey = String(req.ip || req.headers["x-forwarded-for"] || "client")
        .split(",")[0]
        .trim();
      const result = await chatStore.signin({
        username: String(body.username || ""),
        password: String(body.password || ""),
        rateKey,
      });
      return res.json(result);
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.get("/api/auth/me", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    return res.json({ profile: user });
  });

  app.post("/api/auth/profile", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as {
        displayName?: string;
        avatarColor?: string;
        bio?: string;
      };
      const profile = chatStore.updateProfile(user.uid, {
        displayName: typeof body.displayName === "string" ? body.displayName : undefined,
        avatarColor: typeof body.avatarColor === "string" ? body.avatarColor : undefined,
        bio: typeof body.bio === "string" ? body.bio : undefined,
      });
      return res.json({ profile });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/auth/signout", (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    chatStore.revokeToken(token);
    return res.json({ ok: true });
  });

  app.get("/api/chat/state", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const channelId =
        typeof req.query.channelId === "string" ? req.query.channelId.trim() : undefined;
      return res.json(chatStore.getFullStateForUser(user.uid, channelId));
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.get("/api/chat/channels/:channelId/messages", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const channelId = String(req.params.channelId || "").trim();
      const messages = chatStore.getMessagesForChannel(channelId, user.uid);
      return res.json({ channelId, messages });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/chat/channels", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as { name?: string; description?: string };
      const channel = chatStore.createPublicChannel(user.uid, {
        name: String(body.name || ""),
        description: typeof body.description === "string" ? body.description : undefined,
      });
      return res.status(201).json({ channel });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/chat/dm", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as { targetUid?: string };
      const channel = chatStore.openOrCreateDm(user.uid, String(body.targetUid || ""));
      return res.json({ channel });
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.post("/api/chat/channels/:channelId/messages", (req: Request, res: Response) => {
    const user = requireChatAuth(req, res);
    if (!user) return;
    try {
      const channelId = String(req.params.channelId || "").trim();
      const body = (req.body || {}) as { text?: string };
      const result = chatStore.sendMessage(user.uid, channelId, String(body.text || ""));
      return res.status(201).json(result);
    } catch (error) {
      return handleChatError(res, error);
    }
  });

  app.delete(
    "/api/chat/channels/:channelId/messages/:messageId",
    (req: Request, res: Response) => {
      const user = requireChatAuth(req, res);
      if (!user) return;
      try {
        const channelId = String(req.params.channelId || "").trim();
        const messageId = String(req.params.messageId || "").trim();
        const deleted = chatStore.deleteMessage(user.uid, channelId, messageId);
        if (!deleted) {
          return res.status(404).json({ error: "Message not found" });
        }
        return res.json({ deleted: true, channelId, messageId });
      } catch (error) {
        return handleChatError(res, error);
      }
    },
  );

  app.options("/api/proxy", (req: Request, res: Response) => {
    const reqHeaders = String(req.headers["access-control-request-headers"] || "*");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", reqHeaders);
    res.setHeader("Access-Control-Expose-Headers", "X-Vesper-Proxied-Url");
    res.status(204).end();
  });

  app.all(
    "/api/proxy",
    express.raw({ type: "*/*", limit: "2mb" }),
    async (req: Request, res: Response) => {
      const reqCorsHeaders = String(req.headers["access-control-request-headers"] || "*");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", reqCorsHeaders);
      res.setHeader("Access-Control-Expose-Headers", "X-Vesper-Proxied-Url");

      const rawTarget = String(req.query.url || "").trim();
      if (!rawTarget) {
        return res.status(400).json({ error: "Missing url query parameter" });
      }

      const method = req.method.toUpperCase();
      if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        return res.status(405).json({ error: "Method not allowed" });
      }

      const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
        .split(",")[0]
        .trim();
      const host = String(req.headers["x-forwarded-host"] || req.get("host") || "")
        .split(",")[0]
        .trim();
      const proxyOrigin = host ? `${proto}://${host}` : "";

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

      try {
        const unwrappedTarget = unwrapSearchRedirectHref(rawTarget);
        let currentUrl = await validateProxyUrl(unwrappedTarget);
        const isExplicitDownload = String(req.query.dl || "") === "1";
        let validatedReferer = `${currentUrl.origin}/`;
        const rawRef = String(req.query.ref || "").trim();
        if (rawRef) {
          try {
            const parsedRef = new URL(rawRef);
            if (
              (parsedRef.protocol === "http:" || parsedRef.protocol === "https:") &&
              !parsedRef.username &&
              !parsedRef.password &&
              parsedRef.origin === currentUrl.origin
            ) {
              validatedReferer = parsedRef.href;
            }
          } catch {
            // Keep default same-origin referer
          }
        }

        let upstream: globalThis.Response | null = null;
        let hops = 0;

        while (hops <= 5) {
          const headers: Record<string, string> = {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "accept": String(
              req.headers.accept ||
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8",
            ),
            "accept-language": "en-US,en;q=0.9",
            "referer": hops === 0 ? validatedReferer : `${currentUrl.origin}/`,
          };
          if (hops === 0) {
            if (req.headers["content-type"]) {
              headers["content-type"] = String(req.headers["content-type"]);
            }
            if (req.headers.range) {
              headers.range = String(req.headers.range);
            }
            for (const [hdrKey, hdrVal] of Object.entries(req.headers)) {
              const lowerKey = hdrKey.toLowerCase();
              if (
                lowerKey.startsWith("x-") &&
                !lowerKey.startsWith("x-forwarded-") &&
                !lowerKey.startsWith("x-vercel-") &&
                typeof hdrVal === "string"
              ) {
                headers[lowerKey] = hdrVal;
              }
            }
            if (method === "POST" || method === "PUT" || method === "PATCH") {
              headers.origin = currentUrl.origin;
            }
          }

          const hasBody =
            hops === 0 &&
            method !== "GET" &&
            method !== "HEAD" &&
            Buffer.isBuffer(req.body) &&
            req.body.length > 0;

          upstream = await fetch(currentUrl.href, {
            method: hops === 0 ? method : "GET",
            headers,
            body: hasBody ? new Uint8Array(req.body as Buffer) : undefined,
            redirect: "manual",
            signal: controller.signal,
          });

          if (
            upstream.status >= 300 &&
            upstream.status < 400 &&
            upstream.headers.get("location")
          ) {
            const loc = upstream.headers.get("location")!;
            await upstream.body?.cancel().catch(() => {});
            currentUrl = await validateProxyUrl(new URL(loc, currentUrl).href);
            hops++;
            continue;
          }
          break;
        }

        clearTimeout(timer);
        if (!upstream) {
          return res.status(502).json({ error: "Upstream did not respond" });
        }

        const contentType =
          upstream.headers.get("content-type") || "application/octet-stream";
        const lowerCt = contentType.toLowerCase();
        const acceptsGzip = String(req.headers["accept-encoding"] || "").includes("gzip");

        const sendTextWithCompression = async (
          statusCode: number,
          ct: string,
          payload: string,
        ) => {
          const buf = Buffer.from(payload, "utf8");
          if (acceptsGzip && buf.length > 8192) {
            const gz = await gzipAsync(buf);
            if (!IS_VERCEL || gz.length <= 4_200_000) {
              res.status(statusCode);
              res.setHeader("Content-Type", ct);
              res.setHeader("Content-Encoding", "gzip");
              res.setHeader("Vary", "Accept-Encoding");
              return res.send(gz);
            }
          }
          if (IS_VERCEL && buf.length > 4_200_000) {
            return res.redirect(302, currentUrl.href);
          }
          res.status(statusCode);
          res.setHeader("Content-Type", ct);
          return res.send(buf);
        };

        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Vesper-Proxied-Url", currentUrl.href);

        const upstreamDisposition = upstream.headers.get("content-disposition") || "";
        const upstreamRanges = upstream.headers.get("accept-ranges") || "";
        const isAttachmentUpstream = /\battachment\b/i.test(upstreamDisposition);

        const applyDownloadHeaders = (targetRes: Response) => {
          if (upstreamRanges) {
            targetRes.setHeader("Accept-Ranges", upstreamRanges);
          }
          if (upstreamDisposition) {
            const safeDisp = upstreamDisposition.replace(/[\r\n]/g, "");
            if (isExplicitDownload && /^inline\b/i.test(safeDisp)) {
              targetRes.setHeader("Content-Disposition", safeDisp.replace(/^inline\b/i, "attachment"));
            } else {
              targetRes.setHeader("Content-Disposition", safeDisp);
            }
          } else if (isExplicitDownload) {
            const rawBase = path.posix.basename(currentUrl.pathname || "") || "download";
            const safeFile =
              rawBase.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "") || "download";
            targetRes.setHeader("Content-Disposition", `attachment; filename="${safeFile}"`);
          }
        };

        if (
          !isExplicitDownload &&
          !isAttachmentUpstream &&
          (lowerCt.includes("text/html") || lowerCt.includes("application/xhtml"))
        ) {
          let text = await upstream.text();
          let statusCode = upstream.status;

          // If DuckDuckGo blocks a shared cloud IP (e.g. Vercel 202/403 bot challenge), retry Lite or render fallback search results
          if (
            currentUrl.hostname.endsWith("duckduckgo.com") &&
            (statusCode === 202 ||
              statusCode === 403 ||
              statusCode === 429 ||
              text.includes("anonymized error code") ||
              text.includes("bots use DuckDuckGo") ||
              text.includes("challenge-form"))
          ) {
            const qParam = (
              currentUrl.searchParams.get("q") ||
              (method === "POST" && Buffer.isBuffer(req.body) && req.body.length > 0
                ? new URLSearchParams(Buffer.from(req.body).toString("utf8")).get("q") || ""
                : "")
            ).trim();
            if (qParam && currentUrl.hostname !== "lite.duckduckgo.com") {
              try {
                const liteUrl = new URL(
                  `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(qParam)}`,
                );
                const liteResp = await fetch(liteUrl.href, {
                  headers: {
                    "user-agent":
                      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                    "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                    "accept-language": "en-US,en;q=0.9",
                  },
                });
                const liteHtml = await liteResp.text();
                if (
                  liteResp.ok &&
                  !liteHtml.includes("anonymized error code") &&
                  !liteHtml.includes("bots use DuckDuckGo")
                ) {
                  currentUrl = liteUrl;
                  text = liteHtml;
                  statusCode = liteResp.status;
                }
              } catch {
                // Fall through to live search fallback
              }
            }

            if (
              statusCode === 202 ||
              statusCode === 403 ||
              statusCode === 429 ||
              text.includes("anonymized error code") ||
              text.includes("bots use DuckDuckGo") ||
              text.includes("challenge-form")
            ) {
              const fallbackResults = qParam
                ? await fetchFallbackSearchResults(qParam)
                : [];
              const fallbackHtml = renderFallbackSearchHtml(qParam, fallbackResults);
              return await sendTextWithCompression(
                200,
                "text/html; charset=utf-8",
                rewriteProxyHtml(fallbackHtml, currentUrl, proxyOrigin),
              );
            }
          }

          return await sendTextWithCompression(
            statusCode,
            "text/html; charset=utf-8",
            rewriteProxyHtml(text, currentUrl, proxyOrigin),
          );
        }

        if (!isExplicitDownload && !isAttachmentUpstream && lowerCt.includes("text/css")) {
          const css = await upstream.text();
          return await sendTextWithCompression(
            upstream.status,
            "text/css; charset=utf-8",
            rewriteProxyCss(css, currentUrl, proxyOrigin),
          );
        }

        const isCompressibleText =
          !isExplicitDownload &&
          !isAttachmentUpstream &&
          (lowerCt.includes("javascript") ||
            lowerCt.includes("ecmascript") ||
            lowerCt.includes("json") ||
            lowerCt.includes("svg") ||
            lowerCt.includes("xml") ||
            lowerCt.startsWith("text/"));

        if (isCompressibleText && method !== "HEAD") {
          const buf = Buffer.from(await upstream.arrayBuffer());
          const maxRaw = IS_VERCEL ? 16_000_000 : 20_000_000;
          if (buf.length > maxRaw) {
            if (IS_VERCEL) return res.redirect(302, currentUrl.href);
            return res.status(413).json({ error: "Proxied resource exceeds size limit" });
          }
          if (acceptsGzip && buf.length > 8192) {
            const gz = await gzipAsync(buf);
            if (!IS_VERCEL || gz.length <= 4_200_000) {
              res.status(upstream.status);
              res.setHeader("Content-Type", contentType);
              res.setHeader("Content-Encoding", "gzip");
              res.setHeader("Vary", "Accept-Encoding");
              return res.send(gz);
            }
          }
          if (IS_VERCEL && buf.length > 4_200_000) {
            return res.redirect(302, currentUrl.href);
          }
          res.status(upstream.status);
          res.setHeader("Content-Type", contentType);
          return res.send(buf);
        }

        const maxBytes = IS_VERCEL ? 4_400_000 : 32_000_000;
        const upstreamLength = upstream.headers.get("content-length") || "";
        const contentLength = Number(upstreamLength || 0);
        if (contentLength > maxBytes) {
          await upstream.body?.cancel().catch(() => {});
          if (IS_VERCEL && (method === "GET" || method === "HEAD")) {
            return res.redirect(302, currentUrl.href);
          }
          return res.status(413).json({ error: "Proxied resource exceeds size limit" });
        }

        res.status(upstream.status);
        res.setHeader("Content-Type", contentType);
        if (upstreamLength && Number.isFinite(contentLength) && contentLength > 0) {
          res.setHeader("Content-Length", String(contentLength));
        }
        applyDownloadHeaders(res);
        if (method === "HEAD" || !upstream.body) {
          return res.end();
        }
        await pipeline(
          Readable.fromWeb(
            upstream.body as unknown as import("node:stream/web").ReadableStream,
          ),
          res,
        );
      } catch (error) {
        clearTimeout(timer);
        if (!res.headersSent) {
          const message =
            error instanceof Error ? error.message : "Proxy request failed";
          res.status(502).json({ error: message });
        }
      }
    },
  );

  // 1b. YouTube Direct Search, Channel & Subscriptions API
  interface YouTubeSearchItem {
    id: string;
    title: string;
    channel: string;
    channelId?: string;
    channelUrl?: string;
    channelAvatar?: string;
    thumbnail: string;
    duration: string;
    views: string;
    publishedTime: string;
    publishedAt?: string;
  }

  interface YouTubeChannelItem {
    id: string;
    name: string;
    handle?: string;
    subscribers?: string;
    description?: string;
    avatar: string;
    url: string;
  }

  const YOUTUBE_TOPIC_QUERIES: Record<string, string> = {
    trending: "trending videos today",
    music: "top music hits official video",
    gaming: "gaming gameplay highlights",
    lofi: "lofi hip hop chill beats",
    tech: "tech hardware reviews 2026",
    sports: "sports highlights",
    comedy: "funny viral clips",
  };

  const youtubeSearchCache = new Map<
    string,
    { channels: YouTubeChannelItem[]; items: YouTubeSearchItem[]; at: number }
  >();
  const youtubeFeedCache = new Map<
    string,
    { items: YouTubeSearchItem[]; at: number }
  >();
  const YOUTUBE_CACHE_TTL_MS = 10 * 60 * 1000;

  function extractYtInitialDataJson(html: string): Record<string, unknown> | null {
    const markers = ["var ytInitialData = ", 'window["ytInitialData"] = ', "ytInitialData = "];
    let startIdx = -1;
    for (const marker of markers) {
      const idx = html.indexOf(marker);
      if (idx >= 0) {
        startIdx = html.indexOf("{", idx + marker.length);
        if (startIdx >= 0) break;
      }
    }
    if (startIdx < 0) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(startIdx, i + 1)) as Record<string, unknown>;
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  function safeHttpsImageUrl(raw: unknown, fallback = ""): string {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    const trimmed = raw.trim();
    if (trimmed.startsWith("//")) return `https:${trimmed}`;
    if (trimmed.startsWith("https://")) return trimmed;
    return fallback;
  }

  function decodeXmlEntities(str: string): string {
    return str
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  }

  function formatCompactViews(rawCount: string): string {
    const n = Number(rawCount);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M views`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K views`;
    return `${n} views`;
  }

  function formatRelativeDate(iso: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const diffHours = Math.max(0, Math.floor((Date.now() - ms) / 3_600_000));
    if (diffHours < 1) return "Just now";
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    const diffMonths = Math.floor(diffDays / 30);
    if (diffMonths < 12) return `${diffMonths}mo ago`;
    return `${Math.floor(diffMonths / 12)}y ago`;
  }

  function extractYouTubeSearchFromData(data: Record<string, unknown>): {
    channels: YouTubeChannelItem[];
    items: YouTubeSearchItem[];
  } {
    const channels: YouTubeChannelItem[] = [];
    const results: YouTubeSearchItem[] = [];
    const seenChannelIds = new Set<string>();
    const seenVideoIds = new Set<string>();

    const contentsRoot = (
      data?.contents as Record<string, any> | undefined
    )?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;

    const sections = Array.isArray(contentsRoot) ? contentsRoot : [];
    const videoCandidates: any[] = [];
    const channelCandidates: any[] = [];

    for (const section of sections) {
      const sectionItems = section?.itemSectionRenderer?.contents;
      if (Array.isArray(sectionItems)) {
        for (const item of sectionItems) {
          if (item?.channelRenderer) channelCandidates.push(item.channelRenderer);
          if (item?.videoRenderer) videoCandidates.push(item.videoRenderer);
          if (item?.gridVideoRenderer) videoCandidates.push(item.gridVideoRenderer);
          const shelfItems =
            item?.shelfRenderer?.content?.verticalListRenderer?.items ||
            item?.shelfRenderer?.content?.horizontalListRenderer?.items;
          if (Array.isArray(shelfItems)) {
            for (const sItem of shelfItems) {
              if (sItem?.videoRenderer) videoCandidates.push(sItem.videoRenderer);
              if (sItem?.gridVideoRenderer) videoCandidates.push(sItem.gridVideoRenderer);
            }
          }
        }
      }
    }

    for (const c of channelCandidates) {
      const id = typeof c?.channelId === "string" ? c.channelId.trim() : "";
      if (!/^[A-Za-z0-9_-]{12,40}$/.test(id) || seenChannelIds.has(id)) continue;

      const name =
        c?.title?.simpleText ||
        c?.title?.runs?.map((r: any) => r?.text || "").join("") ||
        "";
      if (!name) continue;

      const subTextA = String(c?.subscriberCountText?.simpleText || "").trim();
      const subTextB = String(c?.videoCountText?.simpleText || "").trim();
      let handle = "";
      let subscribers = "";
      for (const piece of [subTextA, subTextB]) {
        if (!piece) continue;
        if (piece.startsWith("@") && !handle) handle = piece;
        else if (/subscriber/i.test(piece) && !subscribers) subscribers = piece;
      }

      const thumbs = c?.thumbnail?.thumbnails;
      const bestAvatar =
        Array.isArray(thumbs) && thumbs.length > 0
          ? thumbs[thumbs.length - 1]?.url
          : "";
      const avatar = safeHttpsImageUrl(bestAvatar);

      const description =
        c?.descriptionSnippet?.runs?.map((r: any) => r?.text || "").join("") || "";

      seenChannelIds.add(id);
      channels.push({
        id,
        name: name.trim(),
        handle: handle || undefined,
        subscribers: subscribers || undefined,
        description: description.trim() || undefined,
        avatar,
        url: `https://www.youtube.com/channel/${id}`,
      });

      if (channels.length >= 4) break;
    }

    for (const v of videoCandidates) {
      const id = typeof v?.videoId === "string" ? v.videoId.trim() : "";
      if (!/^[A-Za-z0-9_-]{11}$/.test(id) || seenVideoIds.has(id)) continue;

      const title =
        v?.title?.runs?.map((r: any) => r?.text || "").join("") ||
        v?.title?.simpleText ||
        "";
      if (!title) continue;

      const ownerRun = v?.ownerText?.runs?.[0] || v?.longBylineText?.runs?.[0] || v?.shortBylineText?.runs?.[0];
      const channel = ownerRun?.text || "YouTube Creator";
      const rawChannelId = ownerRun?.navigationEndpoint?.browseEndpoint?.browseId || "";
      const channelId =
        typeof rawChannelId === "string" && /^UC[A-Za-z0-9_-]{20,32}$/.test(rawChannelId)
          ? rawChannelId
          : undefined;

      const channelNavPath =
        ownerRun?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || "";
      const channelUrl =
        typeof channelNavPath === "string" && channelNavPath.startsWith("/")
          ? `https://www.youtube.com${channelNavPath}`
          : undefined;

      const thumbs = v?.thumbnail?.thumbnails;
      const bestThumb = Array.isArray(thumbs) && thumbs.length > 0
        ? thumbs[thumbs.length - 1]?.url
        : "";
      const thumbnail = safeHttpsImageUrl(
        bestThumb,
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      );

      const avatarThumbs =
        v?.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails;
      const channelAvatar =
        Array.isArray(avatarThumbs) && avatarThumbs.length > 0
          ? safeHttpsImageUrl(avatarThumbs[avatarThumbs.length - 1]?.url)
          : undefined;

      const duration =
        v?.lengthText?.simpleText ||
        v?.thumbnailOverlays?.find((o: any) => o?.thumbnailOverlayTimeStatusRenderer)
          ?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText ||
        "LIVE";

      const views =
        v?.shortViewCountText?.simpleText ||
        v?.viewCountText?.simpleText ||
        (Array.isArray(v?.viewCountText?.runs)
          ? v.viewCountText.runs.map((r: any) => r?.text || "").join("")
          : "") ||
        "";

      const publishedTime = v?.publishedTimeText?.simpleText || "";

      seenVideoIds.add(id);
      results.push({
        id,
        title: title.trim(),
        channel: channel.trim(),
        channelId,
        channelUrl,
        channelAvatar: channelAvatar || undefined,
        thumbnail,
        duration: String(duration).trim(),
        views: String(views).trim(),
        publishedTime: String(publishedTime).trim(),
      });

      if (results.length >= 24) break;
    }

    return { channels, items: results };
  }

  async function fetchChannelRssVideos(channelId: string): Promise<YouTubeSearchItem[]> {
    const cached = youtubeFeedCache.get(channelId);
    if (cached && Date.now() - cached.at < YOUTUBE_CACHE_TTL_MS) {
      return cached.items;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
        {
          headers: {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          },
          signal: controller.signal,
        },
      );
      clearTimeout(timer);
      if (!resp.ok) return [];
      const xml = await resp.text();
      const authorMatch = xml.match(/<author>\s*<name>([\s\S]*?)<\/name>/);
      const feedChannelName = authorMatch ? decodeXmlEntities(authorMatch[1].trim()) : "YouTube Creator";

      const items: YouTubeSearchItem[] = [];
      const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
      let match: RegExpExecArray | null;
      while ((match = entryRegex.exec(xml)) !== null) {
        const block = match[1];
        const vidMatch = block.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/);
        if (!vidMatch) continue;
        const id = vidMatch[1];

        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
        const title = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : "";
        if (!title) continue;

        const pubMatch = block.match(/<published>([^<]+)<\/published>/);
        const publishedAt = pubMatch ? pubMatch[1].trim() : "";

        const viewsMatch = block.match(/<media:statistics\b[^>]*views="(\d+)"/);
        const views = viewsMatch ? formatCompactViews(viewsMatch[1]) : "";

        items.push({
          id,
          title,
          channel: feedChannelName,
          channelId,
          channelUrl: `https://www.youtube.com/channel/${channelId}`,
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          duration: "",
          views,
          publishedTime: publishedAt ? formatRelativeDate(publishedAt) : "",
          publishedAt,
        });
      }

      if (youtubeFeedCache.size >= 120) {
        const oldest = youtubeFeedCache.keys().next().value;
        if (oldest) youtubeFeedCache.delete(oldest);
      }
      if (items.length > 0) {
        youtubeFeedCache.set(channelId, { items, at: Date.now() });
      }
      return items;
    } catch {
      clearTimeout(timer);
      return [];
    }
  }

  app.get("/api/youtube/search", async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const rawCategory =
      typeof req.query.category === "string"
        ? req.query.category.trim().toLowerCase()
        : "";

    const query =
      rawQuery.slice(0, 140) ||
      YOUTUBE_TOPIC_QUERIES[rawCategory] ||
      YOUTUBE_TOPIC_QUERIES.trending;

    const cacheKey = query.toLowerCase();
    const cached = youtubeSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < YOUTUBE_CACHE_TTL_MS) {
      return res.json({ query, channels: cached.channels, items: cached.items });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const target = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
      const upstream = await fetch(target, {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        return res.status(502).json({ error: `YouTube search returned ${upstream.status}` });
      }

      const html = await upstream.text();
      const data = extractYtInitialDataJson(html);
      const parsed = data
        ? extractYouTubeSearchFromData(data)
        : { channels: [], items: [] };

      if (youtubeSearchCache.size >= 60) {
        const oldest = youtubeSearchCache.keys().next().value;
        if (oldest) youtubeSearchCache.delete(oldest);
      }
      if (parsed.items.length > 0 || parsed.channels.length > 0) {
        youtubeSearchCache.set(cacheKey, {
          channels: parsed.channels,
          items: parsed.items,
          at: Date.now(),
        });
      }

      return res.json({ query, channels: parsed.channels, items: parsed.items });
    } catch (error) {
      clearTimeout(timer);
      const message =
        error instanceof Error ? error.message : "Unable to reach YouTube search";
      return res.status(502).json({ error: message });
    }
  });

  app.get("/api/youtube/channel/:channelId", async (req: Request, res: Response) => {
    const channelId = String(req.params.channelId || "").trim();
    if (!/^UC[A-Za-z0-9_-]{20,32}$/.test(channelId)) {
      return res.status(400).json({ error: "Invalid YouTube channel ID" });
    }
    const items = await fetchChannelRssVideos(channelId);
    return res.json({ channelId, items });
  });

  app.get("/api/youtube/subscriptions", async (req: Request, res: Response) => {
    const rawIds = typeof req.query.ids === "string" ? req.query.ids : "";
    const channelIds = Array.from(
      new Set(
        rawIds
          .split(",")
          .map((s) => s.trim())
          .filter((id) => /^UC[A-Za-z0-9_-]{20,32}$/.test(id)),
      ),
    ).slice(0, 16);

    if (channelIds.length === 0) {
      return res.json({ items: [] });
    }

    const settled = await Promise.allSettled(
      channelIds.map((cid) => fetchChannelRssVideos(cid)),
    );
    const merged: YouTubeSearchItem[] = [];
    const seen = new Set<string>();
    for (const r of settled) {
      if (r.status !== "fulfilled") continue;
      for (const vid of r.value) {
        if (!seen.has(vid.id)) {
          seen.add(vid.id);
          merged.push(vid);
        }
      }
    }

    merged.sort((a, b) => {
      const tA = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const tB = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return tB - tA;
    });

    return res.json({ items: merged.slice(0, 48) });
  });

  app.get("/api/youtube/video/:id", async (req: Request, res: Response) => {
    const id = String(req.params.id || "").trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
      return res.status(400).json({ error: "Invalid YouTube video ID" });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${id}`,
      )}&format=json`;
      const resp = await fetch(oembedUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) {
        return res.json({
          id,
          title: `YouTube Video (${id})`,
          channel: "YouTube",
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          duration: "",
          views: "",
          publishedTime: "",
        });
      }
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        author_url?: string;
        thumbnail_url?: string;
      };
      return res.json({
        id,
        title: (data.title || `YouTube Video (${id})`).trim(),
        channel: (data.author_name || "YouTube Creator").trim(),
        channelUrl:
          typeof data.author_url === "string" &&
          data.author_url.startsWith("https://www.youtube.com/")
            ? data.author_url
            : undefined,
        thumbnail: safeHttpsImageUrl(
          data.thumbnail_url,
          `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        ),
        duration: "",
        views: "",
        publishedTime: "",
      });
    } catch {
      clearTimeout(timer);
      return res.json({
        id,
        title: `YouTube Video (${id})`,
        channel: "YouTube",
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        duration: "",
        views: "",
        publishedTime: "",
      });
    }
  });

  const YT_VR_USER_AGENT =
    "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
  const ytDirectStreamCache = new Map<
    string,
    { url: string; mimeType: string; at: number }
  >();
  const YT_STREAM_CACHE_TTL_MS = 20 * 60 * 1000;

  function isSafeGoogleVideoUrl(rawUrl: string): boolean {
    try {
      const u = new URL(rawUrl);
      return (
        u.protocol === "https:" &&
        (u.hostname === "googlevideo.com" || u.hostname.endsWith(".googlevideo.com"))
      );
    } catch {
      return false;
    }
  }

  async function resolveYouTubeDirectStream(
    videoId: string,
    bypassCache = false,
  ): Promise<{ url: string; mimeType: string } | null> {
    if (!bypassCache) {
      const cached = ytDirectStreamCache.get(videoId);
      if (cached && Date.now() - cached.at < YT_STREAM_CACHE_TTL_MS) {
        return { url: cached.url, mimeType: cached.mimeType };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9_000);
    try {
      const resp = await fetch(
        "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": YT_VR_USER_AGENT,
          },
          body: JSON.stringify({
            videoId,
            context: {
              client: {
                clientName: "ANDROID_VR",
                clientVersion: "1.60.19",
                deviceMake: "Oculus",
                deviceModel: "Quest 3",
                osName: "Android",
                osVersion: "12L",
                hl: "en",
                gl: "US",
              },
            },
          }),
          signal: controller.signal,
        },
      );
      clearTimeout(timer);
      if (!resp.ok) return null;

      const data = (await resp.json()) as {
        playabilityStatus?: { status?: string };
        streamingData?: {
          formats?: Array<{ url?: string; mimeType?: string; itag?: number }>;
        };
      };

      const formats = Array.isArray(data?.streamingData?.formats)
        ? data.streamingData.formats
        : [];
      const best =
        formats.find(
          (f) =>
            typeof f?.url === "string" &&
            isSafeGoogleVideoUrl(f.url) &&
            String(f.mimeType || "").includes("video/mp4"),
        ) ||
        formats.find(
          (f) => typeof f?.url === "string" && isSafeGoogleVideoUrl(f.url),
        );

      if (!best?.url) return null;

      const mimeType =
        String(best.mimeType || "video/mp4").split(";")[0].trim() || "video/mp4";

      if (ytDirectStreamCache.size >= 80) {
        const oldest = ytDirectStreamCache.keys().next().value;
        if (oldest) ytDirectStreamCache.delete(oldest);
      }
      ytDirectStreamCache.set(videoId, {
        url: best.url,
        mimeType,
        at: Date.now(),
      });
      return { url: best.url, mimeType };
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  app.all("/api/youtube/stream/:id", async (req: Request, res: Response) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    const id = String(req.params.id || "").trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
      return res.status(400).json({ error: "Invalid YouTube video ID" });
    }

    let resolved = await resolveYouTubeDirectStream(id);
    if (!resolved) {
      return res.status(404).json({ error: "Direct stream unavailable for this video" });
    }

    const chunkLimit = IS_VERCEL ? 2_500_000 : 4_000_000;
    const rawRange =
      typeof req.headers.range === "string" ? req.headers.range.trim() : "";

    let upstreamRangeHeader: string | undefined;
    if (req.method === "GET") {
      const match = /^bytes=(\d+)-(\d*)$/i.exec(rawRange);
      if (match) {
        const start = Number(match[1]);
        const requestedEnd = match[2] ? Number(match[2]) : undefined;
        const effectiveEnd =
          requestedEnd !== undefined && requestedEnd >= start
            ? Math.min(requestedEnd, start + chunkLimit - 1)
            : start + chunkLimit - 1;
        upstreamRangeHeader = `bytes=${start}-${effectiveEnd}`;
      } else {
        upstreamRangeHeader = `bytes=0-${chunkLimit - 1}`;
      }
    }

    const fetchSlice = async (targetUrl: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      try {
        const headers: Record<string, string> = {
          "user-agent": YT_VR_USER_AGENT,
        };
        if (upstreamRangeHeader) {
          headers.range = upstreamRangeHeader;
        }
        const upstream = await fetch(targetUrl, {
          method: req.method === "HEAD" ? "HEAD" : "GET",
          headers,
          signal: controller.signal,
        });
        clearTimeout(timer);
        return upstream;
      } catch {
        clearTimeout(timer);
        return null;
      }
    };

    let upstream = await fetchSlice(resolved.url);
    if (upstream && (upstream.status === 403 || upstream.status === 410)) {
      ytDirectStreamCache.delete(id);
      const refreshed = await resolveYouTubeDirectStream(id, true);
      if (refreshed) {
        resolved = refreshed;
        upstream = await fetchSlice(resolved.url);
      }
    }

    if (!upstream || !upstream.ok) {
      return res
        .status(upstream?.status === 416 ? 416 : 502)
        .json({ error: "Unable to stream video" });
    }

    const contentType = upstream.headers.get("content-type") || resolved.mimeType;
    const contentLength = upstream.headers.get("content-length");
    const contentRange = upstream.headers.get("content-range");

    res.status(upstream.status);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "no-store");
    if (contentLength) res.setHeader("Content-Length", contentLength);
    if (contentRange) res.setHeader("Content-Range", contentRange);

    if (req.method === "HEAD" || !upstream.body) {
      return res.end();
    }

    try {
      await pipeline(Readable.fromWeb(upstream.body as any), res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: "Video stream interrupted" });
      }
    }
  });

  // 1c. Vesper AI Chat Endpoint (Server-side Gemini API)
  app.post("/api/ai/chat", async (req: Request, res: Response) => {
    const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      return res.status(503).json({
        error: "Gemini API key is not configured on this server.",
      });
    }

    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const normalizedMessages = rawMessages
      .filter(
        (m: unknown): m is { role: string; text: string } =>
          Boolean(m) &&
          typeof (m as { role?: unknown }).role === "string" &&
          typeof (m as { text?: unknown }).text === "string",
      )
      .slice(-20)
      .map((m: { role: string; text: string }) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.text.trim().slice(0, 6000) }],
      }))
      .filter((m: { parts: { text: string }[] }) => m.parts[0].text.length > 0);

    if (normalizedMessages.length === 0) {
      return res.status(400).json({ error: "Please enter a message." });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const formatGeminiError = (err: unknown): string => {
        const raw = err instanceof Error ? err.message : "Unable to reach Gemini AI";
        const jsonStart = raw.indexOf("{");
        if (jsonStart >= 0) {
          try {
            const parsed = JSON.parse(raw.slice(jsonStart)) as {
              error?: { message?: string; status?: string; code?: number };
              message?: string;
            };
            const cleanMsg = parsed?.error?.message || parsed?.message;
            if (cleanMsg) return cleanMsg;
          } catch {
            // Keep raw message if not JSON
          }
        }
        return raw;
      };

      const isTransientDemandError = (err: unknown): boolean => {
        const txt = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
        return (
          txt.includes("503") ||
          txt.includes("429") ||
          txt.includes("unavailable") ||
          txt.includes("high demand") ||
          txt.includes("overloaded") ||
          txt.includes("resource_exhausted")
        );
      };

      const candidateModels = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];
      let lastError: unknown = null;

      for (let i = 0; i < candidateModels.length; i++) {
        const model = candidateModels[i];
        try {
          const response = await ai.models.generateContent({
            model,
            contents: normalizedMessages,
            config: {
              systemInstruction:
                "You are Vesper AI, a helpful, concise, friendly study, coding, and gaming assistant inside the Vesper web workspace. Keep answers clear, accurate, and easy to scan.",
              temperature: 0.7,
              maxOutputTokens: 2048,
            },
          });

          const reply = (response.text || "").trim();
          if (reply) {
            return res.json({
              reply,
              model,
            });
          }
          lastError = new Error("No response generated. Please try rephrasing your prompt.");
        } catch (err) {
          lastError = err;
          if (!isTransientDemandError(err)) {
            break;
          }
          if (i < candidateModels.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        }
      }

      const statusCode = isTransientDemandError(lastError) ? 503 : 502;
      return res.status(statusCode).json({ error: formatGeminiError(lastError) });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to reach Gemini AI";
      return res.status(502).json({ error: message });
    }
  });

  // 1d. Vesper Music API (Spotify-style catalog via Deezer, Audius, iTunes & YouTube full audio)
  interface NormalizedMusicTrack {
    id: string;
    title: string;
    artist: string;
    album: string;
    albumId?: string;
    cover: string;
    duration: number;
    provider: "audius" | "deezer" | "itunes";
    streamUrl: string;
    isPreview?: boolean;
  }

  interface NormalizedMusicAlbum {
    id: string;
    title: string;
    artist: string;
    cover: string;
    trackCount?: number;
  }

  const AUDIUS_DISCOVERY_BASES = [
    "https://discoveryprovider.audius.co",
    "https://discoveryprovider2.audius.co",
  ];
  const musicSearchCache = new Map<
    string,
    {
      tracks: NormalizedMusicTrack[];
      albums: NormalizedMusicAlbum[];
      at: number;
    }
  >();
  let musicHomeCache: {
    tracks: NormalizedMusicTrack[];
    albums: NormalizedMusicAlbum[];
    at: number;
  } | null = null;
  const MUSIC_CACHE_TTL_MS = 5 * 60 * 1000;

  async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "vesper-music/1.0",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return null;
      return (await resp.json()) as T;
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  function normalizeDeezerTrack(item: any, fallbackAlbum?: { id?: string; title?: string; cover?: string }): NormalizedMusicTrack | null {
    const id = String(item?.id || "").trim();
    const title = String(item?.title_short || item?.title || "").trim();
    if (!id || !title) return null;
    const artist = String(item?.artist?.name || "Unknown Artist");
    const cover = safeHttpsImageUrl(
      item?.album?.cover_big ||
        item?.album?.cover_medium ||
        item?.album?.cover ||
        fallbackAlbum?.cover,
    );
    return {
      id: `deezer:${id}`,
      title,
      artist,
      album: String(item?.album?.title || fallbackAlbum?.title || "Single"),
      albumId: item?.album?.id ? String(item.album.id) : fallbackAlbum?.id,
      cover,
      duration: Math.round(Number(item?.duration || 0)),
      provider: "deezer",
      streamUrl: `/api/music/stream?provider=deezer&id=${encodeURIComponent(id)}`,
      isPreview: true,
    };
  }

  async function searchAudiusTracks(query: string): Promise<NormalizedMusicTrack[]> {
    for (const base of AUDIUS_DISCOVERY_BASES) {
      const data = await fetchJsonWithTimeout<{ data?: any[] }>(
        `${base}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=10&app_name=vesper`,
        4500,
      );
      if (data && Array.isArray(data.data) && data.data.length > 0) {
        return data.data
          .map((t): NormalizedMusicTrack | null => {
            const id = String(t?.id || "").trim();
            const title = String(t?.title || "").trim();
            if (!id || !title) return null;
            const artist = String(t?.user?.name || t?.user?.handle || "Independent Artist");
            const cover = safeHttpsImageUrl(
              t?.artwork?.["480x480"] || t?.artwork?.["150x150"] || t?.artwork?.["1000x1000"],
            );
            const duration = Math.round(Number(t?.duration || 0));
            return {
              id: `audius:${id}`,
              title,
              artist,
              album: String(t?.genre || "Single"),
              cover,
              duration: Number.isFinite(duration) ? duration : 0,
              provider: "audius",
              streamUrl: `/api/music/stream?provider=audius&id=${encodeURIComponent(id)}`,
            };
          })
          .filter((t): t is NormalizedMusicTrack => Boolean(t));
      }
    }
    return [];
  }

  async function searchCatalogMusic(query: string): Promise<{
    tracks: NormalizedMusicTrack[];
    albums: NormalizedMusicAlbum[];
  }> {
    const [deezerData, deezerAlbumsData, itunesData] = await Promise.all([
      fetchJsonWithTimeout<{ data?: any[] }>(
        `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=20`,
        4500,
      ),
      fetchJsonWithTimeout<{ data?: any[] }>(
        `https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=8`,
        4500,
      ),
      fetchJsonWithTimeout<{ results?: any[] }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=10`,
        4500,
      ),
    ]);

    const seen = new Set<string>();
    const tracks: NormalizedMusicTrack[] = [];

    if (deezerData && Array.isArray(deezerData.data)) {
      for (const item of deezerData.data) {
        const norm = normalizeDeezerTrack(item);
        if (!norm) continue;
        const dedupeKey = `${norm.title.toLowerCase()}::${norm.artist.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        tracks.push(norm);
      }
    }

    if (itunesData && Array.isArray(itunesData.results)) {
      for (const item of itunesData.results) {
        const id = String(item?.trackId || "").trim();
        const title = String(item?.trackName || "").trim();
        if (!id || !title) continue;
        const artist = String(item?.artistName || "Unknown Artist");
        const dedupeKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const rawArt = String(item?.artworkUrl100 || "").replace("100x100bb", "400x400bb");
        tracks.push({
          id: `itunes:${id}`,
          title,
          artist,
          album: String(item?.collectionName || "Single"),
          cover: safeHttpsImageUrl(rawArt),
          duration: Math.round(Number(item?.trackTimeMillis || 0) / 1000),
          provider: "itunes",
          streamUrl: safeHttpsImageUrl(item?.previewUrl),
          isPreview: true,
        });
      }
    }

    const albums: NormalizedMusicAlbum[] = [];
    if (deezerAlbumsData && Array.isArray(deezerAlbumsData.data)) {
      for (const a of deezerAlbumsData.data) {
        const id = String(a?.id || "").trim();
        const title = String(a?.title || "").trim();
        if (!id || !title) continue;
        albums.push({
          id,
          title,
          artist: String(a?.artist?.name || "Artist"),
          cover: safeHttpsImageUrl(a?.cover_big || a?.cover_medium || a?.cover),
          trackCount: typeof a?.nb_tracks === "number" ? a.nb_tracks : undefined,
        });
      }
    }

    return { tracks: tracks.slice(0, 24), albums: albums.slice(0, 8) };
  }

  app.get("/api/music/home", async (_req: Request, res: Response) => {
    if (musicHomeCache && Date.now() - musicHomeCache.at < MUSIC_CACHE_TTL_MS) {
      return res.json({
        tracks: musicHomeCache.tracks,
        albums: musicHomeCache.albums,
      });
    }

    try {
      const chart = await fetchJsonWithTimeout<{
        tracks?: { data?: any[] };
        albums?: { data?: any[] };
      }>("https://api.deezer.com/chart/0?limit=16", 5000);

      const tracks = (chart?.tracks?.data || [])
        .map((item) => normalizeDeezerTrack(item))
        .filter((t): t is NormalizedMusicTrack => Boolean(t));

      const albums: NormalizedMusicAlbum[] = (chart?.albums?.data || [])
        .map((a): NormalizedMusicAlbum | null => {
          const id = String(a?.id || "").trim();
          const title = String(a?.title || "").trim();
          if (!id || !title) return null;
          return {
            id,
            title,
            artist: String(a?.artist?.name || "Artist"),
            cover: safeHttpsImageUrl(a?.cover_big || a?.cover_medium || a?.cover),
            trackCount: typeof a?.nb_tracks === "number" ? a.nb_tracks : undefined,
          };
        })
        .filter((a): a is NormalizedMusicAlbum => Boolean(a));

      if (tracks.length > 0 || albums.length > 0) {
        musicHomeCache = { tracks, albums, at: Date.now() };
      }

      return res.json({ tracks, albums });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to load music charts";
      return res.status(502).json({ error: message });
    }
  });

  app.get("/api/music/album/:id", async (req: Request, res: Response) => {
    const id = String(req.params.id || "").trim();
    if (!/^\d{1,18}$/.test(id)) {
      return res.status(400).json({ error: "Invalid album ID" });
    }
    const albumData = await fetchJsonWithTimeout<any>(
      `https://api.deezer.com/album/${encodeURIComponent(id)}`,
      5000,
    );
    if (!albumData || albumData.error || !albumData.title) {
      return res.status(404).json({ error: "Album not found" });
    }
    const cover = safeHttpsImageUrl(
      albumData.cover_big || albumData.cover_medium || albumData.cover,
    );
    const album: NormalizedMusicAlbum = {
      id: String(albumData.id),
      title: String(albumData.title),
      artist: String(albumData.artist?.name || "Artist"),
      cover,
      trackCount: typeof albumData.nb_tracks === "number" ? albumData.nb_tracks : undefined,
    };
    const rawTracks = Array.isArray(albumData.tracks?.data) ? albumData.tracks.data : [];
    const tracks = rawTracks
      .map((item: any) =>
        normalizeDeezerTrack(item, { id: album.id, title: album.title, cover }),
      )
      .filter((t: NormalizedMusicTrack | null): t is NormalizedMusicTrack => Boolean(t));

    return res.json({ album, tracks });
  });

  app.get("/api/music/search", async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const query = rawQuery.slice(0, 120) || "today's top hits";
    const cacheKey = query.toLowerCase();

    const cached = musicSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < MUSIC_CACHE_TTL_MS) {
      return res.json({
        query,
        tracks: cached.tracks,
        albums: cached.albums,
      });
    }

    try {
      const [catalog, audiusTracks] = await Promise.all([
        searchCatalogMusic(query),
        searchAudiusTracks(query),
      ]);

      const merged: NormalizedMusicTrack[] = [];
      const seen = new Set<string>();
      for (const t of [...catalog.tracks, ...audiusTracks]) {
        const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(t);
      }

      const finalTracks = merged.slice(0, 30);
      if (musicSearchCache.size >= 80) {
        const oldest = musicSearchCache.keys().next().value;
        if (oldest) musicSearchCache.delete(oldest);
      }
      if (finalTracks.length > 0 || catalog.albums.length > 0) {
        musicSearchCache.set(cacheKey, {
          tracks: finalTracks,
          albums: catalog.albums,
          at: Date.now(),
        });
      }

      return res.json({
        query,
        tracks: finalTracks,
        albums: catalog.albums,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Music search failed";
      return res.status(502).json({ error: message });
    }
  });

  app.get("/api/music/stream", async (req: Request, res: Response) => {
    const provider = String(req.query.provider || "").trim().toLowerCase();
    const id = String(req.query.id || "").trim();
    if (!provider || !id || !/^[A-Za-z0-9_.:-]{1,80}$/.test(id)) {
      return res.status(400).json({ error: "Invalid track stream parameters" });
    }

    let targetStreamUrl = "";
    const fallbackMime = "audio/mpeg";

    if (provider === "audius") {
      targetStreamUrl = `${AUDIUS_DISCOVERY_BASES[0]}/v1/tracks/${encodeURIComponent(id)}/stream?app_name=vesper`;
    } else if (provider === "deezer") {
      const deezerTrack = await fetchJsonWithTimeout<{ preview?: string }>(
        `https://api.deezer.com/track/${encodeURIComponent(id)}`,
        4500,
      );
      if (deezerTrack?.preview && deezerTrack.preview.startsWith("https://")) {
        targetStreamUrl = deezerTrack.preview;
      }
    }

    if (!targetStreamUrl) {
      return res.status(404).json({ error: "Track audio stream unavailable" });
    }

    const ok = await streamUpstream(targetStreamUrl, req, res, fallbackMime);
    if (!ok && !res.headersSent) {
      return res.status(502).json({ error: "Unable to stream track audio" });
    }
  });

  app.get("/api/music/resolve-youtube", async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!rawQuery) {
      return res.status(400).json({ error: "Missing query" });
    }
    const query = `${rawQuery.slice(0, 120)} official audio`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const target = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
      const upstream = await fetch(target, {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        return res.status(502).json({ error: "YouTube audio lookup failed" });
      }
      const html = await upstream.text();
      const data = extractYtInitialDataJson(html);
      const parsed = data ? extractYouTubeSearchFromData(data) : { channels: [], items: [] };
      const best = parsed.items[0] || null;
      return res.json({ videoId: best?.id || null, title: best?.title || null });
    } catch {
      clearTimeout(timer);
      return res.status(502).json({ error: "YouTube audio lookup timed out" });
    }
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
        count:
          name === "All" ? hostedGames.length : categoryCounts.get(name) || 0,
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
            g.slug.replace(/-/g, " ").toLowerCase().includes(q),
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
      const message =
        error instanceof Error ? error.message : "Failed to load catalog";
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
        .filter(
          (g) =>
            !g.isExternal &&
            g.slug !== game.slug &&
            g.category === game.category,
        )
        .slice(0, 6);
      res.json({ game, related });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load game";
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

  // 2. Same-origin Game Assets CDN Proxy
  app.use(
    "/_assets_cdn",
    async (req: Request, res: Response, next: NextFunction) => {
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
    },
  );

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

  app.get("/assets/js/save-shim.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(CLEAN_SAVE_SHIM);
  });

  app.get("/assets/css/loader-ui.css", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/css; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(VESPER_LOADER_CSS);
  });

  app.use("/assets", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();

    if (isProduction && !IS_VERCEL) {
      const localDistAsset = path.join(distDir, "assets", rel);
      if (
        fs.existsSync(localDistAsset) &&
        fs.statSync(localDistAsset).isFile()
      ) {
        return next();
      }
    }

    const mime = getMimeType(rel);
    if (
      mime.startsWith("text/") ||
      mime.includes("javascript") ||
      mime.includes("json")
    ) {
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

  // Same-origin Flash Ruffle SWF Wrapper Player
  app.get("/api/flash-player", (req: Request, res: Response) => {
    const rawSrc = typeof req.query.src === "string" ? req.query.src.trim() : "";
    const rawTitle =
      typeof req.query.title === "string" ? req.query.title.trim().slice(0, 80) : "Flash Game";
    const allowedPrefix =
      rawSrc.startsWith("/_flash/") ||
      rawSrc.startsWith("/_ellieeet/") ||
      rawSrc.startsWith("/_chilibowl/") ||
      rawSrc.startsWith("/misc/");
    if (!allowedPrefix || rawSrc.includes("..") || /["'<>\\]/.test(rawSrc)) {
      return res.status(400).send("Invalid Flash game source.");
    }
    const safeTitle = rawTitle
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const safeJsonSrc = JSON.stringify(rawSrc);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    html, body, #stage { margin: 0; padding: 0; width: 100%; height: 100%; background: #09080f; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    ruffle-player, ruffle-embed { width: 100% !important; height: 100% !important; display: block; }
  </style>
  <script src="/assets/js/save-shim.js"></script>
</head>
<body>
  <div id="stage"></div>
  <script src="https://cdn.jsdelivr.net/npm/@ruffle-rs/ruffle"></script>
  <script>
    window.RufflePlayer = window.RufflePlayer || {};
    window.RufflePlayer.config = { autoplay: "on", unmuteOverlay: "hidden", backgroundColor: "#09080f", letterbox: "on" };
    window.addEventListener("load", function () {
      var ruffle = window.RufflePlayer.newest();
      var player = ruffle.createPlayer();
      document.getElementById("stage").appendChild(player);
      player.load(${safeJsonSrc});
    });
  </script>
</body>
</html>`);
  });

  // Helper to serve repo HTML or stream assets from jsDelivr + raw.githubusercontent mirrors
  async function serveRepoProxyAsset(
    repoSlug: string,
    branch: string,
    relPath: string,
    req: Request,
    res: Response,
    htmlTransform?: (html: string) => string,
  ): Promise<boolean> {
    const cleanRel = relPath.replace(/^\/+/, "");
    const mirrors = [
      `https://cdn.jsdelivr.net/gh/${repoSlug}@${branch}/${cleanRel}`,
      `https://fastly.jsdelivr.net/gh/${repoSlug}@${branch}/${cleanRel}`,
      `https://gcore.jsdelivr.net/gh/${repoSlug}@${branch}/${cleanRel}`,
      `https://raw.githubusercontent.com/${repoSlug}/${branch}/${cleanRel}`,
    ];
    const isHtml = /\.html?$/i.test(cleanRel);
    if (isHtml) {
      for (const mirrorUrl of mirrors) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          const upstream = await fetch(mirrorUrl, { signal: controller.signal });
          clearTimeout(timer);
          if (!upstream.ok) continue;
          const body = await upstream.text();
          const finalHtml = rewriteGameHtml(htmlTransform ? htmlTransform(body) : body);
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Cache-Control", "public, max-age=600");
          res.status(200).send(finalHtml);
          return true;
        } catch {
          clearTimeout(timer);
        }
      }
      return false;
    }

    const mime = getMimeType(cleanRel);
    for (const mirrorUrl of mirrors) {
      const ok = await streamUpstream(mirrorUrl, req, res, mime);
      if (ok) return true;
      if (res.headersSent) return true;
    }
    return false;
  }

  // 3b. CBGamesdev/chilibowlflash Game Proxy
  app.use("/_chilibowl", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    if (rel.endsWith("/")) rel += "index.html";
    if (!path.extname(rel)) rel += "/index.html";
    if (rel.endsWith("ruffle.js")) {
      return res.redirect(302, "https://cdn.jsdelivr.net/npm/@ruffle-rs/ruffle");
    }

    const ok = await serveRepoProxyAsset("CBGamesdev/chilibowlflash", "main", rel, req, res, (html) =>
      html.replace(/<script\b[^>]*googlesyndication[^>]*>[\s\S]*?<\/script>/gi, ""),
    );
    if (!ok && !res.headersSent) next();
  });

  // 3d. Steve-Tech/Offline-Flash-Games SWF Proxy
  app.use("/_flash", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const ok = await serveRepoProxyAsset(
      "Steve-Tech/Offline-Flash-Games",
      "master",
      `flash/games/${rel}`,
      req,
      res,
    );
    if (!ok && !res.headersSent) next();
  });

  // 3e. ellieeet123/ellieeet123.github.io Proxy
  app.use("/_ellieeet", async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const rel = req.path.replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const ok = await serveRepoProxyAsset("ellieeet123/ellieeet123.github.io", "main", rel, req, res);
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
      const htmlAsset = await fetchRepoText(
        `misc/${rel}`,
        "text/html; charset=utf-8",
      );
      if (!htmlAsset) {
        return res.status(404).send("Game entry not found.");
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=600");
      return res.status(200).send(rewriteGameHtml(htmlAsset.body));
    }

    const mime = getMimeType(rel);
    const cdnMirrors = [
      `${ASSETS_CDN_BASE}${rel}`,
      `https://fastly.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/${rel}`,
      `https://gcore.jsdelivr.net/gh/55gms/assets@613e64206592aeed6abb31dac727edbc99fd263e/misc/${rel}`,
      `https://raw.githubusercontent.com/55gms/assets/613e64206592aeed6abb31dac727edbc99fd263e/misc/${rel}`,
      `${REPO_RAW_BASE}/misc/${rel}`,
    ];
    for (const mirrorUrl of cdnMirrors) {
      const ok = await streamUpstream(mirrorUrl, req, res, mime);
      if (ok) return;
      if (res.headersSent) return;
    }
    if (!res.headersSent) next();
  });

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const message =
        err instanceof Error ? err.message : "Internal server error";
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    },
  );

  return app;
}

const app = createApp();
export default app;
