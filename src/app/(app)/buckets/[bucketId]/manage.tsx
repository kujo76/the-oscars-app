import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import {
  Body,
  Button,
  Card,
  ConfirmDialog,
  Empty,
  ErrorText,
  Field,
  Heading,
  Loading,
  Pill,
  Poster,
  Screen,
  styles,
  useTheme,
} from '@/components/ui';
import {
  useAddCustomItems,
  useAddMovieToBucket,
  useDeleteBucket,
  useAddNomination,
  useCanManageBucket,
  useCategories,
  useBucket,
  useBucketItems,
  useDeleteCategory,
  useAddCategories,
  useDeleteNomination,
  useNominations,
  useUpdateNomination,
  useRemoveBucketItem,
  useSaveCategory,
  useTmdbSearch,
  useUpdateBucket,
  useUpdateBucketItem,
} from '@/lib/api';
import { formatPoints } from '@/lib/format';
import { OSCAR_CATEGORIES } from '@/lib/oscarTemplate';
import type { Bucket, Category, BucketItem, Nomination, TmdbResult } from '@/lib/types';

type Tab = 'items' | 'categories' | 'details';

/** Edit a bucket: its items, its scoring (contests only), and its name, or delete it. */
export default function ManageBucket() {
  const { bucketId } = useLocalSearchParams<{ bucketId: string }>();
  const bucket = useBucket(bucketId);
  const canManage = useCanManageBucket(bucket.data);
  const [tab, setTab] = useState<Tab>('items');

  if (bucket.isLoading) return <Loading />;
  if (!bucket.data) return <Screen><ErrorText error={bucket.error ?? 'Bucket not found'} /></Screen>;
  const b = bucket.data;

  return (
    <Screen>
      <Stack.Screen options={{ title: `${b.scoring_enabled ? 'Manage' : 'Edit'} · ${b.name}` }} />
      {!canManage ? <Body muted>Only this bucket's managers can make changes.</Body> : null}
      <View style={[styles.row, { gap: 8 }]}>
        <Pill label={b.novelty === 'movie' ? 'Movies' : 'Items'} active={tab === 'items'} onPress={() => setTab('items')} />
        {b.scoring_enabled ? <Pill label="Categories" active={tab === 'categories'} onPress={() => setTab('categories')} /> : null}
        <Pill label="Details" active={tab === 'details'} onPress={() => setTab('details')} />
      </View>
      {tab === 'items' ? (
        b.novelty === 'movie' ? <MoviesTab contest={b} /> : <CustomItemsTab bucket={b} />
      ) : tab === 'categories' ? (
        <CategoriesTab contest={b} />
      ) : (
        <DetailsTab bucket={b} />
      )}
    </Screen>
  );
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function MoviesTab({ contest }: { contest: Bucket }) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 350);
  const search = useTmdbSearch(debounced);
  const movies = useBucketItems(contest.id);
  const add = useAddMovieToBucket(contest.id);
  const remove = useRemoveBucketItem(contest.id);
  const [pending, setPending] = useState<TmdbResult | null>(null);
  const [toRemove, setToRemove] = useState<BucketItem | null>(null);

  const addedTmdbIds = useMemo(() => new Set(movies.data?.map((m) => m.item.tmdb_id)), [movies.data]);

  return (
    <>
      <Card>
        <Body>Adding a batch, like an award show's nominees? Paste the whole list.</Body>
        <Button
          title="Paste a list of movies"
          variant="secondary"
          onPress={() => router.push({ pathname: '/buckets/[bucketId]/import-movies', params: { bucketId: contest.id } })}
        />
      </Card>
      <Field
        label="Search movies"
        value={query}
        onChangeText={setQuery}
        placeholder="Type a title, e.g. Oppenheimer"
        autoCorrect={false}
      />
      {search.isFetching ? <Loading /> : null}
      <ErrorText error={search.error ?? add.error} />
      {search.data?.length === 0 && debounced.length >= 2 && !search.isFetching ? <Empty>No matches.</Empty> : null}
      {search.data && query ? (
        <View style={{ gap: 6 }}>
          {search.data.map((r) => {
            const added = addedTmdbIds.has(r.tmdb_id);
            return (
              <Card key={r.tmdb_id} onPress={added ? undefined : () => setPending(r)} style={{ padding: 8, opacity: added ? 0.5 : 1 }}>
                <View style={styles.row}>
                  <Poster path={r.poster_path} size={36} />
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontWeight: '600' }}>{r.title}</Body>
                    <Body muted style={{ fontSize: 13 }}>{r.release_year ?? 'Unknown year'}{added ? ' · already added' : ''}</Body>
                  </View>
                </View>
              </Card>
            );
          })}
        </View>
      ) : null}

      <Heading>In this {contest.scoring_enabled ? 'contest' : 'bucket'} ({movies.data?.length ?? 0})</Heading>
      {contest.scoring_enabled ? <ExtraPointsSetting contest={contest} /> : null}
      {movies.isLoading ? <Loading /> : null}
      {movies.data?.length === 0 ? <Empty>Search above to add movies.</Empty> : null}
      {movies.data?.map((m) => (
        <BucketItemRow key={m.bucket_item_id} movie={m} contest={contest} onRemove={() => setToRemove(m)} />
      ))}

      <ConfirmDialog
        visible={!!pending}
        title="Add movie?"
        message={
          pending
            ? `Add ${pending.title}${pending.release_year ? ` (${pending.release_year})` : ''} to ${contest.scoring_enabled ? `the ${contest.name} contest` : `“${contest.name}”`}?`
            : ''
        }
        confirmLabel="Add"
        loading={add.isPending}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && add.mutate(pending, { onSettled: () => setPending(null) })}
      />
      <ConfirmDialog
        visible={!!toRemove}
        title="Remove movie?"
        message={
          toRemove ? `Remove ${toRemove.item.title}${contest.scoring_enabled ? ' and its nominations' : ''} from ${contest.name}?` : ''
        }
        confirmLabel="Remove"
        destructive
        loading={remove.isPending}
        onCancel={() => setToRemove(null)}
        onConfirm={() => toRemove && remove.mutate(toRemove.bucket_item_id, { onSettled: () => setToRemove(null) })}
      />
    </>
  );
}

function BucketItemRow({ movie, contest, onRemove }: { movie: BucketItem; contest: Bucket; onRemove: () => void }) {
  const update = useUpdateBucketItem(contest.id);
  const asText = (v: number | null) => (v == null ? '' : String(v));
  const [flat, setFlat] = useState(asText(movie.flat_points));
  useEffect(() => setFlat(asText(movie.flat_points)), [movie.flat_points]);
  const nominated = movie.nomination_count > 0;

  // Blank = use the contest's extra points; a number overrides it for this movie.
  const commit = () => {
    const next = flat.trim() === '' ? null : Number(flat);
    if (next !== null && Number.isNaN(next)) return setFlat(asText(movie.flat_points));
    if (next !== movie.flat_points) update.mutate({ bucketItemId: movie.bucket_item_id, flatPoints: next });
  };

  return (
    <Card style={{ padding: 10 }}>
      <View style={styles.row}>
        <Poster path={movie.item.poster_path} size={36} />
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '600' }}>{movie.item.title}</Body>
          {contest.scoring_enabled ? (
            <Body muted style={{ fontSize: 13 }}>
              {formatPoints(movie.points)} pts ·{' '}
              {nominated
                ? `${movie.nomination_count} nomination${movie.nomination_count === 1 ? '' : 's'}`
                : movie.flat_points == null
                  ? 'extra'
                  : 'extra (custom)'}
            </Body>
          ) : movie.item.release_year ? (
            <Body muted style={{ fontSize: 13 }}>{movie.item.release_year}</Body>
          ) : null}
          {movie.sources.length ? <Body muted style={{ fontSize: 12 }}>{movie.sources.join(' · ')}</Body> : null}
        </View>
        {contest.scoring_enabled && !nominated ? (
          <View style={{ width: 72 }}>
            <Field
              value={flat}
              onChangeText={setFlat}
              placeholder={formatPoints(contest.extra_points)}
              keyboardType="decimal-pad"
              accessibilityLabel="Points for this movie if not nominated"
              onBlur={commit}
              onSubmitEditing={commit}
            />
          </View>
        ) : null}
        <Button small variant="ghost" title="✕" onPress={onRemove} />
      </View>
      <ErrorText error={update.error} />
    </Card>
  );
}

function ExtraPointsSetting({ contest }: { contest: Bucket }) {
  const update = useUpdateBucket(contest.id);
  const [value, setValue] = useState(String(contest.extra_points));
  useEffect(() => setValue(String(contest.extra_points)), [contest.extra_points]);
  const parsed = Number(value);
  const dirty = value.trim() !== '' && !Number.isNaN(parsed) && parsed !== contest.extra_points;
  return (
    <Card>
      <View style={[styles.row, { alignItems: 'flex-end' }]}>
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '600' }}>Points for movies without nominations</Body>
          <Body muted style={{ fontSize: 13 }}>
            Every movie in the contest earns this until it's nominated in one of your categories; then its nomination points
            replace it.
          </Body>
        </View>
        <View style={{ width: 72 }}>
          <Field value={value} onChangeText={setValue} keyboardType="decimal-pad" accessibilityLabel="Extra points" />
        </View>
        {dirty ? <Button small title="Save" loading={update.isPending} onPress={() => update.mutate({ extra_points: parsed })} /> : null}
      </View>
      <ErrorText error={update.error} />
    </Card>
  );
}

function CategoriesTab({ contest }: { contest: Bucket }) {
  const categories = useCategories(contest.id);
  const save = useSaveCategory(contest.id);
  const addMany = useAddCategories(contest.id);
  const [name, setName] = useState('');
  const [weight, setWeight] = useState('1');

  const nextOrder = (categories.data?.length ?? 0) + 1;

  return (
    <>
      {categories.data ? (
        <Card>
          <Body>
            Nominations announced? Paste the full list to fill in every category at once. Categories you don't have yet can
            be created as you import.
          </Body>
          <Button
            title="Import nominations"
            variant="secondary"
            onPress={() => router.push({ pathname: '/buckets/[bucketId]/import-nominations', params: { bucketId: contest.id } })}
          />
        </Card>
      ) : null}
      <Heading>Add category</Heading>
      <View style={[styles.row, { alignItems: 'flex-end' }]}>
        <View style={{ flex: 1 }}>
          <Field label="Name" value={name} onChangeText={setName} placeholder="Best Picture" />
        </View>
        <View style={{ width: 84 }}>
          <Field label="Points" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" />
        </View>
        <Button
          title="Add"
          disabled={!name.trim() || Number.isNaN(Number(weight))}
          loading={save.isPending}
          onPress={() =>
            save.mutate({ name, weight: Number(weight), sort_order: nextOrder }, { onSuccess: () => setName('') })
          }
        />
      </View>
      <ErrorText error={save.error ?? addMany.error} />
      {categories.data?.length === 0 ? (
        <Card>
          <Body>Starting an Oscar contest? Load the 23 Academy Award categories with the standard point weights.</Body>
          <Button
            title="Load Oscar categories"
            variant="secondary"
            onPress={() => addMany.mutate(OSCAR_CATEGORIES)}
            loading={addMany.isPending}
          />
        </Card>
      ) : null}
      {categories.isLoading ? <Loading /> : null}
      {categories.data?.map((c) => <CategoryCard key={c.id} category={c} contest={contest} />)}
    </>
  );
}

function CategoryCard({ category, contest }: { category: Category; contest: Bucket }) {
  const t = useTheme();
  const movies = useBucketItems(contest.id);
  const nominations = useNominations(contest.id);
  const save = useSaveCategory(contest.id);
  const del = useDeleteCategory(contest.id);
  const addNom = useAddNomination(contest.id);
  const delNom = useDeleteNomination(contest.id);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [label, setLabel] = useState('');
  const [weight, setWeight] = useState(String(category.weight));
  useEffect(() => setWeight(String(category.weight)), [category.weight]);

  const noms = nominations.data?.filter((n) => n.category_id === category.id) ?? [];
  const movieByCm = new Map(movies.data?.map((m) => [m.bucket_item_id, m]));

  return (
    <Card>
      <Pressable onPress={() => setOpen((o) => !o)} style={[styles.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1 }}>
          <Heading>{category.name}</Heading>
          <Body muted style={{ fontSize: 13 }}>
            {formatPoints(category.weight)} pts each · {noms.length} nominee{noms.length === 1 ? '' : 's'}
          </Body>
        </View>
        <Body muted>{open ? '▾' : '▸'}</Body>
      </Pressable>
      {open ? (
        <View style={{ gap: 8, marginTop: 8 }}>
          <View style={[styles.row, { alignItems: 'flex-end' }]}>
            <View style={{ width: 84 }}>
              <Field label="Points" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" />
            </View>
            {Number(weight) !== category.weight && !Number.isNaN(Number(weight)) ? (
              <Button small title="Save" onPress={() => save.mutate({ id: category.id, name: category.name, weight: Number(weight) })} />
            ) : null}
            <View style={{ flex: 1 }} />
            <Button small variant="danger" title="Delete category" onPress={() => setConfirmDelete(true)} />
          </View>
          {noms.map((n) => (
            <NominationRow
              key={n.id}
              nomination={n}
              movie={movieByCm.get(n.bucket_item_id)}
              bucketId={contest.id}
              onRemove={() => delNom.mutate(n.id)}
            />
          ))}
          <Button small variant="secondary" title="Add nominee" onPress={() => setPicking(true)} />
          <ErrorText error={addNom.error ?? delNom.error ?? del.error} />
        </View>
      ) : null}

      <ConfirmDialog
        visible={picking}
        title={`Add nominee to ${category.name}`}
        message="Pick a movie from this contest. Optionally name the person or song nominated."
        confirmLabel="Done"
        onConfirm={() => setPicking(false)}
        onCancel={() => setPicking(false)}
      >
        <Field value={label} onChangeText={setLabel} placeholder="Nominee (optional), e.g. Cillian Murphy" />
        <ScrollView style={{ maxHeight: 320 }}>
          {movies.data?.length === 0 ? <Empty>Add movies on the Movies tab first.</Empty> : null}
          {movies.data?.map((m) => (
            <Pressable
              key={m.bucket_item_id}
              onPress={() =>
                addNom.mutate(
                  { categoryId: category.id, bucketItemId: m.bucket_item_id, nomineeLabel: label },
                  { onSuccess: () => setLabel('') },
                )
              }
              style={({ pressed }) => [styles.row, { paddingVertical: 8, opacity: pressed ? 0.6 : 1, borderBottomWidth: 1, borderColor: t.border }]}
            >
              <Poster path={m.item.poster_path} size={28} />
              <Body style={{ flex: 1 }}>{m.item.title}</Body>
              <Body muted>
                {noms.filter((n) => n.bucket_item_id === m.bucket_item_id).length ? '✓' : '+'}
              </Body>
            </Pressable>
          ))}
        </ScrollView>
      </ConfirmDialog>
      <ConfirmDialog
        visible={confirmDelete}
        title="Delete category?"
        message={`Delete ${category.name} and its ${noms.length} nominations? Movie points will be recalculated.`}
        confirmLabel="Delete"
        destructive
        loading={del.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => del.mutate(category.id, { onSettled: () => setConfirmDelete(false) })}
      />
    </Card>
  );
}

/** A nominee in a category: the film, then its editable detail (person, song, country…), saved on blur. */
function NominationRow({
  nomination,
  movie,
  bucketId,
  onRemove,
}: {
  nomination: Nomination;
  movie: BucketItem | undefined;
  bucketId: string;
  onRemove: () => void;
}) {
  const t = useTheme();
  const update = useUpdateNomination(bucketId);
  const [label, setLabel] = useState(nomination.nominee_label ?? '');
  useEffect(() => setLabel(nomination.nominee_label ?? ''), [nomination.nominee_label]);
  const commit = () => {
    if (label.trim() !== (nomination.nominee_label ?? '')) update.mutate({ id: nomination.id, nomineeLabel: label });
  };

  return (
    <View style={{ gap: 4, paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
      <View style={styles.row}>
        <Poster path={movie?.item.poster_path} size={32} />
        <View style={{ flex: 1, gap: 4 }}>
          <Body style={{ fontWeight: '600' }}>
            {movie?.item.title ?? '…'}
            {movie?.item.release_year ? <Body muted style={{ fontSize: 13 }}> ({movie.item.release_year})</Body> : null}
          </Body>
          <Field
            value={label}
            onChangeText={setLabel}
            onBlur={commit}
            onSubmitEditing={commit}
            placeholder="Detail, e.g. nominee, song or country (optional)"
            accessibilityLabel={`Nomination detail for ${movie?.item.title ?? 'movie'}`}
            style={{ paddingVertical: 6, fontSize: 14 }}
          />
        </View>
        <Button small variant="ghost" title="✕" onPress={onRemove} />
      </View>
      {update.isPending ? <Body muted style={{ fontSize: 12 }}>Saving…</Body> : null}
      <ErrorText error={update.error} />
    </View>
  );
}

/** Custom buckets: add free-text items (one per line) and remove them. */
function CustomItemsTab({ bucket }: { bucket: Bucket }) {
  const items = useBucketItems(bucket.id, 'added');
  const add = useAddCustomItems(bucket.id);
  const remove = useRemoveBucketItem(bucket.id);
  const [text, setText] = useState('');
  const titles = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return (
    <>
      <Field
        label="Add items (one per line)"
        value={text}
        onChangeText={setText}
        multiline
        placeholder={'e.g.\nSee the northern lights\nLearn to make pasta'}
      />
      <Button
        title={titles.length > 1 ? `Add ${titles.length} items` : 'Add item'}
        disabled={!titles.length}
        loading={add.isPending}
        onPress={() => add.mutate(titles, { onSuccess: () => setText('') })}
      />
      <ErrorText error={add.error ?? remove.error} />
      <Heading>In this bucket ({items.data?.length ?? 0})</Heading>
      {items.isLoading ? <Loading /> : null}
      {items.data?.map((m) => (
        <Card key={m.bucket_item_id} style={{ padding: 10 }}>
          <View style={styles.row}>
            <Body style={{ flex: 1 }}>{m.item.title}</Body>
            <Button small variant="ghost" title="✕" onPress={() => remove.mutate(m.bucket_item_id)} />
          </View>
        </Card>
      ))}
    </>
  );
}

/** Rename the bucket, edit its description, or delete it. */
function DetailsTab({ bucket }: { bucket: Bucket }) {
  const update = useUpdateBucket(bucket.id);
  const del = useDeleteBucket();
  const [name, setName] = useState(bucket.name);
  const [description, setDescription] = useState(bucket.description ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    setName(bucket.name);
    setDescription(bucket.description ?? '');
  }, [bucket.name, bucket.description]);
  const dirty = name.trim() !== bucket.name || description.trim() !== (bucket.description ?? '');

  return (
    <>
      <Field label="Name" value={name} onChangeText={setName} />
      <Field label="Description (optional)" value={description} onChangeText={setDescription} multiline />
      <ErrorText error={update.error} />
      <Button
        title="Save details"
        disabled={!dirty || !name.trim()}
        loading={update.isPending}
        onPress={() => update.mutate({ name: name.trim(), description: description.trim() || null })}
      />
      <Card>
        <Body style={{ fontWeight: '600' }}>Delete this bucket</Body>
        <Body muted style={{ fontSize: 13 }}>
          Removes the list{bucket.scoring_enabled ? ', its categories, nominations and leaderboard' : ''}. Everyone's seen/done
          history for movies is kept.
        </Body>
        <Button title="Delete bucket" variant="danger" onPress={() => setConfirmDelete(true)} />
      </Card>
      <ErrorText error={del.error} />
      <ConfirmDialog
        visible={confirmDelete}
        title="Delete bucket?"
        message={`Delete “${bucket.name}”? This can't be undone.`}
        confirmLabel="Delete"
        destructive
        loading={del.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          del.mutate(bucket.id, {
            onSuccess: () => {
              setConfirmDelete(false);
              router.dismissAll();
              router.replace(bucket.group_id ? { pathname: '/groups/[groupId]', params: { groupId: bucket.group_id } } : '/');
            },
            onError: () => setConfirmDelete(false),
          })
        }
      />
    </>
  );
}
