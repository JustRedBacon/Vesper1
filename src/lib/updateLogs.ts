export interface UpdateRelease {
  version: string;
  date: string;
  headline: string;
  highlights: string[];
}

export const VESPER_CURRENT_VERSION = '3.0';

export const VESPER_UPDATE_LOGS: UpdateRelease[] = [
  {
    version: 'Vesper 3.0',
    date: 'December 7, 2026',
    headline: 'Massive Multi-Source Game Expansion, Modded Section, V3 UI & Presets, and Reliable Chat',
    highlights: [
      'Added full same-origin support for gn-math (800+ ports with covers), Seraph (~470 games with thumbnails), and TGLSC-CDN (~200 games) — automatically deduplicated against 55GMS and Flash so no game appears twice.',
      'Organized the Games browser with clean segmented source tabs (All, Modded, 55GMS, gn-math, Seraph, TGLSC, Flash) with live counts and crisp 16:10 landscape artwork cards.',
      'Created a dedicated Modded Games section showcasing Monkey Mart (Infinite Money) with its isolated save, 4-byte-aligned Lua scanner, and cloud proxy launches.',
      'Introduced V3 Themes, Ambient Mesh & Dot Grid animated backgrounds, Fern Obsidian and Sumi Carbon palettes, one-click theme presets, and a stepped welcome setup.',
      'Fixed Chat session persistence and serverless cold-start recovery so accounts stay signed in, online presence works via HTTP polling, and sync errors display a retry bar.',
    ],
  },
  {
    version: 'Vesper 2.0',
    date: 'December 2, 2026',
    headline: 'Multi-Repo Arcade, Accounts & Live Chat, Tab Cloaking, and V2 Visual Refresh',
    highlights: [
      'Merged game libraries from ChiliBowl Flash, Offline Flash Games, and Ellieeet Flash Classics alongside the core archive with automatic duplicate removal and custom generated cover artwork.',
      'Added built-in Ruffle Flash player support so classic SWF games run cleanly and save progress locally.',
      'Launched Vesper Accounts & Real-Time Chat with public topic channels and private 1-on-1 direct messages.',
      'Added Tab Cloaking presets (Google Docs, Classroom, Drive, Canvas, Khan Academy), custom title/icon cloaks, panic key trigger, and about:blank stealth launch.',
      'Upgraded UI glass depth, smooth compositor VFX, and fixed YouTube Error 151 playback with same-origin Direct Stream.',
    ],
  },
  {
    version: 'Vesper 1.4',
    date: 'December 1, 2026',
    headline: 'Vesper AI, Spotify-Style Music Player, and Direct YouTube Streaming',
    highlights: [
      'Redesigned Vesper Music with a clean 3-pane Spotify layout, Liked Songs, custom playlists, albums, and queue management.',
      'Added Vesper AI chat workspace with conversation memory and automatic model failover.',
      'Built Direct Stream playback in Vesper YouTube to bypass Workspace and school network embed restrictions.',
    ],
  },
  {
    version: 'Vesper 1.3',
    date: 'November 2026',
    headline: 'Low-End Stability Engine, Character Themes, and Save Persistence',
    highlights: [
      'Added automatic low-memory profile with background tab suspension to prevent crashes on tablets and Chromebooks.',
      'Introduced Character Themes (Super Mario, Sonic, Link, Kirby, Pac-Man) with animated canvas silhouettes and matching loading screens.',
      'Added game save export/import backups and automatic Unity/IndexedDB save flushing.',
    ],
  },
];
