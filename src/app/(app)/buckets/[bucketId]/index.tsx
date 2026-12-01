import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MoreMenu, type MenuItem } from '@/components/MoreMenu';
import { MovieSearch, movieLabel } from '@/components/MovieSearch';
import { Body, Button, Card, ConfirmDialog, Empty, ErrorText, Field, Heading, Loading, Pill, Poster, Screen, styles, useTheme } from '@/components/ui';
import {
  useAddCustomItems,
  useAddMovieToBucket,
  useBucket,
  useBucketItems,
  useCanManageBucket,
  useCategories,
  useGroup,
  useMyActivity,
  useNominations,
  useToggleDone,
} from '@/lib/api';
import { doneWords, formatPoints } from '@/lib/format';
import { storage } from '@/lib/storage';
import type { Bucket, BucketItem, TmdbResult } from '@/lib/types';

type Filter = 'all' | 'open' | 'done';
type View_ = 'points' | 'category';

const VIEW_KEY = 'contest-view';

function readView(): View_ {
  try {
    return storage?.getItem(VIEW_KEY) === 'category' ? 'category' : 'points';
  } catch {
    return 'points';
  }
}

function saveView(v: View_) {
  try {
    storage?.setItem(VIEW_KEY, v);
  } catch {
    // Remembering the view is a convenience; ignore storage failures.
  }
}

/**
 * A bucket: tap an item's check to mark it seen/done. Buckets with scoring on (contests)
 * show points, a leaderboard and a by-category view; plain lists show progress. Managers add
 * items right here; the ⋯ menu leads to bulk adding, categories and the bucket's details.
 */
export default function BucketScreen() {
  const { bucketId } = useLocalSearchParams<{ bucketId: string }>();
  const t = useTheme();
  const bucket = useBucket(bucketId);
  const scoring = !!bucket.data?.scoring_enabled;
  const items = useBucketItems(bucketId, scoring ? 'points' : 'added');
  const activity = useMyActivity();
  const toggle = useToggleDone();
  const canManage = useCanManageBucket(bucket.data);
  const group = useGroup(bucket.data?.group_id ?? '');
  const navigation = useNavigation();
  const [filter, setFilter] = useState<Filter>('all');

  const done = useMemo(() => new Set(activity.data?.map((w) => w.item_id)), [activity.data]);

  if (bucket.isLoading) return <Loading />;
  if (!bucket.data) return <Screen><ErrorText error={bucket.error ?? 'Bucket not found'} /></Screen>;
  const b = bucket.data;
  const words = doneWords(b);
  const matchesFilter = (m: BucketItem) => filter === 'all' || (filter === 'done') === done.has(m.item_id);
  const onToggle = (m: BucketItem) => toggle.mutate({ itemId: m.item_id, watched: !done.has(m.item_id) });

  return (
    <Screen>
      <Stack.Screen options={{ title: b.name }} />
      {b.group_id ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            // Back to the group if we came from it; otherwise swap this screen for the group's, so the
            // stack reads Home → Group rather than Bucket → Group.
            const state = navigation.getState();
            const prev = state?.routes[state.index - 1];
            const groupId = b.group_id!;
            if (prev?.name === 'groups/[groupId]/index' && (prev.params as { groupId?: string })?.groupId === groupId) router.back();
            else router.replace({ pathname: '/groups/[groupId]', params: { groupId } });
          }}
          hitSlop={6}
        >
          <Text style={{ color: t.accent, fontWeight: '600' }}>‹ {group.data?.name ?? 'Group'} · all contests</Text>
        </Pressable>
      ) : null}

      {b.description ? <Body muted>{b.description}</Body> : null}
      {scoring ? (
        <ScoreCard bucketId={bucketId} items={items.data ?? []} done={done} />
      ) : (
        <ProgressCard items={items.data ?? []} done={done} words={words} />
      )}

      {canManage ? (
        b.novelty === 'custom' ? <QuickAdd bucketId={bucketId} /> : <AddMovie bucket={b} items={items.data ?? []} />
      ) : null}

      {scoring ? (
        <ContestBody
          bucket={b}
          items={items.data ?? []}
          done={done}
          filter={filter}
          setFilter={setFilter}
          matchesFilter={matchesFilter}
          onToggle={onToggle}
          menu={canManage ? <MoreMenu items={manageMenu(b)} /> : null}
        />
      ) : (
        <>
          {items.data?.length || canManage ? (
            <View style={[styles.row, { gap: 8 }]}>
              {items.data?.length
                ? (
                    [
                      ['all', 'All'],
                      ['open', words.Open],
                      ['done', words.Done],
                    ] as const
                  ).map(([f, label]) => <Pill key={f} label={label} active={filter === f} onPress={() => setFilter(f)} />)
                : null}
              <View style={{ flex: 1 }} />
              {canManage ? <MoreMenu items={manageMenu(b)} /> : null}
            </View>
          ) : null}
          <View style={{ gap: 8 }}>
            {items.data?.filter(matchesFilter).map((m) => (
              <ItemRow key={m.bucket_item_id} entry={m} done={done.has(m.item_id)} onToggle={() => onToggle(m)} words={words} />
            ))}
          </View>
        </>
      )}

      {items.isLoading ? <Loading /> : null}
      <ErrorText error={items.error ?? toggle.error} />
      {items.data?.length === 0 ? (
        <Empty>{canManage ? 'This bucket is empty. Add something to get started.' : 'Nothing in this bucket yet.'}</Empty>
      ) : null}
    </Screen>
  );
}

/** The ⋯ menu for managers: bulk add, scoring setup (contests), and the bucket's details. */
function manageMenu(b: Bucket): MenuItem[] {
  const go = (tab?: 'categories' | 'details') =>
    router.push({ pathname: '/buckets/[bucketId]/manage', params: tab ? { bucketId: b.id, tab } : { bucketId: b.id } });
  return [
    { label: 'Add multiple', onPress: () => go() },
    ...(b.scoring_enabled ? [{ label: 'Categories & nominations', onPress: () => go('categories') }] : []),
    { label: 'Edit details', onPress: () => go('details') },
  ];
}

/** Movie buckets: search and add one movie at a time, right under the progress bar. */
function AddMovie({ bucket, items }: { bucket: Bucket; items: BucketItem[] }) {
  const add = useAddMovieToBucket(bucket.id);
  const [pending, setPending] = useState<{ movie: TmdbResult; clear: () => void } | null>(null);
  const inBucket = useMemo(() => new Set(items.map((m) => m.item.tmdb_id)), [items]);
  return (
    <>
      <MovieSearch
        placeholder={`Add a movie to ${bucket.name}`}
        onPick={(movie, clear) => setPending({ movie, clear })}
        disabled={(r) => inBucket.has(r.tmdb_id)}
        note={(r) => (inBucket.has(r.tmdb_id) ? 'already in this bucket' : null)}
        error={add.error}
      />
      <ConfirmDialog
        visible={!!pending}
        title="Add movie?"
        message={
          pending
            ? `Add ${movieLabel(pending.movie)} to ${bucket.scoring_enabled ? `the ${bucket.name} contest` : `“${bucket.name}”`}?`
            : ''
        }
        confirmLabel="Add"
        loading={add.isPending}
        onCancel={() => setPending(null)}
        onConfirm={() =>
          pending &&
          add.mutate(pending.movie, {
            onSuccess: () => pending.clear(),
            onSettled: () => setPending(null),
          })
        }
      />
    </>
  );
}

function ProgressCard({ items, done, words }: { items: BucketItem[]; done: Set<string>; words: ReturnType<typeof doneWords> }) {
  const t = useTheme();
  const count = items.filter((m) => done.has(m.item_id)).length;
  const pct = items.length ? count / items.length : 0;
  return (
    <Card>
      <Text style={{ color: t.accent, fontSize: 28, fontWeight: '800' }}>
        {count} <Text style={{ color: t.muted, fontSize: 18, fontWeight: '600' }}>of {items.length} {words.done}</Text>
      </Text>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: t.border, overflow: 'hidden' }}>
        <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: t.accent }} />
      </View>
    </Card>
  );
}

function ScoreCard({ bucketId, items, done }: { bucketId: string; items: BucketItem[]; done: Set<string> }) {
  const t = useTheme();
  const total = items.reduce((s, m) => s + m.points, 0);
  const mine = items.reduce((s, m) => s + (done.has(m.item_id) ? m.points : 0), 0);
  const count = items.filter((m) => done.has(m.item_id)).length;
  return (
    <Card>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <View>
          <Text style={{ color: t.accent, fontSize: 32, fontWeight: '800' }}>{formatPoints(mine)}</Text>
          <Body muted>of {formatPoints(total)} points · {count}/{items.length} movies</Body>
        </View>
        <Button
          title="Leaderboard"
          variant="secondary"
          small
          onPress={() => router.push({ pathname: '/buckets/[bucketId]/leaderboard', params: { bucketId } })}
        />
      </View>
    </Card>
  );
}

/** Custom buckets: type an item (or paste several lines) and press Add. */
function QuickAdd({ bucketId }: { bucketId: string }) {
  const add = useAddCustomItems(bucketId);
  const [text, setText] = useState('');
  const titles = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const submit = () => titles.length && add.mutate(titles, { onSuccess: () => setText('') });
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.row, { alignItems: 'flex-end' }]}>
        <View style={{ flex: 1 }}>
          <Field
            value={text}
            onChangeText={setText}
            onSubmitEditing={submit}
            placeholder="Add an item, e.g. See the northern lights"
            multiline={titles.length > 1}
            blurOnSubmit={false}
          />
        </View>
        <Button title={titles.length > 1 ? `Add ${titles.length}` : 'Add'} onPress={submit} disabled={!titles.length} loading={add.isPending} />
      </View>
      <ErrorText error={add.error} />
    </View>
  );
}

/** A list row: poster (movies), title, and the check. Movies open their page when tapped. */
function ItemRow({ entry: m, done, onToggle, words }: { entry: BucketItem; done: boolean; onToggle: () => void; words: ReturnType<typeof doneWords> }) {
  const isMovie = m.item.novelty === 'movie';
  return (
    <Card style={{ padding: 10 }}>
      <View style={styles.row}>
        <Pressable
          disabled={!isMovie}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          onPress={() => router.push({ pathname: '/movies/[movieId]', params: { movieId: m.item_id } })}
        >
          {isMovie ? <Poster path={m.item.poster_path} size={40} /> : null}
          <View style={{ flex: 1 }}>
            <Heading>{m.item.title}</Heading>
            {isMovie && m.item.release_year ? <Body muted style={{ fontSize: 13 }}>{m.item.release_year}</Body> : null}
          </View>
        </Pressable>
        <Check checked={done} onPress={onToggle} label={`${words.Done}: ${m.item.title}`} />
      </View>
    </Card>
  );
}

function Check({ checked, onPress, label }: { checked: boolean; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        borderWidth: 2,
        borderColor: checked ? t.accent : t.border,
        backgroundColor: checked ? t.accent : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {checked ? <Text style={{ color: t.accentText, fontSize: 20, fontWeight: '900' }}>✓</Text> : null}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Scoring (contest) view
// ---------------------------------------------------------------------------

function ContestBody({
  bucket,
  items,
  done,
  filter,
  setFilter,
  matchesFilter,
  onToggle,
  menu,
}: {
  bucket: Bucket;
  items: BucketItem[];
  done: Set<string>;
  filter: Filter;
  setFilter: (f: Filter) => void;
  matchesFilter: (m: BucketItem) => boolean;
  onToggle: (m: BucketItem) => void;
  menu: ReactNode;
}) {
  const t = useTheme();
  const categories = useCategories(bucket.id);
  const nominations = useNominations(bucket.id);
  const [view, setView] = useState<View_>(readView);

  return (
    <>
      <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>
        {(
          [
            ['points', 'By points'],
            ['category', 'By category'],
          ] as const
        ).map(([v, label]) => (
          <Pill
            key={v}
            label={label}
            active={view === v}
            onPress={() => {
              setView(v);
              saveView(v);
            }}
          />
        ))}
        <View style={{ width: 1, height: 24, backgroundColor: t.border, marginHorizontal: 4 }} />
        {(
          [
            ['all', 'All'],
            ['open', 'Unseen'],
            ['done', 'Seen'],
          ] as const
        ).map(([f, label]) => (
          <Pill key={f} label={label} active={filter === f} onPress={() => setFilter(f)} />
        ))}
        <View style={{ flex: 1 }} />
        {menu}
      </View>
      <ErrorText error={categories.error ?? nominations.error} />

      {view === 'points' ? (
        <View style={{ gap: 8 }}>
          {items.filter(matchesFilter).map((m) => (
            <MovieRow
              key={m.bucket_item_id}
              entry={m}
              seen={done.has(m.item_id)}
              onToggle={() => onToggle(m)}
              detail={[
                m.item.release_year,
                m.nomination_count ? `${m.nomination_count} nomination${m.nomination_count === 1 ? '' : 's'}` : null,
              ]}
            />
          ))}
        </View>
      ) : (
        <ByCategory
          entries={items}
          categories={categories.data ?? []}
          nominations={nominations.data ?? []}
          extraPoints={bucket.extra_points}
          seen={done}
          matchesFilter={matchesFilter}
          onToggle={onToggle}
          loading={categories.isLoading || nominations.isLoading}
        />
      )}
    </>
  );
}

function ByCategory({
  entries,
  categories,
  nominations,
  extraPoints,
  seen,
  matchesFilter,
  onToggle,
  loading,
}: {
  entries: BucketItem[];
  categories: ReturnType<typeof useCategories>['data'] & object;
  nominations: ReturnType<typeof useNominations>['data'] & object;
  extraPoints: number;
  seen: Set<string>;
  matchesFilter: (m: BucketItem) => boolean;
  onToggle: (m: BucketItem) => void;
  loading: boolean;
}) {
  const t = useTheme();
  if (loading) return <Loading />;

  const byId = new Map(entries.map((m) => [m.bucket_item_id, m]));
  const sections = categories.map((c) => ({
    key: c.id,
    title: c.name,
    each: c.weight,
    rows: nominations
      .filter((n) => n.category_id === c.id && byId.has(n.bucket_item_id))
      .map((n) => ({ key: n.id, entry: byId.get(n.bucket_item_id)!, label: n.nominee_label }))
      .sort((a, b) => a.entry.item.title.localeCompare(b.entry.item.title) || (a.label ?? '').localeCompare(b.label ?? '')),
  }));
  const others = entries
    .filter((m) => m.nomination_count === 0)
    .sort((a, b) => a.item.title.localeCompare(b.item.title))
    .map((m) => ({ key: m.bucket_item_id, entry: m, label: null as string | null }));
  if (others.length) sections.push({ key: 'others', title: 'Other movies', each: extraPoints, rows: others });

  const visible = sections
    .map((s) => ({ ...s, shown: s.rows.filter((r) => matchesFilter(r.entry)) }))
    .filter((s) => s.shown.length > 0);

  if (!visible.length) {
    return <Empty>{sections.length ? 'Nothing here with this filter.' : 'No categories in this contest yet.'}</Empty>;
  }

  return (
    <View style={{ gap: 20 }}>
      {visible.map((s) => {
        const seenHere = new Set(s.rows.filter((r) => seen.has(r.entry.item_id)).map((r) => r.entry.item_id));
        const filmsHere = new Set(s.rows.map((r) => r.entry.item_id));
        return (
          <View key={s.key} style={{ gap: 8 }}>
            <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'baseline' }]}>
              <Heading>
                {s.title} <Text style={{ color: t.muted, fontSize: 14, fontWeight: '600' }}>· {formatPoints(s.each)} pts each</Text>
              </Heading>
              <Body muted style={{ fontSize: 13 }}>
                {seenHere.size} of {filmsHere.size} seen
              </Body>
            </View>
            {s.shown.map((r) => (
              <MovieRow
                key={r.key}
                entry={r.entry}
                seen={seen.has(r.entry.item_id)}
                onToggle={() => onToggle(r.entry)}
                detail={[r.label]}
                compact
              />
            ))}
          </View>
        );
      })}
    </View>
  );
}

/** A movie with its total points and the one-tap "seen" check. Tapping the movie opens its page. */
function MovieRow({
  entry: m,
  seen,
  onToggle,
  detail,
  compact,
}: {
  entry: BucketItem;
  seen: boolean;
  onToggle: () => void;
  detail: (string | number | null | undefined)[];
  compact?: boolean;
}) {
  const t = useTheme();
  const sub = detail.filter((d) => d != null && d !== '').join(' · ');
  return (
    <Card style={{ padding: compact ? 8 : 10 }}>
      <View style={styles.row}>
        <Pressable
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          onPress={() => router.push({ pathname: '/movies/[movieId]', params: { movieId: m.item_id } })}
        >
          <Poster path={m.item.poster_path} size={compact ? 32 : 40} />
          <View style={{ flex: 1 }}>
            <Heading>{m.item.title}</Heading>
            {sub ? <Body muted style={{ fontSize: 13 }}>{sub}</Body> : null}
            {!compact && m.sources.length ? <Body muted style={{ fontSize: 12 }}>{m.sources.join(' · ')}</Body> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: t.text, fontWeight: '800', fontSize: compact ? 16 : 18 }}>{formatPoints(m.points)}</Text>
            {compact ? <Text style={{ color: t.muted, fontSize: 11 }}>total</Text> : null}
          </View>
        </Pressable>
        <Check checked={seen} onPress={onToggle} label={`Seen ${m.item.title}`} />
      </View>
    </Card>
  );
}
