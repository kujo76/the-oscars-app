import { useState } from 'react';
import { View } from 'react-native';
import { Body, Card, Empty, ErrorText, Field, Loading, Poster, styles } from '@/components/ui';
import { useTmdbSearch } from '@/lib/api';
import type { TmdbResult } from '@/lib/types';
import { useDebounced } from '@/lib/useDebounced';

/**
 * Search TMDB and pick a movie. `note` labels a result (e.g. "already added"); results with
 * `disabled` set can't be picked. The search clears after a pick.
 */
export function MovieSearch({
  label,
  placeholder = 'Search movies, e.g. Oppenheimer',
  onPick,
  note,
  disabled,
  error,
}: {
  label?: string;
  placeholder?: string;
  onPick: (m: TmdbResult, clear: () => void) => void;
  note?: (m: TmdbResult) => string | null;
  disabled?: (m: TmdbResult) => boolean;
  error?: unknown;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 350);
  const search = useTmdbSearch(debounced);
  const clear = () => setQuery('');

  return (
    <View style={{ gap: 6 }}>
      <Field label={label} value={query} onChangeText={setQuery} placeholder={placeholder} autoCorrect={false} />
      {search.isFetching ? <Loading /> : null}
      <ErrorText error={search.error ?? error} />
      {query && search.data?.length === 0 && debounced.length >= 2 && !search.isFetching ? <Empty>No matches.</Empty> : null}
      {query && search.data ? (
        <View style={{ gap: 6 }}>
          {search.data.map((r) => {
            const off = disabled?.(r) ?? false;
            const n = note?.(r);
            return (
              <Card key={r.tmdb_id} onPress={off ? undefined : () => onPick(r, clear)} style={{ padding: 8, opacity: off ? 0.5 : 1 }}>
                <View style={styles.row}>
                  <Poster path={r.poster_path} size={36} />
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontWeight: '600' }}>{r.title}</Body>
                    <Body muted style={{ fontSize: 13 }}>
                      {r.release_year ?? 'Unknown year'}
                      {n ? ` · ${n}` : ''}
                    </Body>
                  </View>
                </View>
              </Card>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export const movieLabel = (m: { title: string; release_year: number | null }) =>
  `${m.title}${m.release_year ? ` (${m.release_year})` : ''}`;
