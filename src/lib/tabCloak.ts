export type CloakPresetId =
  | 'none'
  | 'docs'
  | 'classroom'
  | 'drive'
  | 'canvas'
  | 'khan'
  | 'custom';

export interface CloakSettings {
  preset: CloakPresetId;
  customTitle: string;
  customIcon: string;
  panicKey: string;
  panicUrl: string;
}

export const CLOAK_SETTINGS_KEY = 'vesper.cloak.v1';

export const DEFAULT_CLOAK_SETTINGS: CloakSettings = {
  preset: 'none',
  customTitle: '',
  customIcon: '',
  panicKey: '`',
  panicUrl: 'https://docs.google.com',
};

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export interface CloakPresetMeta {
  id: CloakPresetId;
  label: string;
  title: string;
  iconDataUrl: string;
}

export const CLOAK_PRESETS: Record<Exclude<CloakPresetId, 'custom'>, CloakPresetMeta> = {
  none: {
    id: 'none',
    label: 'Vesper V2 (Default)',
    title: 'Vesper',
    iconDataUrl: svgToDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#171525"/><path d="M9 10l7 13 7-13" fill="none" stroke="#a78bfa" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ),
  },
  docs: {
    id: 'docs',
    label: 'Google Docs',
    title: 'Untitled document - Google Docs',
    iconDataUrl: svgToDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M7 3h12l6 6v20a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="#4285F4"/><path d="M19 3v6h6z" fill="#A1C2FA"/><path d="M10 14h12v2H10zm0 4h12v2H10zm0 4h8v2h-8z" fill="#fff"/></svg>',
    ),
  },
  classroom: {
    id: 'classroom',
    label: 'Google Classroom',
    title: 'Home - Classroom',
    iconDataUrl: svgToDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="4" width="28" height="24" rx="3" fill="#0F9D58"/><rect x="5" y="7" width="22" height="17" rx="1.5" fill="#188038"/><circle cx="16" cy="13.5" r="2.7" fill="#F4B400"/><path d="M11 20.5c0-2.4 2.2-3.8 5-3.8s5 1.4 5 3.8" fill="#F4B400"/></svg>',
    ),
  },
  drive: {
    id: 'drive',
    label: 'Google Drive',
    title: 'My Drive - Google Drive',
    iconDataUrl: svgToDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M11 4h10l8 14H19z" fill="#FBBC04"/><path d="M3 18l5 9h16l5-9H3z" fill="#4285F4"/><path d="M11 4L3 18l5 9 8-14z" fill="#0F9D58"/></svg>',
    ),
  },
  canvas: {
    id: 'canvas',
    label: 'Canvas',
    title: 'Dashboard',
    iconDataUrl: svgToDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#E13F2B"/><circle cx="16" cy="7" r="2.3" fill="#fff"/><circle cx="16" cy="25" r="2.3" fill="#fff"/><circle cx="7" cy="16" r="2.3" fill="#fff"/><circle cx="25" cy="16" r="2.3" fill="#fff"/><circle cx="9.6" cy="9.6" r="2" fill="#fff"/><circle cx="22.4" cy="22.4" r="2" fill="#fff"/><circle cx="22.4" cy="9.6" r="2" fill="#fff"/><circle cx="9.6" cy="22.4" r="2" fill="#fff"/></svg>',
    ),
  },
  khan: {
    id: 'khan',
    label: 'Khan Academy',
    title: 'Khan Academy | Courses, Lessons & Practice',
    iconDataUrl: svgToDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#14BF96"/><path d="M16 6c-4 3-7 7-7 12 0 4 3 7 7 8 4-1 7-4 7-8 0-5-3-9-7-12z" fill="#fff"/><circle cx="16" cy="13" r="2.2" fill="#14BF96"/></svg>',
    ),
  },
};

export function loadCloakSettings(): CloakSettings {
  try {
    const raw = localStorage.getItem(CLOAK_SETTINGS_KEY);
    if (!raw) return DEFAULT_CLOAK_SETTINGS;
    return { ...DEFAULT_CLOAK_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CLOAK_SETTINGS;
  }
}

export function saveCloakSettings(settings: CloakSettings) {
  try {
    localStorage.setItem(CLOAK_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

function setDocumentFavicon(iconHref: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  if (iconHref && /^https?:|^data:image\//i.test(iconHref)) {
    link.href = iconHref;
  } else {
    link.href = CLOAK_PRESETS.none.iconDataUrl;
  }
}

export function applyTabCloak(settings: CloakSettings) {
  if (typeof document === 'undefined') return;
  if (settings.preset === 'custom') {
    document.title = settings.customTitle.trim() || 'Untitled document - Google Docs';
    setDocumentFavicon(
      settings.customIcon.trim() || CLOAK_PRESETS.docs.iconDataUrl,
    );
    return;
  }
  const meta = CLOAK_PRESETS[settings.preset] || CLOAK_PRESETS.none;
  document.title = meta.title;
  setDocumentFavicon(meta.iconDataUrl);
}

export function openAboutBlankCloak(): boolean {
  try {
    const win = window.open('about:blank', '_blank');
    if (!win) return false;
    const doc = win.document;
    const presetMeta = CLOAK_PRESETS.docs;
    doc.open();
    doc.write(`<!doctype html><html><head><title>${presetMeta.title}</title><link rel="icon" href="${presetMeta.iconDataUrl}" /></head><body style="margin:0;padding:0;overflow:hidden;background:#0e0d18;"><iframe src="${window.location.href}" style="border:none;width:100vw;height:100vh;display:block;"></iframe></body></html>`);
    doc.close();
    return true;
  } catch {
    return false;
  }
}
