import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Bookmark,
  ExternalLink,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Tv2,
  X,
  Youtube,
} from 'lucide-react';
import {
  YOUTUBE_TOPICS,
  extractYouTubeVideoId,
  type YouTubeTopic,
  type YouTubeVideo,
} from '../types/youtube';

const YT_SAVED_KEY = 'vesper.youtube.saved.v1';
const YT_HISTORY_KEY = 'vesper.youtube.history.v1';

interface YouTubeBrowserViewProps {
  initialQueryOrUrl?: string;
  onOpenInProxy?: (url: string) => void;
}

type FeedTab = YouTubeTopic | 'saved' | 'history';

function readStoredVideos(key: string): YouTubeVideo[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is YouTubeVideo =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.channel === 'string',
    );
  } catch {
    return [];
  }
}

function writeStoredVideos(key: string, items: YouTubeVideo[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function YouTubeBrowserView({
  initialQueryOrUrl = '',
  onOpenInProxy,
}: YouTubeBrowserViewProps) {
  const playerIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [searchInput, setSearchInput] = useState(() => {
    return extractYouTubeVideoId(initialQueryOrUrl) ? '' : initialQueryOrUrl;
  });
  const [activeTab, setActiveTab] = useState<FeedTab>('trending');
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<YouTubeVideo | null>(null);
  const [useStandardDomain, setUseStandardDomain] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [savedVideos, setSavedVideos] = useState<YouTubeVideo[]>(() =>
    readStoredVideos(YT_SAVED_KEY),
  );
  const [historyVideos, setHistoryVideos] = useState<YouTubeVideo[]>(() =>
    readStoredVideos(YT_HISTORY_KEY),
  );
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  const recordHistory = useCallback((video: YouTubeVideo) => {
    setHistoryVideos((prev) => {
      const next = [video, ...prev.filter((v) => v.id !== video.id)].slice(0, 24);
      writeStoredVideos(YT_HISTORY_KEY, next);
      return next;
    });
  }, []);

  const toggleSaveVideo = useCallback((video: YouTubeVideo) => {
    setSavedVideos((prev) => {
      const exists = prev.some((v) => v.id === video.id);
      const next = exists
        ? prev.filter((v) => v.id !== video.id)
        : [video, ...prev].slice(0, 40);
      writeStoredVideos(YT_SAVED_KEY, next);
      return next;
    });
  }, []);

  const fetchFeed = useCallback(
    async (opts: { q?: string; category?: YouTubeTopic }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (opts.q) params.set('q', opts.q);
        if (opts.category) params.set('category', opts.category);
        const resp = await fetch(`/api/youtube/search?${params.toString()}`);
        if (!resp.ok) {
          throw new Error(`YouTube search returned ${resp.status}`);
        }
        const data = (await resp.json()) as { items?: YouTubeVideo[] };
        setVideos(data.items || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load YouTube videos.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const playVideoById = useCallback(
    async (id: string, seed?: YouTubeVideo) => {
      const fallback: YouTubeVideo = seed || {
        id,
        title: 'Loading video...',
        channel: 'YouTube',
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        duration: '',
        views: '',
        publishedTime: '',
      };
      setActiveVideo(fallback);
      setUseStandardDomain(false);
      if (seed) {
        recordHistory(seed);
        return;
      }
      try {
        const resp = await fetch(`/api/youtube/video/${encodeURIComponent(id)}`);
        if (resp.ok) {
          const info = (await resp.json()) as YouTubeVideo;
          setActiveVideo(info);
          recordHistory(info);
        } else {
          recordHistory(fallback);
        }
      } catch {
        recordHistory(fallback);
      }
    },
    [recordHistory],
  );

  // Initial load or updated seed from Home omnibox: direct video link, query, or trending feed
  useEffect(() => {
    const trimmed = initialQueryOrUrl.trim();
    const directId = extractYouTubeVideoId(trimmed);
    if (directId) {
      setSearchInput('');
      void playVideoById(directId);
      void fetchFeed({ category: 'trending' });
      return;
    }
    if (trimmed) {
      setSearchInput(trimmed);
      setActiveVideo(null);
      void fetchFeed({ q: trimmed });
      return;
    }
    void fetchFeed({ category: 'trending' });
  }, [initialQueryOrUrl, fetchFeed, playVideoById]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (!trimmed) {
      if (activeTab !== 'saved' && activeTab !== 'history') {
        void fetchFeed({ category: activeTab });
      }
      return;
    }
    const videoId = extractYouTubeVideoId(trimmed);
    if (videoId) {
      void playVideoById(videoId);
      return;
    }
    setActiveVideo(null);
    if (activeTab === 'saved' || activeTab === 'history') {
      setActiveTab('trending');
    }
    void fetchFeed({ q: trimmed });
  };

  const handleSelectTopic = (tab: FeedTab) => {
    setActiveTab(tab);
    setActiveVideo(null);
    setError(null);
    if (tab === 'saved' || tab === 'history') {
      setLoading(false);
      return;
    }
    setSearchInput('');
    void fetchFeed({ category: tab });
  };

  const handleFullscreen = () => {
    const el = playerIframeRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const displayedList =
    activeTab === 'saved'
      ? savedVideos
      : activeTab === 'history'
        ? historyVideos
        : videos;

  const upNextVideos = activeVideo
    ? displayedList.filter((v) => v.id !== activeVideo.id).slice(0, 12)
    : [];

  const isActiveSaved = activeVideo
    ? savedVideos.some((v) => v.id === activeVideo.id)
    : false;

  const embedSrc = activeVideo
    ? `https://${
        useStandardDomain ? 'www.youtube.com' : 'www.youtube-nocookie.com'
      }/embed/${encodeURIComponent(activeVideo.id)}?autoplay=1&rel=0&playsinline=1`
    : '';

  return (
    <div className="relative z-10 mx-auto max-w-[1340px] px-4 sm:px-6 pt-3 pb-28">
      {/* Header & Direct Search Bar */}
      <div className="rounded-2xl border border-white/[0.11] bg-[#181626]/80 backdrop-blur-2xl p-4 sm:p-5 mb-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/25 flex items-center justify-center shrink-0">
              <Youtube className="w-5 h-5 text-rose-300" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-[26px] font-bold text-white tracking-tight">
                YouTube
              </h1>
              <p className="text-xs text-[#a5a1c0] mt-0.5">
                Search videos or paste any YouTube link to watch directly
              </p>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="relative w-full lg:w-[440px]">
            <Search
              className="w-4 h-4 text-[#9e9bb8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search videos or paste youtube.com / youtu.be link..."
              aria-label="Search YouTube or paste video URL"
              className="w-full h-10 pl-10 pr-24 rounded-full bg-white/[0.06] border border-white/[0.13] text-sm text-white placeholder:text-[#9c98b6] focus:outline-none focus:border-rose-300/45 focus:bg-white/[0.09] transition-colors"
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[#9e9bb8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="submit"
                className="px-3.5 h-7 rounded-full bg-white/[0.15] hover:bg-white/[0.24] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Watch
              </button>
            </div>
          </form>
        </div>

        {/* Topic & Library Navigation Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {YOUTUBE_TOPICS.map((topic) => {
            const active = activeTab === topic.id;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => handleSelectTopic(topic.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/[0.16] border-white/[0.26] text-white'
                    : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {topic.label}
              </button>
            );
          })}

          <div className="w-px h-4 bg-white/[0.12] mx-1 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => handleSelectTopic('saved')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeTab === 'saved'
                ? 'bg-white/[0.16] border-white/[0.26] text-white'
                : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            Saved ({savedVideos.length})
          </button>

          <button
            type="button"
            onClick={() => handleSelectTopic('history')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeTab === 'history'
                ? 'bg-white/[0.16] border-white/[0.26] text-white'
                : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            Watched ({historyVideos.length})
          </button>
        </div>
      </div>

      {/* Active Direct Video Player Stage */}
      <AnimatePresence mode="wait">
        {activeVideo && (
          <motion.section
            key={activeVideo.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`grid gap-5 mb-8 ${
              theaterMode || upNextVideos.length === 0
                ? 'grid-cols-1'
                : 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]'
            }`}
          >
            {/* Primary Video Stage */}
            <div className="rounded-2xl border border-white/[0.12] bg-[#161423]/90 backdrop-blur-2xl overflow-hidden shadow-2xl">
              {/* Player Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>All Videos</span>
                </button>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setUseStandardDomain((v) => !v)}
                    title="Switch YouTube embed host if video fails to play"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{useStandardDomain ? 'Standard Embed' : 'Privacy Embed'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleSaveVideo(activeVideo)}
                    aria-pressed={isActiveSaved}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActiveSaved
                        ? 'bg-violet-400/20 border-violet-300/35 text-violet-100'
                        : 'bg-white/[0.05] border-white/[0.1] text-[#cbc7e3] hover:text-white hover:bg-white/[0.1]'
                    }`}
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 ${isActiveSaved ? 'fill-current' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isActiveSaved ? 'Saved' : 'Save'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTheaterMode((v) => !v)}
                    className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Tv2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{theaterMode ? 'Split View' : 'Theater'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleFullscreen}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.18] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Fullscreen</span>
                  </button>
                </div>
              </div>

              {/* 16:9 Native Video Frame */}
              <div className="relative aspect-video w-full bg-black">
                <iframe
                  key={`${activeVideo.id}-${useStandardDomain ? 'std' : 'nocookie'}`}
                  ref={playerIframeRef}
                  src={embedSrc}
                  title={activeVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>

              {/* Video Metadata Footer */}
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-xl font-semibold text-white leading-snug">
                    {activeVideo.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#a5a1c0] mt-1">
                    {activeVideo.channel}
                    {activeVideo.views && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">{activeVideo.views}</span>
                      </>
                    )}
                    {activeVideo.publishedTime && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{activeVideo.publishedTime}</span>
                      </>
                    )}
                  </p>
                </div>

                {onOpenInProxy && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInProxy(
                        `https://www.youtube.com/watch?v=${encodeURIComponent(activeVideo.id)}`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-[#b4b0cd] hover:text-white bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Open in Proxy</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Up Next Sidebar Queue */}
            {!theaterMode && upNextVideos.length > 0 && (
              <aside
                aria-label="Up Next"
                className="rounded-2xl border border-white/[0.11] bg-[#181626]/80 backdrop-blur-2xl p-3.5 flex flex-col max-h-[600px]"
              >
                <div className="flex items-center justify-between px-1 pb-3 mb-2 border-b border-white/[0.08]">
                  <h3 className="font-display text-sm font-semibold text-white">Up Next</h3>
                  <span className="text-xs text-[#9e9bb8] tabular-nums">
                    {upNextVideos.length} videos
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {upNextVideos.map((vid) => (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => void playVideoById(vid.id, vid)}
                      className="group w-full flex items-start gap-3 p-2 rounded-xl hover:bg-white/[0.07] text-left transition-colors cursor-pointer"
                    >
                      <div className="relative w-32 aspect-video rounded-lg overflow-hidden bg-black/50 shrink-0">
                        <img
                          src={vid.thumbnail}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        {vid.duration && (
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-white tabular-nums">
                            {vid.duration}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-white line-clamp-2 leading-snug">
                          {vid.title}
                        </p>
                        <p className="text-[11px] text-[#9e9bb8] truncate mt-1">
                          {vid.channel}
                        </p>
                        {vid.views && (
                          <p className="text-[11px] text-[#7f7a9e] truncate tabular-nums">
                            {vid.views}
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </aside>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-white/[0.08] bg-white/[0.04] overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-white/[0.06]" />
              <div className="p-3.5 space-y-2">
                <div className="h-4 bg-white/[0.08] rounded w-5/6" />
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
            Unable to load YouTube videos
          </h2>
          <p className="text-sm text-[#cbc7e3] mb-4">{error}</p>
          <button
            type="button"
            onClick={() =>
              void fetchFeed(
                searchInput.trim()
                  ? { q: searchInput.trim() }
                  : { category: activeTab === 'saved' || activeTab === 'history' ? 'trending' : activeTab },
              )
            }
            className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-white/[0.14] hover:bg-white/[0.22] cursor-pointer"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && displayedList.length === 0 && (
        <div className="rounded-2xl border border-white/[0.1] bg-[#1a1829]/75 backdrop-blur-xl p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-white mb-1">
            {activeTab === 'saved'
              ? 'No saved videos yet'
              : activeTab === 'history'
                ? 'No videos watched yet'
                : 'No YouTube results found'}
          </h2>
          <p className="text-sm text-[#a5a1c0]">
            {activeTab === 'saved'
              ? 'Save any video while browsing or watching to keep it here.'
              : activeTab === 'history'
                ? 'Watch a video and it will appear in your history.'
                : 'Try searching a different topic or pasting a direct youtube.com / youtu.be link.'}
          </p>
        </div>
      )}

      {/* Discovery Video Grid */}
      {!loading && !error && displayedList.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {displayedList.map((video, idx) => {
            const isSaved = savedVideos.some((v) => v.id === video.id);
            const isCurrentlyPlaying = activeVideo?.id === video.id;
            return (
              <motion.article
                key={video.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.22,
                  delay: Math.min(idx, 16) * 0.018,
                  ease: [0.16, 1, 0.3, 1],
                }}
                whileHover={{ y: -4 }}
                className={`group relative flex flex-col rounded-2xl border backdrop-blur-xl overflow-hidden transition-colors shadow-lg ${
                  isCurrentlyPlaying
                    ? 'border-rose-300/45 bg-[#241f35]/90'
                    : 'border-white/[0.09] bg-[#1a1828]/80 hover:bg-[#232037]/90 hover:border-white/[0.22]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void playVideoById(video.id, video)}
                  className="flex flex-col flex-1 text-left cursor-pointer"
                >
                  <div className="relative aspect-video w-full bg-black/50 overflow-hidden border-b border-white/[0.06]">
                    {!failedThumbs[video.id] ? (
                      <img
                        src={video.thumbnail}
                        alt={video.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedThumbs((prev) => ({ ...prev, [video.id]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.05]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Youtube className="w-9 h-9 text-rose-300/70" aria-hidden="true" />
                      </div>
                    )}

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-60 group-hover:opacity-90 transition-opacity"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                    >
                      <div className="w-11 h-11 rounded-full bg-white/95 text-[#141220] flex items-center justify-center shadow-xl">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>

                    {video.duration && (
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-medium text-white tabular-nums">
                        {video.duration}
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 pr-10">
                    <h3 className="font-display text-sm font-semibold text-white line-clamp-2 leading-snug mb-1">
                      {video.title}
                    </h3>
                    <p className="text-xs text-[#9e9bb8] truncate">
                      {video.channel}
                      {video.views && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{video.views}</span>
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
                    toggleSaveVideo(video);
                  }}
                  aria-pressed={isSaved}
                  aria-label={
                    isSaved ? `Unsave ${video.title}` : `Save ${video.title}`
                  }
                  className={`absolute bottom-2.5 right-2 w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    isSaved
                      ? 'text-violet-200 bg-white/[0.1]'
                      : 'text-[#8480a1] hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                </motion.button>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
