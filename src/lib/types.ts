export type GroupRole = 'owner' | 'admin' | 'member';

export type Profile = { id: string; display_name: string; email: string | null; avatar_url: string | null };

export type Group = {
  id: string;
  name: string;
  description: string;
  owner_id: string;
  join_code: string;
  created_at: string;
};

export type GroupMember = { group_id: string; user_id: string; role: GroupRole; joined_at: string; profile: Profile };

export type GroupInvite = {
  id: string;
  group_id: string;
  email: string | null;
  phone: string | null;
  token: string;
  status: 'pending' | 'accepted' | 'revoked';
  created_at: string;
};

export type Movie = {
  id: string;
  tmdb_id: number | null;
  title: string;
  release_year: number | null;
  poster_path: string | null;
  overview: string | null;
};

export type TmdbResult = Omit<Movie, 'id' | 'tmdb_id'> & { tmdb_id: number };

export type Contest = {
  id: string;
  group_id: string;
  name: string;
  description: string;
  starts_at: string | null;
  ends_at: string | null;
  status: 'draft' | 'active' | 'closed';
  created_by: string;
  /** Points for a movie with no nominations in this contest's categories. */
  extra_points: number;
};

export type Category = { id: string; contest_id: string; name: string; weight: number; sort_order: number };

export type ContestMovie = {
  contest_movie_id: string;
  contest_id: string;
  movie_id: string;
  /** Per-movie override of the contest's extra_points; null = use the contest value. */
  flat_points: number | null;
  nomination_count: number;
  points: number;
  movie: Movie;
  /** Where the movie came from, e.g. "Golden Globes" (from bulk adds). */
  sources: string[];
};

export type Nomination = { id: string; category_id: string; contest_movie_id: string; nominee_label: string | null };

export type WatchLog = {
  id: string;
  user_id: string;
  movie_id: string;
  watched_at: string;
  rating: number | null;
  review: string | null;
};

export type LeaderboardRow = {
  contest_id: string;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  points: number;
  movies_seen: number;
  rank: number;
};
