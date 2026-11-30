import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUserId } from './auth';
import { rankResults, type Confidence, type Ranked, type Variant } from './importParsing';
import { appUrl, supabase } from './supabase';
import type {
  Category,
  Contest,
  ContestMovie,
  Group,
  GroupInvite,
  GroupMember,
  GroupRole,
  LeaderboardRow,
  Movie,
  Nomination,
  TmdbResult,
  WatchLog,
} from './types';

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------
export function useMyGroups() {
  const userId = useUserId();
  return useQuery({
    queryKey: ['groups', userId],
    queryFn: async () => {
      const rows = unwrap(
        await supabase
          .from('group_members')
          .select('role, group:groups(*)')
          .eq('user_id', userId)
          .order('joined_at', { ascending: false }),
      ) as unknown as { role: GroupRole; group: Group }[];
      return rows.map((r) => ({ ...r.group, role: r.role }));
    },
    enabled: !!userId,
  });
}

export function useGroup(groupId: string) {
  return useQuery({
    queryKey: ['group', groupId],
    queryFn: async () => unwrap(await supabase.from('groups').select('*').eq('id', groupId).single()) as Group,
    enabled: !!groupId,
  });
}

export function useGroupMembers(groupId: string) {
  return useQuery({
    queryKey: ['group-members', groupId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('group_members')
          .select('*, profile:profiles(*)')
          .eq('group_id', groupId)
          .order('joined_at'),
      ) as unknown as GroupMember[],
  });
}

/** The signed-in user's role in a group (undefined while loading / not a member). */
export function useMyRole(groupId: string | undefined): GroupRole | undefined {
  const userId = useUserId();
  const members = useGroupMembers(groupId ?? '');
  return members.data?.find((m) => m.user_id === userId)?.role;
}

export function useCreateGroup() {
  const qc = useQueryClient();
  const userId = useUserId();
  return useMutation({
    mutationFn: async (input: { name: string; description: string }) =>
      unwrap(
        await supabase
          .from('groups')
          .insert({ name: input.name.trim(), description: input.description.trim(), owner_id: userId })
          .select()
          .single(),
      ) as Group,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups'] }),
  });
}

export function useUpdateGroup(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<Pick<Group, 'name' | 'description'>>) =>
      unwrap(await supabase.from('groups').update(patch).eq('id', groupId).select().single()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      qc.invalidateQueries({ queryKey: ['groups'] });
    },
  });
}

export function useSetMemberRole(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { userId: string; role: Exclude<GroupRole, 'owner'> }) =>
      unwrap(await supabase.rpc('set_member_role', { p_group: groupId, p_user: input.userId, p_role: input.role })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['group-members', groupId] }),
  });
}

export function useRemoveMember(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      unwrap(await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['group-members', groupId] }),
  });
}

export function useJoinGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (token: string) => unwrap(await supabase.rpc('join_group', { p_token: token })) as string,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups'] }),
  });
}

export const joinLink = (codeOrToken: string) => `${appUrl.replace(/\/$/, '')}/join/${codeOrToken}`;

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------
export function useGroupInvites(groupId: string, enabled = true) {
  return useQuery({
    queryKey: ['invites', groupId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('group_invites')
          .select('*')
          .eq('group_id', groupId)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ) as GroupInvite[],
    enabled,
  });
}

export type InviteResult = { id: string; email: string | null; phone: string | null; link: string; sent: boolean; error?: string };

export function useSendInvites(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { emails: string[]; phones: string[] }) => {
      const { data, error } = await supabase.functions.invoke('send-invites', {
        body: { groupId, emails: input.emails, phones: input.phones, appUrl },
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      return (data?.invites ?? []) as InviteResult[];
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invites', groupId] }),
  });
}

export function useRevokeInvite(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (inviteId: string) =>
      unwrap(await supabase.from('group_invites').update({ status: 'revoked' }).eq('id', inviteId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invites', groupId] }),
  });
}

// ---------------------------------------------------------------------------
// Contests
// ---------------------------------------------------------------------------
export function useGroupContests(groupId: string) {
  return useQuery({
    queryKey: ['contests', groupId],
    queryFn: async () =>
      unwrap(
        await supabase.from('contests').select('*').eq('group_id', groupId).order('created_at', { ascending: false }),
      ) as Contest[],
  });
}

export function useContest(contestId: string) {
  return useQuery({
    queryKey: ['contest', contestId],
    queryFn: async () => {
      const c = unwrap(await supabase.from('contests').select('*').eq('id', contestId).single()) as Contest;
      return { ...c, extra_points: Number(c.extra_points) };
    },
  });
}

export function useCanManageContest(contest: Contest | undefined) {
  const userId = useUserId();
  const role = useMyRole(contest?.group_id);
  if (!contest) return false;
  return contest.created_by === userId || role === 'owner' || role === 'admin';
}

export function useCreateContest() {
  const qc = useQueryClient();
  const userId = useUserId();
  return useMutation({
    mutationFn: async (input: { groupId: string; name: string; description: string }) =>
      unwrap(
        await supabase
          .from('contests')
          .insert({
            group_id: input.groupId,
            name: input.name.trim(),
            description: input.description.trim(),
            created_by: userId,
          })
          .select()
          .single(),
      ) as Contest,
    onSuccess: (c) => qc.invalidateQueries({ queryKey: ['contests', c.group_id] }),
  });
}

/** Contest movies with their computed points and source tags, highest first. */
export function useContestMovies(contestId: string) {
  return useQuery({
    queryKey: ['contest-movies', contestId],
    queryFn: async () => {
      const points = unwrap(
        await supabase.from('contest_movie_points').select('*').eq('contest_id', contestId),
      ) as Omit<ContestMovie, 'movie' | 'sources'>[];
      if (points.length === 0) return [] as ContestMovie[];
      const [movies, sources] = await Promise.all([
        supabase.from('movies').select('*').in('id', points.map((p) => p.movie_id)).then(unwrap) as Promise<Movie[]>,
        supabase
          .from('contest_movie_sources')
          .select('contest_movie_id, label')
          .in('contest_movie_id', points.map((p) => p.contest_movie_id))
          .order('created_at')
          .then(unwrap) as Promise<{ contest_movie_id: string; label: string }[]>,
      ]);
      const byId = new Map(movies.map((m) => [m.id, m]));
      const sourcesBy = new Map<string, string[]>();
      for (const s of sources) sourcesBy.set(s.contest_movie_id, [...(sourcesBy.get(s.contest_movie_id) ?? []), s.label]);
      return points
        .map((p) => ({
          ...p,
          flat_points: p.flat_points == null ? null : Number(p.flat_points),
          points: Number(p.points),
          movie: byId.get(p.movie_id)!,
          sources: sourcesBy.get(p.contest_movie_id) ?? [],
        }))
        .sort((a, b) => b.points - a.points || a.movie.title.localeCompare(b.movie.title));
    },
  });
}

export function useCategories(contestId: string) {
  return useQuery({
    queryKey: ['categories', contestId],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('contest_categories')
            .select('*')
            .eq('contest_id', contestId)
            .order('sort_order')
            .order('name'),
        ) as Category[]
      ).map((c) => ({ ...c, weight: Number(c.weight) })),
  });
}

export function useNominations(contestId: string) {
  return useQuery({
    queryKey: ['nominations', contestId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('nominations')
          .select('id, category_id, contest_movie_id, nominee_label, contest_movies!inner(contest_id)')
          .eq('contest_movies.contest_id', contestId),
      ) as Nomination[],
  });
}

function useInvalidateContest(contestId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['contest-movies', contestId] });
    qc.invalidateQueries({ queryKey: ['categories', contestId] });
    qc.invalidateQueries({ queryKey: ['nominations', contestId] });
    qc.invalidateQueries({ queryKey: ['leaderboard', contestId] });
  };
}

export function useAddMovieToContest(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (m: TmdbResult) => {
      const movieId = unwrap(
        await supabase.rpc('upsert_movie', {
          p_tmdb_id: m.tmdb_id,
          p_title: m.title,
          p_release_year: m.release_year,
          p_poster_path: m.poster_path,
          p_overview: m.overview,
        }),
      ) as string;
      const { error } = await supabase.from('contest_movies').insert({ contest_id: contestId, movie_id: movieId });
      if (error && error.code !== '23505') throw new Error(error.message); // ignore "already added"
      return movieId;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateContestMovie(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (input: { contestMovieId: string; flatPoints: number | null }) =>
      unwrap(
        await supabase.from('contest_movies').update({ flat_points: input.flatPoints }).eq('id', input.contestMovieId),
      ),
    onSuccess: invalidate,
  });
}

export function useUpdateContest(contestId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (patch: Partial<Pick<Contest, 'name' | 'description' | 'extra_points' | 'status'>>) =>
      unwrap(await supabase.from('contests').update(patch).eq('id', contestId)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contest', contestId] });
      invalidate();
    },
  });
}

export function useRemoveContestMovie(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (contestMovieId: string) =>
      unwrap(await supabase.from('contest_movies').delete().eq('id', contestMovieId)),
    onSuccess: invalidate,
  });
}

export function useSaveCategory(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (input: { id?: string; name: string; weight: number; sort_order?: number }) => {
      if (input.id) {
        return unwrap(
          await supabase
            .from('contest_categories')
            .update({ name: input.name.trim(), weight: input.weight })
            .eq('id', input.id),
        );
      }
      return unwrap(
        await supabase.from('contest_categories').insert({
          contest_id: contestId,
          name: input.name.trim(),
          weight: input.weight,
          sort_order: input.sort_order ?? 0,
        }),
      );
    },
    onSuccess: invalidate,
  });
}

export function useAddCategories(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (rows: { name: string; weight: number }[]) =>
      unwrap(
        await supabase
          .from('contest_categories')
          .insert(rows.map((r, i) => ({ contest_id: contestId, name: r.name, weight: r.weight, sort_order: i + 1 }))),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteCategory(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (categoryId: string) =>
      unwrap(await supabase.from('contest_categories').delete().eq('id', categoryId)),
    onSuccess: invalidate,
  });
}

export function useAddNomination(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (input: { categoryId: string; contestMovieId: string; nomineeLabel?: string }) =>
      unwrap(
        await supabase.from('nominations').insert({
          category_id: input.categoryId,
          contest_movie_id: input.contestMovieId,
          nominee_label: input.nomineeLabel?.trim() || null,
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useUpdateNomination(contestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; nomineeLabel: string }) =>
      unwrap(
        await supabase
          .from('nominations')
          .update({ nominee_label: input.nomineeLabel.trim() || null })
          .eq('id', input.id),
      ),
    // Only the label changed; points are unaffected.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['nominations', contestId] }),
  });
}

export function useDeleteNomination(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (nominationId: string) =>
      unwrap(await supabase.from('nominations').delete().eq('id', nominationId)),
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------

/** Searches TMDB for many titles at once (top 5 results each), in chunks the function accepts. */
export async function searchTmdbBatch(queries: { query: string; year?: number | null }[]): Promise<TmdbResult[][]> {
  const out: TmdbResult[][] = [];
  for (let i = 0; i < queries.length; i += 60) {
    const chunk = queries.slice(i, i + 60).map((q) => ({ query: q.query, year: q.year ?? undefined }));
    const { data, error } = await supabase.functions.invoke('tmdb-search', { body: { queries: chunk } });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);
    out.push(...(data.batches as { results: TmdbResult[] }[]).map((b) => b.results));
  }
  return out;
}

export type Resolution = {
  best: Ranked<TmdbResult> | null;
  confidence: Confidence;
  /** Top candidates for "more options", best first. */
  options: Ranked<TmdbResult>[];
};

/**
 * Finds the strongest TMDB match for each item by searching its variants in rounds:
 * every item's first variant, then the next variant only for items without an exact
 * match yet, and so on. Results from all searched variants are ranked together.
 */
export async function resolveTitles(items: { variants: Variant[] }[], year?: number | null): Promise<Resolution[]> {
  const searched: { variant: Variant; variantIndex: number; results: TmdbResult[] }[][] = items.map(() => []);
  const rounds = Math.max(0, ...items.map((i) => i.variants.length));
  const isExact = (i: number) => rankResults(searched[i], year)[0]?.confidence === 'exact';

  for (let round = 0; round < rounds; round++) {
    const pending = items.map((item, i) => ({ i, v: item.variants[round] })).filter(({ i, v }) => v && !isExact(i));
    if (!pending.length) break;
    const queries = [...new Set(pending.map(({ v }) => v.text))];
    const results = await searchTmdbBatch(queries.map((q) => ({ query: q, year })));
    const byQuery = new Map(queries.map((q, k) => [q, results[k] ?? []]));
    for (const { i, v } of pending) searched[i].push({ variant: v, variantIndex: round, results: byQuery.get(v.text)! });
  }

  return searched.map((s) => {
    const ranked = rankResults(s, year);
    const top = ranked[0];
    const confidence = top?.confidence ?? 'none';
    return { best: confidence === 'none' ? null : top, confidence, options: ranked.slice(0, 5) };
  });
}

/** Caches TMDB results as movies (idempotent) and returns tmdb_id → movie id. */
async function ensureMovies(results: TmdbResult[]): Promise<Map<number, string>> {
  const unique = [...new Map(results.map((r) => [r.tmdb_id, r])).values()];
  const ids = new Map<number, string>();
  let next = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < unique.length) {
        const m = unique[next++];
        const id = unwrap(
          await supabase.rpc('upsert_movie', {
            p_tmdb_id: m.tmdb_id,
            p_title: m.title,
            p_release_year: m.release_year,
            p_poster_path: m.poster_path,
            p_overview: m.overview,
          }),
        ) as string;
        ids.set(m.tmdb_id, id);
      }
    }),
  );
  return ids;
}

export function useBulkAddMovies(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (input: { movies: TmdbResult[]; source: string }) => {
      const ids = await ensureMovies(input.movies);
      const added = unwrap(
        await supabase.rpc('add_contest_movies', {
          p_contest: contestId,
          p_movie_ids: [...ids.values()],
          p_source: input.source.trim() || null,
        }),
      ) as number;
      return { added, total: ids.size };
    },
    onSuccess: invalidate,
  });
}

/** A row targets an existing category (categoryId) or one created by this import (categoryKey). */
export type NominationImportRow = {
  categoryId?: string;
  categoryKey?: string;
  movie: TmdbResult | { movieId: string };
  label: string | null;
};
export type NewCategory = { key: string; name: string; weight: number };

export function useImportNominations(contestId: string) {
  const invalidate = useInvalidateContest(contestId);
  return useMutation({
    mutationFn: async (input: { rows: NominationImportRow[]; replace: boolean; newCategories: NewCategory[] }) => {
      const fromTmdb = input.rows.map((r) => r.movie).filter((m): m is TmdbResult => 'tmdb_id' in m);
      const ids = await ensureMovies(fromTmdb);
      const rows = input.rows.map((r) => ({
        category_id: r.categoryId,
        category_key: r.categoryKey,
        movie_id: 'movieId' in r.movie ? r.movie.movieId : ids.get(r.movie.tmdb_id)!,
        nominee_label: r.label,
      }));
      return unwrap(
        await supabase.rpc('import_nominations', {
          p_contest: contestId,
          p_rows: rows,
          p_replace: input.replace,
          p_new_categories: input.newCategories,
        }),
      ) as number;
    },
    onSuccess: invalidate,
  });
}

export function useLeaderboard(contestId: string) {
  return useQuery({
    queryKey: ['leaderboard', contestId],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('contest_leaderboard')
            .select('*')
            .eq('contest_id', contestId)
            .order('rank')
            .order('display_name'),
        ) as LeaderboardRow[]
      ).map((r) => ({ ...r, points: Number(r.points) })),
  });
}

// ---------------------------------------------------------------------------
// Movies search & watch logs
// ---------------------------------------------------------------------------
export function useTmdbSearch(query: string) {
  return useQuery({
    queryKey: ['tmdb', query],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('tmdb-search', { body: { query } });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      return (data?.results ?? []) as TmdbResult[];
    },
    enabled: query.trim().length >= 2,
    staleTime: 5 * 60_000,
  });
}

export function useMovie(movieId: string) {
  return useQuery({
    queryKey: ['movie', movieId],
    queryFn: async () => unwrap(await supabase.from('movies').select('*').eq('id', movieId).single()) as Movie,
  });
}

export function useMyWatchLogs() {
  const userId = useUserId();
  return useQuery({
    queryKey: ['my-watches', userId],
    queryFn: async () =>
      unwrap(await supabase.from('watch_logs').select('*').eq('user_id', userId)) as WatchLog[],
    enabled: !!userId,
  });
}

/** All visible watch logs (mine + group-mates') for one movie, with reviewer names. */
export function useMovieWatchLogs(movieId: string) {
  return useQuery({
    queryKey: ['movie-watches', movieId],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('watch_logs')
            .select('*, profile:profiles(display_name, avatar_url)')
            .eq('movie_id', movieId)
            .order('watched_at', { ascending: false }),
        ) as unknown as (WatchLog & { profile: { display_name: string; avatar_url: string | null } })[]
      ).map((w) => ({ ...w, rating: w.rating == null ? null : Number(w.rating) })),
  });
}

function useInvalidateWatches() {
  const qc = useQueryClient();
  return (movieId: string) => {
    qc.invalidateQueries({ queryKey: ['my-watches'] });
    qc.invalidateQueries({ queryKey: ['movie-watches', movieId] });
    qc.invalidateQueries({ queryKey: ['leaderboard'] });
  };
}

/** Mark a movie seen / unseen, with an optimistic update of my watch list. */
export function useToggleWatched() {
  const qc = useQueryClient();
  const userId = useUserId();
  const invalidate = useInvalidateWatches();
  const key = ['my-watches', userId];
  return useMutation({
    mutationFn: async (input: { movieId: string; watched: boolean }) => {
      if (input.watched) {
        return unwrap(
          await supabase
            .from('watch_logs')
            .upsert({ user_id: userId, movie_id: input.movieId }, { onConflict: 'user_id,movie_id', ignoreDuplicates: true }),
        );
      }
      return unwrap(await supabase.from('watch_logs').delete().eq('user_id', userId).eq('movie_id', input.movieId));
    },
    onMutate: async ({ movieId, watched }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<WatchLog[]>(key);
      qc.setQueryData<WatchLog[]>(key, (old = []) =>
        watched
          ? [
              ...old,
              { id: `optimistic-${movieId}`, user_id: userId, movie_id: movieId, watched_at: new Date().toISOString(), rating: null, review: null },
            ]
          : old.filter((w) => w.movie_id !== movieId),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && qc.setQueryData(key, ctx.previous),
    onSettled: (_d, _e, v) => invalidate(v.movieId),
  });
}

export function useSaveReview() {
  const userId = useUserId();
  const invalidate = useInvalidateWatches();
  return useMutation({
    mutationFn: async (input: { movieId: string; rating: number | null; review: string }) =>
      unwrap(
        await supabase.from('watch_logs').upsert(
          {
            user_id: userId,
            movie_id: input.movieId,
            rating: input.rating,
            review: input.review.trim() || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,movie_id' },
        ),
      ),
    onSuccess: (_d, v) => invalidate(v.movieId),
  });
}
