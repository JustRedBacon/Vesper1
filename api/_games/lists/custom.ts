import type { CustomGameEntry } from "../types.ts";

/**
 * Custom, modded, and proxy-launched games managed directly inside Vesper.
 * Modded games appear in their own dedicated "Modded" section in the Games browser.
 */
export const CUSTOM_GAMES: CustomGameEntry[] = [
  {
    slug: "monkey-mart-mod",
    name: "Monkey Mart (Infinite Money)",
    author: "TinyDobbins · Vesper Mod",
    category: "Simulation & Idle",
    source: "modded",
    isModded: true,
    modBadge: "Infinite Money",
    image:
      "/api/game-cover/monkey-mart-mod.svg?t=Monkey%20Mart%20%E2%88%9E&c=Infinite%20Money%20Mod&b=MOD",
    playUrl: "/misc/monkey-mart-mod/index.html",
    folder: "monkey-mart-mod",
    featured: true,
    isExternal: false,
  },
  {
    slug: "nowgg-fun",
    name: "nowgg.fun",
    author: "Frogie's Arcade",
    category: "Action & Arcade",
    source: "modded",
    isModded: true,
    modBadge: "Cloud Proxy",
    image: `/api/proxy?url=${encodeURIComponent("https://nowgg.fun/img/logo.png")}`,
    playUrl: "",
    proxyUrl: "https://nowgg.fun/",
    folder: "nowgg-fun",
    featured: true,
    isExternal: false,
  },
];
