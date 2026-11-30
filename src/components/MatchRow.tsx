import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTmdbSearch } from '@/lib/api';
import type { TmdbResult } from '@/lib/types';
import { Body, Card, Field, Poster, styles, useTheme } from './ui';

export type MatchChoice = { title: string; release_year: number | null; poster_path: string | null };

/**
 * One line of a pasted list: what was typed, the film it resolved to, a status chip,
 * an include toggle, and (on tap) alternative TMDB matches to pick from.
 */
export function MatchRow({
  source,
  label,
  chosen,
  status,
  alternatives,
  included,
  onToggle,
  onChoose,
  extra,
}: {
  source: string;
  label?: string | null;
  chosen: MatchChoice | null;
  status: { text: string; tone: 'ok' | 'warn' | 'muted' };
  alternatives: TmdbResult[];
  included: boolean;
  onToggle: () => void;
  onChoose: (m: TmdbResult) => void;
  extra?: ReactNode;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(query), 350);
    return () => clearTimeout(id);
  }, [query]);
  const search = useTmdbSearch(open ? debounced : '');
  const options = debounced.trim().length >= 2 ? (search.data ?? []).slice(0, 8) : alternatives;
  const tone = { ok: t.success, warn: t.danger, muted: t.muted }[status.tone];

  return (
    <Card style={{ padding: 10, opacity: included ? 1 : 0.55 }}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: included }}
          accessibilityLabel={`Include ${source}`}
          onPress={onToggle}
          hitSlop={8}
          disabled={!chosen}
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: included ? t.accent : t.border,
            backgroundColor: included ? t.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {included ? <Text style={{ color: t.accentText, fontWeight: '900' }}>✓</Text> : null}
        </Pressable>
        <Pressable style={[styles.row, { flex: 1 }]} onPress={() => setOpen((o) => !o)}>
          <Poster path={chosen?.poster_path} size={32} />
          <View style={{ flex: 1 }}>
            <Body style={{ fontWeight: '600' }}>
              {chosen ? `${chosen.title}${chosen.release_year ? ` (${chosen.release_year})` : ''}` : source}
            </Body>
            {label ? <Body muted style={{ fontSize: 13 }}>{label}</Body> : null}
            {chosen && chosen.title !== source && !label ? <Body muted style={{ fontSize: 13 }}>from “{source}”</Body> : null}
            <Text style={{ color: tone, fontSize: 12, fontWeight: '600' }}>
              {status.text}
              {` · tap to ${open ? 'hide' : 'change'}`}
            </Text>
          </View>
        </Pressable>
        {extra}
      </View>
      {open ? (
        <View style={{ gap: 4, marginTop: 6, paddingLeft: 36 }}>
          <Field value={query} onChangeText={setQuery} placeholder="Search for a different title…" autoCorrect={false} />
          {search.isFetching ? <Body muted style={{ fontSize: 13 }}>Searching…</Body> : null}
          {options.map((m) => (
            <Pressable
              key={m.tmdb_id}
              onPress={() => {
                onChoose(m);
                setOpen(false);
                setQuery('');
              }}
              style={({ pressed }) => [styles.row, { paddingVertical: 4, opacity: pressed ? 0.6 : 1 }]}
            >
              <Poster path={m.poster_path} size={24} />
              <Body style={{ flex: 1, fontSize: 14 }}>
                {m.title} {m.release_year ? `(${m.release_year})` : ''}
              </Body>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
