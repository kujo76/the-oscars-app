import bestPicture from '../../data/suggested/best-picture-winners.json';
import type { Novelty, TmdbResult } from './types';

/** A ready-made bucket anyone can add to their own buckets (built by scripts/build-*.py). */
export type SuggestedBucket = {
  id: string;
  name: string;
  description: string;
  novelty: Novelty;
  source: string;
  movies: (TmdbResult & { ceremony?: number })[];
};

export const SUGGESTED: SuggestedBucket[] = [bestPicture as SuggestedBucket];

export const suggestedById = (id: string) => SUGGESTED.find((s) => s.id === id);
