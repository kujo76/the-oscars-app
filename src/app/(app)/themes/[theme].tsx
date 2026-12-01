import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BucketCard } from '@/components/BucketCard';
import { MovieSearch, movieLabel } from '@/components/MovieSearch';
import { Body, Button, Card, ConfirmDialog, Empty, ErrorText, Heading, Loading, Pill, Poster, Screen, styles, useTheme } from '@/components/ui';
import { type Drop, useDropMovie, useMyActivity, useMyBuckets, useMyDrops } from '@/lib/api';
import { SUGGESTED } from '@/lib/suggested';
import { isTheme, THEMES } from '@/lib/themes';
import type { Novelty, TmdbResult } from '@/lib/types';

type Tab = 'drops' | 'buckets' | 'popular';
const TABS: [Tab, string][] = [
  ['drops', 'Your drops'],
  ['buckets', 'Your buckets'],
  ['popular', 'Popular buckets'],
];

/** A theme's section: everything you've checked off (drops), your buckets, and ready-made buckets. */
export default function ThemeScreen() {
  const params = useLocalSearchParams<{ theme: string; tab?: string }>();
  const theme: Novelty = isTheme(params.theme) ? params.theme : 'movie';
  const tab: Tab = params.tab === 'buckets' || params.tab === 'popular' ? params.tab : 'drops';
  const info = THEMES[theme];

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: `${info.icon} ${info.title}`,
          headerRight: () => (
            <Button
              title="Create a bucket"
              variant="ghost"
              small
              onPress={() => router.push({ pathname: '/buckets/new', params: { theme } })}
            />
          ),
        }}
      />
      <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>
        {TABS.map(([value, label]) => (
          <Pill key={value} label={label} active={tab === value} onPress={() => router.setParams({ tab: value })} />
        ))}
      </View>
      {tab === 'drops' ? <DropsTab theme={theme} /> : tab === 'buckets' ? <BucketsTab theme={theme} /> : <PopularTab theme={theme} />}
    </Screen>
  );
}

function DropsTab({ theme }: { theme: Novelty }) {
  const drops = useMyDrops(theme);
  const drop = useDropMovie();
  const [pending, setPending] = useState<{ movie: TmdbResult; clear: () => void } | null>(null);
  const dropped = useMemo(() => new Set(drops.data?.map((d) => d.item.tmdb_id)), [drops.data]);
  const count = drops.data?.length ?? 0;

  return (
    <>
      {theme === 'movie' ? (
        <>
          <MovieSearch
            placeholder="Drop a movie you've seen, e.g. Scream 3"
            onPick={(movie, clear) => setPending({ movie, clear })}
            disabled={(r) => dropped.has(r.tmdb_id)}
            note={(r) => (dropped.has(r.tmdb_id) ? '✓ already dropped' : null)}
            error={drop.error}
          />
          <ConfirmDialog
            visible={!!pending}
            title="Drop this movie?"
            message={pending ? `Mark ${movieLabel(pending.movie)} as seen? It counts in every bucket it's in, now or later.` : ''}
            confirmLabel="Drop"
            loading={drop.isPending}
            onCancel={() => setPending(null)}
            onConfirm={() =>
              pending && drop.mutate(pending.movie, { onSuccess: () => pending.clear(), onSettled: () => setPending(null) })
            }
          />
        </>
      ) : (
        <Body muted>Check off items in your {THEMES[theme].title.toLowerCase()} buckets and they gather here.</Body>
      )}

      {drops.isLoading ? <Loading /> : null}
      <ErrorText error={drops.error} />
      {drops.data ? (
        <Heading>
          {count} {count === 1 ? THEMES[theme].drop.replace(/s\b/, '') : THEMES[theme].drop}
        </Heading>
      ) : null}
      {drops.data?.length === 0 ? (
        <Empty>{theme === 'movie' ? 'Nothing dropped yet. Search above for a movie you’ve seen.' : 'Nothing done yet.'}</Empty>
      ) : null}
      <View style={{ gap: 8 }}>
        {drops.data?.map((d) => <DropRow key={d.id} drop={d} />)}
      </View>
    </>
  );
}

function DropRow({ drop: d }: { drop: Drop }) {
  const t = useTheme();
  const isMovie = d.item.novelty === 'movie';
  const buckets = d.item.bucket_items.map((bi) => bi.bucket?.name).filter(Boolean);
  const sub = [
    isMovie ? d.item.release_year : null,
    d.rating != null ? `★ ${d.rating}` : null,
    buckets.length ? `in ${buckets.join(', ')}` : isMovie ? 'not in a bucket yet' : null,
  ].filter((x) => x != null && x !== '');
  return (
    <Card style={{ padding: 10 }}>
      <Pressable
        disabled={!isMovie}
        style={styles.row}
        onPress={() => router.push({ pathname: '/movies/[movieId]', params: { movieId: d.item_id } })}
      >
        {isMovie ? <Poster path={d.item.poster_path} size={40} /> : <Text style={{ color: t.accent, fontSize: 20 }}>✓</Text>}
        <View style={{ flex: 1 }}>
          <Heading>{d.item.title}</Heading>
          {sub.length ? <Body muted style={{ fontSize: 13 }}>{sub.join(' · ')}</Body> : null}
        </View>
      </Pressable>
    </Card>
  );
}

function BucketsTab({ theme }: { theme: Novelty }) {
  const buckets = useMyBuckets();
  const activity = useMyActivity();
  const done = useMemo(() => new Set(activity.data?.map((a) => a.item_id)), [activity.data]);
  const mine = buckets.data?.filter((b) => b.novelty === theme);
  return (
    <>
      {buckets.isLoading ? <Loading /> : null}
      <ErrorText error={buckets.error} />
      {mine?.length === 0 ? (
        <>
          <Empty>No {THEMES[theme].title.toLowerCase()} buckets yet.</Empty>
          <Button title="Create a bucket" onPress={() => router.push({ pathname: '/buckets/new', params: { theme } })} />
          {theme === 'movie' ? (
            <Button title="Browse popular buckets" variant="secondary" onPress={() => router.setParams({ tab: 'popular' })} />
          ) : null}
        </>
      ) : null}
      <View style={{ gap: 10 }}>
        {mine?.map((b) => <BucketCard key={b.id} bucket={b} done={done} />)}
      </View>
    </>
  );
}

function PopularTab({ theme }: { theme: Novelty }) {
  const t = useTheme();
  const drops = useMyDrops(theme);
  const seen = useMemo(() => new Set(drops.data?.map((d) => d.item.tmdb_id)), [drops.data]);
  const list = SUGGESTED.filter((s) => s.novelty === theme);
  if (!list.length) return <Empty>Popular {THEMES[theme].title.toLowerCase()} buckets are coming soon.</Empty>;
  return (
    <>
      <Body muted>Ready-made buckets. Add one to your buckets to get your own copy you can change.</Body>
      <View style={{ gap: 10 }}>
        {list.map((s) => {
          const count = s.movies.filter((m) => seen.has(m.tmdb_id)).length;
          return (
            <Card key={s.id} onPress={() => router.push({ pathname: '/suggested/[suggestedId]', params: { suggestedId: s.id } })}>
              <View style={[styles.row, { gap: 4 }]}>
                {s.movies
                  .slice(-6)
                  .reverse()
                  .map((m) => (
                    <Poster key={m.tmdb_id} path={m.poster_path} size={40} />
                  ))}
              </View>
              <Heading>{s.name}</Heading>
              <Body muted style={{ fontSize: 14 }}>{s.description}</Body>
              <Text style={{ color: t.accent, fontWeight: '700' }}>
                {drops.data ? `You've seen ${count} of ${s.movies.length}` : `${s.movies.length} movies`}
              </Text>
            </Card>
          );
        })}
      </View>
    </>
  );
}
