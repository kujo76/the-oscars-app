import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MatchRow, type MatchChoice } from '@/components/MatchRow';
import { Body, Button, Card, ConfirmDialog, ErrorText, Field, Heading, Loading, Screen, styles, useTheme } from '@/components/ui';
import {
  searchTmdbBatch,
  useCategories,
  useContestMovies,
  useImportNominations,
  useNominations,
  type NominationImportRow,
} from '@/lib/api';
import {
  isNomineeCategory,
  matchKnownTitle,
  nomineeCandidates,
  normalizeTitle,
  parseNominations,
  pickExact,
} from '@/lib/importParsing';
import type { Category, ContestMovie, TmdbResult } from '@/lib/types';

type Resolved = { kind: 'contest'; cm: ContestMovie } | { kind: 'tmdb'; movie: TmdbResult } | { kind: 'none' };

type Row = {
  line: string;
  category: Category;
  label: string | null;
  resolved: Resolved;
  exact: boolean;
  alternatives: TmdbResult[];
  included: boolean;
};

type Review = { rows: Row[]; unknownHeaders: { header: string; count: number }[]; orphanLines: string[] };

const EXAMPLE = `Best Picture
Oppenheimer
Poor Things

Actor in a Leading Role
Cillian Murphy, Oppenheimer
Paul Giamatti – The Holdovers`;

/** Paste the nominations list (category headers followed by nominees) and import it in one go. */
export default function ImportNominations() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const t = useTheme();
  const categories = useCategories(contestId);
  const movies = useContestMovies(contestId);
  const nominations = useNominations(contestId);
  const importNoms = useImportNominations(contestId);

  const [text, setText] = useState('');
  const [replace, setReplace] = useState(true);
  const [yearText, setYearText] = useState('');
  const year = /^\d{4}$/.test(yearText.trim()) ? Number(yearText) : null;
  const [review, setReview] = useState<Review | null>(null);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const byTitle = useMemo(() => new Map(movies.data?.map((m) => [normalizeTitle(m.movie.title), m])), [movies.data]);
  const byTmdb = useMemo(() => new Map(movies.data?.map((m) => [m.movie.tmdb_id, m])), [movies.data]);
  const parsed = useMemo(
    () => parseNominations(text, categories.data ?? [], new Set(byTitle.keys())),
    [text, categories.data, byTitle],
  );
  const lineCount = parsed.blocks.reduce((n, b) => n + (b.category ? b.lines.length : 0), 0);

  const resolve = async () => {
    setResolving(true);
    setError(null);
    try {
      const known = new Set(byTitle.keys());
      type Pending = { row: Omit<Row, 'resolved' | 'exact' | 'alternatives' | 'included'>; candidates: ReturnType<typeof nomineeCandidates> };
      const rows: Row[] = [];
      const pending: { index: number; p: Pending }[] = [];
      for (const block of parsed.blocks) {
        if (!block.category) continue;
        for (const line of block.lines) {
          const hit = matchKnownTitle(line, known);
          if (hit) {
            rows.push({
              line,
              category: block.category,
              label: hit.label,
              resolved: { kind: 'contest', cm: byTitle.get(normalizeTitle(hit.film))! },
              exact: true,
              alternatives: [],
              included: true,
            });
          } else {
            const candidates = nomineeCandidates(line, isNomineeCategory(block.category.name));
            pending.push({ index: rows.length, p: { row: { line, category: block.category, label: candidates[0]?.label ?? null }, candidates } });
            rows.push({ line, category: block.category, label: null, resolved: { kind: 'none' }, exact: false, alternatives: [], included: false });
          }
        }
      }

      // One batched TMDB search covering every candidate film reading.
      const queries = [...new Set(pending.flatMap(({ p }) => p.candidates.map((c) => c.film)))];
      const results = queries.length ? await searchTmdbBatch(queries.map((q) => ({ query: q, year }))) : [];
      const resultsFor = new Map(queries.map((q, i) => [q, results[i] ?? []]));

      for (const { index, p } of pending) {
        const alternatives = [...new Map(p.candidates.flatMap((c) => resultsFor.get(c.film) ?? []).map((r) => [r.tmdb_id, r])).values()];
        let pick: { movie: TmdbResult; label: string | null; exact: boolean } | null = null;
        for (const c of p.candidates) {
          const exact = pickExact(c.film, resultsFor.get(c.film) ?? [], year);
          if (exact) {
            pick = { movie: exact, label: c.label, exact: true };
            break;
          }
        }
        if (!pick) {
          const c = p.candidates.find((c) => (resultsFor.get(c.film) ?? []).length);
          if (c) pick = { movie: resultsFor.get(c.film)![0], label: c.label, exact: false };
        }
        const cm = pick && byTmdb.get(pick.movie.tmdb_id);
        rows[index] = {
          ...p.row,
          label: pick?.label ?? p.row.label,
          resolved: cm ? { kind: 'contest', cm } : pick ? { kind: 'tmdb', movie: pick.movie } : { kind: 'none' },
          exact: !!pick?.exact,
          alternatives,
          included: !!pick,
        };
      }

      setReview({
        rows,
        unknownHeaders: parsed.blocks.filter((b) => !b.category).map((b) => ({ header: b.header, count: b.lines.length })),
        orphanLines: parsed.orphanLines,
      });
    } catch (e) {
      setError(e);
    } finally {
      setResolving(false);
    }
  };

  if (categories.isLoading || movies.isLoading) return <Loading />;

  if (done != null) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Nominations imported' }} />
        <Heading>Imported {done} nominations</Heading>
        <Body muted>Movie points have been recalculated.</Body>
        <Button title="Back to contest setup" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (review) {
    const update = (i: number, patch: Partial<Row>) =>
      setReview((r) => r && { ...r, rows: r.rows.map((row, j) => (j === i ? { ...row, ...patch } : row)) });
    const selected = review.rows.filter((r) => r.included && r.resolved.kind !== 'none');
    const importCategoryIds = new Set(selected.map((r) => r.category.id));
    const replacing = (categories.data ?? []).filter(
      (c) => importCategoryIds.has(c.id) && nominations.data?.some((n) => n.category_id === c.id),
    );
    const doImport = () =>
      importNoms.mutate(
        {
          replace,
          rows: selected.map<NominationImportRow>((r) => ({
            categoryId: r.category.id,
            label: r.label,
            movie: r.resolved.kind === 'contest' ? { movieId: r.resolved.cm.movie_id } : (r.resolved as { movie: TmdbResult }).movie,
          })),
        },
        { onSuccess: (n) => setDone(n), onSettled: () => setConfirming(false) },
      );

    let lastCategory = '';
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Review nominations' }} />
        <Body muted>
          Check each nominee's film. Tap one to choose a different match; untick anything that's wrong.
        </Body>
        {review.unknownHeaders.length || review.orphanLines.length ? (
          <Card>
            {review.unknownHeaders.map((h) => (
              <Text key={h.header} style={{ color: t.danger }}>
                “{h.header}” isn't one of this contest's categories, so its {h.count} line{h.count === 1 ? '' : 's'} will be
                skipped. Add the category on the Categories tab, then import again.
              </Text>
            ))}
            {review.orphanLines.length ? (
              <Text style={{ color: t.danger }}>
                {review.orphanLines.length} line{review.orphanLines.length === 1 ? '' : 's'} before the first category will be
                skipped: {review.orphanLines.slice(0, 3).join(', ')}
                {review.orphanLines.length > 3 ? '…' : ''}
              </Text>
            ) : null}
          </Card>
        ) : null}
        {review.rows.map((r, i) => {
          const header = r.category.id !== lastCategory ? r.category : null;
          lastCategory = r.category.id;
          const chosen: MatchChoice | null =
            r.resolved.kind === 'contest' ? r.resolved.cm.movie : r.resolved.kind === 'tmdb' ? r.resolved.movie : null;
          return (
            <View key={i} style={{ gap: 6 }}>
              {header ? (
                <Heading>
                  {header.name} <Text style={{ color: t.muted, fontSize: 14 }}>({header.weight} pts each)</Text>
                </Heading>
              ) : null}
              <MatchRow
                source={r.line}
                label={r.label}
                chosen={chosen}
                alternatives={r.alternatives}
                included={r.included}
                onToggle={() => update(i, { included: !r.included })}
                onChoose={(m) => {
                  const cm = byTmdb.get(m.tmdb_id);
                  update(i, { resolved: cm ? { kind: 'contest', cm } : { kind: 'tmdb', movie: m }, exact: true, included: true });
                }}
                status={
                  r.resolved.kind === 'none'
                    ? { text: 'No match found', tone: 'warn' }
                    : !r.exact
                      ? { text: 'Closest match: check this', tone: 'warn' }
                      : r.resolved.kind === 'contest'
                        ? { text: 'In contest', tone: 'ok' }
                        : { text: 'New movie: will be added', tone: 'muted' }
                }
              />
            </View>
          );
        })}
        <ErrorText error={importNoms.error} />
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <Button title="Back" variant="ghost" onPress={() => setReview(null)} />
          <Button
            title={`Import ${selected.length} nomination${selected.length === 1 ? '' : 's'}`}
            disabled={!selected.length}
            loading={importNoms.isPending}
            onPress={() => (replace && replacing.length ? setConfirming(true) : doImport())}
          />
        </View>
        <ConfirmDialog
          visible={confirming}
          title="Replace existing nominations?"
          message={`These categories already have nominations, which will be replaced: ${replacing.map((c) => c.name).join(', ')}.`}
          confirmLabel="Replace and import"
          destructive
          loading={importNoms.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={doImport}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Import nominations' }} />
      <Body muted>
        Paste the nominations list: each category name on its own line, followed by its nominees. Nominees can be just
        the film, or a person or song with the film (“Cillian Murphy, Oppenheimer” or “Oppenheimer – Christopher Nolan”).
        Official category names like “Actor in a Leading Role” are recognized. Films not yet in the contest are added.
      </Body>
      {categories.data?.length === 0 ? (
        <Card>
          <Body>Add categories first (the Categories tab can load the Oscar categories for you).</Body>
        </Card>
      ) : null}
      <Field
        label="Nominations"
        value={text}
        onChangeText={setText}
        multiline
        style={{ minHeight: 260 }}
        placeholder={EXAMPLE}
        autoCorrect={false}
      />
      {text.trim() ? (
        <Card>
          <Body muted>
            {lineCount} nominee{lineCount === 1 ? '' : 's'} in {parsed.blocks.filter((b) => b.category).length} categories
            {parsed.blocks.some((b) => !b.category) ? ` · ${parsed.blocks.filter((b) => !b.category).length} unrecognized` : ''}
          </Body>
        </Card>
      ) : null}
      <Field
        label="Films released in (optional)"
        value={yearText}
        onChangeText={setYearText}
        keyboardType="number-pad"
        placeholder="e.g. 2026, helps find short films"
        style={{ maxWidth: 260 }}
      />
      <Pressable onPress={() => setReplace((r) => !r)} style={styles.row} accessibilityRole="checkbox" accessibilityState={{ checked: replace }}>
        <Text style={{ fontSize: 18, color: t.accent }}>{replace ? '☑' : '☐'}</Text>
        <Body style={{ flex: 1 }}>Replace existing nominations in the categories I paste (safe to re-run)</Body>
      </Pressable>
      <ErrorText error={error} />
      <Button title="Review" disabled={!lineCount} loading={resolving} onPress={resolve} />
    </Screen>
  );
}
