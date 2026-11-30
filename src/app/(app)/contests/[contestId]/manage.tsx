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
  useAddMovieToContest,
  useAddNomination,
  useCanManageContest,
  useCategories,
  useContest,
  useContestMovies,
  useDeleteCategory,
  useAddCategories,
  useDeleteNomination,
  useNominations,
  useUpdateNomination,
  useRemoveContestMovie,
  useSaveCategory,
  useTmdbSearch,
  useUpdateContest,
  useUpdateContestMovie,
} from '@/lib/api';
import { formatPoints } from '@/lib/format';
import { OSCAR_CATEGORIES } from '@/lib/oscarTemplate';
import type { Category, Contest, ContestMovie, Nomination, TmdbResult } from '@/lib/types';

type Tab = 'movies' | 'categories';

export default function ManageContest() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const contest = useContest(contestId);
  const canManage = useCanManageContest(contest.data);
  const [tab, setTab] = useState<Tab>('movies');

  if (contest.isLoading) return <Loading />;
  if (!contest.data) return <Screen><ErrorText error={contest.error ?? 'Contest not found'} /></Screen>;

  return (
    <Screen>
      <Stack.Screen options={{ title: `Manage · ${contest.data.name}` }} />
      {!canManage ? <Body muted>Only the contest creator and group admins can make changes.</Body> : null}
      <View style={[styles.row, { gap: 8 }]}>
        <Pill label="Movies" active={tab === 'movies'} onPress={() => setTab('movies')} />
        <Pill label="Categories" active={tab === 'categories'} onPress={() => setTab('categories')} />
      </View>
      {tab === 'movies' ? <MoviesTab contest={contest.data} /> : <CategoriesTab contest={contest.data} />}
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

function MoviesTab({ contest }: { contest: Contest }) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 350);
  const search = useTmdbSearch(debounced);
  const movies = useContestMovies(contest.id);
  const add = useAddMovieToContest(contest.id);
  const remove = useRemoveContestMovie(contest.id);
  const [pending, setPending] = useState<TmdbResult | null>(null);
  const [toRemove, setToRemove] = useState<ContestMovie | null>(null);

  const addedTmdbIds = useMemo(() => new Set(movies.data?.map((m) => m.movie.tmdb_id)), [movies.data]);

  return (
    <>
      <Card>
        <Body>Adding a batch, like an award show's nominees? Paste the whole list.</Body>
        <Button
          title="Paste a list of movies"
          variant="secondary"
          onPress={() => router.push({ pathname: '/contests/[contestId]/import-movies', params: { contestId: contest.id } })}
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

      <Heading>In this contest ({movies.data?.length ?? 0})</Heading>
      <ExtraPointsSetting contest={contest} />
      {movies.isLoading ? <Loading /> : null}
      {movies.data?.length === 0 ? <Empty>Search above to add movies.</Empty> : null}
      {movies.data?.map((m) => (
        <ContestMovieRow key={m.contest_movie_id} movie={m} contest={contest} onRemove={() => setToRemove(m)} />
      ))}

      <ConfirmDialog
        visible={!!pending}
        title="Add movie?"
        message={pending ? `Add ${pending.title}${pending.release_year ? ` (${pending.release_year})` : ''} to the ${contest.name} contest?` : ''}
        confirmLabel="Add"
        loading={add.isPending}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && add.mutate(pending, { onSettled: () => setPending(null) })}
      />
      <ConfirmDialog
        visible={!!toRemove}
        title="Remove movie?"
        message={toRemove ? `Remove ${toRemove.movie.title} and its nominations from ${contest.name}?` : ''}
        confirmLabel="Remove"
        destructive
        loading={remove.isPending}
        onCancel={() => setToRemove(null)}
        onConfirm={() => toRemove && remove.mutate(toRemove.contest_movie_id, { onSettled: () => setToRemove(null) })}
      />
    </>
  );
}

function ContestMovieRow({ movie, contest, onRemove }: { movie: ContestMovie; contest: Contest; onRemove: () => void }) {
  const update = useUpdateContestMovie(contest.id);
  const asText = (v: number | null) => (v == null ? '' : String(v));
  const [flat, setFlat] = useState(asText(movie.flat_points));
  useEffect(() => setFlat(asText(movie.flat_points)), [movie.flat_points]);
  const nominated = movie.nomination_count > 0;

  // Blank = use the contest's extra points; a number overrides it for this movie.
  const commit = () => {
    const next = flat.trim() === '' ? null : Number(flat);
    if (next !== null && Number.isNaN(next)) return setFlat(asText(movie.flat_points));
    if (next !== movie.flat_points) update.mutate({ contestMovieId: movie.contest_movie_id, flatPoints: next });
  };

  return (
    <Card style={{ padding: 10 }}>
      <View style={styles.row}>
        <Poster path={movie.movie.poster_path} size={36} />
        <View style={{ flex: 1 }}>
          <Body style={{ fontWeight: '600' }}>{movie.movie.title}</Body>
          <Body muted style={{ fontSize: 13 }}>
            {formatPoints(movie.points)} pts ·{' '}
            {nominated
              ? `${movie.nomination_count} nomination${movie.nomination_count === 1 ? '' : 's'}`
              : movie.flat_points == null
                ? 'extra'
                : 'extra (custom)'}
          </Body>
          {movie.sources.length ? <Body muted style={{ fontSize: 12 }}>{movie.sources.join(' · ')}</Body> : null}
        </View>
        {!nominated ? (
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

function ExtraPointsSetting({ contest }: { contest: Contest }) {
  const update = useUpdateContest(contest.id);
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

function CategoriesTab({ contest }: { contest: Contest }) {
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
            onPress={() => router.push({ pathname: '/contests/[contestId]/import-nominations', params: { contestId: contest.id } })}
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

function CategoryCard({ category, contest }: { category: Category; contest: Contest }) {
  const t = useTheme();
  const movies = useContestMovies(contest.id);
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
  const movieByCm = new Map(movies.data?.map((m) => [m.contest_movie_id, m]));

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
              movie={movieByCm.get(n.contest_movie_id)}
              contestId={contest.id}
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
              key={m.contest_movie_id}
              onPress={() =>
                addNom.mutate(
                  { categoryId: category.id, contestMovieId: m.contest_movie_id, nomineeLabel: label },
                  { onSuccess: () => setLabel('') },
                )
              }
              style={({ pressed }) => [styles.row, { paddingVertical: 8, opacity: pressed ? 0.6 : 1, borderBottomWidth: 1, borderColor: t.border }]}
            >
              <Poster path={m.movie.poster_path} size={28} />
              <Body style={{ flex: 1 }}>{m.movie.title}</Body>
              <Body muted>
                {noms.filter((n) => n.contest_movie_id === m.contest_movie_id).length ? '✓' : '+'}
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
  contestId,
  onRemove,
}: {
  nomination: Nomination;
  movie: ContestMovie | undefined;
  contestId: string;
  onRemove: () => void;
}) {
  const t = useTheme();
  const update = useUpdateNomination(contestId);
  const [label, setLabel] = useState(nomination.nominee_label ?? '');
  useEffect(() => setLabel(nomination.nominee_label ?? ''), [nomination.nominee_label]);
  const commit = () => {
    if (label.trim() !== (nomination.nominee_label ?? '')) update.mutate({ id: nomination.id, nomineeLabel: label });
  };

  return (
    <View style={{ gap: 4, paddingVertical: 6, borderTopWidth: 1, borderColor: t.border }}>
      <View style={styles.row}>
        <Poster path={movie?.movie.poster_path} size={32} />
        <View style={{ flex: 1, gap: 4 }}>
          <Body style={{ fontWeight: '600' }}>
            {movie?.movie.title ?? '…'}
            {movie?.movie.release_year ? <Body muted style={{ fontSize: 13 }}> ({movie.movie.release_year})</Body> : null}
          </Body>
          <Field
            value={label}
            onChangeText={setLabel}
            onBlur={commit}
            onSubmitEditing={commit}
            placeholder="Detail, e.g. nominee, song or country (optional)"
            accessibilityLabel={`Nomination detail for ${movie?.movie.title ?? 'movie'}`}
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
