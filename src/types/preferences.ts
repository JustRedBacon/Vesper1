export type BackdropStyle = 'halftone' | 'orbital' | 'aurora' | 'minimal';
export type ColorBackdropPalette = 'vesper' | 'indigo' | 'rose' | 'emerald' | 'amber';
export type CharacterBackdropPalette = 'mario' | 'sonic' | 'link' | 'kirby' | 'pacman';
export type BackdropPalette = ColorBackdropPalette | CharacterBackdropPalette;
export type BackdropSpeed = 'off' | 'slow' | 'normal' | 'lively';
export type BackdropDensity = 'sparse' | 'balanced' | 'dense';
export type BackdropIntensity = 'subtle' | 'balanced' | 'vivid';

export interface BackgroundSettings {
  style: BackdropStyle;
  palette: BackdropPalette;
  speed: BackdropSpeed;
  density: BackdropDensity;
  intensity: BackdropIntensity;
  vignette: boolean;
}

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  style: 'halftone',
  palette: 'vesper',
  speed: 'normal',
  density: 'balanced',
  intensity: 'balanced',
  vignette: true,
};

export interface CharacterThemeMeta {
  name: string;
  tagline: string;
  secondaryColor: string;
}

export interface PaletteConfig {
  id: BackdropPalette;
  label: string;
  stops: [string, string, string];
  surfaceRgb: [number, number, number];
  dotRgb: [number, number, number];
  glowRgb: [number, number, number];
  swatch: string;
  character?: CharacterThemeMeta;
}

export const COLOR_PALETTE_IDS: ColorBackdropPalette[] = [
  'vesper',
  'indigo',
  'rose',
  'emerald',
  'amber',
];

export const CHARACTER_PALETTE_IDS: CharacterBackdropPalette[] = [
  'mario',
  'sonic',
  'link',
  'kirby',
  'pacman',
];

export function isCharacterPalette(palette: BackdropPalette): palette is CharacterBackdropPalette {
  return (CHARACTER_PALETTE_IDS as string[]).includes(palette);
}

export const PALETTE_CONFIGS: Record<BackdropPalette, PaletteConfig> = {
  vesper: {
    id: 'vesper',
    label: 'Vesper Violet',
    stops: ['#221f35', '#171525', '#100f1a'],
    surfaceRgb: [24, 22, 38],
    dotRgb: [214, 206, 245],
    glowRgb: [167, 139, 250],
    swatch: '#a78bfa',
  },
  indigo: {
    id: 'indigo',
    label: 'Midnight Blue',
    stops: ['#192544', '#121931', '#0c101f'],
    surfaceRgb: [18, 25, 48],
    dotRgb: [190, 214, 255],
    glowRgb: [96, 165, 250],
    swatch: '#60a5fa',
  },
  rose: {
    id: 'rose',
    label: 'Obsidian Rose',
    stops: ['#351d2e', '#22131f', '#130b12'],
    surfaceRgb: [34, 19, 31],
    dotRgb: [246, 198, 224],
    glowRgb: [244, 114, 182],
    swatch: '#f472b6',
  },
  emerald: {
    id: 'emerald',
    label: 'Deep Jade',
    stops: ['#142d2a', '#0f201e', '#091413'],
    surfaceRgb: [15, 32, 30],
    dotRgb: [178, 238, 216],
    glowRgb: [52, 211, 153],
    swatch: '#34d399',
  },
  amber: {
    id: 'amber',
    label: 'Warm Dusk',
    stops: ['#302218', '#1f1611', '#130e0b'],
    surfaceRgb: [31, 22, 17],
    dotRgb: [246, 216, 180],
    glowRgb: [251, 191, 36],
    swatch: '#fbbf24',
  },
  mario: {
    id: 'mario',
    label: 'Super Mario',
    stops: ['#3a1820', '#231018', '#130910'],
    surfaceRgb: [35, 16, 24],
    dotRgb: [255, 214, 198],
    glowRgb: [239, 68, 68],
    swatch: '#ef4444',
    character: {
      name: 'Super Mario',
      tagline: 'Mushroom Kingdom Red & Gold',
      secondaryColor: '#facc15',
    },
  },
  sonic: {
    id: 'sonic',
    label: 'Sonic',
    stops: ['#162b54', '#0f1d3b', '#081024'],
    surfaceRgb: [15, 29, 59],
    dotRgb: [186, 226, 255],
    glowRgb: [56, 189, 248],
    swatch: '#38bdf8',
    character: {
      name: 'Sonic',
      tagline: 'Green Hill Cobalt & Ring Gold',
      secondaryColor: '#fbbf24',
    },
  },
  link: {
    id: 'link',
    label: 'Link',
    stops: ['#173324', '#102219', '#09140f'],
    surfaceRgb: [16, 34, 25],
    dotRgb: [198, 242, 206],
    glowRgb: [52, 211, 153],
    swatch: '#22c55e',
    character: {
      name: 'Link',
      tagline: 'Hyrule Emerald & Triforce Gold',
      secondaryColor: '#eab308',
    },
  },
  kirby: {
    id: 'kirby',
    label: 'Kirby',
    stops: ['#3b1b34', '#261224', '#150a15'],
    surfaceRgb: [38, 18, 36],
    dotRgb: [255, 208, 232],
    glowRgb: [244, 114, 182],
    swatch: '#f472b6',
    character: {
      name: 'Kirby',
      tagline: 'Dream Land Rose & Warp Star',
      secondaryColor: '#fde047',
    },
  },
  pacman: {
    id: 'pacman',
    label: 'Pac-Man',
    stops: ['#222048', '#151432', '#0b0a1c'],
    surfaceRgb: [21, 20, 50],
    dotRgb: [254, 238, 168],
    glowRgb: [250, 204, 21],
    swatch: '#facc15',
    character: {
      name: 'Pac-Man',
      tagline: 'Arcade Cabinet Yellow & Neon Blue',
      secondaryColor: '#38bdf8',
    },
  },
};

export function applyThemePalette(paletteId: BackdropPalette) {
  if (typeof document === 'undefined') return;
  const pal = PALETTE_CONFIGS[paletteId] || PALETTE_CONFIGS.vesper;
  const root = document.documentElement;
  root.dataset.palette = pal.id;
  root.style.setProperty('--vesper-bg-top', pal.stops[0]);
  root.style.setProperty('--vesper-bg-mid', pal.stops[1]);
  root.style.setProperty('--vesper-bg-deep', pal.stops[2]);
  root.style.setProperty('--vesper-surface-rgb', pal.surfaceRgb.join(' '));
  root.style.setProperty('--vesper-dot-rgb', pal.dotRgb.join(' '));
  root.style.setProperty('--vesper-glow-rgb', pal.glowRgb.join(' '));
  root.style.setProperty('--vesper-accent', pal.swatch);
}

export type ProxyTransportMode = 'auto' | 'epoxy' | 'http';
export type SearchEngineId = 'duckduckgo' | 'wikipedia' | 'bing' | 'brave';

export interface ProxySettings {
  mode: ProxyTransportMode;
  wispUrl: string;
  searchEngine: SearchEngineId;
}

export const DEFAULT_PROXY_SETTINGS: ProxySettings = {
  mode: 'auto',
  wispUrl: '',
  searchEngine: 'duckduckgo',
};

export type PerformanceMode = 'auto' | 'lite' | 'standard';
export const DEFAULT_PERFORMANCE_MODE: PerformanceMode = 'auto';

