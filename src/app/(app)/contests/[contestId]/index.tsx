import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Heading, Loading, Pill, Poster, Screen, styles, useTheme } from '@/components/ui';
import { useCanManageContest, useContest, useContestMovies, useMyWatchLogs, useToggleWatched } from '@/lib/api';
import { formatPoints } from '@/lib/format';

type Filter = 'all' | 'unseen' | 'seen';

/** The everyday screen: tap a movie's check to log that you've seen it. */
export default function ContestChecklist() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const t = useTheme();
  const contest = useContest(contestId);
  const movies = useContestMovies(contestId);
  const watches = useMyWatchLogs();
  const toggle = useToggleWatched();
  const canManage = useCanManageContest(contest.data);
  const [filter, setFilter] = useState<Filter>('all');

  const seen = useMemo(() => new Set(watches.data?.map((w) => w.movie_id)), [watches.data]);
  const total = movies.data?.reduce((s, m) => s + m.points, 0) ?? 0;
  const mine = movies.data?.reduce((s, m) => s + (seen.has(m.movie_id) ? m.points : 0), 0) ?? 0;
  const seenCount = movies.data?.filter((m) => seen.has(m.movie_id)).length ?? 0;
  const visible = movies.data?.filter((m) => filter === 'all' || (filter === 'seen') === seen.has(m.movie_id));

  if (contest.isLoading) return <Loading />;
  if (!contest.data) return <Screen><ErrorText error={contest.error ?? 'Contest not found'} /></Screen>;

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: contest.data.name,
          headerRight: canManage
            ? () => <Button title="Manage" variant="ghost" small onPress={() => router.push({ pathname: '/contests/[contestId]/manage', params: { contestId } })} />
            : undefined,
        }}
      />
      <Card>
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <View>
            <Text style={{ color: t.accent, fontSize: 32, fontWeight: '800' }}>{formatPoints(mine)}</Text>
            <Body muted>of {formatPoints(total)} points · {seenCount}/{movies.data?.length ?? 0} movies</Body>
          </View>
          <Button
            title="Leaderboard"
            variant="secondary"
            small
            onPress={() => router.push({ pathname: '/contests/[contestId]/leaderboard', params: { contestId } })}
          />
        </View>
      </Card>
      <Body muted>{contest.data.description}</Body>

      <View style={[styles.row, { gap: 8 }]}>
        {(['all', 'unseen', 'seen'] as Filter[]).map((f) => (
          <Pill key={f} label={f[0].toUpperCase() + f.slice(1)} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>

      {movies.isLoading ? <Loading /> : null}
      <ErrorText error={movies.error ?? toggle.error} />
      {movies.data?.length === 0 ? <Empty>No movies in this contest yet.</Empty> : null}
      <View style={{ gap: 8 }}>
        {visible?.map((m) => {
          const isSeen = seen.has(m.movie_id);
          return (
            <Card key={m.contest_movie_id} style={{ padding: 10 }}>
              <View style={styles.row}>
                <Pressable
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                  onPress={() => router.push({ pathname: '/movies/[movieId]', params: { movieId: m.movie_id } })}
                >
                  <Poster path={m.movie.poster_path} size={40} />
                  <View style={{ flex: 1 }}>
                    <Heading>{m.movie.title}</Heading>
                    <Body muted style={{ fontSize: 13 }}>
                      {m.movie.release_year ?? ''}
                      {m.nomination_count ? ` · ${m.nomination_count} nomination${m.nomination_count === 1 ? '' : 's'}` : ''}
                    </Body>
                    {m.sources.length ? <Body muted style={{ fontSize: 12 }}>{m.sources.join(' · ')}</Body> : null}
                  </View>
                  <Text style={{ color: t.text, fontWeight: '800', fontSize: 18 }}>{formatPoints(m.points)}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isSeen }}
                  accessibilityLabel={`Seen ${m.movie.title}`}
                  hitSlop={8}
                  onPress={() => toggle.mutate({ movieId: m.movie_id, watched: !isSeen })}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    borderWidth: 2,
                    borderColor: isSeen ? t.accent : t.border,
                    backgroundColor: isSeen ? t.accent : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isSeen ? <Text style={{ color: t.accentText, fontSize: 20, fontWeight: '900' }}>✓</Text> : null}
                </Pressable>
              </View>
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}
