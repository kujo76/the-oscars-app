import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { MATCH_STATUS as STATUS, MatchRow, type MatchConfidence } from '@/components/MatchRow';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Screen, styles } from '@/components/ui';
import { resolveTitles, useBulkAddMovies, useBucket, useBucketItems } from '@/lib/api';
import { parseTitleList, titleVariants, type TitleLine } from '@/lib/importParsing';
import type { TmdbResult } from '@/lib/types';

type Row = TitleLine & { options: TmdbResult[]; chosen: TmdbResult | null; confidence: MatchConfidence; included: boolean };


/** Paste a list of titles (e.g. an award show's nominees) and add them all to the contest. */
export default function ImportMovies() {
  const { bucketId } = useLocalSearchParams<{ bucketId: string }>();
  const contest = useBucket(bucketId);
  const movies = useBucketItems(bucketId);
  const bulkAdd = useBulkAddMovies(bucketId);

  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [yearText, setYearText] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<{ added: number; total: number } | null>(null);

  const inContest = useMemo(() => new Set(movies.data?.map((m) => m.item.tmdb_id)), [movies.data]);
  const lines = useMemo(() => {
    const year = /^\d{4}$/.test(yearText.trim()) ? Number(yearText) : null;
    return parseTitleList(text).map((l) => ({ ...l, year: l.year ?? year }));
  }, [text, yearText]);

  const findMatches = async () => {
    setSearching(true);
    setError(null);
    try {
      // Lines carry their own year hint, so resolve each distinct year as a group.
      const resolutions = new Array(lines.length);
      for (const year of new Set(lines.map((l) => l.year))) {
        const idx = lines.flatMap((l, i) => (l.year === year ? [i] : []));
        const res = await resolveTitles(idx.map((i) => ({ variants: titleVariants(lines[i].title) })), year);
        idx.forEach((i, k) => (resolutions[i] = res[k]));
      }
      setRows(
        lines.map((l, i) => ({
          ...l,
          options: resolutions[i].options.map((o: { result: TmdbResult }) => o.result),
          chosen: resolutions[i].best?.result ?? null,
          confidence: resolutions[i].confidence,
          included: resolutions[i].best !== null,
        })),
      );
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
        <Body muted>
          Green rows are exact matches. Check the amber ones, and tap red ones to find the right movie. Untick anything you
          don't want.
        </Body>
        <Body muted style={{ fontSize: 13 }}>
          {(['exact', 'close', 'none'] as const)
            .map((c) => `${rows.filter((r) => r.confidence === c).length} ${c === 'none' ? 'no match' : c}`)
            .join(' · ')}
        </Body>
        {rows.map((r, i) => (
          <MatchRow
            key={r.raw + i}
            source={r.title}
            chosen={r.chosen}
            alternatives={r.options}
            included={r.included}
            onToggle={() => update(i, { included: !r.included })}
            onChoose={(m) => update(i, { chosen: m, confidence: 'picked', included: true })}
            status={{
              ...STATUS[r.confidence],
              text: STATUS[r.confidence].text + (r.chosen && inContest.has(r.chosen.tmdb_id) ? ' · already in contest' : ''),
            }}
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
        Paste titles, one per line, e.g. a list from an article or an award show's nominees. Bullets and numbering are
        ignored; add a year in parentheses to help with remakes, e.g. “Nosferatu (2024)”.
        {contest.data?.scoring_enabled
          ? ` New movies are worth ${contest.data.extra_points} points until they're nominated in one of your categories.`
          : ''}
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
