import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { HalftoneWaveCanvas } from './components/HalftoneWaveCanvas';
import { CharacterThemeLayer } from './components/CharacterThemeLayer';
import { LoadingScreen, type SplashPhase } from './components/LoadingScreen';
import { TopTabBar, type WorkspaceTab } from './components/TopTabBar';
import { BottomDock, type DockSection } from './components/BottomDock';
import { HomeStage } from './components/HomeStage';
import { GamesBrowserView } from './components/GamesBrowserView';
import { GameTabPlayer } from './components/GameTabPlayer';
import { ProxyBrowserView } from './components/ProxyBrowserView';
import { YouTubeBrowserView } from './components/YouTubeBrowserView';
import { MusicBrowserView } from './components/MusicBrowserView';
import { AIBrowserView } from './components/AIBrowserView';
import { ChatBrowserView } from './components/ChatBrowserView';
import { PlayablesView } from './components/PlayablesView';
import { SettingsView } from './components/SettingsView';
import { BugFixesView } from './components/BugFixesView';
import { WelcomeModal } from './components/WelcomeModal';
import { AccountModal } from './components/AccountModal';
import { UpdateLogsModal } from './components/UpdateLogsModal';
import {
  AuthProvider,
  useVesperAuth,
  WorkspaceErrorBoundary,
} from './lib/AuthContext';
import { resolveInputToUrl } from './lib/epoxyProxy';
import { requestPersistentGameStorage } from './lib/gameSaves';
import {
  applyTabCloak,
  loadCloakSettings,
  saveCloakSettings,
  type CloakSettings,
} from './lib/tabCloak';
import {
  applyPerformanceClass,
  resolvePerformanceProfile,
} from './lib/devicePerformance';
import type { GameCategory, GameItem, GamesApiResponse, SourceCount } from './types/game';
import {
  applyThemePalette,
  DEFAULT_BACKGROUND_SETTINGS,
  DEFAULT_PERFORMANCE_MODE,
  DEFAULT_PROXY_SETTINGS,
  type BackgroundSettings,
  type PerformanceMode,
  type ProxySettings,
} from './types/preferences';

const FAVORITES_KEY = 'quasar.arcade.favorites.v1';
const RECENT_KEY = 'quasar.arcade.recent.v1';
const PINS_KEY = 'quasar.arcade.pins.v1';
const NAME_KEY = 'quasar.arcade.userName.v1';
const ONBOARDED_KEY = 'quasar.arcade.onboarded.v1';
const CLOCK_24H_KEY = 'quasar.arcade.clock24h.v1';
const WAVE_ANIM_KEY = 'quasar.arcade.waveAnim.v1';
const BG_SETTINGS_KEY = 'vesper.background.v1';
const PROXY_SETTINGS_KEY = 'vesper.proxy.v1';
const PERF_MODE_KEY = 'vesper.performance.v1';
const SESSION_TABS_KEY = 'vesper.session.tabs.v1';
const SESSION_ACTIVE_TAB_KEY = 'vesper.session.activeTab.v1';

const DEFAULT_PINS = ['slope', '2048', 'retro-bowl', 'monkey-mart', 'polytrack'];
const DEFAULT_TABS: WorkspaceTab[] = [{ id: 'home-1', title: 'New tab', kind: 'home' }];
const VALID_TAB_KINDS = new Set<WorkspaceTab['kind']>([
  'home',
  'games',
  'playables',
  'favorites',
  'recent',
  'music',
  'youtube',
  'ai',
  'chat',
  'proxy',
  'settings',
  'bugfixes',
  'game',
]);

function readSessionTabs(): { tabs: WorkspaceTab[]; activeTabId: string; restored: boolean } {
  try {
    const rawTabs = sessionStorage.getItem(SESSION_TABS_KEY);
    if (!rawTabs) {
      return { tabs: DEFAULT_TABS, activeTabId: DEFAULT_TABS[0].id, restored: false };
    }
    const parsed = JSON.parse(rawTabs);
    if (!Array.isArray(parsed)) {
      return { tabs: DEFAULT_TABS, activeTabId: DEFAULT_TABS[0].id, restored: false };
    }
    const validTabs = parsed.filter((item): item is WorkspaceTab => {
      if (!item || typeof item !== 'object') return false;
      const t = item as Partial<WorkspaceTab>;
      if (typeof t.id !== 'string' || !t.id.trim()) return false;
      if (typeof t.title !== 'string' || !t.title.trim()) return false;
      if (!t.kind || !VALID_TAB_KINDS.has(t.kind)) return false;
      if (t.kind === 'game' && (typeof t.gameSlug !== 'string' || !t.gameSlug.trim())) {
        return false;
      }
      return true;
    });
    if (validTabs.length === 0) {
      return { tabs: DEFAULT_TABS, activeTabId: DEFAULT_TABS[0].id, restored: false };
    }
    const savedActive = sessionStorage.getItem(SESSION_ACTIVE_TAB_KEY) || '';
    const activeTabId = validTabs.some((t) => t.id === savedActive)
      ? savedActive
      : validTabs[0].id;
    const restoredNonHome =
      validTabs.some((t) => t.kind !== 'home') || activeTabId !== DEFAULT_TABS[0].id;
    return { tabs: validTabs, activeTabId, restored: restoredNonHome };
  } catch {
    return { tabs: DEFAULT_TABS, activeTabId: DEFAULT_TABS[0].id, restored: false };
  }
}

function readStringArray(
  key: string,
  legacyKey: string,
  fallback: string[],
): string[] {
  try {
    const raw = localStorage.getItem(key) || localStorage.getItem(legacyKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : fallback;
  } catch {
    return fallback;
  }
}

function writeStringArray(key: string, val: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

function readLegacyString(key: string, legacyKey: string): string {
  return localStorage.getItem(key) || localStorage.getItem(legacyKey) || '';
}

function VesperWorkspace() {
  const {
    profile,
    accountModalOpen,
    openAccountModal,
    closeAccountModal,
  } = useVesperAuth();

  const [games, setGames] = useState<GameItem[]>([]);
  const [categories, setCategories] = useState<{ name: GameCategory; count: number }[]>([]);
  const [sources, setSources] = useState<SourceCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [initialSession] = useState(() => readSessionTabs());
  const [splashPhase, setSplashPhase] = useState<SplashPhase>(() => {
    const hasQueryGame = new URLSearchParams(window.location.search).has('game');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return hasQueryGame || reduced || initialSession.restored ? 'done' : 'loading';
  });
  const [minSplashTimeElapsed, setMinSplashTimeElapsed] = useState(
    () => splashPhase === 'done',
  );
  const [splashProgress, setSplashProgress] = useState(14);

  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => initialSession.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(() => initialSession.activeTabId);
  const [catalogSearchSeed, setCatalogSearchSeed] = useState('');

  const [favorites, setFavorites] = useState<string[]>(() =>
    readStringArray(FAVORITES_KEY, '55gms.arcade.favorites.v1', []),
  );
  const [recentSlugs, setRecentSlugs] = useState<string[]>(() =>
    readStringArray(RECENT_KEY, '55gms.arcade.recent.v1', []),
  );
  const [pinnedSlugs, setPinnedSlugs] = useState<string[]>(() =>
    readStringArray(PINS_KEY, '55gms.arcade.pins.v1', DEFAULT_PINS),
  );

  const [userName, setUserName] = useState<string>(() =>
    readLegacyString(NAME_KEY, '55gms.arcade.userName.v1'),
  );
  const [showWelcome, setShowWelcome] = useState<boolean>(
    () =>
      !localStorage.getItem(ONBOARDED_KEY) &&
      !localStorage.getItem('55gms.arcade.onboarded.v1'),
  );
  const [use24Hour, setUse24Hour] = useState<boolean>(
    () =>
      (localStorage.getItem(CLOCK_24H_KEY) ??
        localStorage.getItem('55gms.arcade.clock24h.v1')) !== 'false',
  );
  const [backgroundSettings, setBackgroundSettings] = useState<BackgroundSettings>(() => {
    try {
      const saved = localStorage.getItem(BG_SETTINGS_KEY);
      if (saved) {
        return { ...DEFAULT_BACKGROUND_SETTINGS, ...JSON.parse(saved) };
      }
      const legacyWave = localStorage.getItem(WAVE_ANIM_KEY);
      if (legacyWave === 'false') {
        return { ...DEFAULT_BACKGROUND_SETTINGS, speed: 'off' };
      }
    } catch {
      // Use defaults
    }
    return DEFAULT_BACKGROUND_SETTINGS;
  });
  const [proxySettings, setProxySettings] = useState<ProxySettings>(() => {
    try {
      const saved = localStorage.getItem(PROXY_SETTINGS_KEY);
      if (saved) {
        return { ...DEFAULT_PROXY_SETTINGS, ...JSON.parse(saved) };
      }
    } catch {
      // Use defaults
    }
    return DEFAULT_PROXY_SETTINGS;
  });
  const [performanceMode, setPerformanceMode] = useState<PerformanceMode>(() => {
    try {
      const saved = localStorage.getItem(PERF_MODE_KEY);
      if (saved === 'auto' || saved === 'lite' || saved === 'standard') {
        return saved;
      }
    } catch {
      // Use default
    }
    return DEFAULT_PERFORMANCE_MODE;
  });

  const [cloakSettings, setCloakSettings] = useState<CloakSettings>(() =>
    loadCloakSettings(),
  );
  const [updateLogsOpen, setUpdateLogsOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false,
  );

  const perfProfile = useMemo(
    () => resolvePerformanceProfile(performanceMode),
    [performanceMode],
  );
  const [gameAccessOrder, setGameAccessOrder] = useState<string[]>([]);

  // Sync theme CSS variables, performance class, and tab cloak immediately
  useEffect(() => {
    applyThemePalette(backgroundSettings.palette);
  }, [backgroundSettings.palette]);

  useEffect(() => {
    applyPerformanceClass(perfProfile.isLowEnd);
  }, [perfProfile.isLowEnd]);

  useEffect(() => {
    applyTabCloak(cloakSettings);
  }, [cloakSettings]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      fetch('/api/auth/me', { method: 'GET' }).catch(() => {});
    }, 180000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetch('/api/auth/me', { method: 'GET' }).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const updateCloak = useCallback((next: CloakSettings) => {
    setCloakSettings(next);
    saveCloakSettings(next);
  }, []);

  const toggleQuickCloak = useCallback(() => {
    setCloakSettings((prev) => {
      const next: CloakSettings = {
        ...prev,
        preset: prev.preset === 'none' ? 'docs' : 'none',
      };
      saveCloakSettings(next);
      return next;
    });
  }, []);

  // Global panic key listener (ignored while typing inside inputs/textareas)
  useEffect(() => {
    const key = (cloakSettings.panicKey || '').trim();
    if (!key) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === key) {
        e.preventDefault();
        const dest = (cloakSettings.panicUrl || 'https://docs.google.com').trim();
        if (/^https?:\/\//i.test(dest)) {
          window.location.replace(dest);
        } else {
          window.location.replace('https://docs.google.com');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cloakSettings.panicKey, cloakSettings.panicUrl]);

  // Keep LRU list of recently focused game tabs to cap simultaneous WebGL/WASM RAM usage
  useEffect(() => {
    if (!activeTabId.startsWith('game-')) return;
    setNavCollapsed(true);
    setGameAccessOrder((prev) => [
      activeTabId,
      ...prev.filter((id) => id !== activeTabId),
    ]);
  }, [activeTabId]);

  // Clean legacy localStorage tabs and request durable game storage
  useEffect(() => {
    try {
      localStorage.removeItem('vesper.tabs.v1');
      localStorage.removeItem('vesper.activeTab.v1');
    } catch {
      // Ignore storage errors
    }
    void requestPersistentGameStorage();
  }, []);

  // Persist open tabs per browser tab in sessionStorage so long-idle browser discards/reloads resume where you left off
  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_TABS_KEY, JSON.stringify(tabs));
      sessionStorage.setItem(SESSION_ACTIVE_TAB_KEY, activeTabId);
    } catch {
      // Ignore storage errors
    }
  }, [tabs, activeTabId]);

  useEffect(() => {
    if (splashPhase !== 'loading') return;
    const minTimer = window.setTimeout(() => {
      setMinSplashTimeElapsed(true);
    }, 2000);
    const progTimer = window.setInterval(() => {
      setSplashProgress((prev) => {
        if (prev >= 90) return prev;
        const step = prev < 45 ? 10 : prev < 75 ? 5 : 2;
        return Math.min(90, prev + step);
      });
    }, 150);
    return () => {
      window.clearTimeout(minTimer);
      window.clearInterval(progTimer);
    };
  }, [splashPhase]);

  useEffect(() => {
    if (splashPhase !== 'loading') return;
    if (!minSplashTimeElapsed || loading) return;
    setSplashProgress(100);
    const zoomDelay = window.setTimeout(() => {
      setSplashPhase('zooming');
    }, 180);
    return () => window.clearTimeout(zoomDelay);
  }, [splashPhase, minSplashTimeElapsed, loading]);

  useEffect(() => {
    if (splashPhase !== 'zooming') return;
    const doneTimer = window.setTimeout(() => {
      setSplashPhase('done');
    }, 880);
    return () => window.clearTimeout(doneTimer);
  }, [splashPhase]);

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/games');
      if (!resp.ok) throw new Error(`Catalog request returned ${resp.status}`);
      const data = (await resp.json()) as GamesApiResponse;
      setGames(data.games || []);
      setCategories(data.categories || []);
      setSources(data.sources || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load game catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  // Drop stale restored game tabs only after catalog loads, and open ?game=<slug> if provided
  useEffect(() => {
    if (games.length === 0) return;
    const validSlugs = new Set(games.map((g) => g.slug));
    setTabs((prev) => {
      const filtered = prev.filter(
        (t) => t.kind !== 'game' || (t.gameSlug && validSlugs.has(t.gameSlug)),
      );
      if (filtered.length === prev.length) return prev;
      return filtered.length > 0 ? filtered : DEFAULT_TABS;
    });

    const slug = new URLSearchParams(window.location.search).get('game');
    if (!slug) return;
    const match = games.find((g) => g.slug === slug);
    if (!match) return;
    if (match.proxyUrl) {
      const id = `proxy-${match.slug}`;
      setTabs((prev) =>
        prev.some((t) => t.id === id)
          ? prev
          : [...prev, { id, title: match.name, kind: 'proxy', proxyUrl: match.proxyUrl }],
      );
      setActiveTabId(id);
      return;
    }
    const tabId = `game-${match.slug}`;
    setTabs((prev) =>
      prev.some((t) => t.id === tabId)
        ? prev
        : [
            ...prev,
            {
              id: tabId,
              title: match.name,
              kind: 'game',
              gameSlug: match.slug,
              gameImage: match.image,
            },
          ],
    );
    setActiveTabId(tabId);
  }, [games]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const pinnedSet = useMemo(() => new Set(pinnedSlugs), [pinnedSlugs]);
  const recentOrderMap = useMemo(
    () => new Map(recentSlugs.map((slug, idx) => [slug, idx])),
    [recentSlugs],
  );
  const gamesBySlug = useMemo(
    () => new Map(games.map((g) => [g.slug, g])),
    [games],
  );

  const toggleFavorite = useCallback((slug: string) => {
    setFavorites((prev) => {
      const next = prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : [slug, ...prev];
      writeStringArray(FAVORITES_KEY, next);
      return next;
    });
  }, []);

  const addPin = useCallback((slug: string) => {
    setPinnedSlugs((prev) => {
      if (prev.includes(slug)) return prev;
      const next = [...prev, slug].slice(0, 6);
      writeStringArray(PINS_KEY, next);
      return next;
    });
  }, []);

  const removePin = useCallback((slug: string) => {
    setPinnedSlugs((prev) => {
      const next = prev.filter((s) => s !== slug);
      writeStringArray(PINS_KEY, next);
      return next;
    });
  }, []);

  const togglePin = useCallback((slug: string) => {
    setPinnedSlugs((prev) => {
      const next = prev.includes(slug)
        ? prev.filter((s) => s !== slug)
        : [...prev, slug].slice(0, 6);
      writeStringArray(PINS_KEY, next);
      return next;
    });
  }, []);

  const openProxyTab = useCallback(
    (rawInput?: string, preferredTitle?: string) => {
      const trimmed = (rawInput || '').trim();
      const targetUrl = trimmed
        ? resolveInputToUrl(trimmed, proxySettings.searchEngine)
        : '';

      if (!targetUrl) {
        const emptyProxy = tabs.find((t) => t.kind === 'proxy' && !t.proxyUrl);
        if (emptyProxy) {
          setActiveTabId(emptyProxy.id);
          return;
        }
      } else if (preferredTitle) {
        const matchingProxy = tabs.find(
          (t) =>
            t.kind === 'proxy' &&
            t.proxyUrl &&
            t.proxyUrl.replace(/\/+$/, '') === targetUrl.replace(/\/+$/, ''),
        );
        if (matchingProxy) {
          setActiveTabId(matchingProxy.id);
          return;
        }
      }

      const id = `proxy-${Date.now()}`;
      let title = preferredTitle || 'Proxy';
      if (!preferredTitle && targetUrl) {
        try {
          title = new URL(targetUrl).hostname.replace(/^www\./, '') || 'Proxy';
        } catch {
          title = trimmed;
        }
      }

      setTabs((prev) => [
        ...prev,
        { id, title, kind: 'proxy', proxyUrl: targetUrl },
      ]);
      setActiveTabId(id);
    },
    [proxySettings.searchEngine, tabs],
  );

  const launchGameTab = useCallback(
    (game: GameItem) => {
      setRecentSlugs((prev) => {
        const next = [game.slug, ...prev.filter((s) => s !== game.slug)].slice(0, 36);
        writeStringArray(RECENT_KEY, next);
        return next;
      });

      fetch(`/api/games/${encodeURIComponent(game.slug)}/play`, { method: 'POST' }).catch(() => {});

      if (game.proxyUrl) {
        openProxyTab(game.proxyUrl, game.name);
        return;
      }

      const tabId = `game-${game.slug}`;
      setTabs((prev) => {
        if (prev.some((t) => t.id === tabId)) return prev;
        return [
          ...prev,
          {
            id: tabId,
            title: game.name,
            kind: 'game',
            gameSlug: game.slug,
            gameImage: game.image,
          },
        ];
      });
      setActiveTabId(tabId);
    },
    [openProxyTab],
  );

  const openYouTubeTab = useCallback((seed = '') => {
    const trimmed = seed.trim();
    const tabId = 'section-youtube';
    setTabs((prev) => {
      const existing = prev.find((t) => t.id === tabId);
      if (existing) {
        if (!trimmed) return prev;
        return prev.map((t) =>
          t.id === tabId ? { ...t, youtubeSeed: trimmed } : t,
        );
      }
      return [
        ...prev,
        { id: tabId, title: 'YouTube', kind: 'youtube', youtubeSeed: trimmed },
      ];
    });
    setActiveTabId(tabId);
  }, []);

  const openMusicTab = useCallback((seed = '') => {
    const trimmed = seed.trim();
    const tabId = 'section-music';
    setTabs((prev) => {
      const existing = prev.find((t) => t.id === tabId);
      if (existing) {
        if (!trimmed) return prev;
        return prev.map((t) =>
          t.id === tabId ? { ...t, musicSeed: trimmed } : t,
        );
      }
      return [
        ...prev,
        { id: tabId, title: 'Music', kind: 'music', musicSeed: trimmed },
      ];
    });
    setActiveTabId(tabId);
  }, []);

  const openAITab = useCallback((seed = '') => {
    const trimmed = seed.trim();
    const tabId = 'section-ai';
    setTabs((prev) => {
      const existing = prev.find((t) => t.id === tabId);
      if (existing) {
        if (!trimmed) return prev;
        return prev.map((t) =>
          t.id === tabId ? { ...t, aiSeed: trimmed } : t,
        );
      }
      return [
        ...prev,
        { id: tabId, title: 'Vesper AI', kind: 'ai', aiSeed: trimmed },
      ];
    });
    setActiveTabId(tabId);
  }, []);

  const openSectionTab = useCallback(
    (section: Exclude<DockSection, 'home'>, searchSeed = '') => {
      if (section === 'proxy') {
        openProxyTab(searchSeed || undefined);
        return;
      }
      if (section === 'youtube') {
        openYouTubeTab(searchSeed);
        return;
      }
      if (section === 'music') {
        openMusicTab(searchSeed);
        return;
      }
      if (section === 'ai') {
        openAITab(searchSeed);
        return;
      }
      const titleMap: Record<Exclude<DockSection, 'home' | 'proxy' | 'youtube' | 'music' | 'ai'>, string> = {
        games: 'Games',
        playables: 'Playables',
        chat: 'Chat',
        favorites: 'Favorites',
        recent: 'History',
        settings: 'Settings',
        bugfixes: 'Bug Fixes',
      };
      if (section === 'games') {
        setCatalogSearchSeed(searchSeed);
      }
      const tabId = `section-${section}`;
      setTabs((prev) => {
        if (prev.some((t) => t.id === tabId)) return prev;
        return [...prev, { id: tabId, title: titleMap[section], kind: section }];
      });
      setActiveTabId(tabId);
    },
    [openProxyTab, openYouTubeTab, openMusicTab, openAITab],
  );

  const openNewHomeTab = useCallback(() => {
    const existingHome = tabs.find((t) => t.kind === 'home');
    if (existingHome) {
      setActiveTabId(existingHome.id);
    } else {
      const id = `home-${Date.now()}`;
      setTabs((prev) => [{ id, title: 'New tab', kind: 'home' }, ...prev]);
      setActiveTabId(id);
    }
  }, [tabs]);

  const closeTab = useCallback(
    (id: string) => {
      setGameAccessOrder((prev) => prev.filter((gid) => gid !== id));
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === id);
        const next = prev.filter((t) => t.id !== id);
        if (activeTabId === id) {
          const fallback = next[Math.max(0, idx - 1)] || next[0];
          setActiveTabId(fallback.id);
        }
        return next;
      });
    },
    [activeTabId],
  );

  const closeOtherTabs = useCallback(() => {
    setGameAccessOrder([]);
    setTabs(DEFAULT_TABS);
    setActiveTabId(DEFAULT_TABS[0].id);
  }, []);

  const selectTab = useCallback((id: string) => {
    setActiveTabId(id);
  }, []);

  const playRandomGame = useCallback(() => {
    if (games.length === 0) return;
    const hosted = games.filter((g) => !g.isExternal && !g.proxyUrl);
    const pool = hosted.length > 0 ? hosted : games;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) launchGameTab(pick);
  }, [games, launchGameTab]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId],
  );

  const openGameTabs = useMemo(
    () =>
      tabs
        .filter((t) => t.kind === 'game' && t.gameSlug)
        .map((t) => ({
          tab: t,
          game: gamesBySlug.get(t.gameSlug!),
        }))
        .filter((item): item is { tab: WorkspaceTab; game: GameItem } => Boolean(item.game)),
    [tabs, gamesBySlug],
  );

  const openProxyTabs = useMemo(
    () => tabs.filter((t) => t.kind === 'proxy'),
    [tabs],
  );

  const openYouTubeTabItem = useMemo(
    () => tabs.find((t) => t.kind === 'youtube') || null,
    [tabs],
  );

  const openMusicTabItem = useMemo(
    () => tabs.find((t) => t.kind === 'music') || null,
    [tabs],
  );

  const openAITabItem = useMemo(
    () => tabs.find((t) => t.kind === 'ai') || null,
    [tabs],
  );

  const openChatTabItem = useMemo(
    () => tabs.find((t) => t.kind === 'chat') || null,
    [tabs],
  );

  const openPlayablesTabItem = useMemo(
    () => tabs.find((t) => t.kind === 'playables') || null,
    [tabs],
  );

  const residentGameTabIds = useMemo(
    () => new Set(gameAccessOrder.slice(0, perfProfile.maxResidentGameTabs)),
    [gameAccessOrder, perfProfile.maxResidentGameTabs],
  );

  // Hold a lightweight Web Lock while a game tab is open to discourage Chromium from discarding backgrounded game tabs
  const hasOpenGameTabs = openGameTabs.length > 0;
  useEffect(() => {
    if (!hasOpenGameTabs || typeof navigator === 'undefined' || !navigator.locks?.request) {
      return;
    }
    let released = false;
    let releaseLock: (() => void) | null = null;

    const acquire = () => {
      if (released || releaseLock) return;
      try {
        void navigator.locks
          .request('vesper-active-game-session', { mode: 'exclusive' }, () => {
            return new Promise<void>((resolve) => {
              if (released) {
                resolve();
                return;
              }
              releaseLock = () => {
                releaseLock = null;
                resolve();
              };
            });
          })
          .catch(() => {});
      } catch {
        // Ignore unsupported lock options
      }
    };

    const release = () => {
      releaseLock?.();
    };

    const onPageShow = () => {
      if (!released) acquire();
    };

    acquire();
    window.addEventListener('pagehide', release);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      released = true;
      window.removeEventListener('pagehide', release);
      window.removeEventListener('pageshow', onPageShow);
      release();
    };
  }, [hasOpenGameTabs]);

  const updateProxyTabInfo = useCallback(
    (id: string, title: string, proxyUrl: string) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === id ? { ...t, title, proxyUrl } : t)),
      );
    },
    [],
  );

  const activeDockSection: DockSection =
    activeTab?.kind === 'games' ||
    activeTab?.kind === 'playables' ||
    activeTab?.kind === 'chat' ||
    activeTab?.kind === 'music' ||
    activeTab?.kind === 'youtube' ||
    activeTab?.kind === 'ai' ||
    activeTab?.kind === 'proxy' ||
    activeTab?.kind === 'favorites' ||
    activeTab?.kind === 'recent' ||
    activeTab?.kind === 'settings' ||
    activeTab?.kind === 'bugfixes'
      ? activeTab.kind
      : 'home';

  const displayUserName = userName || profile?.displayName || '';
  const showLoadingScreen = splashPhase !== 'done' || (loading && games.length === 0);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen w-full overflow-x-hidden bg-[var(--vesper-bg-deep)] text-[#eceaf8]">
        <HalftoneWaveCanvas
          settings={backgroundSettings}
          subtle={activeTab?.kind !== 'home' && activeTab?.kind !== 'settings'}
          lowEnd={perfProfile.isLowEnd}
          maxDpr={perfProfile.maxCanvasDpr}
          fpsCap={perfProfile.canvasFpsCap}
        />
        <CharacterThemeLayer
          palette={backgroundSettings.palette}
          subtle={activeTab?.kind !== 'home' && activeTab?.kind !== 'settings'}
          lowEnd={perfProfile.isLowEnd}
        />

        {/* Clean Vesper Loading Screen */}
        <LoadingScreen
          visible={showLoadingScreen}
          phase={splashPhase === 'done' ? 'loading' : splashPhase}
          progress={splashProgress}
          palette={backgroundSettings.palette}
          lowEnd={perfProfile.isLowEnd}
          statusText={loading ? 'Loading game library...' : 'Ready'}
        />

        {/* Browser-Style Top Tab Bar */}
        <TopTabBar
          tabs={tabs}
          activeTabId={activeTab?.id || ''}
          cloakActive={cloakSettings.preset !== 'none'}
          onSelectTab={selectTab}
          onCloseTab={closeTab}
          onCloseOtherTabs={closeOtherTabs}
          onNewTab={openNewHomeTab}
          onOpenUpdateLogs={() => setUpdateLogsOpen(true)}
          onOpenAccount={openAccountModal}
          onTriggerPanic={toggleQuickCloak}
        />

        {/* Active Workspace Stage */}
        <main
          className={
            !navCollapsed && activeTab?.kind !== 'game'
              ? 'lg:pl-[256px] transition-[padding] duration-200'
              : 'transition-[padding] duration-200'
          }
        >
          <AnimatePresence mode="wait">
            {activeTab?.kind === 'home' && (
              <motion.div
                key="stage-home"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <HomeStage
                  userName={displayUserName}
                  use24Hour={use24Hour}
                  games={games}
                  pinnedSlugs={pinnedSlugs}
                  recentSlugs={recentSlugs}
                  onLaunchGame={launchGameTab}
                  onSearchInCatalog={(q) => openSectionTab('games', q)}
                  onOpenYouTube={(input) => openYouTubeTab(input)}
                  onOpenMusic={(input) => openMusicTab(input)}
                  onOpenAI={(input) => openAITab(input)}
                  onOpenChat={() => openSectionTab('chat')}
                  onOpenUpdateLogs={() => setUpdateLogsOpen(true)}
                  onOpenProxy={(input) => openProxyTab(input)}
                  onAddPin={addPin}
                  onRemovePin={removePin}
                />
              </motion.div>
            )}

            {(activeTab?.kind === 'games' ||
              activeTab?.kind === 'favorites' ||
              activeTab?.kind === 'recent') && (
              <motion.div
                key={`stage-${activeTab.kind}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <GamesBrowserView
                  key={`${activeTab.kind}-${catalogSearchSeed}`}
                  mode={activeTab.kind}
                  games={games}
                  categories={categories}
                  sources={sources}
                  favoriteSet={favoriteSet}
                  recentOrderMap={recentOrderMap}
                  initialQuery={activeTab.kind === 'games' ? catalogSearchSeed : ''}
                  lowEnd={perfProfile.isLowEnd}
                  loading={loading}
                  error={error}
                  onRetry={fetchCatalog}
                  onLaunchGame={launchGameTab}
                  onToggleFavorite={toggleFavorite}
                />
              </motion.div>
            )}

            {activeTab?.kind === 'settings' && (
              <motion.div
                key="stage-settings"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <SettingsView
                  userName={userName}
                  use24Hour={use24Hour}
                  backgroundSettings={backgroundSettings}
                  proxySettings={proxySettings}
                  cloakSettings={cloakSettings}
                  performanceMode={performanceMode}
                  isLowEndActive={perfProfile.isLowEnd}
                  detectedLowEnd={perfProfile.detectedLowEnd}
                  onSaveName={(name) => {
                    setUserName(name);
                    localStorage.setItem(NAME_KEY, name);
                  }}
                  onToggle24Hour={(val) => {
                    setUse24Hour(val);
                    localStorage.setItem(CLOCK_24H_KEY, String(val));
                  }}
                  onUpdateBackground={(next) => {
                    setBackgroundSettings(next);
                    try {
                      localStorage.setItem(BG_SETTINGS_KEY, JSON.stringify(next));
                    } catch {
                      // Ignore storage quota errors
                    }
                  }}
                  onUpdateProxy={(next) => {
                    setProxySettings(next);
                    try {
                      localStorage.setItem(PROXY_SETTINGS_KEY, JSON.stringify(next));
                    } catch {
                      // Ignore storage quota errors
                    }
                  }}
                  onUpdateCloak={updateCloak}
                  onUpdatePerformanceMode={(mode) => {
                    setPerformanceMode(mode);
                    try {
                      localStorage.setItem(PERF_MODE_KEY, mode);
                    } catch {
                      // Ignore storage quota errors
                    }
                  }}
                  onOpenAccount={openAccountModal}
                  onOpenUpdateLogs={() => setUpdateLogsOpen(true)}
                  onResetShortcuts={() => {
                    setPinnedSlugs(DEFAULT_PINS);
                    writeStringArray(PINS_KEY, DEFAULT_PINS);
                  }}
                />
              </motion.div>
            )}

            {activeTab?.kind === 'bugfixes' && (
              <motion.div
                key="stage-bugfixes"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <BugFixesView
                  onOpenGames={() => openSectionTab('games')}
                  onOpenProxy={() => openProxyTab()}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Keep recently active game tabs resident (1 on low-end, 2 on standard) and suspend older background tabs to prevent OOM crashes */}
          {openGameTabs.map(({ tab, game }) => {
            const isTabActive = activeTab?.id === tab.id;
            const isTabResident = isTabActive || residentGameTabIds.has(tab.id);
            return (
              <GameTabPlayer
                key={tab.id}
                game={game}
                isActive={isTabActive}
                isResident={isTabResident}
                restoredFromSession={initialSession.restored}
                lowEnd={perfProfile.isLowEnd}
                isFavorite={favoriteSet.has(game.slug)}
                isPinned={pinnedSet.has(game.slug)}
                onToggleFavorite={toggleFavorite}
                onTogglePin={togglePin}
                onCloseTab={() => closeTab(tab.id)}
              />
            );
          })}

          {/* Keep open Music tab mounted so songs keep playing across tabs */}
          {openMusicTabItem && (
            <div className={activeTab?.id === openMusicTabItem.id ? 'block' : 'hidden'}>
              <MusicBrowserView
                initialQuery={openMusicTabItem.musicSeed || ''}
                lowEnd={perfProfile.isLowEnd}
              />
            </div>
          )}

          {/* Keep open AI chat tab mounted so conversation stays intact */}
          {openAITabItem && (
            <div className={activeTab?.id === openAITabItem.id ? 'block' : 'hidden'}>
              <AIBrowserView
                initialPrompt={openAITabItem.aiSeed || ''}
                lowEnd={perfProfile.isLowEnd}
              />
            </div>
          )}

          {/* Keep open Community Chat tab mounted so real-time stream stays subscribed */}
          {openChatTabItem && (
            <div className={activeTab?.id === openChatTabItem.id ? 'block' : 'hidden'}>
              <ChatBrowserView lowEnd={perfProfile.isLowEnd} />
            </div>
          )}

          {/* Keep open Playables tab mounted so active multiplayer matches stay connected */}
          {openPlayablesTabItem && (
            <div className={activeTab?.id === openPlayablesTabItem.id ? 'block' : 'hidden'}>
              <PlayablesView userName={displayUserName} />
            </div>
          )}

          {/* Keep open YouTube tab mounted; pause heavy iframe player in background on low-end */}
          {openYouTubeTabItem && (
            <div className={activeTab?.id === openYouTubeTabItem.id ? 'block' : 'hidden'}>
              <YouTubeBrowserView
                initialQueryOrUrl={openYouTubeTabItem.youtubeSeed || ''}
                isActive={activeTab?.id === openYouTubeTabItem.id}
                suspendWhenInactive={perfProfile.suspendInactiveMediaTabs}
                onOpenInProxy={(url) => openProxyTab(url)}
              />
            </div>
          )}

          {/* Keep open proxy tabs mounted; suspend inactive proxy iframes on low-end */}
          {openProxyTabs.map((tab) => (
            <ProxyBrowserView
              key={tab.id}
              tabId={tab.id}
              initialUrl={tab.proxyUrl}
              isActive={activeTab?.id === tab.id}
              suspendWhenInactive={perfProfile.suspendInactiveMediaTabs}
              proxySettings={proxySettings}
              onUpdateTabInfo={(title, url) => updateProxyTabInfo(tab.id, title, url)}
              onOpenSettings={() => openSectionTab('settings')}
              onCloseTab={() => closeTab(tab.id)}
            />
          ))}
        </main>

        {/* First-Visit Onboarding Card */}
        <AnimatePresence>
          {!showLoadingScreen && showWelcome && (
            <WelcomeModal
              currentSettings={backgroundSettings}
              onSelectPreset={(next) => {
                setBackgroundSettings(next);
                try {
                  localStorage.setItem(BG_SETTINGS_KEY, JSON.stringify(next));
                } catch {
                  // Ignore storage quota errors
                }
              }}
              onComplete={(name) => {
                setUserName(name);
                localStorage.setItem(NAME_KEY, name);
                localStorage.setItem(ONBOARDED_KEY, '1');
                setShowWelcome(false);
              }}
              onSkip={() => {
                localStorage.setItem(ONBOARDED_KEY, '1');
                setShowWelcome(false);
              }}
            />
          )}
        </AnimatePresence>

        {/* Vesper Account & Update Logs Modals */}
        <AccountModal
          open={accountModalOpen}
          onClose={closeAccountModal}
        />
        <UpdateLogsModal
          open={updateLogsOpen}
          onClose={() => setUpdateLogsOpen(false)}
        />

        {/* Floating Vertical Glass Sidebar & Action Orbs */}
        <BottomDock
          activeSection={activeDockSection}
          collapsed={navCollapsed}
          cloakActive={cloakSettings.preset !== 'none'}
          onToggleCollapse={() => setNavCollapsed((v) => !v)}
          onToggleCloak={toggleQuickCloak}
          onGoHome={openNewHomeTab}
          onOpenSection={(section) => openSectionTab(section)}
          onPlayRandom={playRandomGame}
        />
      </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <WorkspaceErrorBoundary fallbackTitle="Vesper Workspace Error">
      <AuthProvider>
        <VesperWorkspace />
      </AuthProvider>
    </WorkspaceErrorBoundary>
  );
}
