import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUserId } from './auth';
import { rankResults, type Confidence, type Ranked, type Variant } from './importParsing';
import type { SuggestedBucket } from './suggested';
import { appUrl, supabase } from './supabase';
import type {
  ActivityLog,
  Bucket,
  BucketItem,
  BucketRole,
  Category,
  Group,
  GroupInvite,
  GroupMember,
  GroupRole,
  Item,
  LeaderboardRow,
  Nomination,
  Novelty,
  TmdbResult,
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
// Buckets
// ---------------------------------------------------------------------------
const toBucket = (b: Bucket): Bucket => ({ ...b, extra_points: Number(b.extra_points) });

export function useGroupBuckets(groupId: string) {
  return useQuery({
    queryKey: ['buckets', 'group', groupId],
    queryFn: async () =>
      (
        unwrap(
          await supabase.from('buckets').select('*').eq('group_id', groupId).order('created_at', { ascending: false }),
        ) as Bucket[]
      ).map(toBucket),
  });
}

export type BucketSummary = Bucket & { itemIds: string[]; groupName: string | null };

/** Every bucket you can see: your own, ones you were invited to, and your groups' contests. */
export function useMyBuckets() {
  const userId = useUserId();
  return useQuery({
    queryKey: ['buckets', 'mine', userId],
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('buckets').select('*, group:groups(name)').order('created_at', { ascending: false }),
      ) as (Bucket & { group: { name: string } | null })[];
      if (!rows.length) return [] as BucketSummary[];
      const items = unwrap(
        await supabase.from('bucket_items').select('bucket_id, item_id').in('bucket_id', rows.map((b) => b.id)),
      ) as { bucket_id: string; item_id: string }[];
      return rows.map(({ group, ...b }) => ({
        ...toBucket(b),
        groupName: group?.name ?? null,
        itemIds: items.filter((i) => i.bucket_id === b.id).map((i) => i.item_id),
      }));
    },
    enabled: !!userId,
  });
}

export function useBucket(bucketId: string) {
  return useQuery({
    queryKey: ['bucket', bucketId],
    queryFn: async () => toBucket(unwrap(await supabase.from('buckets').select('*').eq('id', bucketId).single()) as Bucket),
  });
}

/** My role on a personal bucket (owner counts as manager), or undefined. */
function useMyBucketRole(bucket: Bucket | undefined): BucketRole | undefined {
  const userId = useUserId();
  const membership = useQuery({
    queryKey: ['bucket-role', bucket?.id, userId],
    queryFn: async () =>
      (
        unwrap(
          await supabase.from('bucket_members').select('role').eq('bucket_id', bucket!.id).eq('user_id', userId).maybeSingle(),
        ) as { role: BucketRole } | null
      )?.role ?? null,
    // Only personal buckets have invited members; group buckets use group roles.
    enabled: !!bucket && !!userId && !bucket.group_id && bucket.owner_user_id !== userId,
  });
  if (!bucket) return undefined;
  return bucket.owner_user_id === userId ? 'manager' : (membership.data ?? undefined);
}

/** Managers can change the list: owner, creator, group admins, or invited managers. */
export function useCanManageBucket(bucket: Bucket | undefined) {
  const userId = useUserId();
  const groupRole = useMyRole(bucket?.group_id ?? undefined);
  const bucketRole = useMyBucketRole(bucket);
  if (!bucket) return false;
  return (
    bucket.created_by === userId || bucketRole === 'manager' || groupRole === 'owner' || groupRole === 'admin'
  );
}

export function useCreateBucket() {
  const qc = useQueryClient();
  const userId = useUserId();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      description?: string;
      novelty: Novelty;
      /** Group buckets are contests: owned by the group with scoring on. */
      groupId?: string;
    }) =>
      toBucket(
        unwrap(
          await supabase
            .from('buckets')
            .insert({
              name: input.name.trim(),
              description: input.description?.trim() || null,
              novelty: input.novelty,
              created_by: userId,
              owner_user_id: input.groupId ? null : userId,
              group_id: input.groupId ?? null,
              scoring_enabled: !!input.groupId,
            })
            .select()
            .single(),
        ) as Bucket,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['buckets'] }),
  });
}

export function useUpdateBucket(bucketId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (patch: Partial<Pick<Bucket, 'name' | 'description' | 'extra_points' | 'status'>>) =>
      unwrap(await supabase.from('buckets').update(patch).eq('id', bucketId)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bucket', bucketId] });
      qc.invalidateQueries({ queryKey: ['buckets'] });
      invalidate();
    },
  });
}

export function useDeleteBucket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (bucketId: string) => {
      const { data, error } = await supabase.from('buckets').delete().eq('id', bucketId).select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('Only managers can delete this bucket.');
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['buckets'] }),
  });
}

/** Add a suggested (ready-made) bucket to your buckets as your own copy. */
export function useStartSuggestedBucket() {
  const qc = useQueryClient();
  const userId = useUserId();
  return useMutation({
    mutationFn: async (s: SuggestedBucket) => {
      const bucket = unwrap(
        await supabase
          .from('buckets')
          .insert({ name: s.name, description: s.description, novelty: s.novelty, created_by: userId, owner_user_id: userId })
          .select()
          .single(),
      ) as Bucket;
      const ids = await ensureMovies(s.movies);
      unwrap(
        await supabase.rpc('add_bucket_items', {
          p_bucket: bucket.id,
          p_item_ids: s.movies.map((m) => ids.get(m.tmdb_id)!),
          p_source: null,
        }),
      );
      return toBucket(bucket);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['buckets'] }),
  });
}

/**
 * Items in a bucket with their computed points and source tags. Scoring buckets sort by
 * points; plain lists keep the order items were added.
 */
export function useBucketItems(bucketId: string, order: 'points' | 'added' = 'points') {
  return useQuery({
    queryKey: ['bucket-items', bucketId, order],
    queryFn: async () => {
      const points = unwrap(
        await supabase.from('bucket_item_points').select('*').eq('bucket_id', bucketId),
      ) as Omit<BucketItem, 'item' | 'sources'>[];
      if (points.length === 0) return [] as BucketItem[];
      const [items, sources] = await Promise.all([
        supabase.from('items').select('*').in('id', points.map((p) => p.item_id)).then(unwrap) as Promise<Item[]>,
        supabase
          .from('bucket_item_sources')
          .select('bucket_item_id, label')
          .in('bucket_item_id', points.map((p) => p.bucket_item_id))
          .order('created_at')
          .then(unwrap) as Promise<{ bucket_item_id: string; label: string }[]>,
      ]);
      const byId = new Map(items.map((m) => [m.id, m]));
      const sourcesBy = new Map<string, string[]>();
      for (const s of sources) sourcesBy.set(s.bucket_item_id, [...(sourcesBy.get(s.bucket_item_id) ?? []), s.label]);
      return points
        .map((p) => ({
          ...p,
          flat_points: p.flat_points == null ? null : Number(p.flat_points),
          points: Number(p.points),
          item: byId.get(p.item_id)!,
          sources: sourcesBy.get(p.bucket_item_id) ?? [],
        }))
        .filter((p) => p.item)
        .sort((a, b) =>
          order === 'added'
            ? a.added_at.localeCompare(b.added_at) || a.item.title.localeCompare(b.item.title)
            : b.points - a.points || a.item.title.localeCompare(b.item.title),
        );
    },
  });
}

export function useCategories(bucketId: string) {
  return useQuery({
    queryKey: ['categories', bucketId],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('bucket_categories')
            .select('*')
            .eq('bucket_id', bucketId)
            .order('sort_order')
            .order('name'),
        ) as Category[]
      ).map((c) => ({ ...c, weight: Number(c.weight) })),
  });
}

export function useNominations(bucketId: string) {
  return useQuery({
    queryKey: ['nominations', bucketId],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('nominations')
          .select('id, category_id, bucket_item_id, nominee_label, bucket_items!inner(bucket_id)')
          .eq('bucket_items.bucket_id', bucketId),
      ) as Nomination[],
  });
}

function useInvalidateBucket(bucketId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['bucket-items', bucketId] });
    qc.invalidateQueries({ queryKey: ['categories', bucketId] });
    qc.invalidateQueries({ queryKey: ['nominations', bucketId] });
    qc.invalidateQueries({ queryKey: ['leaderboard', bucketId] });
    qc.invalidateQueries({ queryKey: ['buckets'] });
    qc.invalidateQueries({ queryKey: ['my-drops'] });
  };
}

export function useAddMovieToBucket(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (m: TmdbResult) => {
      const itemId = unwrap(
        await supabase.rpc('upsert_movie', {
          p_tmdb_id: m.tmdb_id,
          p_title: m.title,
          p_release_year: m.release_year,
          p_poster_path: m.poster_path,
          p_overview: m.overview,
        }),
      ) as string;
      unwrap(await supabase.rpc('add_bucket_items', { p_bucket: bucketId, p_item_ids: [itemId] }));
      return itemId;
    },
    onSuccess: invalidate,
  });
}

/** Add an existing item to any bucket you manage (e.g. from the movie page). */
export function useAddItemToBucket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bucketId, itemId }: { bucketId: string; itemId: string }) =>
      unwrap(await supabase.rpc('add_bucket_items', { p_bucket: bucketId, p_item_ids: [itemId] })) as number,
    onSuccess: (_d, { bucketId }) => {
      qc.invalidateQueries({ queryKey: ['bucket-items', bucketId] });
      qc.invalidateQueries({ queryKey: ['leaderboard', bucketId] });
      qc.invalidateQueries({ queryKey: ['buckets'] });
      qc.invalidateQueries({ queryKey: ['my-drops'] });
    },
  });
}

/**
 * Buckets in a theme you can change: your own, ones you created, and contests in groups you
 * admin. (Invited bucket managers aren't in the UI yet.)
 */
export function useManageableBuckets(novelty: Novelty) {
  const userId = useUserId();
  const buckets = useMyBuckets();
  const groups = useMyGroups();
  const adminOf = new Set(groups.data?.filter((g) => g.role !== 'member').map((g) => g.id));
  return {
    ...buckets,
    data: buckets.data?.filter(
      (b) =>
        b.novelty === novelty &&
        (b.owner_user_id === userId || b.created_by === userId || (b.group_id != null && adminOf.has(b.group_id))),
    ),
  };
}

/** Custom buckets: add free-text items (one per title). */
export function useAddCustomItems(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (titles: string[]) =>
      unwrap(await supabase.rpc('add_custom_items', { p_bucket: bucketId, p_titles: titles })) as number,
    onSuccess: invalidate,
  });
}

export function useUpdateBucketItem(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (input: { bucketItemId: string; flatPoints: number | null }) =>
      unwrap(
        await supabase.from('bucket_items').update({ flat_points: input.flatPoints }).eq('id', input.bucketItemId),
      ),
    onSuccess: invalidate,
  });
}

export function useRemoveBucketItem(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (bucketItemId: string) =>
      unwrap(await supabase.from('bucket_items').delete().eq('id', bucketItemId)),
    onSuccess: invalidate,
  });
}

export function useSaveCategory(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (input: { id?: string; name: string; weight: number; sort_order?: number }) => {
      if (input.id) {
        return unwrap(
          await supabase
            .from('bucket_categories')
            .update({ name: input.name.trim(), weight: input.weight })
            .eq('id', input.id),
        );
      }
      return unwrap(
        await supabase.from('bucket_categories').insert({
          bucket_id: bucketId,
          name: input.name.trim(),
          weight: input.weight,
          sort_order: input.sort_order ?? 0,
        }),
      );
    },
    onSuccess: invalidate,
  });
}

export function useAddCategories(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (rows: { name: string; weight: number }[]) =>
      unwrap(
        await supabase
          .from('bucket_categories')
          .insert(rows.map((r, i) => ({ bucket_id: bucketId, name: r.name, weight: r.weight, sort_order: i + 1 }))),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteCategory(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (categoryId: string) =>
      unwrap(await supabase.from('bucket_categories').delete().eq('id', categoryId)),
    onSuccess: invalidate,
  });
}

export function useAddNomination(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (input: { categoryId: string; bucketItemId: string; nomineeLabel?: string }) =>
      unwrap(
        await supabase.from('nominations').insert({
          category_id: input.categoryId,
          bucket_item_id: input.bucketItemId,
          nominee_label: input.nomineeLabel?.trim() || null,
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useUpdateNomination(bucketId: string) {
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
    onSuccess: () => qc.invalidateQueries({ queryKey: ['nominations', bucketId] }),
  });
}

export function useDeleteNomination(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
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

/** Cache one TMDB result as a movie (so it has a page) and return its id. */
export function useEnsureMovie() {
  return useMutation({ mutationFn: async (m: TmdbResult) => (await ensureMovies([m])).get(m.tmdb_id)! });
}

export function useBulkAddMovies(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (input: { movies: TmdbResult[]; source: string }) => {
      const ids = await ensureMovies(input.movies);
      const added = unwrap(
        await supabase.rpc('add_bucket_items', {
          p_bucket: bucketId,
          p_item_ids: [...ids.values()],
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
  movie: TmdbResult | { itemId: string };
  label: string | null;
};
export type NewCategory = { key: string; name: string; weight: number };

export function useImportNominations(bucketId: string) {
  const invalidate = useInvalidateBucket(bucketId);
  return useMutation({
    mutationFn: async (input: { rows: NominationImportRow[]; replace: boolean; newCategories: NewCategory[] }) => {
      const fromTmdb = input.rows.map((r) => r.movie).filter((m): m is TmdbResult => 'tmdb_id' in m);
      const ids = await ensureMovies(fromTmdb);
      const rows = input.rows.map((r) => ({
        category_id: r.categoryId,
        category_key: r.categoryKey,
        item_id: 'itemId' in r.movie ? r.movie.itemId : ids.get(r.movie.tmdb_id)!,
        nominee_label: r.label,
      }));
      return unwrap(
        await supabase.rpc('import_nominations', {
          p_bucket: bucketId,
          p_rows: rows,
          p_replace: input.replace,
          p_new_categories: input.newCategories,
        }),
      ) as number;
    },
    onSuccess: invalidate,
  });
}

export function useLeaderboard(bucketId: string) {
  return useQuery({
    queryKey: ['leaderboard', bucketId],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('bucket_leaderboard')
            .select('*')
            .eq('bucket_id', bucketId)
            .order('rank')
            .order('display_name'),
        ) as LeaderboardRow[]
      ).map((r) => ({ ...r, points: Number(r.points) })),
  });
}

// ---------------------------------------------------------------------------
// Items, search & activity logs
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

export function useItem(itemId: string) {
  return useQuery({
    queryKey: ['item', itemId],
    queryFn: async () => unwrap(await supabase.from('items').select('*').eq('id', itemId).single()) as Item,
  });
}

export function useMyActivity() {
  const userId = useUserId();
  return useQuery({
    queryKey: ['my-activity', userId],
    queryFn: async () =>
      unwrap(await supabase.from('activity_logs').select('*').eq('user_id', userId)) as ActivityLog[],
    enabled: !!userId,
  });
}

export type Drop = ActivityLog & { item: Item & { bucket_items: { bucket: { name: string } | null }[] } };

/** Your drops: everything you've checked off in one theme, newest first. */
export function useMyDrops(novelty: Novelty) {
  const userId = useUserId();
  return useQuery({
    queryKey: ['my-drops', userId, novelty],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('activity_logs')
            .select('*, item:items!inner(*, bucket_items(bucket:buckets(name)))')
            .eq('user_id', userId)
            .eq('item.novelty', novelty)
            .order('watched_at', { ascending: false }),
        ) as unknown as Drop[]
      ).map((d) => ({ ...d, rating: d.rating == null ? null : Number(d.rating) })),
    enabled: !!userId,
  });
}

/** Drop a movie you've seen, whether or not it's in any bucket yet. */
export function useDropMovie() {
  const userId = useUserId();
  const invalidate = useInvalidateActivity();
  return useMutation({
    mutationFn: async (m: TmdbResult) => {
      const itemId = (await ensureMovies([m])).get(m.tmdb_id)!;
      unwrap(
        await supabase
          .from('activity_logs')
          .upsert({ user_id: userId, item_id: itemId }, { onConflict: 'user_id,item_id', ignoreDuplicates: true }),
      );
      return itemId;
    },
    onSuccess: (itemId) => invalidate(itemId),
  });
}

/** All visible activity (mine + people I share groups or buckets with) for one item, with names. */
export function useItemActivity(itemId: string) {
  return useQuery({
    queryKey: ['item-activity', itemId],
    queryFn: async () =>
      (
        unwrap(
          await supabase
            .from('activity_logs')
            .select('*, profile:profiles(display_name, avatar_url)')
            .eq('item_id', itemId)
            .order('watched_at', { ascending: false }),
        ) as unknown as (ActivityLog & { profile: { display_name: string; avatar_url: string | null } })[]
      ).map((w) => ({ ...w, rating: w.rating == null ? null : Number(w.rating) })),
  });
}

function useInvalidateActivity() {
  const qc = useQueryClient();
  return (itemId: string) => {
    qc.invalidateQueries({ queryKey: ['my-activity'] });
    qc.invalidateQueries({ queryKey: ['my-drops'] });
    qc.invalidateQueries({ queryKey: ['item-activity', itemId] });
    qc.invalidateQueries({ queryKey: ['leaderboard'] });
  };
}

/** Check an item off (seen / done) or undo it, with an optimistic update of my activity. */
export function useToggleDone() {
  const qc = useQueryClient();
  const userId = useUserId();
  const invalidate = useInvalidateActivity();
  const key = ['my-activity', userId];
  return useMutation({
    mutationFn: async (input: { itemId: string; watched: boolean }) => {
      if (input.watched) {
        return unwrap(
          await supabase
            .from('activity_logs')
            .upsert({ user_id: userId, item_id: input.itemId }, { onConflict: 'user_id,item_id', ignoreDuplicates: true }),
        );
      }
      return unwrap(await supabase.from('activity_logs').delete().eq('user_id', userId).eq('item_id', input.itemId));
    },
    onMutate: async ({ itemId, watched }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ActivityLog[]>(key);
      qc.setQueryData<ActivityLog[]>(key, (old = []) =>
        watched
          ? [
              ...old,
              { id: `optimistic-${itemId}`, user_id: userId, item_id: itemId, watched_at: new Date().toISOString(), rating: null, review: null },
            ]
          : old.filter((w) => w.item_id !== itemId),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && qc.setQueryData(key, ctx.previous),
    onSettled: (_d, _e, v) => invalidate(v.itemId),
  });
}

export function useSaveReview() {
  const userId = useUserId();
  const invalidate = useInvalidateActivity();
  return useMutation({
    mutationFn: async (input: { itemId: string; rating: number | null; review: string }) =>
      unwrap(
        await supabase.from('activity_logs').upsert(
          {
            user_id: userId,
            item_id: input.itemId,
            rating: input.rating,
            review: input.review.trim() || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,item_id' },
        ),
      ),
    onSuccess: (_d, v) => invalidate(v.itemId),
  });
}
