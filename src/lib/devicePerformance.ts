import type { PerformanceMode } from '../types/preferences';

export interface PerformanceProfile {
  mode: PerformanceMode;
  detectedLowEnd: boolean;
  isLowEnd: boolean;
  maxResidentGameTabs: number;
  suspendInactiveMediaTabs: boolean;
  canvasFpsCap: number;
  maxCanvasDpr: number;
  disableBackdropBlur: boolean;
  disableCardMotion: boolean;
}

export function detectLowEndDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return true;
    }

    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };

    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4) {
      return true;
    }

    if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4) {
      return true;
    }

    if (nav.connection?.saveData) {
      return true;
    }

    const ua = navigator.userAgent || '';
    const isTouchTabletOrPhone =
      /(iPad|iPhone|iPod|Android|Mobile)/i.test(ua) ||
      (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);

    if (isTouchTabletOrPhone) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function resolvePerformanceProfile(mode: PerformanceMode): PerformanceProfile {
  const detectedLowEnd = detectLowEndDevice();
  const isLowEnd = mode === 'lite' ? true : mode === 'standard' ? false : detectedLowEnd;

  if (isLowEnd) {
    return {
      mode,
      detectedLowEnd,
      isLowEnd: true,
      maxResidentGameTabs: 1,
      suspendInactiveMediaTabs: true,
      canvasFpsCap: 20,
      maxCanvasDpr: 1,
      disableBackdropBlur: true,
      disableCardMotion: true,
    };
  }

  return {
    mode,
    detectedLowEnd,
    isLowEnd: false,
    maxResidentGameTabs: 2,
    suspendInactiveMediaTabs: false,
    canvasFpsCap: 30,
    maxCanvasDpr: 1.5,
    disableBackdropBlur: false,
    disableCardMotion: false,
  };
}

export function applyPerformanceClass(isLowEnd: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('vesper-lite', isLowEnd);
}
