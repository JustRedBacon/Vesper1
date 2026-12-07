export type GameSource =
  | "modded"
  | "55gms"
  | "gn-math"
  | "seraph"
  | "tglsc"
  | "flash";

export interface Raw55GmsEntry {
  name: string;
  url?: string;
  image: string;
  preview?: string;
  author?: string;
  usesProxy?: boolean;
}

export interface NormalizedGame {
  slug: string;
  name: string;
  author: string;
  category: string;
  source: GameSource;
  isModded?: boolean;
  modBadge?: string;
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

export interface CustomGameEntry {
  slug: string;
  name: string;
  author: string;
  category: string;
  source?: GameSource;
  isModded?: boolean;
  modBadge?: string;
  image: string;
  preview?: string;
  playUrl: string;
  proxyUrl?: string;
  folder: string;
  featured?: boolean;
  isExternal?: boolean;
  externalUrl?: string;
}

export interface FlashGameEntry {
  file: string;
  name: string;
}

export const ORDERED_GAME_CATEGORIES = [
  "All",
  "Action & Arcade",
  "Platformer & Runner",
  "Racing & Driving",
  "Sports",
  "Puzzle & Strategy",
  "Shooter & Combat",
  "Simulation & Idle",
] as const;

export const ORDERED_GAME_SOURCES: Array<{ id: GameSource; label: string }> = [
  { id: "modded", label: "Modded" },
  { id: "55gms", label: "55GMS" },
  { id: "gn-math", label: "gn-math" },
  { id: "seraph", label: "Seraph" },
  { id: "tglsc", label: "TGLSC" },
  { id: "flash", label: "Flash" },
];
