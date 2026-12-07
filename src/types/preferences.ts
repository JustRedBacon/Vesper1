export type BackdropStyle = 'halftone' | 'orbital' | 'aurora' | 'mesh' | 'grid' | 'minimal';
export type ColorBackdropPalette =
  | 'vesper'
  | 'fern'
  | 'sumi'
  | 'indigo'
  | 'slate'
  | 'rose'
  | 'emerald'
  | 'crimson'
  | 'amber';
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
  style: 'mesh',
  palette: 'fern',
  speed: 'slow',
  density: 'balanced',
  intensity: 'balanced',
  vignette: true,
};

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  settings: BackgroundSettings;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'fern-obsidian',
    name: 'Fern Obsidian',
    description: 'Deep carbon emerald with soft mint glow',
    settings: {
      style: 'mesh',
      palette: 'fern',
      speed: 'slow',
      density: 'balanced',
      intensity: 'balanced',
      vignette: true,
    },
  },
  {
    id: 'sumi-oled',
    name: 'Sumi Carbon',
    description: 'Pitch-clean OLED black with lavender accent',
    settings: {
      style: 'grid',
      palette: 'sumi',
      speed: 'slow',
      density: 'sparse',
      intensity: 'subtle',
      vignette: true,
    },
  },
  {
    id: 'vesper-classic',
    name: 'Vesper Violet',
    description: 'Signature halftone waves in twilight violet',
    settings: {
      style: 'halftone',
      palette: 'vesper',
      speed: 'normal',
      density: 'balanced',
      intensity: 'balanced',
      vignette: true,
    },
  },
  {
    id: 'midnight-aurora',
    name: 'Midnight Aurora',
    description: 'Drifting northern lights over deep indigo',
    settings: {
      style: 'aurora',
      palette: 'indigo',
      speed: 'slow',
      density: 'balanced',
      intensity: 'vivid',
      vignette: true,
    },
  },
  {
    id: 'ocean-slate',
    name: 'Ocean Slate',
    description: 'Cool architectural cyan grid for focus',
    settings: {
      style: 'orbital',
      palette: 'slate',
      speed: 'slow',
      density: 'sparse',
      intensity: 'balanced',
      vignette: true,
    },
  },
  {
    id: 'crimson-studio',
    name: 'Crimson Void',
    description: 'Dark ruby studio mesh with high contrast',
    settings: {
      style: 'mesh',
      palette: 'crimson',
      speed: 'normal',
      density: 'balanced',
      intensity: 'balanced',
      vignette: true,
    },
  },
  {
    id: 'pure-minimal',
    name: 'Battery Clean',
    description: 'Static gradient for zero GPU overhead',
    settings: {
      style: 'minimal',
      palette: 'sumi',
      speed: 'off',
      density: 'sparse',
      intensity: 'subtle',
      vignette: false,
    },
  },
];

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
  'fern',
  'sumi',
  'vesper',
  'indigo',
  'slate',
  'emerald',
  'rose',
  'crimson',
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
  fern: {
    id: 'fern',
    label: 'Fern Obsidian',
    stops: ['#0d1c15', '#08110c', '#040806'],
    surfaceRgb: [13, 24, 18],
    dotRgb: [187, 247, 208],
    glowRgb: [134, 239, 172],
    swatch: '#86efac',
  },
  sumi: {
    id: 'sumi',
    label: 'Sumi Carbon',
    stops: ['#121218', '#0a0a0e', '#050507'],
    surfaceRgb: [16, 16, 22],
    dotRgb: [212, 204, 248],
    glowRgb: [167, 139, 250],
    swatch: '#a78bfa',
  },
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
  slate: {
    id: 'slate',
    label: 'Ocean Slate',
    stops: ['#10242c', '#0b181f', '#060d12'],
    surfaceRgb: [14, 28, 35],
    dotRgb: [165, 243, 252],
    glowRgb: [34, 211, 238],
    swatch: '#22d3ee',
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
  crimson: {
    id: 'crimson',
    label: 'Crimson Void',
    stops: ['#2a1218', '#190b0f', '#0d0608'],
    surfaceRgb: [28, 13, 18],
    dotRgb: [254, 205, 211],
    glowRgb: [251, 113, 133],
    swatch: '#fb7185',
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
  const pal = PALETTE_CONFIGS[paletteId] || PALETTE_CONFIGS.fern;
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
