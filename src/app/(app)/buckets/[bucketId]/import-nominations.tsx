import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MATCH_STATUS, MatchRow, type MatchChoice, type MatchConfidence } from '@/components/MatchRow';
import { Body, Button, Card, ConfirmDialog, ErrorText, Field, Heading, Loading, Screen, styles, useTheme } from '@/components/ui';
import {
  resolveTitles,
  useCategories,
  useBucketItems,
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
  suggestCategory,
} from '@/lib/importParsing';
import { OSCAR_CATEGORIES } from '@/lib/oscarTemplate';
import type { Category, BucketItem, TmdbResult } from '@/lib/types';

type Resolved = { kind: 'contest'; cm: BucketItem } | { kind: 'tmdb'; movie: TmdbResult } | { kind: 'none' };

type Row = {
  line: string;
  /** For a category this import will create, a placeholder whose id is the new category's key. */
  category: Category;
  newKey: string | null;
  label: string | null;
  resolved: Resolved;
  confidence: MatchConfidence;
  alternatives: TmdbResult[];
  included: boolean;
};

/** A pasted category the contest doesn't have yet; created on import if `create` is on. */
type NewCat = { header: string; name: string; weight: string; create: boolean };

type Review = { rows: Row[]; newCats: Record<string, NewCat>; orphanLines: string[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const validWeight = (w: string) => w.trim() !== '' && Number.isFinite(Number(w)) && Number(w) >= 0;

const EXAMPLE = `Best Picture
Oppenheimer
Poor Things

Actor in a Leading Role
Cillian Murphy, Oppenheimer
Paul Giamatti – The Holdovers`;

/** Paste the nominations list (category headers followed by nominees) and import it in one go. */
export default function ImportNominations() {
  const { bucketId } = useLocalSearchParams<{ bucketId: string }>();
  const t = useTheme();
  const categories = useCategories(bucketId);
  const movies = useBucketItems(bucketId);
  const nominations = useNominations(bucketId);
  const importNoms = useImportNominations(bucketId);

  const [text, setText] = useState('');
  const [replace, setReplace] = useState(true);
  const [yearText, setYearText] = useState('');
  const year = /^\d{4}$/.test(yearText.trim()) ? Number(yearText) : null;
  const [review, setReview] = useState<Review | null>(null);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const byTitle = useMemo(() => new Map(movies.data?.map((m) => [normalizeTitle(m.item.title), m])), [movies.data]);
  const byTmdb = useMemo(() => new Map(movies.data?.map((m) => [m.item.tmdb_id, m])), [movies.data]);
  const parsed = useMemo(
    () => parseNominations(text, categories.data ?? [], new Set(byTitle.keys())),
    [text, categories.data, byTitle],
  );
  const lineCount = parsed.blocks.reduce((n, b) => n + b.lines.length, 0);
  const newCount = parsed.blocks.filter((b) => !b.category && b.lines.length).length;

  const resolve = async () => {
    setResolving(true);
    setError(null);
    try {
      const known = new Set(byTitle.keys());
      type Pending = { row: Omit<Row, 'resolved' | 'confidence' | 'alternatives' | 'included'>; candidates: ReturnType<typeof nomineeCandidates> };
      const rows: Row[] = [];
      const pending: { index: number; p: Pending }[] = [];
      const newCats: Record<string, NewCat> = {};
      for (const [b, block] of parsed.blocks.entries()) {
        if (!block.lines.length) continue;
        let category = block.category;
        let newKey: string | null = null;
        if (!category) {
          newKey = `new:${b}`;
          const suggestion = suggestCategory(block.header, OSCAR_CATEGORIES);
          newCats[newKey] = { header: block.header, name: suggestion.name, weight: String(suggestion.weight), create: true };
          category = { id: newKey, bucket_id: bucketId, name: suggestion.name, weight: suggestion.weight, sort_order: 0 };
        }
        for (const line of block.lines) {
          const hit = matchKnownTitle(line, known);
          if (hit) {
            rows.push({
              line,
              category,
              newKey,
              label: hit.label,
              resolved: { kind: 'contest', cm: byTitle.get(normalizeTitle(hit.film))! },
              confidence: 'exact',
              alternatives: [],
              included: true,
            });
          } else {
            const candidates = nomineeCandidates(line, isNomineeCategory(category.name));
            pending.push({ index: rows.length, p: { row: { line, category, newKey, label: candidates[0]?.label ?? null }, candidates } });
            rows.push({ line, category, newKey, label: null, resolved: { kind: 'none' }, confidence: 'none', alternatives: [], included: false });
          }
        }
      }

      // Each reading of a line ("Person, Film" vs "Film – Person") is a variant, tried in order.
      const resolutions = await resolveTitles(
        pending.map(({ p }) => ({ variants: p.candidates.map((c) => ({ text: c.film, kind: 'reading' as const, label: c.label })) })),
        year,
      );
      pending.forEach(({ index, p }, k) => {
        const { best, confidence, options } = resolutions[k];
        const cm = best && byTmdb.get(best.result.tmdb_id);
        rows[index] = {
          ...p.row,
          label: best ? (best.variant.label ?? null) : p.row.label,
          resolved: cm ? { kind: 'contest', cm } : best ? { kind: 'tmdb', movie: best.result } : { kind: 'none' },
          confidence,
          alternatives: options.map((o) => o.result),
          included: !!best,
        };
      });

      setReview({ rows, newCats, orphanLines: parsed.orphanLines });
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
    const updateCat = (key: string, patch: Partial<NewCat>) =>
      setReview((r) => r && { ...r, newCats: { ...r.newCats, [key]: { ...r.newCats[key], ...patch } } });
    const willCreate = (key: string) => {
      const c = review.newCats[key];
      return c.create && c.name.trim() !== '' && validWeight(c.weight);
    };
    const selected = review.rows.filter((r) => r.included && r.resolved.kind !== 'none' && (!r.newKey || willCreate(r.newKey)));
    const newKeys = [...new Set(selected.flatMap((r) => (r.newKey ? [r.newKey] : [])))];
    const importCategoryIds = new Set(selected.map((r) => r.category.id));
    const replacing = (categories.data ?? []).filter(
      (c) => importCategoryIds.has(c.id) && nominations.data?.some((n) => n.category_id === c.id),
    );
    const doImport = () =>
      importNoms.mutate(
        {
          replace,
          newCategories: newKeys.map((key) => ({
            key,
            name: review.newCats[key].name.trim(),
            weight: Number(review.newCats[key].weight),
          })),
          rows: selected.map<NominationImportRow>((r) => ({
            ...(r.newKey ? { categoryKey: r.newKey } : { categoryId: r.category.id }),
            label: r.label,
            movie: r.resolved.kind === 'contest' ? { itemId: r.resolved.cm.item_id } : (r.resolved as { movie: TmdbResult }).movie,
          })),
        },
        { onSuccess: (n) => setDone(n), onSettled: () => setConfirming(false) },
      );

    return (
      <Screen>
        <Stack.Screen options={{ title: 'Review nominations' }} />
        <Body muted>
          Green rows are exact matches. Check the amber ones, and tap red ones to find the right film. Untick anything
          that's wrong.
        </Body>
        <Body muted style={{ fontSize: 13 }}>
          {(['exact', 'close', 'none'] as const)
            .map((c) => `${review.rows.filter((r) => r.confidence === c).length} ${c === 'none' ? 'no match' : c}`)
            .join(' · ')}
        </Body>
        {review.orphanLines.length ? (
          <Card>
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
          // A heading above the first row of each category.
          const header = i === 0 || review.rows[i - 1].category.id !== r.category.id ? r.category : null;
          const chosen: MatchChoice | null =
            r.resolved.kind === 'contest' ? r.resolved.cm.item : r.resolved.kind === 'tmdb' ? r.resolved.movie : null;
          return (
            <View key={i} style={{ gap: 6 }}>
              {header && r.newKey ? (
                <NewCategoryCard cat={review.newCats[r.newKey]} onChange={(patch) => updateCat(r.newKey!, patch)} />
              ) : header ? (
                <Heading>
                  {header.name} <Text style={{ color: t.muted, fontSize: 14 }}>({header.weight} pts each)</Text>
                </Heading>
              ) : null}
              {r.newKey && !review.newCats[r.newKey].create ? null : <MatchRow
                source={r.line}
                label={r.label}
                chosen={chosen}
                alternatives={r.alternatives}
                included={r.included}
                onToggle={() => update(i, { included: !r.included })}
                onChoose={(m) => {
                  const cm = byTmdb.get(m.tmdb_id);
                  update(i, { resolved: cm ? { kind: 'contest', cm } : { kind: 'tmdb', movie: m }, confidence: 'picked', included: true });
                }}
                status={{
                  ...MATCH_STATUS[r.confidence],
                  text:
                    MATCH_STATUS[r.confidence].text +
                    (r.resolved.kind === 'contest' ? ' · in contest' : r.resolved.kind === 'tmdb' ? ' · new movie, will be added' : ''),
                }}
              />}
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
        Official category names like “Actor in a Leading Role” are recognized. Films not yet in the contest are added, and
        categories the contest doesn't have yet can be created as part of the import.
      </Body>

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
            {plural(lineCount, 'nominee')} in {plural(parsed.blocks.filter((b) => b.lines.length).length, 'category', 'categories')}
            {newCount ? ` · ${newCount} new categor${newCount === 1 ? 'y' : 'ies'} to create (you can review ${newCount === 1 ? 'it' : 'them'})` : ''}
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

/** Header for a pasted category that doesn't exist yet: editable name and points, and whether to create it. */
function NewCategoryCard({ cat, onChange }: { cat: NewCat; onChange: (patch: Partial<NewCat>) => void }) {
  const t = useTheme();
  return (
    <Card style={{ borderColor: t.warning, borderWidth: 1 }}>
      <Pressable
        onPress={() => onChange({ create: !cat.create })}
        style={styles.row}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: cat.create }}
      >
        <Text style={{ fontSize: 18, color: t.accent }}>{cat.create ? '☑' : '☐'}</Text>
        <Body style={{ flex: 1, fontWeight: '600' }}>New category: create “{cat.header}”</Body>
      </Pressable>
      {cat.create ? (
        <View style={[styles.row, { alignItems: 'flex-end' }]}>
          <View style={{ flex: 1 }}>
            <Field label="Name" value={cat.name} onChangeText={(name) => onChange({ name })} />
          </View>
          <View style={{ width: 84 }}>
            <Field label="Points" value={cat.weight} onChangeText={(weight) => onChange({ weight })} keyboardType="decimal-pad" />
          </View>
        </View>
      ) : (
        <Body muted style={{ fontSize: 13 }}>This category and its nominees will be skipped.</Body>
      )}
      {cat.create && (!cat.name.trim() || !validWeight(cat.weight)) ? (
        <Text style={{ color: t.danger }}>Enter a name and a points value to create this category.</Text>
      ) : null}
    </Card>
  );
}
