import type { Novelty } from './types';

/**
 * A bucket's theme (stored as `novelty` in the database): what kind of things it holds.
 * Each theme has its own section of the app: your drops, your buckets, popular buckets.
 */
export const THEMES: Record<Novelty, { icon: string; title: string; blurb: string; drop: string }> = {
  movie: { icon: '🎬', title: 'Movies', blurb: 'Search films and check them off as you see them.', drop: 'movies seen' },
  custom: { icon: '📝', title: 'Custom', blurb: 'Anything else: places, experiences, restaurants, goals.', drop: 'items done' },
};

export const THEME_ORDER: Novelty[] = ['movie', 'custom'];

export const isTheme = (v: unknown): v is Novelty => v === 'movie' || v === 'custom';
