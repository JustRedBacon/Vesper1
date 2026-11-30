import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Gamepad2, Search, Star, X } from 'lucide-react';
import type { GameCategory, GameItem } from '../types/game';

export type CatalogMode = 'games' | 'favorites' | 'recent';
export type SortOption = 'featured' | 'az' | 'popular';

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

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = games.filter((g) => {
      if (mode === 'favorites' && !favoriteSet.has(g.slug)) return false;
      if (mode === 'recent' && !recentOrderMap.has(g.slug)) return false;
      if (activeCategory !== 'All' && g.category !== activeCategory) return false;
      if (q) {
        return (
          g.name.toLowerCase().includes(q) ||
          g.author.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q)
        );
      }
      return true;
    });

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

  const visibleGames = filteredGames.slice(0, visibleCount);
  const remaining = Math.max(0, filteredGames.length - visibleGames.length);

  const heading =
    mode === 'favorites'
      ? 'Favorite Games'
      : mode === 'recent'
        ? 'Recently Played'
        : 'All Games';

  return (
    <div className="relative z-10 mx-auto max-w-[1280px] px-4 sm:px-6 pt-4 pb-28">
      {/* Header & Controls Glass Panel */}
      <div className="rounded-2xl border border-white/[0.11] bg-[#1a1829]/72 backdrop-blur-2xl p-5 mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              {heading}
            </h1>
            <p className="text-xs text-[#a5a1c0] tabular-nums mt-0.5">
              {filteredGames.length} games available
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-72">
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
                placeholder="Search games or authors..."
                aria-label="Filter games"
                className="w-full h-10 pl-10 pr-9 rounded-full bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[#9c98b6] focus:outline-none focus:border-violet-300/50"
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
              <select
                aria-label="Sort games"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortOption)}
                className="h-10 px-3.5 rounded-full bg-[#242136] border border-white/[0.12] text-xs font-medium text-white focus:outline-none focus:border-violet-300/50 cursor-pointer"
              >
                <option value="featured">Featured First</option>
                <option value="az">Alphabetical (A–Z)</option>
                <option value="popular">Most Played</option>
              </select>
            )}
          </div>
        </div>

        {/* Genre Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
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
                    ? 'bg-white/[0.18] border-white/[0.28] text-white'
                    : 'bg-white/[0.04] border-white/[0.09] text-[#b4b0cd] hover:text-white hover:bg-white/[0.09]'
                }`}
              >
                {cat.name} ({cat.count})
              </button>
            );
          })}
        </div>
      </div>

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
        <div className="rounded-2xl border border-rose-400/30 bg-[#251828]/80 backdrop-blur-xl p-8 text-center">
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
        <div className="rounded-2xl border border-white/[0.1] bg-[#1a1829]/75 backdrop-blur-xl p-10 text-center">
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
                ? 'Launch any game and it will show up in your play history.'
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
              return (
                <motion.article
                  key={game.slug}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: Math.min(idx % BATCH_SIZE, 18) * 0.018,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={{ y: -3 }}
                  className="group relative flex flex-col rounded-2xl border border-white/[0.09] bg-[#1b192b]/75 hover:bg-[#232037]/85 hover:border-violet-300/35 backdrop-blur-xl overflow-hidden transition-colors duration-200"
                >
                  <button
                    type="button"
                    onClick={() => onLaunchGame(game)}
                    className="flex flex-col flex-1 text-left cursor-pointer"
                  >
                    <div className="aspect-[4/3] w-full bg-white/[0.04] overflow-hidden border-b border-white/[0.06]">
                      {!failedImages[game.slug] ? (
                        <img
                          src={game.image}
                          alt={game.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [game.slug]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <Gamepad2 className="w-7 h-7 text-[#9e9bb8] mb-2" aria-hidden="true" />
                          <span className="text-xs font-medium text-[#cbc7e3] line-clamp-2">
                            {game.name}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3 pr-10">
                      <h3 className="font-display text-sm font-semibold text-white truncate mb-0.5">
                        {game.name}
                      </h3>
                      <p className="text-xs text-[#9e9bb8] truncate">
                        {game.author} <span aria-hidden="true">·</span> {game.category}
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
                    className={`absolute bottom-1.5 right-1 w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                      isFav
                        ? 'text-amber-300 hover:bg-white/[0.08]'
                        : 'text-[#7e7a99] hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    <Star
                      className={`w-4 h-4 ${isFav ? 'fill-amber-300 text-amber-300' : ''}`}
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
                className="px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] text-xs font-medium text-white transition-colors cursor-pointer tabular-nums"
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
