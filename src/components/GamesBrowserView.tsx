import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Gamepad2, Play, Search, Star, X } from 'lucide-react';
import { searchGames } from '../lib/gameSearch';
import type { GameCategory, GameItem } from '../types/game';

export type CatalogMode = 'games' | 'favorites' | 'recent';
export type SortOption = 'featured' | 'popular' | 'az';

interface GamesBrowserViewProps {
  mode: CatalogMode;
  games: GameItem[];
  categories: { name: GameCategory; count: number }[];
  favoriteSet: Set<string>;
  recentOrderMap: Map<string, number>;
  initialQuery?: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onLaunchGame: (game: GameItem) => void;
  onToggleFavorite: (slug: string) => void;
}

const BATCH_SIZE = 36;

export function GamesBrowserView({
  mode,
  games,
  categories,
  favoriteSet,
  recentOrderMap,
  initialQuery = '',
  loading,
  error,
  onRetry,
  onLaunchGame,
  onToggleFavorite,
}: GamesBrowserViewProps) {
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState<GameCategory>('All');
  const [sortMode, setSortMode] = useState<SortOption>('featured');
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSearchQuery(initialQuery);
    setVisibleCount(BATCH_SIZE);
  }, [initialQuery]);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim();
    let list = games.filter((g) => {
      if (mode === 'favorites' && !favoriteSet.has(g.slug)) return false;
      if (mode === 'recent' && !recentOrderMap.has(g.slug)) return false;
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
  }, [games, mode, favoriteSet, recentOrderMap, activeCategory, searchQuery, sortMode]);

  // Featured or latest played hero spotlight when browsing unfiltered catalog
  const spotlightGame = useMemo(() => {
    if (mode !== 'games' || activeCategory !== 'All' || searchQuery.trim()) {
      return null;
    }
    const recentFirst = games.find((g) => recentOrderMap.get(g.slug) === 0 && !g.isExternal);
    if (recentFirst) return { game: recentFirst, isResume: true };
    const topFeatured = games.find((g) => g.featured && !g.isExternal);
    return topFeatured ? { game: topFeatured, isResume: false } : null;
  }, [games, mode, activeCategory, searchQuery, recentOrderMap]);

  const visibleGames = filteredGames.slice(0, visibleCount);
  const remaining = Math.max(0, filteredGames.length - visibleGames.length);

  const heading =
    mode === 'favorites'
      ? 'Favorite Games'
      : mode === 'recent'
        ? 'Recently Played'
        : 'Arcade Library';

  return (
    <div className="relative z-10 mx-auto max-w-[1320px] px-4 sm:px-6 pt-3 pb-28">
      {/* Header & Filter Controls */}
      <div className="rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.8)] backdrop-blur-2xl p-4 sm:p-5 mb-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div>
            <h1 className="font-display text-2xl sm:text-[26px] font-bold text-white tracking-tight">
              {heading}
            </h1>
            <p className="text-xs text-[#a5a1c0] tabular-nums mt-0.5">
              {filteredGames.length} games available
              <span aria-hidden="true"> · </span>
              Progress auto-saves locally
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-68">
              <Search
                className="w-4 h-4 text-[#9e9bb8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleCount(BATCH_SIZE);
                }}
                placeholder="Search games or creators..."
                aria-label="Filter games"
                className="w-full h-10 pl-10 pr-9 rounded-full bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[#9c98b6] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)] focus:bg-white/[0.09] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setVisibleCount(BATCH_SIZE);
                  }}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#9e9bb8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {mode !== 'recent' && (
              <div
                role="group"
                aria-label="Sort games"
                className="inline-flex items-center p-1 rounded-full bg-white/[0.05] border border-white/[0.1]"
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
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white/[0.16] text-white'
                          : 'text-[#a8a4c4] hover:text-white'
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

        {/* Genre Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {categories.map((cat) => {
            const active = activeCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.name);
                  setVisibleCount(BATCH_SIZE);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  active
                    ? 'bg-white/[0.16] border-white/[0.26] text-white'
                    : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {cat.name} ({cat.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Spotlight Card (Continue Last Played or Featured) */}
      {!loading && !error && spotlightGame && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="relative rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.86)] overflow-hidden mb-6 shadow-2xl"
        >
          {!failedImages[spotlightGame.game.slug] && (
            <img
              src={spotlightGame.game.image}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-30 blur-2xl scale-110"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgb(var(--vesper-surface-rgb) / 0.95) 0%, rgb(var(--vesper-surface-rgb) / 0.82) 52%, rgb(var(--vesper-surface-rgb) / 0.55) 100%)',
            }}
          />

          <div className="relative flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 p-5 sm:p-6">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-white/[0.06] border border-white/[0.16] shrink-0 shadow-xl">
                {!failedImages[spotlightGame.game.slug] ? (
                  <img
                    src={spotlightGame.game.image}
                    alt={spotlightGame.game.name}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({
                        ...prev,
                        [spotlightGame.game.slug]: true,
                      }))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Gamepad2 className="w-8 h-8 text-[var(--vesper-accent)]" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--vesper-accent)] mb-1">
                  {spotlightGame.isResume ? 'Continue Last Session' : 'Featured Pick'}
                  <span aria-hidden="true"> · </span>
                  {spotlightGame.game.category}
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
                  {spotlightGame.game.name}
                </h2>
                <p className="text-xs sm:text-sm text-[#b4b0cd] mt-0.5 truncate">
                  By {spotlightGame.game.author}
                  {spotlightGame.game.plays > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{spotlightGame.game.plays} plays</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto">
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() => onLaunchGame(spotlightGame.game)}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#141220] hover:bg-violet-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>{spotlightGame.isResume ? 'Resume Game' : 'Play Now'}</span>
              </motion.button>

              <button
                type="button"
                onClick={() => onToggleFavorite(spotlightGame.game.slug)}
                aria-label={
                  favoriteSet.has(spotlightGame.game.slug)
                    ? `Remove ${spotlightGame.game.name} from favorites`
                    : `Add ${spotlightGame.game.name} to favorites`
                }
                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.14] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Star
                  className={`w-4 h-4 ${
                    favoriteSet.has(spotlightGame.game.slug)
                      ? 'fill-amber-300 text-amber-300'
                      : 'text-white/80'
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </motion.section>
      )}

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl border border-white/[0.08] bg-white/[0.04] overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-white/[0.06]" />
              <div className="p-3.5 space-y-2">
                <div className="h-4 bg-white/[0.08] rounded w-3/4" />
                <div className="h-3 bg-white/[0.05] rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="rounded-2xl border border-rose-400/30 bg-[rgb(var(--vesper-surface-rgb)/0.85)] backdrop-blur-xl p-8 text-center">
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
        <div className="rounded-2xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.78)] backdrop-blur-xl p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-white mb-1">
            {mode === 'favorites'
              ? 'No favorite games yet'
              : mode === 'recent'
                ? 'No recent play history'
                : 'No matching games found'}
          </h2>
          <p className="text-sm text-[#a5a1c0] mb-5">
            {mode === 'favorites'
              ? 'Click the star on any game card to save it here.'
              : mode === 'recent'
                ? 'Launch any game and it will appear here to resume later.'
                : 'Try clearing your search or choosing a different genre.'}
          </p>
          {(searchQuery || activeCategory !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('All');
              }}
              className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-white/[0.14] hover:bg-white/[0.22] cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* Games Grid */}
      {!loading && !error && visibleGames.length > 0 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {visibleGames.map((game, idx) => {
              const isFav = favoriteSet.has(game.slug);
              const isRecent = recentOrderMap.has(game.slug);
              return (
                <motion.article
                  key={game.slug}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: Math.min(idx % BATCH_SIZE, 18) * 0.016,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={{ y: -4 }}
                  className="group relative flex flex-col rounded-2xl border border-white/[0.09] bg-[rgb(var(--vesper-surface-rgb)/0.8)] hover:bg-[rgb(var(--vesper-surface-rgb)/0.95)] hover:border-white/[0.24] backdrop-blur-xl overflow-hidden transition-colors duration-200 shadow-lg"
                >
                  <button
                    type="button"
                    onClick={() => onLaunchGame(game)}
                    className="flex flex-col flex-1 text-left cursor-pointer"
                  >
                    <div className="relative aspect-[4/3] w-full bg-white/[0.04] overflow-hidden border-b border-white/[0.06]">
                      {!failedImages[game.slug] ? (
                        <img
                          src={game.image}
                          alt={game.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [game.slug]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.06]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <Gamepad2 className="w-7 h-7 text-[#9e9bb8] mb-2" aria-hidden="true" />
                          <span className="text-xs font-medium text-[#cbc7e3] line-clamp-2">
                            {game.name}
                          </span>
                        </div>
                      )}

                      {/* Subtle bottom gradient + hover play affordance */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-60 group-hover:opacity-90 transition-opacity"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                      >
                        <div className="w-10 h-10 rounded-full bg-white/90 text-[#141220] flex items-center justify-center shadow-xl">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </div>
                      </div>
                    </div>

                    <div className="p-3">
                      <h3 className="font-display text-sm font-semibold text-white truncate mb-0.5">
                        {game.name}
                      </h3>
                      <p className="text-xs text-[#9e9bb8] truncate">
                        {game.author}
                        <span aria-hidden="true"> · </span>
                        {game.category}
                        {isRecent && mode === 'games' && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-violet-200/90">Played</span>
                          </>
                        )}
                      </p>
                    </div>
                  </button>

                  <motion.button
                    whileTap={{ scale: 0.85 }}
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
                    className={`absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition-all cursor-pointer ${
                      isFav
                        ? 'bg-[#151320]/80 border-amber-300/40 text-amber-300 opacity-100'
                        : 'bg-[#151320]/65 border-white/[0.14] text-white/75 hover:text-white opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-300 text-amber-300' : ''}`}
                      aria-hidden="true"
                    />
                  </motion.button>
                </motion.article>
              );
            })}
          </div>

          {remaining > 0 && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + BATCH_SIZE)}
                className="px-6 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-medium text-white transition-colors cursor-pointer tabular-nums shadow-lg"
              >
                Show {Math.min(BATCH_SIZE, remaining)} More Games ({remaining} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
