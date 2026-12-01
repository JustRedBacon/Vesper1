export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover: string;
  duration: number;
  provider: 'monochrome' | 'audius' | 'deezer' | 'itunes';
  streamUrl: string;
  qualityLabel: string;
  isPreview?: boolean;
  sourceUrl?: string;
}

export interface MusicSearchResponse {
  query: string;
  tracks: MusicTrack[];
  monochromeReachable: boolean;
}

export const MUSIC_QUICK_QUERIES: { label: string; query: string }[] = [
  { label: 'Top Hits', query: 'top hits 2026' },
  { label: 'Lofi Beats', query: 'lofi hip hop chill' },
  { label: 'Electronic', query: 'daft punk electronic' },
  { label: 'Hip-Hop', query: 'kendrick lamar drake' },
  { label: 'Indie', query: 'tame impala arctic monkeys' },
  { label: 'Game OST', query: 'minecraft hollow knight soundtrack' },
];
