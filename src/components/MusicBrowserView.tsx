import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Disc3,
  Heart,
  Home,
  Library,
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
  BROWSE_GENRE_CARDS,
  SPOTIFY_STYLE_PLAYLISTS,
  type MusicAlbum,
  type MusicHomeResponse,
  type MusicPlaylistPreset,
  type MusicSearchResponse,
  type MusicTrack,
} from '../types/music';

const LIKED_SONGS_KEY = 'vesper.music.liked.v1';

interface MusicBrowserViewProps {
  initialQuery?: string;
  lowEnd?: boolean;
}

type NavPage = 'home' | 'search' | 'liked' | 'playlist' | 'album';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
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
    localStorage.setItem(LIKED_SONGS_KEY, JSON.stringify(tracks.slice(0, 80)));
  } catch {
    // Ignore storage quota errors
  }
}

export function MusicBrowserView({
  initialQuery = '',
  lowEnd = false,
}: MusicBrowserViewProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSeedRef = useRef('');

  const [page, setPage] = useState<NavPage>(initialQuery ? 'search' : 'home');
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [searchedQuery, setSearchedQuery] = useState('');

  const [homeTracks, setHomeTracks] = useState<MusicTrack[]>([]);
  const [homeAlbums, setHomeAlbums] = useState<MusicAlbum[]>([]);
  const [homeLoading, setHomeLoading] = useState(false);

  const [searchTracks, setSearchTracks] = useState<MusicTrack[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<MusicAlbum[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const [activePlaylist, setActivePlaylist] = useState<MusicPlaylistPreset | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<MusicTrack[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);

  const [activeAlbum, setActiveAlbum] = useState<MusicAlbum | null>(null);
  const [albumTracks, setAlbumTracks] = useState<MusicTrack[]>([]);
  const [albumLoading, setAlbumLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [likedSongs, setLikedSongs] = useState<MusicTrack[]>(readLikedSongs);
  const [queue, setQueue] = useState<MusicTrack[]>([]);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);

  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [playbackMode, setPlaybackMode] = useState<'audio' | 'youtube'>('audio');
  const [ytFallbackId, setYtFallbackId] = useState<string | null>(null);
  const [resolvingFull, setResolvingFull] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatOne, setRepeatOne] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const likedIds = useMemo(() => new Set(likedSongs.map((t) => t.id)), [likedSongs]);

  const getProxiedCover = useCallback((url?: string): string => {
    if (!url || typeof url !== "string") return "";
    const clean = url.trim();
    if (!clean || clean.startsWith("data:") || clean.startsWith("blob:") || clean.startsWith("/api/music/cover")) {
      return clean;
    }
    return `/api/music/cover?url=${encodeURIComponent(clean)}`;
  }, []);

  const loadHome = useCallback(async () => {
    setHomeLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/music/home');
      const data = (await resp.json().catch(() => ({}))) as Partial<MusicHomeResponse> & {
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Unable to load music home');
      setHomeTracks(data.tracks || []);
      setHomeAlbums(data.albums || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load charts');
    } finally {
      setHomeLoading(false);
    }
  }, []);

  const runSearch = useCallback(async (q: string) => {
    const clean = q.trim();
    if (!clean) {
      setSearchedQuery('');
      setSearchTracks([]);
      setSearchAlbums([]);
      return;
    }
    setPage('search');
    setSearchedQuery(clean);
    setSearchLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/music/search?q=${encodeURIComponent(clean)}`);
      const data = (await resp.json().catch(() => ({}))) as Partial<MusicSearchResponse> & {
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Search failed');
      setSearchTracks(data.tracks || []);
      setSearchAlbums(data.albums || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const openPlaylist = useCallback(async (preset: MusicPlaylistPreset) => {
    setActivePlaylist(preset);
    setPage('playlist');
    setPlaylistLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/music/search?q=${encodeURIComponent(preset.query)}`);
      const data = (await resp.json().catch(() => ({}))) as Partial<MusicSearchResponse> & {
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Unable to load playlist');
      setPlaylistTracks(data.tracks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load playlist');
    } finally {
      setPlaylistLoading(false);
    }
  }, []);

  const openAlbum = useCallback(async (album: MusicAlbum) => {
    setActiveAlbum(album);
    setPage('album');
    setAlbumLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/music/album/${encodeURIComponent(album.id)}`);
      const data = (await resp.json().catch(() => ({}))) as {
        album?: MusicAlbum;
        tracks?: MusicTrack[];
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Unable to load album');
      if (data.album) setActiveAlbum(data.album);
      setAlbumTracks(data.tracks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load album');
    } finally {
      setAlbumLoading(false);
    }
  }, []);

  useEffect(() => {
    if (homeTracks.length === 0 && !homeLoading) {
      void loadHome();
    }
  }, [homeTracks.length, homeLoading, loadHome]);

  useEffect(() => {
    const seed = initialQuery.trim();
    if (seed && seed !== lastSeedRef.current) {
      lastSeedRef.current = seed;
      setSearchInput(seed);
      void runSearch(seed);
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
    setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
  }, []);

  const playTrack = useCallback((track: MusicTrack, contextList?: MusicTrack[]) => {
    setCurrentTrack(track);
    setPlaybackMode('audio');
    setYtFallbackId(null);
    setCurrentTime(0);
    setDuration(track.duration || 0);

    if (contextList && contextList.length > 0) {
      setQueue(contextList);
    } else {
      setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
    }

    const audio = audioRef.current;
    if (audio && track.streamUrl) {
      audio.src = track.streamUrl;
      audio.load();
      audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  }, []);

  const playFullSong = useCallback(async (track: MusicTrack) => {
    setResolvingFull(true);
    try {
      const resp = await fetch(
        `/api/music/resolve-youtube?q=${encodeURIComponent(`${track.artist} ${track.title}`)}`,
      );
      const data = (await resp.json().catch(() => ({}))) as { videoId?: string | null };
      if (resp.ok && data.videoId) {
        if (audioRef.current) audioRef.current.pause();
        setPlaybackMode('youtube');
        setYtFallbackId(data.videoId);
        setIsPlaying(true);
      }
    } finally {
      setResolvingFull(false);
    }
  }, []);

  const handleNext = useCallback(() => {
    if (queue.length === 0 || !currentTrack) return;
    if (shuffle && queue.length > 1) {
      const others = queue.filter((t) => t.id !== currentTrack.id);
      const pick = others[Math.floor(Math.random() * others.length)];
      if (pick) playTrack(pick);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const next = queue[idx >= 0 ? (idx + 1) % queue.length : 0];
    if (next) playTrack(next);
  }, [queue, currentTrack, shuffle, playTrack]);

  const handlePrev = useCallback(() => {
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    if (queue.length === 0 || !currentTrack) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prev = queue[idx > 0 ? idx - 1 : queue.length - 1];
    if (prev) playTrack(prev);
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

  const renderTrackRows = (list: MusicTrack[], showAlbumCol = true) => (
    <div className="divide-y divide-white/[0.04]">
      <div className="hidden sm:grid grid-cols-[28px_minmax(0,1.5fr)_minmax(0,1fr)_84px] items-center gap-3 px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-[#9e9bb8] border-b border-white/[0.07]">
        <span className="text-center">#</span>
        <span>Title</span>
        {showAlbumCol ? <span>Album</span> : <span />}
        <span className="flex justify-end pr-2">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </div>

      {list.map((track, idx) => {
        const isCurrent = currentTrack?.id === track.id;
        const liked = likedIds.has(track.id);
        const coverBroken = Boolean(failedCovers[track.id]);
        return (
          <div
            key={track.id}
            className={`group grid grid-cols-[28px_minmax(0,1fr)_auto] sm:grid-cols-[28px_minmax(0,1.5fr)_minmax(0,1fr)_84px] items-center gap-3 px-2.5 sm:px-3 py-2 rounded-lg transition-colors ${
              isCurrent
                ? 'bg-white/[0.1]'
                : 'hover:bg-white/[0.06]'
            }`}
          >
            <button
              type="button"
              onClick={() => playTrack(track, list)}
              aria-label={`Play ${track.title}`}
              className="w-7 h-7 flex items-center justify-center text-xs tabular-nums cursor-pointer"
            >
              <span className={`group-hover:hidden ${isCurrent ? 'text-[#1DB954] font-semibold' : 'text-[#9e9bb8]'}`}>
                {isCurrent && isPlaying ? '▶' : idx + 1}
              </span>
              <span className="hidden group-hover:flex items-center justify-center text-white">
                {isCurrent && isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={() => playTrack(track, list)}
              className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
            >
              <div className="w-10 h-10 rounded bg-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                {track.cover && !coverBroken ? (
                  <img
                    src={getProxiedCover(track.cover)}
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
                  <Music className="w-4 h-4 text-[#1DB954]" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className={`text-sm font-medium truncate ${isCurrent ? 'text-[#1DB954]' : 'text-white'}`}>
                  {track.title}
                </p>
                <p className="text-xs text-[#a5a1c0] truncate">{track.artist}</p>
              </div>
            </button>

            {showAlbumCol ? (
              <span className="hidden sm:block text-xs text-[#9e9bb8] truncate">
                {track.album}
              </span>
            ) : (
              <span className="hidden sm:block" />
            )}

            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => toggleLike(track)}
                aria-label={liked ? `Remove ${track.title} from Liked Songs` : `Save ${track.title} to Liked Songs`}
                className={`w-7 h-7 rounded flex items-center justify-center transition-opacity cursor-pointer ${
                  liked
                    ? 'text-[#1DB954] opacity-100'
                    : 'text-[#9e9bb8] hover:text-white sm:opacity-0 sm:group-hover:opacity-100'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-[#1DB954]' : ''}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => addToQueue(track)}
                title="Add to queue"
                aria-label={`Add ${track.title} to queue`}
                className="hidden sm:flex w-7 h-7 rounded items-center justify-center text-[#9e9bb8] hover:text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-xs text-[#9e9bb8] tabular-nums w-9 text-right">
                {formatTime(track.duration)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="relative z-10 mx-auto max-w-[1340px] px-3 sm:px-5 pt-1 pb-24 flex flex-col gap-2.5 h-[calc(100dvh-64px)]">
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
            void playFullSong(currentTrack);
          }
        }}
      />

      {/* Spotify Three-Pane Shell: Left Sidebar + Main View */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-2.5">
        {/* Left Navigation & Your Library Rail (Desktop / iPad) */}
        <aside className="md:w-[240px] lg:w-[260px] shrink-0 flex flex-col gap-2.5">
          {/* Primary Nav Box */}
          <div className="rounded-xl border border-white/[0.08] bg-[#121212]/90 px-3 py-2.5 flex md:flex-col items-center md:items-stretch justify-between md:justify-start gap-1">
            <button
              type="button"
              onClick={() => setPage('home')}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                page === 'home' ? 'text-white bg-white/[0.09]' : 'text-[#b3b3b3] hover:text-white'
              }`}
            >
              <Home className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Home</span>
            </button>
            <button
              type="button"
              onClick={() => setPage('search')}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                page === 'search' ? 'text-white bg-white/[0.09]' : 'text-[#b3b3b3] hover:text-white'
              }`}
            >
              <Search className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Search</span>
            </button>
            <button
              type="button"
              onClick={() => setPage('liked')}
              className={`md:hidden flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                page === 'liked' ? 'text-white bg-white/[0.09]' : 'text-[#b3b3b3] hover:text-white'
              }`}
            >
              <Library className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Liked</span>
            </button>
          </div>

          {/* Your Library & Playlists Box */}
          <div className="hidden md:flex flex-col flex-1 min-h-0 rounded-xl border border-white/[0.08] bg-[#121212]/90 overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between border-b border-white/[0.06]">
              <div className="flex items-center gap-2.5 text-[#b3b3b3]">
                <Library className="w-4 h-4" aria-hidden="true" />
                <span className="text-xs font-bold tracking-wide uppercase">Your Library</span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              <button
                type="button"
                onClick={() => setPage('liked')}
                className={`w-full flex items-center gap-3 p-2 rounded-lg text-left transition-colors cursor-pointer ${
                  page === 'liked' ? 'bg-white/[0.11]' : 'hover:bg-white/[0.06]'
                }`}
              >
                <div className="w-10 h-10 rounded-md bg-gradient-to-br from-indigo-600 via-violet-500 to-emerald-200 flex items-center justify-center shrink-0">
                  <Heart className="w-4 h-4 text-white fill-white" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">Liked Songs</p>
                  <p className="text-xs text-[#a7a7a7] truncate">
                    Playlist · {likedSongs.length} {likedSongs.length === 1 ? 'song' : 'songs'}
                  </p>
                </div>
              </button>

              {SPOTIFY_STYLE_PLAYLISTS.map((preset) => {
                const selected = page === 'playlist' && activePlaylist?.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void openPlaylist(preset)}
                    className={`w-full flex items-center gap-3 p-2 rounded-lg text-left transition-colors cursor-pointer ${
                      selected ? 'bg-white/[0.11]' : 'hover:bg-white/[0.06]'
                    }`}
                  >
                    <div
                      className="w-10 h-10 rounded-md flex items-center justify-center shrink-0"
                      style={{
                        background: `linear-gradient(135deg, ${preset.accentFrom}, ${preset.accentTo})`,
                      }}
                    >
                      <Music className="w-4 h-4 text-white/90" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{preset.title}</p>
                      <p className="text-xs text-[#a7a7a7] truncate">Mix</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <section className="flex-1 min-h-0 flex flex-col rounded-xl border border-white/[0.08] bg-[#121212]/90 overflow-hidden shadow-2xl">
          {/* Top Spotify-style Bar (Search Input + Back) */}
          <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-white/[0.06] bg-[#181818]/80">
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              {(page === 'album' || page === 'playlist') && (
                <button
                  type="button"
                  onClick={() => setPage('home')}
                  aria-label="Back to Music Home"
                  className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/80 flex items-center justify-center text-white shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(searchInput);
                }}
                className="relative flex-1 max-w-md"
              >
                <Search
                  className="w-4 h-4 text-[#b3b3b3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onFocus={() => {
                    if (page !== 'search') setPage('search');
                  }}
                  placeholder="What do you want to play?"
                  aria-label="Search songs, artists, or albums"
                  className="w-full h-10 pl-10 pr-8 rounded-full bg-[#242424] hover:bg-[#2a2a2a] border border-transparent focus:border-white/40 text-sm text-white placeholder:text-[#a7a7a7] focus:outline-none transition-colors"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setSearchedQuery('');
                      setSearchTracks([]);
                      setSearchAlbums([]);
                    }}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a7a7a7] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </form>
            </div>

            <button
              type="button"
              onClick={() => setShowQueueDrawer((q) => !q)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                showQueueDrawer
                  ? 'bg-[#1DB954] text-black font-semibold'
                  : 'bg-white/[0.08] hover:bg-white/[0.14] text-white'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Queue ({queue.length})</span>
            </button>
          </div>

          {/* Scrollable Main Area + Optional Queue Drawer */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6">
              {error && (
                <div className="rounded-xl border border-rose-400/30 bg-rose-500/12 px-4 py-3 text-xs text-rose-200 flex items-center justify-between">
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => void loadHome()}
                    className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* HOME PAGE */}
              {page === 'home' && (
                <>
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mb-4">
                      {getGreeting()}
                    </h1>
                    {/* Spotify 2x3 Quick Mix Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {SPOTIFY_STYLE_PLAYLISTS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => void openPlaylist(preset)}
                          className="group flex items-center gap-3 rounded-md bg-white/[0.07] hover:bg-white/[0.14] overflow-hidden text-left transition-colors cursor-pointer pr-3"
                        >
                          <div
                            className="w-14 h-14 flex items-center justify-center shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${preset.accentFrom}, ${preset.accentTo})`,
                            }}
                          >
                            <Music className="w-5 h-5 text-white" aria-hidden="true" />
                          </div>
                          <span className="text-sm font-semibold text-white truncate flex-1">
                            {preset.title}
                          </span>
                          <span className="w-9 h-9 rounded-full bg-[#1DB954] text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg shrink-0">
                            <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Popular Albums Shelf */}
                  {homeAlbums.length > 0 && (
                    <div>
                      <h2 className="font-display text-lg sm:text-xl font-bold text-white mb-3">
                        Popular albums
                      </h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                        {homeAlbums.slice(0, 6).map((album) => (
                          <button
                            key={album.id}
                            type="button"
                            onClick={() => void openAlbum(album)}
                            className="group p-3 rounded-lg bg-[#181818] hover:bg-[#252525] text-left transition-colors cursor-pointer"
                          >
                            <div className="relative aspect-square rounded-md overflow-hidden bg-white/[0.06] mb-3 shadow-lg">
                              {album.cover ? (
                                <img
                                  src={getProxiedCover(album.cover)}
                                  alt={album.title}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <Disc3 className="w-8 h-8 text-[#b3b3b3]" aria-hidden="true" />
                                </div>
                              )}
                              <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1DB954] text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-xl">
                                <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                              </span>
                            </div>
                            <p className="text-sm font-semibold text-white truncate">
                              {album.title}
                            </p>
                            <p className="text-xs text-[#a7a7a7] truncate mt-0.5">
                              {album.artist}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Top Chart Tracks */}
                  <div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white mb-2">
                      Trending now
                    </h2>
                    {homeLoading ? (
                      <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#a7a7a7]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#1DB954]" aria-hidden="true" />
                        <span>Loading top tracks...</span>
                      </div>
                    ) : (
                      renderTrackRows(homeTracks)
                    )}
                  </div>
                </>
              )}

              {/* SEARCH PAGE */}
              {page === 'search' && (
                <>
                  {searchLoading ? (
                    <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#a7a7a7]">
                      <Loader2 className="w-5 h-5 animate-spin text-[#1DB954]" aria-hidden="true" />
                      <span>Searching for &ldquo;{searchedQuery}&rdquo;...</span>
                    </div>
                  ) : searchedQuery && (searchTracks.length > 0 || searchAlbums.length > 0) ? (
                    <div className="space-y-6">
                      {/* Top Result + Songs Split (Classic Spotify Search) */}
                      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5">
                        {searchTracks[0] && (
                          <div>
                            <h2 className="font-display text-lg font-bold text-white mb-3">
                              Top result
                            </h2>
                            <div
                              onClick={() => playTrack(searchTracks[0], searchTracks)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  playTrack(searchTracks[0], searchTracks);
                                }
                              }}
                              className="group relative p-5 rounded-xl bg-[#181818] hover:bg-[#242424] transition-colors cursor-pointer"
                            >
                              <div className="w-24 h-24 rounded-lg overflow-hidden bg-white/[0.08] mb-4 shadow-xl">
                                {searchTracks[0].cover ? (
                                  <img
                                    src={getProxiedCover(searchTracks[0].cover)}
                                    alt={searchTracks[0].title}
                                    decoding="async"
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                                    }}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Music className="w-8 h-8 text-[#1DB954]" aria-hidden="true" />
                                  </div>
                                )}
                              </div>
                              <p className="font-display text-2xl font-bold text-white truncate">
                                {searchTracks[0].title}
                              </p>
                              <p className="text-sm text-[#a7a7a7] mt-1 truncate">
                                Song · <span className="text-white font-medium">{searchTracks[0].artist}</span>
                              </p>
                              <span className="absolute bottom-5 right-5 w-12 h-12 rounded-full bg-[#1DB954] text-black flex items-center justify-center shadow-xl group-hover:scale-105 transition-transform">
                                <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
                              </span>
                            </div>
                          </div>
                        )}

                        <div>
                          <h2 className="font-display text-lg font-bold text-white mb-3">
                            Songs
                          </h2>
                          {renderTrackRows(searchTracks.slice(0, 8), false)}
                        </div>
                      </div>

                      {searchAlbums.length > 0 && (
                        <div>
                          <h2 className="font-display text-lg font-bold text-white mb-3">
                            Albums
                          </h2>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                            {searchAlbums.map((album) => (
                              <button
                                key={album.id}
                                type="button"
                                onClick={() => void openAlbum(album)}
                                className="group p-3 rounded-lg bg-[#181818] hover:bg-[#252525] text-left transition-colors cursor-pointer"
                              >
                                <div className="relative aspect-square rounded-md overflow-hidden bg-white/[0.06] mb-3 shadow-lg">
                                  {album.cover ? (
                                    <img
                                      src={getProxiedCover(album.cover)}
                                      alt={album.title}
                                      loading="lazy"
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                                      }}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                      <Disc3 className="w-8 h-8 text-[#b3b3b3]" aria-hidden="true" />
                                    </div>
                                  )}
                                  <span className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-[#1DB954] text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-xl">
                                    <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                                  </span>
                                </div>
                                <p className="text-sm font-semibold text-white truncate">{album.title}</p>
                                <p className="text-xs text-[#a7a7a7] truncate mt-0.5">{album.artist}</p>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchTracks.length > 8 && (
                        <div>
                          <h2 className="font-display text-lg font-bold text-white mb-2">
                            More results
                          </h2>
                          {renderTrackRows(searchTracks.slice(8))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <h2 className="font-display text-xl font-bold text-white mb-4">
                        Browse all
                      </h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {BROWSE_GENRE_CARDS.map((genre) => (
                          <button
                            key={genre.title}
                            type="button"
                            onClick={() => {
                              setSearchInput(genre.title);
                              void runSearch(genre.query);
                            }}
                            className={`relative h-28 p-4 rounded-xl bg-gradient-to-br ${genre.bg} text-left overflow-hidden hover:brightness-110 transition-all cursor-pointer shadow-lg`}
                          >
                            <span className="font-display text-lg font-bold text-white">
                              {genre.title}
                            </span>
                            <Disc3
                              className="w-16 h-16 text-black/25 absolute -bottom-2 -right-2 rotate-12"
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* PLAYLIST VIEW */}
              {page === 'playlist' && activePlaylist && (
                <>
                  <div
                    className="rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end gap-5"
                    style={{
                      background: `linear-gradient(135deg, ${activePlaylist.accentFrom}cc, ${activePlaylist.accentTo}dd)`,
                    }}
                  >
                    <div
                      className="w-32 h-32 sm:w-40 sm:h-40 rounded-lg shadow-2xl flex items-center justify-center shrink-0 border border-white/15"
                      style={{
                        background: `linear-gradient(135deg, ${activePlaylist.accentFrom}, ${activePlaylist.accentTo})`,
                      }}
                    >
                      <Music className="w-14 h-14 text-white" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-wider text-white/85">
                        Playlist
                      </p>
                      <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
                        {activePlaylist.title}
                      </h1>
                      <p className="text-xs sm:text-sm text-white/80 mt-2">
                        {activePlaylist.subtitle} · {playlistTracks.length} songs
                      </p>
                      {playlistTracks[0] && (
                        <button
                          type="button"
                          onClick={() => playTrack(playlistTracks[0], playlistTracks)}
                          className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-sm font-bold transition-transform active:scale-95 cursor-pointer shadow-lg"
                        >
                          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                          <span>Play</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {playlistLoading ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#a7a7a7]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1DB954]" aria-hidden="true" />
                      <span>Loading playlist tracks...</span>
                    </div>
                  ) : (
                    renderTrackRows(playlistTracks)
                  )}
                </>
              )}

              {/* ALBUM VIEW */}
              {page === 'album' && activeAlbum && (
                <>
                  <div className="rounded-xl p-5 sm:p-6 bg-gradient-to-b from-white/[0.12] to-white/[0.02] flex flex-col sm:flex-row sm:items-end gap-5">
                    <div className="w-32 h-32 sm:w-40 sm:h-40 rounded-lg overflow-hidden shadow-2xl bg-white/[0.08] shrink-0">
                      {activeAlbum.cover ? (
                        <img
                          src={getProxiedCover(activeAlbum.cover)}
                          alt={activeAlbum.title}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Disc3 className="w-12 h-12 text-[#b3b3b3]" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
                        Album
                      </p>
                      <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white mt-1 truncate">
                        {activeAlbum.title}
                      </h1>
                      <p className="text-xs sm:text-sm text-[#cbc7e3] mt-2">
                        {activeAlbum.artist} · {albumTracks.length} songs
                      </p>
                      {albumTracks[0] && (
                        <button
                          type="button"
                          onClick={() => playTrack(albumTracks[0], albumTracks)}
                          className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-sm font-bold transition-transform active:scale-95 cursor-pointer shadow-lg"
                        >
                          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                          <span>Play</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {albumLoading ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#a7a7a7]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1DB954]" aria-hidden="true" />
                      <span>Loading album tracks...</span>
                    </div>
                  ) : (
                    renderTrackRows(albumTracks)
                  )}
                </>
              )}

              {/* LIKED SONGS VIEW */}
              {page === 'liked' && (
                <>
                  <div className="rounded-xl p-5 sm:p-6 bg-gradient-to-br from-indigo-600/80 via-violet-700/75 to-[#121212] flex flex-col sm:flex-row sm:items-end gap-5">
                    <div className="w-32 h-32 sm:w-40 sm:h-40 rounded-lg bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-200 flex items-center justify-center shadow-2xl shrink-0">
                      <Heart className="w-14 h-14 text-white fill-white" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-white/85">
                        Playlist
                      </p>
                      <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
                        Liked Songs
                      </h1>
                      <p className="text-xs sm:text-sm text-white/80 mt-2">
                        {likedSongs.length} {likedSongs.length === 1 ? 'song' : 'songs'} saved in your library
                      </p>
                      {likedSongs[0] && (
                        <button
                          type="button"
                          onClick={() => playTrack(likedSongs[0], likedSongs)}
                          className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-sm font-bold transition-transform active:scale-95 cursor-pointer shadow-lg"
                        >
                          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                          <span>Play</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {likedSongs.length === 0 ? (
                    <div className="py-12 text-center text-sm text-[#a7a7a7]">
                      Tap the heart next to any song to save it to Liked Songs.
                    </div>
                  ) : (
                    renderTrackRows(likedSongs)
                  )}
                </>
              )}
            </div>

            {/* Optional Slide-in Queue Drawer */}
            {showQueueDrawer && (
              <aside className="w-64 lg:w-72 border-l border-white/[0.08] bg-[#161616] p-3 overflow-y-auto shrink-0">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-white">Next in queue</h3>
                  <button
                    type="button"
                    onClick={() => setShowQueueDrawer(false)}
                    aria-label="Close queue"
                    className="text-[#a7a7a7] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                {queue.length === 0 ? (
                  <p className="text-xs text-[#9e9bb8]">Your queue is empty.</p>
                ) : (
                  <div className="space-y-1">
                    {queue.map((t) => {
                      const active = currentTrack?.id === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => playTrack(t)}
                          className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left transition-colors cursor-pointer ${
                            active ? 'bg-white/[0.1]' : 'hover:bg-white/[0.06]'
                          }`}
                        >
                          <div className="w-9 h-9 rounded bg-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                            {t.cover && (
                              <img
                                src={getProxiedCover(t.cover)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={`text-xs font-medium truncate ${active ? 'text-[#1DB954]' : 'text-white'}`}>
                              {t.title}
                            </p>
                            <p className="text-[11px] text-[#a7a7a7] truncate">{t.artist}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </aside>
            )}
          </div>
        </section>
      </div>

      {/* Spotify-Style Bottom Now Playing Bar */}
      {currentTrack && (
        <div
          className={`rounded-xl border border-white/[0.1] bg-[#181818]/95 ${
            lowEnd ? '' : 'backdrop-blur-xl'
          } px-3 sm:px-4 py-2.5 shadow-2xl`}
        >
          {playbackMode === 'youtube' && ytFallbackId ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
                <div className="w-36 aspect-video rounded-lg overflow-hidden bg-black border border-white/10 shrink-0">
                  <iframe
                    title={`${currentTrack.title} player`}
                    src={`https://www.youtube-nocookie.com/embed/${ytFallbackId}?autoplay=1&rel=0`}
                    allow="autoplay; encrypted-media"
                    className="w-full h-full border-0"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{currentTrack.title}</p>
                  <p className="text-xs text-[#a7a7a7] truncate">
                    {currentTrack.artist} · Full Track Audio
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous track"
                  className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
                >
                  <SkipBack className="w-4 h-4 fill-current" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next track"
                  className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
                >
                  <SkipForward className="w-4 h-4 fill-current" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => playTrack(currentTrack)}
                  className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
                >
                  Audio Mode
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1.4fr_1fr] items-center gap-3">
              {/* Left: Track Info */}
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-md overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center">
                  {currentTrack.cover && !failedCovers[currentTrack.id] ? (
                    <img
                      src={getProxiedCover(currentTrack.cover)}
                      alt=""
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedCovers((prev) => ({ ...prev, [currentTrack.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-5 h-5 text-[#1DB954]" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">{currentTrack.title}</p>
                  <p className="text-xs text-[#a7a7a7] truncate">{currentTrack.artist}</p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleLike(currentTrack)}
                  aria-label="Like current track"
                  className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
                    likedIds.has(currentTrack.id)
                      ? 'text-[#1DB954]'
                      : 'text-[#a7a7a7] hover:text-white'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${likedIds.has(currentTrack.id) ? 'fill-[#1DB954]' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {/* Center: Controls & Scrubber */}
              <div className="flex flex-col items-center gap-1.5">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShuffle((s) => !s)}
                    aria-label="Shuffle"
                    aria-pressed={shuffle}
                    className={`cursor-pointer ${shuffle ? 'text-[#1DB954]' : 'text-[#a7a7a7] hover:text-white'}`}
                  >
                    <Shuffle className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="Previous"
                    className="text-[#dcdcdc] hover:text-white cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4 fill-current" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-9 h-9 rounded-full bg-white text-black hover:scale-105 flex items-center justify-center transition-transform cursor-pointer"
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
                    aria-label="Next"
                    className="text-[#dcdcdc] hover:text-white cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4 fill-current" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatOne((r) => !r)}
                    aria-label="Repeat"
                    aria-pressed={repeatOne}
                    className={`cursor-pointer ${repeatOne ? 'text-[#1DB954]' : 'text-[#a7a7a7] hover:text-white'}`}
                  >
                    <Repeat className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="w-full max-w-md flex items-center gap-2 text-[11px] text-[#a7a7a7] tabular-nums">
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
                    aria-label="Track progress"
                    className="flex-1 h-1 accent-[#1DB954] cursor-pointer"
                  />
                  <span className="w-8">{formatTime(duration)}</span>
                </div>
              </div>

              {/* Right: Full Song Switch & Volume */}
              <div className="hidden md:flex items-center justify-end gap-2.5">
                {currentTrack.isPreview && (
                  <button
                    type="button"
                    disabled={resolvingFull}
                    onClick={() => void playFullSong(currentTrack)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white cursor-pointer"
                  >
                    {resolvingFull ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                    )}
                    <span>Play Full Song</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="text-[#a7a7a7] hover:text-white cursor-pointer"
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
                  className="w-20 accent-[#1DB954] cursor-pointer"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
