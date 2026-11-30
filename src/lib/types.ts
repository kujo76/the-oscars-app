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

/** What kind of thing a bucket holds. Movies come from TMDB; custom items are free text. */
export type Novelty = 'movie' | 'custom';

export type Item = {
  id: string;
  novelty: Novelty;
  tmdb_id: number | null;
  title: string;
  release_year: number | null;
  poster_path: string | null;
  overview: string | null;
};

export type TmdbResult = Omit<Item, 'id' | 'tmdb_id' | 'novelty'> & { tmdb_id: number };

/** A list owned by a person (owner_user_id) or a group (group_id). Scoring makes it a contest. */
export type Bucket = {
  id: string;
  group_id: string | null;
  owner_user_id: string | null;
  novelty: Novelty;
  name: string;
  description: string | null;
  scoring_enabled: boolean;
  starts_at: string | null;
  ends_at: string | null;
  status: 'draft' | 'active' | 'closed';
  created_by: string;
  created_at: string;
  /** Points for an item with no nominations in this bucket's categories. */
  extra_points: number;
};

export type BucketRole = 'manager' | 'member';

export type Category = { id: string; bucket_id: string; name: string; weight: number; sort_order: number };

export type BucketItem = {
  bucket_item_id: string;
  bucket_id: string;
  item_id: string;
  /** Per-item override of the bucket's extra_points; null = use the bucket value. */
  flat_points: number | null;
  nomination_count: number;
  points: number;
  added_at: string;
  item: Item;
  /** Where the item came from, e.g. "Golden Globes" (from bulk adds). */
  sources: string[];
};

export type Nomination = { id: string; category_id: string; bucket_item_id: string; nominee_label: string | null };

/** A person's check-off (and optional rating/review) of an item. */
export type ActivityLog = {
  id: string;
  user_id: string;
  item_id: string;
  watched_at: string;
  rating: number | null;
  review: string | null;
};

export type LeaderboardRow = {
  bucket_id: string;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  points: number;
  items_done: number;
  rank: number;
};
