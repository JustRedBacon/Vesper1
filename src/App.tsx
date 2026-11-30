import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { HalftoneWaveCanvas } from './components/HalftoneWaveCanvas';
import { LoadingScreen } from './components/LoadingScreen';
import { TopTabBar, type WorkspaceTab } from './components/TopTabBar';
import { BottomDock, type DockSection } from './components/BottomDock';
import { HomeStage } from './components/HomeStage';
import { GamesBrowserView } from './components/GamesBrowserView';
import { GameTabPlayer } from './components/GameTabPlayer';
import { ProxyBrowserView } from './components/ProxyBrowserView';
import { SettingsView } from './components/SettingsView';
import { WelcomeModal } from './components/WelcomeModal';
import { resolveInputToUrl } from './lib/epoxyProxy';
import type { GameCategory, GameItem, GamesApiResponse } from './types/game';
import {
  DEFAULT_BACKGROUND_SETTINGS,
  DEFAULT_PROXY_SETTINGS,
  type BackgroundSettings,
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
const TABS_STORAGE_KEY = 'vesper.tabs.v1';
const ACTIVE_TAB_STORAGE_KEY = 'vesper.activeTab.v1';

const DEFAULT_PINS = ['slope', '2048', 'retro-bowl', 'monkey-mart', 'polytrack'];
const DEFAULT_TABS: WorkspaceTab[] = [{ id: 'home-1', title: 'New tab', kind: 'home' }];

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

function readSavedTabs(): WorkspaceTab[] {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return DEFAULT_TABS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_TABS;
    const validKinds = new Set([
      'home',
      'games',
      'favorites',
      'recent',
      'settings',
      'game',
      'proxy',
    ]);
    const filtered = parsed.filter(
      (t): t is WorkspaceTab =>
        Boolean(t) &&
        typeof t.id === 'string' &&
        typeof t.title === 'string' &&
        validKinds.has(t.kind),
    );
    return filtered.length > 0 ? filtered : DEFAULT_TABS;
  } catch {
    return DEFAULT_TABS;
  }
}

function readSavedActiveTab(initialTabs: WorkspaceTab[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (saved && initialTabs.some((t) => t.id === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return initialTabs[0]?.id || 'home-1';
}

export default function App() {
  const [games, setGames] = useState<GameItem[]>([]);
  const [categories, setCategories] = useState<{ name: GameCategory; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [minSplashDone, setMinSplashDone] = useState(() => {
    const hasQueryGame = new URLSearchParams(window.location.search).has('game');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return hasQueryGame || reduced;
  });

  const [tabs, setTabs] = useState<WorkspaceTab[]>(readSavedTabs);
  const [activeTabId, setActiveTabId] = useState<string>(() =>
    readSavedActiveTab(readSavedTabs()),
  );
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

  // Persist open workspace tabs and active tab across page refreshes
  useEffect(() => {
    try {
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs));
    } catch {
      // Ignore storage quota errors
    }
  }, [tabs]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTabId);
    } catch {
      // Ignore storage quota errors
    }
  }, [activeTabId]);

  useEffect(() => {
    if (minSplashDone) return;
    const t = window.setTimeout(() => setMinSplashDone(true), 600);
    return () => window.clearTimeout(t);
  }, [minSplashDone]);

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/games');
      if (!resp.ok) throw new Error(`Catalog request returned ${resp.status}`);
      const data = (await resp.json()) as GamesApiResponse;
      setGames(data.games || []);
      setCategories(data.categories || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load game catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  // Open ?game=<slug> if provided on initial load
  useEffect(() => {
    if (games.length === 0) return;
    const slug = new URLSearchParams(window.location.search).get('game');
    if (!slug) return;
    const match = games.find((g) => g.slug === slug);
    if (!match) return;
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

  const launchGameTab = useCallback((game: GameItem) => {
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

    const url = new URL(window.location.href);
    url.searchParams.set('game', game.slug);
    window.history.replaceState({}, '', url.toString());

    setRecentSlugs((prev) => {
      const next = [game.slug, ...prev.filter((s) => s !== game.slug)].slice(0, 36);
      writeStringArray(RECENT_KEY, next);
      return next;
    });

    fetch(`/api/games/${encodeURIComponent(game.slug)}/play`, { method: 'POST' }).catch(() => {});
  }, []);

  const openProxyTab = useCallback(
    (rawInput?: string) => {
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
      }

      const id = `proxy-${Date.now()}`;
      let title = 'Proxy';
      if (targetUrl) {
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
      const url = new URL(window.location.href);
      url.searchParams.delete('game');
      window.history.replaceState({}, '', url.toString());
    },
    [proxySettings.searchEngine, tabs],
  );

  const openSectionTab = useCallback(
    (section: Exclude<DockSection, 'home'>, searchSeed = '') => {
      if (section === 'proxy') {
        openProxyTab(searchSeed || undefined);
        return;
      }
      const titleMap: Record<Exclude<DockSection, 'home' | 'proxy'>, string> = {
        games: 'Games',
        favorites: 'Favorites',
        recent: 'History',
        settings: 'Settings',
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
      const url = new URL(window.location.href);
      url.searchParams.delete('game');
      window.history.replaceState({}, '', url.toString());
    },
    [openProxyTab],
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
    const url = new URL(window.location.href);
    url.searchParams.delete('game');
    window.history.replaceState({}, '', url.toString());
  }, [tabs]);

  const closeTab = useCallback(
    (id: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === id);
        const next = prev.filter((t) => t.id !== id);
        if (activeTabId === id) {
          const fallback = next[Math.max(0, idx - 1)] || next[0];
          setActiveTabId(fallback.id);
          const url = new URL(window.location.href);
          if (fallback.kind === 'game' && fallback.gameSlug) {
            url.searchParams.set('game', fallback.gameSlug);
          } else {
            url.searchParams.delete('game');
          }
          window.history.replaceState({}, '', url.toString());
        }
        return next;
      });
    },
    [activeTabId],
  );

  const selectTab = useCallback(
    (id: string) => {
      setActiveTabId(id);
      const target = tabs.find((t) => t.id === id);
      const url = new URL(window.location.href);
      if (target?.kind === 'game' && target.gameSlug) {
        url.searchParams.set('game', target.gameSlug);
      } else {
        url.searchParams.delete('game');
      }
      window.history.replaceState({}, '', url.toString());
    },
    [tabs],
  );

  const playRandomGame = useCallback(() => {
    if (games.length === 0) return;
    const hosted = games.filter((g) => !g.isExternal);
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
    activeTab?.kind === 'proxy' ||
    activeTab?.kind === 'favorites' ||
    activeTab?.kind === 'recent' ||
    activeTab?.kind === 'settings'
      ? activeTab.kind
      : 'home';

  const showLoadingScreen = !minSplashDone || (loading && games.length === 0);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen w-full overflow-x-hidden bg-[#12111d] text-[#eceaf8]">
        <HalftoneWaveCanvas
          settings={backgroundSettings}
          subtle={activeTab?.kind !== 'home' && activeTab?.kind !== 'settings'}
        />

        {/* Clean Vesper Loading Screen */}
        <LoadingScreen
          visible={showLoadingScreen}
          statusText={loading ? 'Loading game library...' : 'Starting Vesper...'}
        />

        {/* Browser-Style Top Tab Bar */}
        <TopTabBar
          tabs={tabs}
          activeTabId={activeTab?.id || ''}
          onSelectTab={selectTab}
          onCloseTab={closeTab}
          onNewTab={openNewHomeTab}
        />

        {/* Active Workspace Stage */}
        <main>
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
                  userName={userName}
                  use24Hour={use24Hour}
                  games={games}
                  pinnedSlugs={pinnedSlugs}
                  onLaunchGame={launchGameTab}
                  onSearchInCatalog={(q) => openSectionTab('games', q)}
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
                  favoriteSet={favoriteSet}
                  recentOrderMap={recentOrderMap}
                  initialQuery={activeTab.kind === 'games' ? catalogSearchSeed : ''}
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
                  onResetShortcuts={() => {
                    setPinnedSlugs(DEFAULT_PINS);
                    writeStringArray(PINS_KEY, DEFAULT_PINS);
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Keep open game tabs mounted so switching tabs preserves game state */}
          {openGameTabs.map(({ tab, game }) => (
            <GameTabPlayer
              key={tab.id}
              game={game}
              isActive={activeTab?.id === tab.id}
              isFavorite={favoriteSet.has(game.slug)}
              isPinned={pinnedSet.has(game.slug)}
              onToggleFavorite={toggleFavorite}
              onTogglePin={togglePin}
              onCloseTab={() => closeTab(tab.id)}
            />
          ))}

          {/* Keep open proxy tabs mounted so switching tabs preserves page state */}
          {openProxyTabs.map((tab) => (
            <ProxyBrowserView
              key={tab.id}
              tabId={tab.id}
              initialUrl={tab.proxyUrl}
              isActive={activeTab?.id === tab.id}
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

        {/* Floating Bottom Glass Dock */}
        <BottomDock
          activeSection={activeDockSection}
          onGoHome={openNewHomeTab}
          onOpenSection={(section) => openSectionTab(section)}
          onPlayRandom={playRandomGame}
        />
      </div>
    </MotionConfig>
  );
}
