import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronRight,
  Gamepad2,
  Play,
  Search,
  Sparkles,
  Star,
  Wrench,
  X,
} from 'lucide-react';
import { searchGames } from '../lib/gameSearch';
import type {
  GameCategory,
  GameItem,
  GameSource,
  SourceCount,
} from '../types/game';

export type CatalogMode = 'games' | 'favorites' | 'recent';
export type SortOption = 'featured' | 'popular' | 'az';
export type SourceFilter = 'all' | GameSource;

interface GamesBrowserViewProps {
  mode: CatalogMode;
  games: GameItem[];
  categories: { name: GameCategory; count: number }[];
  sources?: SourceCount[];
  favoriteSet: Set<string>;
  recentOrderMap: Map<string, number>;
  initialQuery?: string;
  initialSource?: SourceFilter;
  lowEnd?: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onLaunchGame: (game: GameItem) => void;
  onToggleFavorite: (slug: string) => void;
}

const SOURCE_LABELS: Record<GameSource, string> = {
  modded: 'Modded',
  '55gms': '55GMS',
  'gn-math': 'gn-math',
  seraph: 'Seraph',
  tglsc: 'TGLSC',
};

const SOURCE_ORDER: GameSource[] = [
  'modded',
  '55gms',
  'gn-math',
  'seraph',
  'tglsc',
];

function resolveGameSource(game: GameItem): GameSource {
  if (game.isModded || game.source === 'modded') return 'modded';
  return game.source || '55gms';
}

export function GamesBrowserView({
  mode,
  games,
  categories,
  sources,
  favoriteSet,
  recentOrderMap,
  initialQuery = '',
  initialSource = 'all',
  lowEnd = false,
  loading,
  error,
  onRetry,
  onLaunchGame,
  onToggleFavorite,
}: GamesBrowserViewProps) {
  const batchSize = lowEnd ? 30 : 45;
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [activeSource, setActiveSource] = useState<SourceFilter>(initialSource);
  const [activeCategory, setActiveCategory] = useState<GameCategory>('All');
  const [sortMode, setSortMode] = useState<SortOption>('featured');
  const [visibleCount, setVisibleCount] = useState(batchSize);
  // 0 = primary repo cover, 1 = fallback real web-searched icon (/api/game-icon), 2 = give up
  const [imageStage, setImageStage] = useState<Record<string, number>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const resolveCardImage = (game: GameItem): string | null => {
    const stage = imageStage[game.slug] || 0;
    const isAlreadySearchIcon = game.image.startsWith('/api/game-icon');
    if (stage === 0 && game.image) return game.image;
    if (stage <= 1 && !isAlreadySearchIcon) {
      return `/api/game-icon?q=${encodeURIComponent(game.name)}`;
    }
    return null;
  };

  const advanceImageStage = (game: GameItem) => {
    const isAlreadySearchIcon = game.image.startsWith('/api/game-icon');
    setImageStage((prev) => {
      const cur = prev[game.slug] || 0;
      const next = isAlreadySearchIcon ? 2 : Math.min(2, cur + 1);
      return { ...prev, [game.slug]: next };
    });
  };

  useEffect(() => {
    setSearchQuery(initialQuery);
    setVisibleCount(batchSize);
  }, [initialQuery, batchSize]);

  // Press "/" to focus game search (Sumi-style shortcut)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Build base mode-scoped game list (favorites / recent / all)
  const modeGames = useMemo(() => {
    if (mode === 'favorites') return games.filter((g) => favoriteSet.has(g.slug));
    if (mode === 'recent') return games.filter((g) => recentOrderMap.has(g.slug));
    return games;
  }, [games, mode, favoriteSet, recentOrderMap]);

  // Compute source counts (prefer server counts on full games catalog when present)
  const sourceTabs = useMemo(() => {
    if (mode === 'games' && sources && sources.length > 0) {
      const nonEmpty = sources.filter((s) => s.count > 0);
      return [
        { id: 'all' as const, label: 'All', count: games.length },
        ...nonEmpty,
      ];
    }
    const counts = new Map<GameSource, number>();
    for (const g of modeGames) {
      const src = resolveGameSource(g);
      counts.set(src, (counts.get(src) || 0) + 1);
    }
    const list: { id: SourceFilter; label: string; count: number }[] = [
      { id: 'all', label: 'All', count: modeGames.length },
    ];
    for (const id of SOURCE_ORDER) {
      const count = counts.get(id) || 0;
      if (count > 0) {
        list.push({ id, label: SOURCE_LABELS[id], count });
      }
    }
    return list;
  }, [mode, sources, games.length, modeGames]);

  // Scope category counts to the active source so users never hit empty tabs
  const scopedCategories = useMemo(() => {
    if (activeSource === 'all' && mode === 'games' && categories.length > 0) {
      return categories;
    }
    const sourceList =
      activeSource === 'all'
        ? modeGames
        : modeGames.filter((g) => resolveGameSource(g) === activeSource);
    const counts = new Map<GameCategory, number>();
    for (const g of sourceList) {
      counts.set(g.category, (counts.get(g.category) || 0) + 1);
    }
    const ordered: { name: GameCategory; count: number }[] = [
      { name: 'All', count: sourceList.length },
    ];
    for (const cat of categories) {
      if (cat.name === 'All') continue;
      const c = counts.get(cat.name) || 0;
      if (c > 0) ordered.push({ name: cat.name, count: c });
    }
    return ordered;
  }, [activeSource, mode, categories, modeGames]);

  const moddedGames = useMemo(
    () => games.filter((g) => resolveGameSource(g) === 'modded'),
    [games],
  );

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim();
    let list = modeGames.filter((g) => {
      if (activeSource !== 'all' && resolveGameSource(g) !== activeSource) return false;
      if (activeCategory !== 'All' && g.category !== activeCategory) return false;
      return true;
    });

    if (q) {
      return searchGames(list, q);
    }

    if (mode === 'recent') {
      list = [...list].sort(
        (a, b) =>
          (recentOrderMap.get(a.slug) ?? Number.MAX_SAFE_INTEGER) -
          (recentOrderMap.get(b.slug) ?? Number.MAX_SAFE_INTEGER),
      );
    } else if (sortMode === 'featured') {
      list = [...list].sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        if (b.plays !== a.plays) return b.plays - a.plays;
        return a.name.localeCompare(b.name);
      });
    } else if (sortMode === 'popular') {
      list = [...list].sort((a, b) => {
        if (b.plays !== a.plays) return b.plays - a.plays;
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    } else {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    }

    return list;
  }, [modeGames, mode, recentOrderMap, activeSource, activeCategory, searchQuery, sortMode]);

  // Compact continue-playing pick when browsing unfiltered catalog
  const resumeGame = useMemo(() => {
    if (
      mode !== 'games' ||
      activeSource !== 'all' ||
      activeCategory !== 'All' ||
      searchQuery.trim()
    ) {
      return null;
    }
    return games.find((g) => recentOrderMap.get(g.slug) === 0 && !g.isExternal) || null;
  }, [games, mode, activeSource, activeCategory, searchQuery, recentOrderMap]);

  const showModdedShowcase =
    !loading &&
    !error &&
    mode === 'games' &&
    activeSource === 'all' &&
    activeCategory === 'All' &&
    !searchQuery.trim() &&
    moddedGames.length > 0;

  const isModdedTab = mode === 'games' && activeSource === 'modded';

  const visibleGames = filteredGames.slice(0, visibleCount);
  const remaining = Math.max(0, filteredGames.length - visibleGames.length);

  const heading =
    mode === 'favorites'
      ? 'Favorites'
      : mode === 'recent'
        ? 'History'
        : 'Games';

  const activeSourceLabel =
    activeSource === 'all'
      ? activeCategory === 'All'
        ? 'All games'
        : activeCategory
      : activeCategory === 'All'
        ? SOURCE_LABELS[activeSource]
        : `${SOURCE_LABELS[activeSource]} · ${activeCategory}`;

  const renderGameCard = (game: GameItem, highlightMod = false) => {
    const isFav = favoriteSet.has(game.slug);
    const isRecent = recentOrderMap.has(game.slug);
    const src = resolveGameSource(game);
    const secondaryMeta = game.modBadge
      ? game.modBadge
      : game.proxyUrl
        ? 'Cloud Proxy'
        : game.category;

    return (
      <article key={game.slug} className="group relative flex flex-col min-w-0">
        <button
          type="button"
          onClick={() => onLaunchGame(game)}
          className="flex flex-col text-left cursor-pointer focus:outline-none group/btn"
        >
          <div
            className={`relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-white/[0.045] border transition-all duration-150 ${
              highlightMod
                ? 'border-[rgb(var(--vesper-glow-rgb)/0.38)] group-hover:border-[rgb(var(--vesper-glow-rgb)/0.75)] shadow-lg'
                : 'border-white/[0.09] group-hover:border-[rgb(var(--vesper-glow-rgb)/0.45)]'
            } group-focus-visible/btn:ring-2 group-focus-visible/btn:ring-[var(--vesper-accent)]`}
          >
            {(() => {
              const imgSrc = resolveCardImage(game);
              return imgSrc ? (
                <img
                  src={imgSrc}
                  alt={game.name}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => advanceImageStage(game)}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-gradient-to-br from-[rgb(var(--vesper-glow-rgb)/0.14)] via-[rgb(var(--vesper-surface-rgb)/0.7)] to-black/40">
                  <Gamepad2
                    className="w-6 h-6 text-[var(--vesper-accent)] mb-1.5 opacity-90"
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-medium text-[#d4d0ea] line-clamp-2">
                    {game.name}
                  </span>
                </div>
              );
            })()}

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-150"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150"
            >
              <div className="w-9 h-9 rounded-full bg-white/95 text-[#100f1a] flex items-center justify-center shadow-lg scale-95 group-hover:scale-100 transition-transform duration-150">
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </div>
            </div>
          </div>

          <div className="pt-2 px-0.5 min-w-0">
            <h3 className="text-[13px] font-medium text-white/95 group-hover:text-white truncate leading-snug">
              {game.name}
            </h3>
            <p className="text-[11px] text-[#8f8ba8] truncate mt-0.5">
              {highlightMod ? (
                <span className="text-[var(--vesper-accent)] font-medium">
                  {secondaryMeta}
                </span>
              ) : (
                secondaryMeta
              )}
              {activeSource === 'all' && src !== '55gms' && !highlightMod && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{SOURCE_LABELS[src]}</span>
                </>
              )}
              {isRecent && mode === 'games' && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-white/75">Played</span>
                </>
              )}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(game.slug);
          }}
          aria-pressed={isFav}
          aria-label={
            isFav
              ? `Remove ${game.name} from favorites`
              : `Add ${game.name} to favorites`
          }
          className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center border transition-opacity duration-150 cursor-pointer ${
            isFav
              ? 'bg-black/75 border-amber-300/45 text-amber-300 opacity-100'
              : 'bg-black/65 border-white/[0.16] text-white/80 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <Star
            className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-300 text-amber-300' : ''}`}
            aria-hidden="true"
          />
        </button>
      </article>
    );
  };

  return (
    <div className="relative z-10 mx-auto max-w-[1380px] px-4 sm:px-6 pt-3 pb-28">
      {/* Sumi-Inspired Top Toolbar: Title + Segmented Source Switcher + Search */}
      <div className="flex flex-col gap-3 pb-4 mb-5 border-b border-white/[0.08]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <Gamepad2
                className="w-5 h-5 text-[var(--vesper-accent)]"
                aria-hidden="true"
              />
              <h1 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
                {heading}
              </h1>
            </div>

            {/* Segmented Source Bar (Sumi-style with tabular counts) */}
            {sourceTabs.length > 1 && (
              <div
                role="tablist"
                aria-label="Game sources"
                className="flex items-center gap-0.5 p-1 rounded-xl bg-[rgb(var(--vesper-surface-rgb)/0.85)] border border-white/[0.1] overflow-x-auto no-scrollbar max-w-full"
              >
                {sourceTabs.map((src) => {
                  const active = activeSource === src.id;
                  return (
                    <button
                      key={src.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => {
                        setActiveSource(src.id);
                        setActiveCategory('All');
                        setVisibleCount(batchSize);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white/[0.1] border-white/[0.2] text-white'
                          : 'border-transparent text-[#9c98b6] hover:text-white hover:bg-white/[0.04]'
                      }`}
                    >
                      {src.id === 'modded' && (
                        <Wrench
                          className={`w-3 h-3 ${
                            active ? 'text-[var(--vesper-accent)]' : 'text-[#8480a1]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{src.label}</span>
                      <span
                        className={`tabular-nums text-[11px] ${
                          active
                            ? 'text-[var(--vesper-accent)] font-semibold'
                            : 'text-[#6e6a87]'
                        }`}
                      >
                        {src.count.toLocaleString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Search Input with "/" keycap hint */}
          <div className="relative w-full lg:w-72 shrink-0">
            <Search
              className="w-3.5 h-3.5 text-[#7f7b99] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(batchSize);
              }}
              placeholder={`Search ${filteredGames.length.toLocaleString()} games`}
              aria-label="Filter games"
              className="w-full h-9 pl-9 pr-9 rounded-xl bg-[rgb(var(--vesper-surface-rgb)/0.82)] border border-white/[0.11] text-xs sm:text-[13px] text-white placeholder:text-[#7f7b99] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)] focus:bg-[rgb(var(--vesper-surface-rgb)/0.98)] transition-colors"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setVisibleCount(batchSize);
                }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg flex items-center justify-center text-[#9e9bb8] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="hidden sm:inline-flex items-center justify-center w-5 h-5 rounded-md border border-white/[0.12] bg-white/[0.04] text-[10px] font-mono text-[#7f7b99] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
              >
                /
              </kbd>
            )}
          </div>
        </div>

        {/* Secondary Slim Filter Row: Genres + Sort */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            {scopedCategories.map((cat) => {
              const active = activeCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat.name);
                    setVisibleCount(batchSize);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    active
                      ? 'bg-[rgb(var(--vesper-glow-rgb)/0.2)] text-white border border-[rgb(var(--vesper-glow-rgb)/0.38)]'
                      : 'text-[#9e9bb8] hover:text-white hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>

          {mode !== 'recent' && (
            <div
              role="group"
              aria-label="Sort games"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08] self-start sm:self-auto shrink-0"
            >
              {(
                [
                  { id: 'featured', label: 'Featured' },
                  { id: 'popular', label: 'Popular' },
                  { id: 'az', label: 'A–Z' },
                ] as const
              ).map((opt) => {
                const active = sortMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSortMode(opt.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white/[0.14] text-white'
                        : 'text-[#9e9bb8] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Compact Resume Strip (only when returning player on unfiltered All tab) */}
      {!loading && !error && resumeGame && (
        <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.75)] px-3.5 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-8 rounded-lg overflow-hidden bg-white/[0.06] border border-white/[0.12] shrink-0">
              {(() => {
                const resumeSrc = resolveCardImage(resumeGame);
                return resumeSrc ? (
                  <img
                    src={resumeSrc}
                    alt={resumeGame.name}
                    referrerPolicy="no-referrer"
                    onError={() => advanceImageStage(resumeGame)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Gamepad2 className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                  </div>
                );
              })()}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--vesper-accent)] font-medium">
                Continue last session
              </p>
              <p className="text-sm font-semibold text-white truncate leading-tight">
                {resumeGame.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onLaunchGame(resumeGame)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-[#100f1a] hover:bg-white/90 text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>Resume</span>
          </button>
        </div>
      )}

      {/* Dedicated Modded Section Showcase (when viewing unfiltered All tab) */}
      {showModdedShowcase && (
        <section className="mb-8 rounded-2xl border border-[rgb(var(--vesper-glow-rgb)/0.25)] bg-[rgb(var(--vesper-surface-rgb)/0.72)] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3 mb-3.5">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles
                className="w-4 h-4 text-[var(--vesper-accent)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="font-display text-sm sm:text-base font-semibold text-white tracking-tight truncate">
                Modded &amp; Custom
              </h2>
              <span className="text-xs text-[#8f8ba8] hidden sm:inline">
                <span aria-hidden="true">· </span>
                Isolated saves &amp; built-in game mods
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveSource('modded');
                setActiveCategory('All');
                setVisibleCount(batchSize);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vesper-accent)] hover:underline cursor-pointer shrink-0 tabular-nums"
            >
              <span>View section ({moddedGames.length})</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {moddedGames.map((game) => renderGameCard(game, true))}
          </div>
        </section>
      )}

      {/* Dedicated Modded Header Banner (when inside Modded tab) */}
      {!loading && !error && isModdedTab && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="mb-6 rounded-2xl border border-[rgb(var(--vesper-glow-rgb)/0.3)] bg-[rgb(var(--vesper-surface-rgb)/0.82)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--vesper-accent)] mb-0.5">
              Vesper Modded Section
            </p>
            <h2 className="font-display text-lg font-bold text-white tracking-tight">
              Modified &amp; Cloud-Proxied Games
            </h2>
            <p className="text-xs text-[#a5a1c0] mt-1">
              Modded editions use their own isolated browser storage so your standard game saves stay untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveSource('all');
              setActiveCategory('All');
            }}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white transition-colors cursor-pointer self-start sm:self-auto shrink-0"
          >
            Back to All Games
          </button>
        </motion.div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 15 }).map((_, i) => (
            <div key={i} className="animate-pulse">
              <div className="aspect-[16/10] rounded-xl bg-white/[0.06] border border-white/[0.06]" />
              <div className="pt-2 space-y-1.5">
                <div className="h-3.5 bg-white/[0.08] rounded w-3/4" />
                <div className="h-2.5 bg-white/[0.05] rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="rounded-2xl border border-rose-400/30 bg-[rgb(var(--vesper-surface-rgb)/0.85)] p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-white mb-1">
            Unable to load game catalog
          </h2>
          <p className="text-sm text-[#cbc7e3] mb-4">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-white/[0.14] hover:bg-white/[0.22] cursor-pointer"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && filteredGames.length === 0 && (
        <div className="rounded-2xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.78)] p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-white mb-1">
            {mode === 'favorites'
              ? 'No favorite games yet'
              : mode === 'recent'
                ? 'No recent play history'
                : 'No matching games found'}
          </h2>
          <p className="text-sm text-[#a5a1c0] mb-5">
            {mode === 'favorites'
              ? 'Hover any game card and click the star to save it here.'
              : mode === 'recent'
                ? 'Launch any game and it will appear here to resume later.'
                : 'Try clearing your search or switching to a different source or genre.'}
          </p>
          {(searchQuery || activeCategory !== 'All' || activeSource !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('All');
                setActiveSource('all');
              }}
              className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-white/[0.14] hover:bg-white/[0.22] cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* Main Catalog Grid Header + 5-Column Sumi 16:10 Grid */}
      {!loading && !error && visibleGames.length > 0 && (
        <section>
          <div className="flex items-center justify-between gap-3 mb-3.5">
            <h2 className="font-display text-sm sm:text-base font-semibold text-white tracking-tight">
              {searchQuery.trim()
                ? `Results for "${searchQuery.trim()}"`
                : activeSourceLabel}
            </h2>
            <p className="text-[11px] font-mono tracking-wider uppercase text-[#7f7b99] tabular-nums">
              {filteredGames.length.toLocaleString()}{' '}
              {filteredGames.length === 1 ? 'game' : 'games'}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-4 gap-y-5">
            {visibleGames.map((game) => renderGameCard(game, isModdedTab))}
          </div>

          {remaining > 0 && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + batchSize)}
                className="px-6 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-medium text-white transition-colors cursor-pointer tabular-nums shadow-lg"
              >
                Load {Math.min(batchSize, remaining)} More ({remaining.toLocaleString()} remaining)
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
