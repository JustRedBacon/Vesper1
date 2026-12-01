export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  cover: string;
  duration: number;
  provider: 'audius' | 'deezer' | 'itunes';
  streamUrl: string;
  isPreview?: boolean;
}

export interface MusicAlbum {
  id: string;
  title: string;
  artist: string;
  cover: string;
  trackCount?: number;
}

export interface MusicSearchResponse {
  query: string;
  tracks: MusicTrack[];
  albums: MusicAlbum[];
}

export interface MusicHomeResponse {
  tracks: MusicTrack[];
  albums: MusicAlbum[];
}

export interface MusicPlaylistPreset {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  accentFrom: string;
  accentTo: string;
}

export const SPOTIFY_STYLE_PLAYLISTS: MusicPlaylistPreset[] = [
  {
    id: 'top-hits',
    title: "Today's Top Hits",
    subtitle: 'The biggest songs right now.',
    query: "today's top hits pop",
    accentFrom: '#1DB954',
    accentTo: '#14532d',
  },
  {
    id: 'rap-caviar',
    title: 'Rap & Hip-Hop',
    subtitle: 'Heavy hits and fresh bars.',
    query: 'kendrick lamar travis scott drake',
    accentFrom: '#dc2626',
    accentTo: '#450a0a',
  },
  {
    id: 'lofi-beats',
    title: 'Lofi Study Beats',
    subtitle: 'Chill instrumentals for focus.',
    query: 'lofi chill study beats',
    accentFrom: '#8b5cf6',
    accentTo: '#2e1065',
  },
  {
    id: 'electronic',
    title: 'Electronic Mix',
    subtitle: 'Synths, house, and club energy.',
    query: 'daft punk fred again disclosure',
    accentFrom: '#0ea5e9',
    accentTo: '#0c4a6e',
  },
  {
    id: 'indie-pop',
    title: 'Indie & Alt',
    subtitle: 'Late-night guitars and dream pop.',
    query: 'tame impala arctic monkeys',
    accentFrom: '#f59e0b',
    accentTo: '#451a03',
  },
  {
    id: 'game-ost',
    title: 'Gaming Soundtracks',
    subtitle: 'Iconic game scores and themes.',
    query: 'minecraft hollow knight undertake ost',
    accentFrom: '#ec4899',
    accentTo: '#500724',
  },
];

export const BROWSE_GENRE_CARDS: { title: string; query: string; bg: string }[] = [
  { title: 'Pop', query: 'pop hits 2026', bg: 'from-rose-600 to-rose-900' },
  { title: 'Hip-Hop', query: 'hip hop rap hits', bg: 'from-amber-600 to-orange-950' },
  { title: 'Electronic', query: 'electronic dance house', bg: 'from-cyan-600 to-slate-900' },
  { title: 'Chill & Lofi', query: 'lofi chillhop', bg: 'from-violet-600 to-indigo-950' },
  { title: 'R&B', query: 'sza the weeknd frank ocean', bg: 'from-fuchsia-600 to-purple-950' },
  { title: 'Rock & Alt', query: 'rock alternative classics', bg: 'from-red-600 to-zinc-900' },
  { title: 'Latin', query: 'bad bunny reggaeton latin', bg: 'from-emerald-600 to-teal-950' },
  { title: 'Soundtracks', query: 'video game film soundtrack', bg: 'from-blue-600 to-indigo-950' },
];
