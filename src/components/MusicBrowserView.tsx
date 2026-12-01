import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  ExternalLink,
  Heart,
  ListMusic,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MUSIC_QUICK_QUERIES,
  type MusicSearchResponse,
  type MusicTrack,
} from '../types/music';

const LIKED_SONGS_KEY = 'vesper.music.liked.v1';

interface MusicBrowserViewProps {
  initialQuery?: string;
  lowEnd?: boolean;
}

type MusicTab = 'discover' | 'liked' | 'queue';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function readLikedSongs(): MusicTrack[] {
  try {
    const raw = localStorage.getItem(LIKED_SONGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is MusicTrack =>
            Boolean(x) &&
            typeof (x as MusicTrack).id === 'string' &&
            typeof (x as MusicTrack).title === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

function writeLikedSongs(tracks: MusicTrack[]) {
  try {
    localStorage.setItem(LIKED_SONGS_KEY, JSON.stringify(tracks.slice(0, 60)));
  } catch {
    // Ignore storage quota errors
  }
}

async function tryClientMonochromeSearch(query: string): Promise<MusicTrack[]> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3200);
  try {
    const resp = await fetch(
      `https://tracks.monochrome.st/search?q=${encodeURIComponent(query)}`,
      { signal: controller.signal },
    );
    window.clearTimeout(timer);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { tracks?: any[] };
    if (!Array.isArray(data.tracks)) return [];
    return data.tracks
      .map((item): MusicTrack | null => {
        const trackId = String(item?.trackId || item?.id || '').trim();
        const title = String(item?.title || '').trim();
        if (!trackId || !title) return null;
        const artist =
          item?.artistNames?.[0] ||
          item?.artists?.[0]?.name ||
          item?.artists?.[0]?.displayName ||
          'Unknown Artist';
        const album =
          item?.albumTitle ||
          item?.releaseTitle ||
          item?.release?.title ||
          'Single';
        const rawDur = Number(item?.duration || 0);
        const duration = rawDur > 1000 ? Math.round(rawDur / 1000) : Math.round(rawDur);
        const cover = typeof item?.artwork === 'string' ? item.artwork : '';
        return {
          id: `mono-direct:${trackId}`,
          title,
          artist: String(artist),
          album: String(album),
          cover,
          duration: Number.isFinite(duration) ? duration : 0,
          provider: 'monochrome',
          streamUrl: `https://tracks.monochrome.st/track/${encodeURIComponent(trackId)}`,
          qualityLabel: 'Monochrome FLAC',
          sourceUrl: 'https://monochrome.tf',
        };
      })
      .filter((t): t is MusicTrack => Boolean(t))
      .slice(0, 20);
  } catch {
    window.clearTimeout(timer);
    return [];
  }
}

export function MusicBrowserView({
  initialQuery = '',
  lowEnd = false,
}: MusicBrowserViewProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSeedRef = useRef('');

  const [searchInput, setSearchInput] = useState(initialQuery);
  const [activeQuery, setActiveQuery] = useState(initialQuery || 'top hits 2026');
  const [activeTab, setActiveTab] = useState<MusicTab>('discover');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [monochromeDirect, setMonochromeDirect] = useState(false);

  const [likedSongs, setLikedSongs] = useState<MusicTrack[]>(readLikedSongs);
  const [queue, setQueue] = useState<MusicTrack[]>([]);
  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [playbackMode, setPlaybackMode] = useState<'audio' | 'youtube'>('audio');
  const [ytFallbackId, setYtFallbackId] = useState<string | null>(null);
  const [resolvingFullAudio, setResolvingFullAudio] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatOne, setRepeatOne] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const likedIds = useMemo(() => new Set(likedSongs.map((t) => t.id)), [likedSongs]);

  const runSearch = useCallback(async (q: string) => {
    const clean = q.trim() || 'top hits 2026';
    setActiveQuery(clean);
    setLoading(true);
    setError(null);
    setActiveTab('discover');

    try {
      const resp = await fetch(`/api/music/search?q=${encodeURIComponent(clean)}`);
      const data = (await resp.json().catch(() => ({}))) as Partial<MusicSearchResponse> & {
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || `Music search returned ${resp.status}`);
      }

      let finalTracks = data.tracks || [];
      let hasMono = Boolean(data.monochromeReachable);

      // If server couldn't reach tracks.monochrome.st directly (e.g., sandbox proxy), try direct browser CORS call
      if (!hasMono) {
        const directMono = await tryClientMonochromeSearch(clean);
        if (directMono.length > 0) {
          hasMono = true;
          const seen = new Set<string>();
          const merged: MusicTrack[] = [];
          for (const item of [...directMono, ...finalTracks]) {
            const k = `${item.title.toLowerCase()}::${item.artist.toLowerCase()}`;
            if (seen.has(k)) continue;
            seen.add(k);
            merged.push(item);
          }
          finalTracks = merged.slice(0, 30);
        }
      }

      setMonochromeDirect(hasMono);
      setTracks(finalTracks);
      if (finalTracks.length === 0) {
        setError(`No tracks found for "${clean}". Try another artist or song title.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search music.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const seed = initialQuery.trim();
    if (seed && seed !== lastSeedRef.current) {
      lastSeedRef.current = seed;
      setSearchInput(seed);
      void runSearch(seed);
    } else if (tracks.length === 0 && !loading && !seed) {
      void runSearch('top hits 2026');
    }
  }, [initialQuery, runSearch]);

  const toggleLike = useCallback((track: MusicTrack) => {
    setLikedSongs((prev) => {
      const exists = prev.some((t) => t.id === track.id);
      const next = exists ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
      writeLikedSongs(next);
      return next;
    });
  }, []);

  const addToQueue = useCallback((track: MusicTrack) => {
    setQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      return [...prev, track];
    });
  }, []);

  const playTrack = useCallback(
    async (track: MusicTrack, listContext?: MusicTrack[]) => {
      setCurrentTrack(track);
      setPlaybackMode('audio');
      setYtFallbackId(null);
      setCurrentTime(0);
      setDuration(track.duration || 0);

      if (listContext && listContext.length > 0) {
        setQueue(listContext);
      } else {
        setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
      }

      const audio = audioRef.current;
      if (audio && track.streamUrl) {
        audio.src = track.streamUrl;
        audio.load();
        audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      }
    },
    [],
  );

  const playFullYouTubeMatch = useCallback(async (track: MusicTrack) => {
    setResolvingFullAudio(true);
    try {
      const resp = await fetch(
        `/api/music/resolve-youtube?q=${encodeURIComponent(`${track.artist} ${track.title}`)}`,
      );
      const data = (await resp.json().catch(() => ({}))) as { videoId?: string | null };
      if (resp.ok && data.videoId) {
        if (audioRef.current) {
          audioRef.current.pause();
        }
        setPlaybackMode('youtube');
        setYtFallbackId(data.videoId);
        setIsPlaying(true);
      } else {
        setError('Could not find a full-track audio match for this song.');
      }
    } catch {
      setError('Unable to load full-track audio match.');
    } finally {
      setResolvingFullAudio(false);
    }
  }, []);

  const handleNext = useCallback(() => {
    if (queue.length === 0 || !currentTrack) return;
    if (shuffle && queue.length > 1) {
      const others = queue.filter((t) => t.id !== currentTrack.id);
      const pick = others[Math.floor(Math.random() * others.length)];
      if (pick) void playTrack(pick);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const nextIdx = idx >= 0 ? (idx + 1) % queue.length : 0;
    const next = queue[nextIdx];
    if (next) void playTrack(next);
  }, [queue, currentTrack, shuffle, playTrack]);

  const handlePrev = useCallback(() => {
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    if (queue.length === 0 || !currentTrack) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    const prev = queue[prevIdx];
    if (prev) void playTrack(prev);
  }, [queue, currentTrack, playTrack]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  const togglePlayPause = () => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (playbackMode === 'youtube') {
      setPlaybackMode('audio');
      setYtFallbackId(null);
      audio.src = currentTrack.streamUrl;
      audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      return;
    }
    if (audio.paused) {
      audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const displayedList =
    activeTab === 'liked' ? likedSongs : activeTab === 'queue' ? queue : tracks;

  return (
    <div className="relative z-10 mx-auto max-w-[1160px] px-3 sm:px-6 pt-1 pb-24 flex flex-col h-[calc(100vh-56px)]">
      {/* Hidden native audio element */}
      <audio
        ref={audioRef}
        onTimeUpdate={() => {
          if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
        }}
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
            setDuration(audioRef.current.duration);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          if (repeatOne && audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play().catch(() => {});
          } else {
            handleNext();
          }
        }}
        onError={() => {
          setIsPlaying(false);
          if (currentTrack && playbackMode === 'audio') {
            void playFullYouTubeMatch(currentTrack);
          }
        }}
      />

      {/* Search & Monochrome Header */}
      <div className="rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.84)] backdrop-blur-2xl p-3 sm:p-4 mb-3 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.2)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center shrink-0">
              <Music className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-base font-semibold text-white">
                Vesper Music
              </h1>
              <p className="text-[11px] text-[#9e9bb8]">
                Powered by{' '}
                <a
                  href="https://monochrome.tf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--vesper-accent)] hover:underline inline-flex items-center gap-0.5"
                >
                  monochrome.tf
                  <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                </a>{' '}
                <span aria-hidden="true">·</span>{' '}
                {monochromeDirect ? 'Lossless stream ready' : 'Multi-source stream active'}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(searchInput);
            }}
            className="flex-1 max-w-xl flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-[#9e9bb8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search songs, artists, or albums..."
                aria-label="Search music"
                className="w-full h-10 pl-10 pr-8 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[#9894b2] focus:outline-none focus:border-white/30"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9e9bb8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.16] text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
            >
              Search
            </button>
          </form>
        </div>

        {/* Sub-tabs + Quick Browse Controls */}
        <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('discover')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'discover'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#b4b0cd] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              Discover
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('liked')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'liked'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#b4b0cd] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Heart className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Liked ({likedSongs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'queue'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#b4b0cd] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Queue ({queue.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {MUSIC_QUICK_QUERIES.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setSearchInput(item.query);
                  void runSearch(item.query);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuery.toLowerCase() === item.query.toLowerCase() && activeTab === 'discover'
                    ? 'bg-[rgb(var(--vesper-glow-rgb)/0.24)] text-white border border-[rgb(var(--vesper-glow-rgb)/0.38)]'
                    : 'bg-white/[0.04] hover:bg-white/[0.1] text-[#b8b4d0] border border-white/[0.07]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Split: Track List + Optional Active Player Bar */}
      <div className="flex-1 min-h-0 flex flex-col gap-3">
        <div className="flex-1 min-h-0 rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.72)] overflow-y-auto p-3 sm:p-4 shadow-xl">
          {loading ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2 text-xs text-[#b4b0cd]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--vesper-accent)]" aria-hidden="true" />
              <span>Searching tracks on Monochrome...</span>
            </div>
          ) : error && displayedList.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-3 text-center px-4">
              <p className="text-sm text-rose-200">{error}</p>
              <button
                type="button"
                onClick={() => void runSearch(activeQuery)}
                className="px-4 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-xs font-medium text-white cursor-pointer"
              >
                Retry Search
              </button>
            </div>
          ) : displayedList.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-4">
              <Disc3 className="w-8 h-8 text-[#9e9bb8] mb-2" aria-hidden="true" />
              <p className="text-sm font-medium text-white mb-1">
                {activeTab === 'liked' ? 'No liked songs yet' : 'Queue is empty'}
              </p>
              <p className="text-xs text-[#9e9bb8]">
                {activeTab === 'liked'
                  ? 'Tap the heart on any song to save it to your library.'
                  : 'Play or add any track from Discover to start listening.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {displayedList.map((track) => {
                const isCurrent = currentTrack?.id === track.id;
                const liked = likedIds.has(track.id);
                const coverFailed = Boolean(failedCovers[track.id]);
                return (
                  <div
                    key={track.id}
                    className={`group flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                      isCurrent
                        ? 'bg-[rgb(var(--vesper-glow-rgb)/0.18)] border-[rgb(var(--vesper-glow-rgb)/0.4)]'
                        : `bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07] ${
                            lowEnd ? '' : 'transition-colors'
                          }`
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void playTrack(track, displayedList)}
                      className="relative w-12 h-12 rounded-lg overflow-hidden bg-white/[0.07] shrink-0 cursor-pointer flex items-center justify-center"
                      aria-label={`Play ${track.title}`}
                    >
                      {track.cover && !coverFailed ? (
                        <img
                          src={track.cover}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedCovers((prev) => ({ ...prev, [track.id]: true }))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Music className="w-5 h-5 text-[var(--vesper-accent)]" aria-hidden="true" />
                      )}
                      <span
                        className={`absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="w-4 h-4 text-white" aria-hidden="true" />
                        ) : (
                          <Play className="w-4 h-4 text-white ml-0.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void playTrack(track, displayedList)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-white truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#a5a1c0] truncate">
                        {track.artist} <span aria-hidden="true">·</span> {track.album}
                      </p>
                      <p className="text-[11px] text-[#8d89a8] truncate tabular-nums">
                        {track.qualityLabel}
                        {track.duration > 0 ? ` · ${formatTime(track.duration)}` : ''}
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleLike(track)}
                        aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          liked
                            ? 'text-rose-300 bg-rose-500/15'
                            : 'text-[#9e9bb8] hover:text-white hover:bg-white/[0.08]'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${liked ? 'fill-rose-300' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => addToQueue(track)}
                        title="Add to queue"
                        aria-label={`Add ${track.title} to queue`}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9e9bb8] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Integrated Now Playing Bar */}
        {currentTrack && (
          <div className="rounded-2xl border border-white/[0.14] bg-[rgb(var(--vesper-surface-rgb)/0.92)] backdrop-blur-2xl p-3 sm:px-4 shadow-2xl">
            {playbackMode === 'youtube' && ytFallbackId ? (
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1 w-full">
                  <div className="w-40 sm:w-52 aspect-video rounded-xl overflow-hidden bg-black border border-white/10 shrink-0">
                    <iframe
                      title={`${currentTrack.title} audio player`}
                      src={`https://www.youtube-nocookie.com/embed/${ytFallbackId}?autoplay=1&rel=0`}
                      allow="autoplay; encrypted-media"
                      className="w-full h-full border-0"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">
                      {currentTrack.title}
                    </p>
                    <p className="text-xs text-[#a5a1c0] truncate">
                      {currentTrack.artist} <span aria-hidden="true">·</span> Full Song Audio
                    </p>
                    <div className="flex items-center gap-2 mt-2">
                      <button
                        type="button"
                        onClick={handlePrev}
                        aria-label="Previous track"
                        className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white cursor-pointer"
                      >
                        <SkipBack className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={handleNext}
                        aria-label="Next track"
                        className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white cursor-pointer"
                      >
                        <SkipForward className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void playTrack(currentTrack)}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#cbc7e3] hover:text-white cursor-pointer"
                      >
                        Back to Audio Stream
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-11 h-11 rounded-lg overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center">
                      {currentTrack.cover && !failedCovers[currentTrack.id] ? (
                        <img
                          src={currentTrack.cover}
                          alt=""
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Music className="w-4 h-4 text-[var(--vesper-accent)]" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {currentTrack.title}
                      </p>
                      <p className="text-xs text-[#a5a1c0] truncate">
                        {currentTrack.artist} <span aria-hidden="true">·</span> {currentTrack.qualityLabel}
                      </p>
                    </div>
                  </div>

                  {/* Playback Controls */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {currentTrack.isPreview && (
                      <button
                        type="button"
                        disabled={resolvingFullAudio}
                        onClick={() => void playFullYouTubeMatch(currentTrack)}
                        className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-[rgb(var(--vesper-glow-rgb)/0.2)] hover:bg-[rgb(var(--vesper-glow-rgb)/0.34)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] text-white cursor-pointer"
                      >
                        {resolvingFullAudio ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>Full Song</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShuffle((s) => !s)}
                      aria-label="Toggle shuffle"
                      aria-pressed={shuffle}
                      className={`hidden sm:flex w-8 h-8 rounded-lg items-center justify-center transition-colors cursor-pointer ${
                        shuffle
                          ? 'text-[var(--vesper-accent)] bg-white/[0.1]'
                          : 'text-[#9e9bb8] hover:text-white'
                      }`}
                    >
                      <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={handlePrev}
                      aria-label="Previous track"
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[#dcd8f2] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                    >
                      <SkipBack className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={togglePlayPause}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="w-9 h-9 rounded-full bg-white text-[#12111d] hover:bg-white/90 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleNext}
                      aria-label="Next track"
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[#dcd8f2] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setRepeatOne((r) => !r)}
                      aria-label="Repeat track"
                      aria-pressed={repeatOne}
                      className={`hidden sm:flex w-8 h-8 rounded-lg items-center justify-center transition-colors cursor-pointer ${
                        repeatOne
                          ? 'text-[var(--vesper-accent)] bg-white/[0.1]'
                          : 'text-[#9e9bb8] hover:text-white'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <div className="hidden md:flex items-center gap-1.5 pl-2 ml-1 border-l border-white/[0.1]">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Unmute' : 'Mute'}
                        className="text-[#b4b0cd] hover:text-white cursor-pointer"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Volume2 className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={muted ? 0 : volume}
                        onChange={(e) => {
                          setMuted(false);
                          setVolume(Number(e.target.value));
                        }}
                        aria-label="Volume"
                        className="w-16 accent-[var(--vesper-accent)] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Scrubber */}
                <div className="flex items-center gap-2.5 text-[11px] text-[#9e9bb8] tabular-nums">
                  <span className="w-8 text-right">{formatTime(currentTime)}</span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(duration, 1)}
                    step={0.5}
                    value={Math.min(currentTime, Math.max(duration, 1))}
                    onChange={(e) => {
                      const nextTime = Number(e.target.value);
                      setCurrentTime(nextTime);
                      if (audioRef.current) audioRef.current.currentTime = nextTime;
                    }}
                    aria-label="Seek track position"
                    className="flex-1 h-1.5 accent-[var(--vesper-accent)] cursor-pointer"
                  />
                  <span className="w-8">{formatTime(duration)}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
