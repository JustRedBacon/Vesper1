export type BackdropStyle = 'halftone' | 'orbital' | 'aurora' | 'minimal';
export type BackdropPalette = 'vesper' | 'indigo' | 'rose' | 'emerald' | 'amber';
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

export interface PaletteConfig {
  id: BackdropPalette;
  label: string;
  stops: [string, string, string];
  dotRgb: [number, number, number];
  glowRgb: [number, number, number];
  swatch: string;
}

export const PALETTE_CONFIGS: Record<BackdropPalette, PaletteConfig> = {
  vesper: {
    id: 'vesper',
    label: 'Vesper Violet',
    stops: ['#221f35', '#171525', '#100f1a'],
    dotRgb: [214, 206, 245],
    glowRgb: [167, 139, 250],
    swatch: '#a78bfa',
  },
  indigo: {
    id: 'indigo',
    label: 'Midnight Blue',
    stops: ['#192544', '#121931', '#0c101f'],
    dotRgb: [190, 214, 255],
    glowRgb: [96, 165, 250],
    swatch: '#60a5fa',
  },
  rose: {
    id: 'rose',
    label: 'Obsidian Rose',
    stops: ['#351d2e', '#22131f', '#130b12'],
    dotRgb: [246, 198, 224],
    glowRgb: [244, 114, 182],
    swatch: '#f472b6',
  },
  emerald: {
    id: 'emerald',
    label: 'Deep Jade',
    stops: ['#142d2a', '#0f201e', '#091413'],
    dotRgb: [178, 238, 216],
    glowRgb: [52, 211, 153],
    swatch: '#34d399',
  },
  amber: {
    id: 'amber',
    label: 'Warm Dusk',
    stops: ['#302218', '#1f1611', '#130e0b'],
    dotRgb: [246, 216, 180],
    glowRgb: [251, 191, 36],
    swatch: '#fbbf24',
  },
};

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
