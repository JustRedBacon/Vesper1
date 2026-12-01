import type { GameItem } from '../types/game';

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function scoreGameMatch(game: GameItem, rawQuery: string): number {
  const q = normalizeSearchText(rawQuery);
  if (!q) return 0;

  const tokens = q.split(' ').filter(Boolean);
  if (tokens.length === 0) return 0;

  const nameNorm = normalizeSearchText(game.name);
  const slugNorm = normalizeSearchText(game.slug);
  const rawLower = game.name.toLowerCase();
  const qLower = rawQuery.trim().toLowerCase();

  const matchesAllNameTokens = tokens.every(
    (t) => nameNorm.includes(t) || slugNorm.includes(t),
  );

  if (matchesAllNameTokens) {
    if (nameNorm === q || rawLower === qLower) return 1000;
    if (nameNorm.startsWith(q) || rawLower.startsWith(qLower)) {
      return 820 - Math.min(80, nameNorm.length);
    }

    const nameWords = nameNorm.split(' ');
    const allStartWords = tokens.every((t) =>
      nameWords.some((w) => w.startsWith(t)),
    );
    if (allStartWords) {
      return 620 - Math.min(80, nameNorm.length);
    }

    if (nameNorm.includes(q)) {
      return 420 - Math.min(80, nameNorm.length);
    }

    return 260 - Math.min(80, nameNorm.length);
  }

  // Only match explicit creator names (never generic "Arcade Archive" or category tags)
  const authorNorm = normalizeSearchText(game.author);
  if (
    q.length >= 3 &&
    authorNorm &&
    authorNorm !== 'arcade archive' &&
    tokens.every((t) => authorNorm.includes(t))
  ) {
    return 90;
  }

  return 0;
}

export function searchGames(games: GameItem[], rawQuery: string): GameItem[] {
  const q = rawQuery.trim();
  if (!q) return games;

  const scored: { game: GameItem; score: number }[] = [];
  for (const game of games) {
    const score = scoreGameMatch(game, q);
    if (score > 0) {
      scored.push({ game, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.game.plays !== a.game.plays) return b.game.plays - a.game.plays;
    return a.game.name.localeCompare(b.game.name);
  });

  return scored.map((entry) => entry.game);
}
