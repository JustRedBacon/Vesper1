export interface YouTubeVideo {
  id: string;
  title: string;
  channel: string;
  channelUrl?: string;
  channelAvatar?: string;
  thumbnail: string;
  duration: string;
  views: string;
  publishedTime: string;
}

export type YouTubeTopic =
  | 'trending'
  | 'music'
  | 'gaming'
  | 'lofi'
  | 'tech'
  | 'sports'
  | 'comedy';

export const YOUTUBE_TOPICS: { id: YouTubeTopic; label: string }[] = [
  { id: 'trending', label: 'Trending' },
  { id: 'music', label: 'Music' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'lofi', label: 'Lofi & Study' },
  { id: 'tech', label: 'Tech' },
  { id: 'sports', label: 'Sports' },
  { id: 'comedy', label: 'Comedy' },
];

export function extractYouTubeVideoId(rawInput: string): string | null {
  const s = rawInput.trim();
  if (!s) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;

  let candidate = s;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/(?:youtube\.com|youtu\.be)/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v') || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'v')
      ) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}
