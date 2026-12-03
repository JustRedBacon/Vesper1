import type { CustomGameEntry } from "../types.ts";

/**
 * Custom & proxy-launched games managed directly inside Vesper.
 * Add or remove entries here without touching the main catalog loader.
 */
export const CUSTOM_GAMES: CustomGameEntry[] = [
  {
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
  },
];
