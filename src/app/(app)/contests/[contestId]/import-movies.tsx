import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { MatchRow } from '@/components/MatchRow';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Screen, styles } from '@/components/ui';
import { searchTmdbBatch, useBulkAddMovies, useContest, useContestMovies } from '@/lib/api';
import { normalizeTitle, parseTitleList, pickExact, type TitleLine } from '@/lib/importParsing';
import type { TmdbResult } from '@/lib/types';

type Row = TitleLine & { results: TmdbResult[]; chosen: TmdbResult | null; included: boolean };

/** Best TMDB match for a pasted title: exact title (and year, if given) first, else the top result. */
function pick(line: TitleLine, results: TmdbResult[]): TmdbResult | null {
  return pickExact(line.title, results, line.year) ?? results[0] ?? null;
}

/** Paste a list of titles (e.g. an award show's nominees) and add them all to the contest. */
export default function ImportMovies() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const contest = useContest(contestId);
  const movies = useContestMovies(contestId);
  const bulkAdd = useBulkAddMovies(contestId);

  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [yearText, setYearText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<{ added: number; total: number } | null>(null);

  const inContest = useMemo(() => new Set(movies.data?.map((m) => m.movie.tmdb_id)), [movies.data]);
  const lines = useMemo(() => {
    const year = /^\d{4}$/.test(yearText.trim()) ? Number(yearText) : null;
    return parseTitleList(text).map((l) => ({ ...l, year: l.year ?? year }));
  }, [text, yearText]);

  const findMatches = async () => {
    setSearching(true);
    setError(null);
    try {
      const results = await searchTmdbBatch(lines.map((l) => ({ query: l.title, year: l.year })));
      setRows(lines.map((l, i) => ({ ...l, results: results[i], chosen: pick(l, results[i]), included: !!pick(l, results[i]) })));
    } catch (e) {
      setError(e);
    } finally {
      setSearching(false);
    }
  };

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const selected = rows?.filter((r) => r.included && r.chosen) ?? [];

  if (contest.isLoading) return <Loading />;

  if (done) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Movies added' }} />
        <Heading>
          Added {done.added} new movie{done.added === 1 ? '' : 's'}
        </Heading>
        {done.total > done.added ? (
          <Body muted>{done.total - done.added} were already in the contest{source.trim() ? ` and are now tagged “${source.trim()}”` : ''}.</Body>
        ) : null}
        <Button title="Back to contest setup" onPress={() => router.back()} />
        <Button title="Paste another list" variant="secondary" onPress={() => { setDone(null); setRows(null); setText(''); }} />
      </Screen>
    );
  }

  if (rows) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Review matches' }} />
        <Body muted>Check each match. Tap a movie to pick a different result; untick anything you don't want.</Body>
        {rows.map((r, i) => (
          <MatchRow
            key={r.raw + i}
            source={r.title}
            chosen={r.chosen}
            alternatives={r.results}
            included={r.included}
            onToggle={() => update(i, { included: !r.included })}
            onChoose={(m) => update(i, { chosen: m, included: true })}
            status={
              !r.chosen
                ? { text: 'No match found', tone: 'warn' }
                : inContest.has(r.chosen.tmdb_id)
                  ? { text: 'Already in contest', tone: 'muted' }
                  : normalizeTitle(r.chosen.title) === normalizeTitle(r.title)
                    ? { text: 'Match', tone: 'ok' }
                    : { text: 'Closest match: check this', tone: 'warn' }
            }
          />
        ))}
        <ErrorText error={bulkAdd.error} />
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <Button title="Back" variant="ghost" onPress={() => setRows(null)} />
          <Button
            title={`Add ${selected.length} movie${selected.length === 1 ? '' : 's'}`}
            disabled={!selected.length}
            loading={bulkAdd.isPending}
            onPress={() => bulkAdd.mutate({ movies: selected.map((r) => r.chosen!), source }, { onSuccess: setDone })}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Paste a list of movies' }} />
      <Body muted>
        Paste titles, one per line, e.g. an award show's nominees copied from a news article. Bullets and numbering are
        ignored; add a year in parentheses to help with remakes, e.g. “Nosferatu (2024)”. New movies are worth{' '}
        {contest.data?.extra_points ?? 0.5} points until they're nominated in one of your categories.
      </Body>
      <Field
        label="Source (optional)"
        value={source}
        onChangeText={setSource}
        placeholder="e.g. Golden Globes 2027"
      />
      <Field
        label="Films released in (optional)"
        value={yearText}
        onChangeText={setYearText}
        keyboardType="number-pad"
        placeholder="e.g. 2026, used when a line has no year"
        style={{ maxWidth: 260 }}
      />
      <Field
        label="Titles"
        value={text}
        onChangeText={setText}
        multiline
        style={{ minHeight: 220 }}
        placeholder={'e.g.\nThe Brutalist\nConclave (2024)\n• Emilia Pérez'}
        autoCorrect={false}
      />
      {lines.length ? (
        <Card>
          <Body muted>
            {lines.length} title{lines.length === 1 ? '' : 's'} found
          </Body>
        </Card>
      ) : null}
      <ErrorText error={error} />
      <Button title="Find matches" disabled={!lines.length} loading={searching} onPress={findMatches} />
    </Screen>
  );
}
