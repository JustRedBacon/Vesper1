export type GameSource =
  | 'modded'
  | '55gms'
  | 'gn-math'
  | 'seraph'
  | 'tglsc'
  | 'flash';

export type GameCategory =
  | 'All'
  | 'Action & Arcade'
  | 'Racing & Driving'
  | 'Sports'
  | 'Puzzle & Strategy'
  | 'Platformer & Runner'
  | 'Shooter & Combat'
  | 'Simulation & Idle';

export interface GameItem {
  slug: string;
  name: string;
  author: string;
  category: Exclude<GameCategory, 'All'>;
  source?: GameSource;
  isModded?: boolean;
  modBadge?: string;
  image: string;
  preview?: string;
  playUrl: string;
  proxyUrl?: string;
  folder: string;
  featured: boolean;
  isExternal: boolean;
  externalUrl?: string;
  plays: number;
}

export interface SourceCount {
  id: GameSource;
  label: string;
  count: number;
}

export interface GamesApiResponse {
  games: GameItem[];
  total: number;
  hostedCount: number;
  categories: { name: GameCategory; count: number }[];
  sources?: SourceCount[];
  sourceRepo: string;
}
