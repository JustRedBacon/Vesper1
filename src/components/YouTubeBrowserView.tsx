import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Check,
  ExternalLink,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Tv2,
  UserPlus,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import {
  QUICK_SEARCH_SUGGESTIONS,
  extractYouTubeVideoId,
  type YouTubeChannel,
  type YouTubeVideo,
} from '../types/youtube';

const YT_SAVED_KEY = 'vesper.youtube.saved.v1';
const YT_HISTORY_KEY = 'vesper.youtube.history.v1';
const YT_SUBS_KEY = 'vesper.youtube.subs.v1';

interface YouTubeBrowserViewProps {
  initialQueryOrUrl?: string;
  isActive?: boolean;
  suspendWhenInactive?: boolean;
  onOpenInProxy?: (url: string) => void;
}

type ViewTab = 'search' | 'subscriptions' | 'saved' | 'history' | 'channel';

function readStoredList<T>(key: string, validator: (item: unknown) => item is T): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(validator);
  } catch {
    return [];
  }
}

function writeStoredList<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function isStoredVideo(item: unknown): item is YouTubeVideo {
  return (
    Boolean(item) &&
    typeof (item as YouTubeVideo).id === 'string' &&
    typeof (item as YouTubeVideo).title === 'string' &&
    typeof (item as YouTubeVideo).channel === 'string'
  );
}

function isStoredChannel(item: unknown): item is YouTubeChannel {
  return (
    Boolean(item) &&
    typeof (item as YouTubeChannel).id === 'string' &&
    typeof (item as YouTubeChannel).name === 'string'
  );
}

export function YouTubeBrowserView({
  initialQueryOrUrl = '',
  isActive = true,
  suspendWhenInactive = false,
  onOpenInProxy,
}: YouTubeBrowserViewProps) {
  const playerIframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerVideoRef = useRef<HTMLVideoElement | null>(null);
  const playerStageRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [searchInput, setSearchInput] = useState(() =>
    extractYouTubeVideoId(initialQueryOrUrl) ? '' : initialQueryOrUrl,
  );
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [activeTab, setActiveTab] = useState<ViewTab>('search');

  const [channels, setChannels] = useState<YouTubeChannel[]>([]);
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedChannel, setSelectedChannel] = useState<YouTubeChannel | null>(null);
  const [activeVideo, setActiveVideo] = useState<YouTubeVideo | null>(null);
  const [playerMode, setPlayerMode] = useState<'direct' | 'embed' | 'nocookie'>('direct');
  const [directStreamError, setDirectStreamError] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const [subscriptions, setSubscriptions] = useState<YouTubeChannel[]>(() =>
    readStoredList(YT_SUBS_KEY, isStoredChannel),
  );
  const [savedVideos, setSavedVideos] = useState<YouTubeVideo[]>(() =>
    readStoredList(YT_SAVED_KEY, isStoredVideo),
  );
  const [historyVideos, setHistoryVideos] = useState<YouTubeVideo[]>(() =>
    readStoredList(YT_HISTORY_KEY, isStoredVideo),
  );
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  const recordHistory = useCallback((video: YouTubeVideo) => {
    setHistoryVideos((prev) => {
      const next = [video, ...prev.filter((v) => v.id !== video.id)].slice(0, 24);
      writeStoredList(YT_HISTORY_KEY, next);
      return next;
    });
  }, []);

  const toggleSaveVideo = useCallback((video: YouTubeVideo) => {
    setSavedVideos((prev) => {
      const exists = prev.some((v) => v.id === video.id);
      const next = exists
        ? prev.filter((v) => v.id !== video.id)
        : [video, ...prev].slice(0, 40);
      writeStoredList(YT_SAVED_KEY, next);
      return next;
    });
  }, []);

  const isSubscribed = useCallback(
    (channelId?: string, channelName?: string) => {
      return subscriptions.some(
        (sub) =>
          (channelId && sub.id === channelId) ||
          (channelName && sub.name.toLowerCase() === channelName.toLowerCase()),
      );
    },
    [subscriptions],
  );

  const toggleSubscribeChannel = useCallback(
    async (channelCandidate: {
      id?: string;
      name: string;
      handle?: string;
      subscribers?: string;
      avatar?: string;
      url?: string;
    }) => {
      const existing = subscriptions.find(
        (sub) =>
          (channelCandidate.id && sub.id === channelCandidate.id) ||
          sub.name.toLowerCase() === channelCandidate.name.toLowerCase(),
      );

      if (existing) {
        setSubscriptions((prev) => {
          const next = prev.filter((sub) => sub.id !== existing.id);
          writeStoredList(YT_SUBS_KEY, next);
          return next;
        });
        return;
      }

      let resolved: YouTubeChannel = {
        id: channelCandidate.id || `name:${channelCandidate.name.toLowerCase()}`,
        name: channelCandidate.name,
        handle: channelCandidate.handle,
        subscribers: channelCandidate.subscribers,
        avatar: channelCandidate.avatar || '',
        url:
          channelCandidate.url ||
          (channelCandidate.id
            ? `https://www.youtube.com/channel/${channelCandidate.id}`
            : `https://www.youtube.com/results?search_query=${encodeURIComponent(channelCandidate.name)}`),
      };

      // If no UC... channelId was attached (e.g. direct video link), resolve it cleanly via search
      if (!/^UC[A-Za-z0-9_-]{20,32}$/.test(resolved.id)) {
        try {
          const resp = await fetch(
            `/api/youtube/search?q=${encodeURIComponent(channelCandidate.name)}`,
          );
          if (resp.ok) {
            const data = (await resp.json()) as {
              channels?: YouTubeChannel[];
              items?: YouTubeVideo[];
            };
            const matchedChannel =
              data.channels?.find(
                (c) => c.name.toLowerCase() === channelCandidate.name.toLowerCase(),
              ) || data.channels?.[0];
            if (matchedChannel) {
              resolved = matchedChannel;
            } else {
              const matchedVid = data.items?.find(
                (v) =>
                  v.channelId &&
                  v.channel.toLowerCase() === channelCandidate.name.toLowerCase(),
              );
              if (matchedVid?.channelId) {
                resolved.id = matchedVid.channelId;
                resolved.avatar = resolved.avatar || matchedVid.channelAvatar || '';
                resolved.url = `https://www.youtube.com/channel/${matchedVid.channelId}`;
              }
            }
          }
        } catch {
          // Keep fallback channel record
        }
      }

      setSubscriptions((prev) => {
        if (prev.some((s) => s.id === resolved.id)) return prev;
        const next = [resolved, ...prev].slice(0, 32);
        writeStoredList(YT_SUBS_KEY, next);
        return next;
      });
    },
    [subscriptions],
  );

  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setActiveTab('search');
    setSelectedChannel(null);
    setSubmittedQuery(trimmed);
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(trimmed)}`,
      );
      if (!resp.ok) {
        throw new Error(`YouTube search returned ${resp.status}`);
      }
      const data = (await resp.json()) as {
        channels?: YouTubeChannel[];
        items?: YouTubeVideo[];
      };
      setChannels(data.channels || []);
      setVideos(data.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search YouTube.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadChannelVideos = useCallback(async (channel: YouTubeChannel) => {
    setActiveTab('channel');
    setSelectedChannel(channel);
    setActiveVideo(null);
    setLoading(true);
    setError(null);
    try {
      if (/^UC[A-Za-z0-9_-]{20,32}$/.test(channel.id)) {
        const resp = await fetch(
          `/api/youtube/channel/${encodeURIComponent(channel.id)}`,
        );
        if (resp.ok) {
          const data = (await resp.json()) as { items?: YouTubeVideo[] };
          if ((data.items || []).length > 0) {
            setVideos(data.items || []);
            setLoading(false);
            return;
          }
        }
      }
      const fallbackResp = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(channel.name)}`,
      );
      if (!fallbackResp.ok) throw new Error('Unable to load channel videos.');
      const fallbackData = (await fallbackResp.json()) as { items?: YouTubeVideo[] };
      setVideos(fallbackData.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load channel.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSubscriptionsFeed = useCallback(async (subsList: YouTubeChannel[]) => {
    setActiveTab('subscriptions');
    setSelectedChannel(null);
    setActiveVideo(null);
    setError(null);

    const ucIds = subsList
      .map((s) => s.id)
      .filter((id) => /^UC[A-Za-z0-9_-]{20,32}$/.test(id));

    if (subsList.length === 0) {
      setVideos([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (ucIds.length > 0) {
        const resp = await fetch(
          `/api/youtube/subscriptions?ids=${encodeURIComponent(ucIds.join(','))}`,
        );
        if (!resp.ok) throw new Error('Unable to load subscriptions feed.');
        const data = (await resp.json()) as { items?: YouTubeVideo[] };
        setVideos(data.items || []);
      } else {
        const firstSub = subsList[0];
        const resp = await fetch(
          `/api/youtube/search?q=${encodeURIComponent(firstSub.name)}`,
        );
        if (resp.ok) {
          const data = (await resp.json()) as { items?: YouTubeVideo[] };
          setVideos(data.items || []);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load subscriptions.');
    } finally {
      setLoading(false);
    }
  }, []);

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
      setPlayerMode('direct');
      setDirectStreamError(false);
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

  // Only run on mount or when an explicit seed/URL comes from Home omnibox — never auto-fetch random vids
  useEffect(() => {
    const trimmed = initialQueryOrUrl.trim();
    if (!trimmed) return;
    const directId = extractYouTubeVideoId(trimmed);
    if (directId) {
      setSearchInput('');
      void playVideoById(directId);
      return;
    }
    setSearchInput(trimmed);
    setActiveVideo(null);
    void runSearch(trimmed);
  }, [initialQueryOrUrl, playVideoById, runSearch]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setSubmittedQuery('');
      setChannels([]);
      setVideos([]);
      setActiveTab('search');
      setActiveVideo(null);
      return;
    }
    const videoId = extractYouTubeVideoId(trimmed);
    if (videoId) {
      void playVideoById(videoId);
      return;
    }
    setActiveVideo(null);
    void runSearch(trimmed);
  };

  const handleResetToSearchHome = () => {
    setActiveTab('search');
    setActiveVideo(null);
    setSelectedChannel(null);
    setSubmittedQuery('');
    setSearchInput('');
    setChannels([]);
    setVideos([]);
    setError(null);
    window.setTimeout(() => searchInputRef.current?.focus(), 60);
  };

  const handleFullscreen = () => {
    if (playerMode === 'direct') {
      const videoEl = playerVideoRef.current as
        | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
        | null;
      if (videoEl?.requestFullscreen) {
        videoEl.requestFullscreen().catch(() => {
          videoEl.webkitEnterFullscreen?.();
        });
        return;
      }
      if (videoEl?.webkitEnterFullscreen) {
        videoEl.webkitEnterFullscreen();
        return;
      }
      if (playerStageRef.current?.requestFullscreen) {
        playerStageRef.current.requestFullscreen().catch(() => {});
      }
      return;
    }
    const el = playerIframeRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const openCreatorFromVideo = (vid: YouTubeVideo) => {
    const existingSub = subscriptions.find(
      (s) =>
        (vid.channelId && s.id === vid.channelId) ||
        s.name.toLowerCase() === vid.channel.toLowerCase(),
    );
    if (existingSub) {
      void loadChannelVideos(existingSub);
      return;
    }
    if (vid.channelId) {
      void loadChannelVideos({
        id: vid.channelId,
        name: vid.channel,
        avatar: vid.channelAvatar || '',
        url: vid.channelUrl || `https://www.youtube.com/channel/${vid.channelId}`,
      });
      return;
    }
    setSearchInput(vid.channel);
    void runSearch(vid.channel);
  };

  const displayedVideos =
    activeTab === 'saved'
      ? savedVideos
      : activeTab === 'history'
        ? historyVideos
        : videos;

  const upNextVideos = activeVideo
    ? displayedVideos.filter((v) => v.id !== activeVideo.id).slice(0, 12)
    : [];

  const isActiveSaved = activeVideo
    ? savedVideos.some((v) => v.id === activeVideo.id)
    : false;

  const isActiveSubscribed = activeVideo
    ? isSubscribed(activeVideo.channelId, activeVideo.channel)
    : false;

  const isIdleSearchPrompt =
    activeTab === 'search' && !submittedQuery && !activeVideo && !loading;

  const embedOrigin =
    typeof window !== 'undefined'
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';

  const embedSrc = activeVideo
    ? `https://${
        playerMode === 'embed' ? 'www.youtube.com' : 'www.youtube-nocookie.com'
      }/embed/${encodeURIComponent(activeVideo.id)}?autoplay=1&rel=0&playsinline=1${embedOrigin}`
    : '';

  const cyclePlayerMode = () => {
    setDirectStreamError(false);
    setPlayerMode((prev) =>
      prev === 'direct' ? 'embed' : prev === 'embed' ? 'nocookie' : 'direct',
    );
  };

  return (
    <div className="relative z-10 mx-auto max-w-[1340px] px-4 sm:px-6 pt-3 pb-36">
      {/* Top YouTube Header & Navigation */}
      <div className="rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl p-3.5 sm:p-4 mb-4 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleResetToSearchHome}
              className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/25 flex items-center justify-center shrink-0 hover:bg-rose-500/25 transition-colors cursor-pointer"
              aria-label="YouTube Search Home"
            >
              <Youtube className="w-5 h-5 text-rose-300" aria-hidden="true" />
            </button>
            <div>
              <h1 className="font-display text-2xl sm:text-[26px] font-bold text-white tracking-tight">
                YouTube
              </h1>
              <p className="text-xs text-[#a5a1c0] mt-0.5">
                Search creators &amp; videos, subscribe to channels, or paste any YouTube link
              </p>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="relative w-full lg:w-[460px]">
            <Search
              className="w-4 h-4 text-[#9e9bb8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search what you want to watch or paste a link..."
              aria-label="Search YouTube creators, videos, or paste link"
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
                className="px-3.5 h-7 rounded-full bg-white/[0.16] hover:bg-white/[0.26] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Search
              </button>
            </div>
          </form>
        </div>

        {/* Workspace Section Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={handleResetToSearchHome}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'search'
                ? 'bg-white/[0.16] border-white/[0.26] text-white'
                : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            Search
          </button>

          <button
            type="button"
            onClick={() => void loadSubscriptionsFeed(subscriptions)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              activeTab === 'subscriptions'
                ? 'bg-white/[0.16] border-white/[0.26] text-white'
                : 'bg-white/[0.035] border-white/[0.08] text-[#b4b0cd] hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            Subscriptions ({subscriptions.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('saved');
              setActiveVideo(null);
              setSelectedChannel(null);
              setError(null);
            }}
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
            onClick={() => {
              setActiveTab('history');
              setActiveVideo(null);
              setSelectedChannel(null);
              setError(null);
            }}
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

      {/* Intentional "Search for what you want to watch" Empty Prompt Stage */}
      {isIdleSearchPrompt && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.8)] backdrop-blur-2xl px-6 py-12 sm:py-16 text-center shadow-2xl"
        >
          <div className="mx-auto max-w-xl flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/14 border border-rose-400/25 flex items-center justify-center mb-5 shadow-lg">
              <Search className="w-6 h-6 text-rose-300" aria-hidden="true" />
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight mb-2">
              Search for what you want to watch
            </h2>
            <p className="text-sm text-[#a8a4c4] max-w-md mb-7">
              Type a video title, creator, or channel name below — or paste any YouTube URL to play right here.
            </p>

            <form
              onSubmit={handleSearchSubmit}
              className="relative w-full max-w-lg mb-6"
            >
              <Search
                className="w-4 h-4 text-[#9e9bb8] absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="e.g. Marques Brownlee, Lofi Girl, or youtube.com/watch?v=..."
                aria-label="Search for what you want to watch"
                autoFocus
                className="w-full h-12 pl-12 pr-24 rounded-full bg-white/[0.07] border border-white/[0.16] text-sm text-white placeholder:text-[#8f8aad] focus:outline-none focus:border-rose-300/50 focus:bg-white/[0.1] transition-colors shadow-xl"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 px-4 h-9 rounded-full bg-white text-[#141220] hover:bg-violet-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Watch
              </button>
            </form>

            {/* Quick Search Suggestions */}
            <div className="flex flex-wrap items-center justify-center gap-2 mb-2">
              {QUICK_SEARCH_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => {
                    setSearchInput(suggestion);
                    void runSearch(suggestion);
                  }}
                  className="px-3.5 py-1.5 rounded-full text-xs font-medium text-[#cbc7e3] hover:text-white bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {suggestion}
                </button>
              ))}
            </div>

            {/* Subscribed Creators Shortcut Strip on Search Home */}
            {subscriptions.length > 0 && (
              <div className="w-full mt-8 pt-7 border-t border-white/[0.08] text-left">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-medium text-[#b4b0cd]">
                    Your Subscribed Channels
                  </h3>
                  <button
                    type="button"
                    onClick={() => void loadSubscriptionsFeed(subscriptions)}
                    className="text-xs font-medium text-violet-300 hover:text-white transition-colors cursor-pointer"
                  >
                    See all new videos
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {subscriptions.slice(0, 6).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => void loadChannelVideos(sub)}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-left transition-colors cursor-pointer"
                    >
                      {sub.avatar ? (
                        <img
                          src={sub.avatar}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover bg-white/[0.08] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-rose-500/20 flex items-center justify-center text-xs font-bold text-rose-200 shrink-0">
                          {sub.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">
                          {sub.name}
                        </p>
                        <p className="text-[11px] text-[#9e9bb8] truncate">
                          {sub.subscribers || sub.handle || 'Subscribed'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {/* Channel Header Banner when viewing a single channel */}
      {activeTab === 'channel' && selectedChannel && !activeVideo && (
        <div className="rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl p-5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (submittedQuery) {
                  setActiveTab('search');
                  void runSearch(submittedQuery);
                } else {
                  handleResetToSearchHome();
                }
              }}
              aria-label="Back"
              className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] flex items-center justify-center text-[#cbc7e3] hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            {selectedChannel.avatar ? (
              <img
                src={selectedChannel.avatar}
                alt={selectedChannel.name}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover bg-white/[0.08] border border-white/[0.18] shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-rose-500/20 border border-rose-400/25 flex items-center justify-center text-lg font-bold text-rose-200 shrink-0">
                {selectedChannel.name.slice(0, 1).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <h2 className="font-display text-xl font-bold text-white truncate">
                {selectedChannel.name}
              </h2>
              <p className="text-xs text-[#a5a1c0] truncate">
                {[selectedChannel.handle, selectedChannel.subscribers]
                  .filter(Boolean)
                  .join(' · ') || 'Channel uploads'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void toggleSubscribeChannel(selectedChannel)}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isSubscribed(selectedChannel.id, selectedChannel.name)
                ? 'bg-white/[0.12] border-white/[0.22] text-white'
                : 'bg-white text-[#141220] border-transparent hover:bg-violet-100'
            }`}
          >
            {isSubscribed(selectedChannel.id, selectedChannel.name) ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Subscribed</span>
              </>
            ) : (
              <>
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Subscribe</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Subscribed Creators Filter Strip on Subscriptions Tab */}
      {activeTab === 'subscriptions' && !activeVideo && subscriptions.length > 0 && (
        <div className="rounded-2xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.75)] backdrop-blur-xl p-3.5 mb-6 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="text-xs font-medium text-[#9e9bb8] px-2 whitespace-nowrap shrink-0">
            Channels
          </span>
          {subscriptions.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => void loadChannelVideos(sub)}
              className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {sub.avatar ? (
                <img
                  src={sub.avatar}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover"
                />
              ) : (
                <span className="w-5 h-5 rounded-full bg-rose-500/25 flex items-center justify-center text-[10px] font-bold text-rose-200">
                  {sub.name.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span>{sub.name}</span>
            </button>
          ))}
        </div>
      )}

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
            <div className="rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.9)] backdrop-blur-2xl overflow-hidden shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#cbc7e3] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={cyclePlayerMode}
                    title="Switch playback source if a video is restricted"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {playerMode === 'direct'
                        ? 'Direct Stream'
                        : playerMode === 'embed'
                          ? 'YouTube Embed'
                          : 'Privacy Embed'}
                    </span>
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

              <div
                ref={playerStageRef}
                className="relative aspect-video w-full max-h-[55vh] bg-black flex items-center justify-center overflow-hidden"
              >
                {suspendWhenInactive && !isActive ? (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#9e9bb8]">
                    Player paused while tab is in background
                  </div>
                ) : playerMode === 'direct' ? (
                  !directStreamError ? (
                    <video
                      key={`direct-${activeVideo.id}`}
                      ref={playerVideoRef}
                      src={`/api/youtube/stream/${encodeURIComponent(activeVideo.id)}`}
                      poster={activeVideo.thumbnail}
                      controls
                      autoPlay
                      playsInline
                      preload="metadata"
                      onError={() => setDirectStreamError(true)}
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-3 px-6 text-center bg-black/95">
                      <p className="text-sm font-medium text-white">
                        Direct stream unavailable for this video
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDirectStreamError(false);
                            setPlayerMode('embed');
                          }}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white text-[#141220] hover:bg-violet-100 transition-colors cursor-pointer"
                        >
                          Try YouTube Embed
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDirectStreamError(false);
                            setPlayerMode('nocookie');
                          }}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.15] text-white transition-colors cursor-pointer"
                        >
                          Privacy Embed
                        </button>
                        {onOpenInProxy && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenInProxy(
                                `https://www.youtube.com/watch?v=${encodeURIComponent(activeVideo.id)}`,
                              )
                            }
                            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-[#cbc7e3] hover:text-white transition-colors cursor-pointer"
                          >
                            Open in Proxy
                          </button>
                        )}
                      </div>
                    </div>
                  )
                ) : (
                  <iframe
                    key={`${activeVideo.id}-${playerMode}`}
                    ref={playerIframeRef}
                    src={embedSrc}
                    title={activeVideo.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                )}
              </div>

              {/* Video & Channel Details + Subscribe Button */}
              <div className="p-3.5 sm:p-4 flex flex-col gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-white leading-snug">
                    {activeVideo.title}
                  </h2>
                  <p className="text-xs text-[#a5a1c0] mt-0.5">
                    {activeVideo.views && (
                      <span className="tabular-nums">{activeVideo.views}</span>
                    )}
                    {activeVideo.views && activeVideo.publishedTime && (
                      <span aria-hidden="true"> · </span>
                    )}
                    {activeVideo.publishedTime && <span>{activeVideo.publishedTime}</span>}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-white/[0.08]">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => openCreatorFromVideo(activeVideo)}
                      className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer"
                    >
                      {activeVideo.channelAvatar ? (
                        <img
                          src={activeVideo.channelAvatar}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover bg-white/[0.08] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-rose-500/20 flex items-center justify-center text-xs font-bold text-rose-200 shrink-0">
                          {activeVideo.channel.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white group-hover:text-violet-200 transition-colors truncate">
                          {activeVideo.channel}
                        </p>
                        <p className="text-[11px] text-[#9e9bb8]">
                          View channel videos
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void toggleSubscribeChannel({
                          id: activeVideo.channelId,
                          name: activeVideo.channel,
                          avatar: activeVideo.channelAvatar,
                          url: activeVideo.channelUrl,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActiveSubscribed
                          ? 'bg-white/[0.12] border-white/[0.22] text-white'
                          : 'bg-white text-[#141220] border-transparent hover:bg-violet-100'
                      }`}
                    >
                      {isActiveSubscribed ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Subscribed</span>
                        </>
                      ) : (
                        <>
                          <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Subscribe</span>
                        </>
                      )}
                    </button>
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
            </div>

            {/* Up Next Sidebar Queue */}
            {!theaterMode && upNextVideos.length > 0 && (
              <aside
                aria-label="Up Next"
                className="rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl p-3.5 flex flex-col max-h-[540px]"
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

      {/* Matching Channels Section when user searches something specific */}
      {!loading &&
        !error &&
        activeTab === 'search' &&
        submittedQuery &&
        channels.length > 0 &&
        !activeVideo && (
          <section className="mb-7" aria-label="Matching channels">
            <h2 className="font-display text-sm font-semibold text-[#d4d0ea] mb-3 px-0.5">
              Channels matching &ldquo;{submittedQuery}&rdquo;
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {channels.map((ch) => {
                const subbed = isSubscribed(ch.id, ch.name);
                return (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.9)] hover:bg-[rgb(var(--vesper-surface-rgb)/0.98)] transition-colors shadow-md"
                  >
                    <button
                      type="button"
                      onClick={() => void loadChannelVideos(ch)}
                      className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {ch.avatar ? (
                        <img
                          src={ch.avatar}
                          alt={ch.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-full object-cover bg-white/[0.08] border border-white/[0.15] shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-rose-500/20 border border-rose-400/25 flex items-center justify-center text-base font-bold text-rose-200 shrink-0">
                          {ch.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-sm sm:text-base font-semibold text-white truncate">
                          {ch.name}
                        </p>
                        <p className="text-xs text-[#a5a1c0] truncate">
                          {[ch.handle, ch.subscribers].filter(Boolean).join(' · ') ||
                            'YouTube Channel'}
                        </p>
                        {ch.description && (
                          <p className="text-xs text-[#8480a1] truncate mt-0.5">
                            {ch.description}
                          </p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleSubscribeChannel(ch)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        subbed
                          ? 'bg-white/[0.12] border-white/[0.22] text-white'
                          : 'bg-white text-[#141220] border-transparent hover:bg-violet-100'
                      }`}
                    >
                      {subbed ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Subscribed</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Subscribe</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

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
        <div className="rounded-2xl border border-rose-400/30 bg-[rgb(var(--vesper-surface-rgb)/0.85)] backdrop-blur-xl p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-white mb-1">
            Unable to load videos
          </h2>
          <p className="text-sm text-[#cbc7e3] mb-4">{error}</p>
          {submittedQuery && (
            <button
              type="button"
              onClick={() => void runSearch(submittedQuery)}
              className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-white/[0.14] hover:bg-white/[0.22] cursor-pointer"
            >
              Try Again
            </button>
          )}
        </div>
      )}

      {/* Empty States for Subscriptions / Saved / History / Search */}
      {!loading && !error && !isIdleSearchPrompt && displayedVideos.length === 0 && (
        <div className="rounded-2xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.78)] backdrop-blur-xl p-10 text-center">
          {activeTab === 'subscriptions' && (
            <Users className="w-8 h-8 text-[#9e9bb8] mx-auto mb-3" aria-hidden="true" />
          )}
          <h2 className="font-display text-lg font-semibold text-white mb-1">
            {activeTab === 'subscriptions'
              ? subscriptions.length === 0
                ? 'No channel subscriptions yet'
                : 'No recent uploads found'
              : activeTab === 'saved'
                ? 'No saved videos yet'
                : activeTab === 'history'
                  ? 'No videos watched yet'
                  : 'No videos found for that search'}
          </h2>
          <p className="text-sm text-[#a5a1c0] max-w-md mx-auto">
            {activeTab === 'subscriptions'
              ? 'Search for a creator and click Subscribe to see their latest videos right here.'
              : activeTab === 'saved'
                ? 'Save any video while browsing or watching to keep it here.'
                : activeTab === 'history'
                  ? 'Watch a video and it will appear in your history.'
                  : 'Try another search keyword or paste a direct youtube.com / youtu.be URL.'}
          </p>
        </div>
      )}

      {/* Search / Channel / Subscriptions / Library Video Grid */}
      {!loading && !error && !isIdleSearchPrompt && displayedVideos.length > 0 && (
        <section>
          {activeTab === 'search' && submittedQuery && !activeVideo && (
            <h2 className="font-display text-sm font-semibold text-[#d4d0ea] mb-3 px-0.5">
              Videos for &ldquo;{submittedQuery}&rdquo;
            </h2>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {displayedVideos.map((video) => {
              const isSaved = savedVideos.some((v) => v.id === video.id);
              const isCurrentlyPlaying = activeVideo?.id === video.id;
              return (
                <article
                  key={video.id}
                  className={`group relative flex flex-col rounded-2xl border overflow-hidden transition-[transform,colors] duration-150 hover:-translate-y-0.5 shadow-md ${
                    isCurrentlyPlaying
                      ? 'border-rose-300/45 bg-[rgb(var(--vesper-surface-rgb)/0.98)]'
                      : 'border-white/[0.09] bg-[rgb(var(--vesper-surface-rgb)/0.9)] hover:bg-[rgb(var(--vesper-surface-rgb)/0.98)] hover:border-white/[0.22]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void playVideoById(video.id, video)}
                    className="flex flex-col text-left cursor-pointer"
                  >
                    <div className="relative aspect-video w-full bg-black/50 overflow-hidden border-b border-white/[0.06]">
                      {!failedThumbs[video.id] ? (
                        <img
                          src={video.thumbnail}
                          alt={video.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedThumbs((prev) => ({ ...prev, [video.id]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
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
                        className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                      >
                        <div className="w-11 h-11 rounded-full bg-white/95 text-[#141220] flex items-center justify-center shadow-lg">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </div>
                      </div>

                      {video.duration && (
                        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-medium text-white tabular-nums">
                          {video.duration}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="p-3.5 pr-10 flex-1 flex flex-col justify-between">
                    <button
                      type="button"
                      onClick={() => void playVideoById(video.id, video)}
                      className="text-left cursor-pointer"
                    >
                      <h3 className="font-display text-sm font-semibold text-white line-clamp-2 leading-snug mb-1.5">
                        {video.title}
                      </h3>
                    </button>

                    <div className="flex items-center gap-1.5 text-xs text-[#9e9bb8] min-w-0">
                      <button
                        type="button"
                        onClick={() => openCreatorFromVideo(video)}
                        className="font-medium text-[#c5c0df] hover:text-white truncate transition-colors cursor-pointer"
                      >
                        {video.channel}
                      </button>
                      {(video.views || video.publishedTime) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate tabular-nums">
                            {video.views || video.publishedTime}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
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
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
