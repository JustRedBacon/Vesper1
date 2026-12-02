import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bot, Gamepad2, Globe, MessageSquare, Music, Play, Plus, Search, Sparkles, X, Youtube } from 'lucide-react';
import { looksLikeUrl } from '../lib/epoxyProxy';
import { searchGames } from '../lib/gameSearch';
import { extractYouTubeVideoId } from '../types/youtube';
import type { GameItem } from '../types/game';

interface HomeStageProps {
  userName: string;
  use24Hour: boolean;
  games: GameItem[];
  pinnedSlugs: string[];
  recentSlugs?: string[];
  onLaunchGame: (game: GameItem) => void;
  onSearchInCatalog: (query: string) => void;
  onOpenYouTube: (queryOrUrl?: string) => void;
  onOpenMusic?: (query?: string) => void;
  onOpenAI?: (prompt?: string) => void;
  onOpenChat?: () => void;
  onOpenUpdateLogs?: () => void;
  onOpenProxy: (urlOrQuery?: string) => void;
  onAddPin: (slug: string) => void;
  onRemovePin: (slug: string) => void;
}

function getGreeting(hour: number): string {
  if (hour < 12) return 'good morning';
  if (hour < 17) return 'good afternoon';
  return 'good evening';
}

function formatClock(date: Date, use24Hour: boolean): string {
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  if (use24Hour) {
    return `${String(hours).padStart(2, '0')}:${minutes}`;
  }
  const h12 = hours % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${minutes}`;
}

export function HomeStage({
  userName,
  use24Hour,
  games,
  pinnedSlugs,
  recentSlugs = [],
  onLaunchGame,
  onSearchInCatalog,
  onOpenYouTube,
  onOpenMusic,
  onOpenAI,
  onOpenChat,
  onOpenUpdateLogs,
  onOpenProxy,
  onAddPin,
  onRemovePin,
}: HomeStageProps) {
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setNow(new Date());
    }, 15_000);
    const onVisibility = () => {
      if (!document.hidden) setNow(new Date());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        !pickerOpen
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  const greetingText = useMemo(() => {
    const base = getGreeting(now.getHours());
    return userName ? `${base}, ${userName}` : base;
  }, [now, userName]);

  const clockText = useMemo(() => formatClock(now, use24Hour), [now, use24Hour]);

  const gamesBySlug = useMemo(() => new Map(games.map((g) => [g.slug, g])), [games]);

  const pinnedGames = useMemo(() => {
    return pinnedSlugs
      .map((slug) => gamesBySlug.get(slug))
      .filter((g): g is GameItem => Boolean(g))
      .slice(0, 6);
  }, [gamesBySlug, pinnedSlugs]);

  const recentGames = useMemo(() => {
    return recentSlugs
      .map((slug) => gamesBySlug.get(slug))
      .filter((g): g is GameItem => Boolean(g))
      .slice(0, 3);
  }, [gamesBySlug, recentSlugs]);

  const quickResults = useMemo(() => {
    if (!query.trim()) return [];
    return searchGames(games, query).slice(0, 6);
  }, [games, query]);

  const pickerResults = useMemo(() => {
    const pinnedSet = new Set(pinnedSlugs);
    const unpinned = games.filter((g) => !pinnedSet.has(g.slug));
    if (!pickerQuery.trim()) return unpinned.slice(0, 24);
    return searchGames(unpinned, pickerQuery).slice(0, 24);
  }, [games, pinnedSlugs, pickerQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      onSearchInCatalog('');
      return;
    }
    if (extractYouTubeVideoId(trimmed)) {
      onOpenYouTube(trimmed);
      setQuery('');
      return;
    }
    if (looksLikeUrl(trimmed)) {
      onOpenProxy(trimmed);
      setQuery('');
      return;
    }
    if (quickResults.length === 1) {
      onLaunchGame(quickResults[0]);
      setQuery('');
      return;
    }
    if (quickResults.length === 0) {
      onOpenProxy(trimmed);
      setQuery('');
      return;
    }
    onSearchInCatalog(trimmed);
  };

  return (
    <div className="relative z-10 flex flex-col items-center justify-center min-h-[calc(100vh-128px)] px-4 pt-4 pb-28">
      <div className="w-full max-w-[600px] flex flex-col items-center text-center">
        {onOpenUpdateLogs && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-3 mb-3 text-xs text-[#cbc7e3]"
          >
            <button
              type="button"
              onClick={onOpenUpdateLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.11] text-xs font-medium text-[#e4e1f5] hover:text-white transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
              <span>Vesper V2</span>
              <span aria-hidden="true" className="text-white/30">·</span>
              <span className="text-[var(--vesper-accent)]">What&rsquo;s New</span>
            </button>
            {onOpenChat && (
              <button
                type="button"
                onClick={onOpenChat}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.11] text-xs font-medium text-[#e4e1f5] hover:text-white transition-colors cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                <span>Community Chat</span>
              </button>
            )}
          </motion.div>
        )}

        {/* Greeting + Giant Clock */}
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="text-base sm:text-xl font-medium text-[#dcd8f2]/90 tracking-tight mb-1"
        >
          {greetingText}
        </motion.p>
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
          className="font-display font-extrabold bg-gradient-to-b from-white via-[#eaecfa] to-[#c4bfdf] bg-clip-text text-transparent leading-none tracking-[-0.03em] tabular-nums select-none mb-7 drop-shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
          style={{ fontSize: 'clamp(4.25rem, 11vw, 6.5rem)' }}
        >
          {clockText}
        </motion.div>

        {/* Frosted Glass Omnibox */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full mb-8"
        >
          <form onSubmit={handleSearchSubmit} className="relative group">
            <Search
              className="w-4 h-4 text-[#9e9bb8] group-focus-within:text-[var(--vesper-accent)] transition-colors absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 160)}
              placeholder={`Search ${games.length || 500}+ games or enter any URL`}
              aria-label="Search games or enter URL"
              className="w-full h-13 pl-12 pr-20 rounded-full bg-[rgb(var(--vesper-surface-rgb)/0.74)] border border-white/[0.14] backdrop-blur-2xl text-sm text-white placeholder:text-[#9c98b6] focus:outline-none focus:border-white/35 focus:bg-[rgb(var(--vesper-surface-rgb)/0.9)] focus:ring-4 focus:ring-white/10 transition-all shadow-2xl"
            />
            {!query && !searchFocused && (
              <span
                aria-hidden="true"
                className="hidden sm:inline-flex items-center justify-center px-2 py-0.5 rounded-md border border-white/[0.1] bg-white/[0.04] text-[11px] font-mono text-[#9e9bb8] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none"
              >
                /
              </span>
            )}
            {query && (
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#9e9bb8] hover:text-white hover:bg-white/[0.1] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="submit"
                  aria-label="Go"
                  className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.14] hover:bg-white/[0.24] text-white transition-colors cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </form>

          {/* Instant Live Game & Proxy Suggestions Dropdown */}
          <AnimatePresence>
            {searchFocused && query.trim() && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="absolute left-0 right-0 top-15 z-30 rounded-2xl border border-white/[0.13] bg-[rgb(var(--vesper-surface-rgb)/0.95)] backdrop-blur-2xl shadow-2xl overflow-hidden text-left"
              >
                <div className="p-1.5 space-y-0.5">
                  {extractYouTubeVideoId(query.trim()) && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onOpenYouTube(query.trim());
                        setQuery('');
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 transition-colors cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-rose-500/20 flex items-center justify-center shrink-0">
                        <Youtube className="w-4 h-4 text-rose-300" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">
                          Watch directly in Vesper YouTube
                        </p>
                        <p className="text-xs text-rose-200/80 truncate">
                          Instant player without full-site proxy
                        </p>
                      </div>
                    </button>
                  )}

                  {looksLikeUrl(query.trim()) && !extractYouTubeVideoId(query.trim()) && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onOpenProxy(query.trim());
                        setQuery('');
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.14)] hover:bg-[rgb(var(--vesper-glow-rgb)/0.24)] transition-colors cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[rgb(var(--vesper-glow-rgb)/0.2)] flex items-center justify-center shrink-0">
                        <Globe className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">
                          Open {query.trim()}
                        </p>
                        <p className="text-xs text-[#cbc7e3] truncate">
                          Browse via Vesper Proxy
                        </p>
                      </div>
                    </button>
                  )}

                  {quickResults.map((game) => (
                    <button
                      key={game.slug}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onLaunchGame(game);
                        setQuery('');
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      {game.image && !failedImages[game.slug] ? (
                        <img
                          src={game.image}
                          alt=""
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [game.slug]: true }))
                          }
                          className="w-9 h-9 rounded-lg object-cover bg-white/[0.06] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                          <Gamepad2 className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">
                          {game.name}
                        </p>
                        <p className="text-xs text-[#9e9bb8] truncate">
                          {game.author} <span aria-hidden="true">·</span> {game.category}
                        </p>
                      </div>
                    </button>
                  ))}

                  {quickResults.length > 0 && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onSearchInCatalog(query.trim());
                      }}
                      className="w-full px-3 py-2 text-xs font-medium text-[var(--vesper-accent)] hover:bg-white/[0.06] rounded-xl text-center cursor-pointer"
                    >
                      See all game results for &ldquo;{query.trim()}&rdquo;
                    </button>
                  )}

                  {!looksLikeUrl(query.trim()) && (
                    <>
                      {onOpenAI && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onOpenAI(query.trim());
                            setQuery('');
                          }}
                          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#e0d8ef] hover:text-white hover:bg-white/[0.06] rounded-xl text-center cursor-pointer"
                        >
                          <Bot className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                          <span>Ask Vesper AI: &ldquo;{query.trim()}&rdquo;</span>
                        </button>
                      )}
                      {onOpenMusic && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onOpenMusic(query.trim());
                            setQuery('');
                          }}
                          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#e0d8ef] hover:text-white hover:bg-white/[0.06] rounded-xl text-center cursor-pointer"
                        >
                          <Music className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                          <span>Search Music for &ldquo;{query.trim()}&rdquo;</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onOpenYouTube(query.trim());
                          setQuery('');
                        }}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#e0d8ef] hover:text-white hover:bg-white/[0.06] rounded-xl text-center cursor-pointer"
                      >
                        <Youtube className="w-3.5 h-3.5 text-rose-300" aria-hidden="true" />
                        <span>Search YouTube for &ldquo;{query.trim()}&rdquo;</span>
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onOpenProxy(query.trim());
                          setQuery('');
                        }}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.06] rounded-xl text-center cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                        <span>Search the web for &ldquo;{query.trim()}&rdquo; via Proxy</span>
                      </button>
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Pinned Quick-Launch Squircle Tiles */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-4 sm:gap-5 w-full max-w-[540px]">
          {pinnedGames.map((game, idx) => (
            <motion.div
              key={game.slug}
              initial={{ opacity: 0, y: 12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.28, delay: 0.1 + idx * 0.035, ease: [0.16, 1, 0.3, 1] }}
              className="group relative flex flex-col items-center"
            >
              <motion.button
                whileHover={{ y: -4, scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                type="button"
                onClick={() => onLaunchGame(game)}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[rgb(var(--vesper-surface-rgb)/0.9)] border border-white/[0.14] hover:border-white/35 p-1 flex items-center justify-center overflow-hidden transition-colors cursor-pointer shadow-xl"
                aria-label={`Launch ${game.name}`}
              >
                {game.image && !failedImages[game.slug] ? (
                  <img
                    src={game.image}
                    alt={game.name}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [game.slug]: true }))
                    }
                    className="w-full h-full rounded-[12px] object-cover"
                  />
                ) : (
                  <Gamepad2 className="w-6 h-6 text-[var(--vesper-accent)]" aria-hidden="true" />
                )}
              </motion.button>

              <button
                type="button"
                onClick={() => onRemovePin(game.slug)}
                aria-label={`Unpin ${game.name}`}
                title="Unpin shortcut"
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute -top-1.5 right-0.5 w-5 h-5 rounded-full bg-[rgb(var(--vesper-surface-rgb)/0.95)] border border-white/20 text-[#cbc7e3] hover:text-white flex items-center justify-center transition-opacity cursor-pointer shadow-md"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>

              <span className="mt-2 text-xs font-medium text-[#d4d0ea] group-hover:text-white transition-colors truncate max-w-[78px]">
                {game.name}
              </span>
            </motion.div>
          ))}

          {pinnedGames.length < 6 && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.28, delay: 0.1 + pinnedGames.length * 0.035, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center"
            >
              <motion.button
                whileHover={{ y: -4, scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                type="button"
                onClick={() => setPickerOpen(true)}
                aria-label="Add game shortcut"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white/[0.045] border border-dashed border-white/[0.16] hover:bg-white/[0.1] hover:border-white/[0.28] backdrop-blur-xl flex items-center justify-center text-[#cbc7e3] hover:text-white transition-colors cursor-pointer shadow-lg"
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </motion.button>
              <span className="mt-2 text-xs text-[#a9a4c7]">Add</span>
            </motion.div>
          )}
        </div>

        {/* Continue Playing Strip — resume saved games without tab clutter */}
        {recentGames.length > 0 && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Continue playing"
            className="w-full max-w-[540px] mt-8 pt-6 border-t border-white/[0.08] text-left"
          >
            <div className="flex items-center justify-between mb-3 px-0.5">
              <h2 className="text-xs font-medium text-[#b4b0cd]">Continue Playing</h2>
              <span className="text-[11px] text-[#8d88aa]">Game saves stay on this browser</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {recentGames.map((game) => (
                <motion.button
                  key={game.slug}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => onLaunchGame(game)}
                  className="group flex items-center gap-2.5 p-2 rounded-xl bg-[rgb(var(--vesper-surface-rgb)/0.88)] hover:bg-[rgb(var(--vesper-surface-rgb)/0.96)] border border-white/[0.1] hover:border-white/25 text-left transition-colors cursor-pointer"
                >
                  {game.image && !failedImages[game.slug] ? (
                    <img
                      src={game.image}
                      alt=""
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [game.slug]: true }))
                      }
                      className="w-9 h-9 rounded-lg object-cover bg-white/[0.06] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                      <Gamepad2 className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">{game.name}</p>
                    <p className="text-[11px] text-[#9e9bb8] truncate">{game.category}</p>
                  </div>
                  <Play
                    className="w-3.5 h-3.5 text-[#9e9bb8] group-hover:text-white transition-colors shrink-0 mr-1"
                    aria-hidden="true"
                  />
                </motion.button>
              ))}
            </div>
          </motion.section>
        )}
      </div>

      {/* Add Shortcut Picker Modal */}
      <AnimatePresence>
        {pickerOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Pin a game to Home"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-[#0d0c16]/65 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg rounded-2xl border border-white/[0.14] bg-[rgb(var(--vesper-surface-rgb)/0.96)] backdrop-blur-2xl p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-semibold text-white">
                  Pin a Game Shortcut
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setPickerQuery('');
                  }}
                  aria-label="Close picker"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9e9bb8] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <input
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search games to pin..."
                autoFocus
                className="w-full h-10 px-3.5 mb-3 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[#8e8aad] focus:outline-none focus:border-violet-300/50"
              />

              <div className="max-h-72 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                {pickerResults.map((game) => (
                  <button
                    key={game.slug}
                    type="button"
                    onClick={() => {
                      onAddPin(game.slug);
                      setPickerOpen(false);
                      setPickerQuery('');
                    }}
                    className="flex items-center gap-3 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-left transition-colors cursor-pointer"
                  >
                    {game.image && !failedImages[game.slug] ? (
                      <img
                        src={game.image}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [game.slug]: true }))
                        }
                        className="w-9 h-9 rounded-lg object-cover shrink-0 bg-white/[0.06]"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                        <Gamepad2 className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">
                        {game.name}
                      </p>
                      <p className="text-[11px] text-[#9e9bb8] truncate">
                        {game.category}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
