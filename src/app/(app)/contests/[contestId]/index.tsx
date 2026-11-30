import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Heading, Loading, Pill, Poster, Screen, styles, useTheme } from '@/components/ui';
import {
  useCanManageContest,
  useCategories,
  useContest,
  useContestMovies,
  useGroup,
  useMyWatchLogs,
  useNominations,
  useToggleWatched,
} from '@/lib/api';
import { formatPoints } from '@/lib/format';
import { storage } from '@/lib/storage';
import type { ContestMovie } from '@/lib/types';

type Filter = 'all' | 'unseen' | 'seen';
type View_ = 'points' | 'category';

const VIEW_KEY = 'contest-view';

function readView(): View_ {
  try {
    return storage?.getItem(VIEW_KEY) === 'category' ? 'category' : 'points';
  } catch {
    return 'points';
  }
}

function saveView(v: View_) {
  try {
    storage?.setItem(VIEW_KEY, v);
  } catch {
    // Remembering the view is a convenience; ignore storage failures.
  }
}

/** The everyday screen: tap a movie's check to log that you've seen it. */
export default function ContestChecklist() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const t = useTheme();
  const contest = useContest(contestId);
  const movies = useContestMovies(contestId);
  const categories = useCategories(contestId);
  const nominations = useNominations(contestId);
  const watches = useMyWatchLogs();
  const toggle = useToggleWatched();
  const canManage = useCanManageContest(contest.data);
  const group = useGroup(contest.data?.group_id ?? '');
  const navigation = useNavigation();
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<View_>(readView);

  const seen = useMemo(() => new Set(watches.data?.map((w) => w.movie_id)), [watches.data]);
  const total = movies.data?.reduce((s, m) => s + m.points, 0) ?? 0;
  const mine = movies.data?.reduce((s, m) => s + (seen.has(m.movie_id) ? m.points : 0), 0) ?? 0;
  const seenCount = movies.data?.filter((m) => seen.has(m.movie_id)).length ?? 0;
  const matchesFilter = (m: ContestMovie) => filter === 'all' || (filter === 'seen') === seen.has(m.movie_id);

  if (contest.isLoading) return <Loading />;
  if (!contest.data) return <Screen><ErrorText error={contest.error ?? 'Contest not found'} /></Screen>;

  const onToggle = (m: ContestMovie) => toggle.mutate({ movieId: m.movie_id, watched: !seen.has(m.movie_id) });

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
      <Pressable
        accessibilityRole="link"
        onPress={() => {
          // Back to the group if we came from it; otherwise swap this screen for the group's, so the
          // stack reads Home → Group rather than Contest → Group.
          const state = navigation.getState();
          const prev = state?.routes[state.index - 1];
          const groupId = contest.data!.group_id;
          if (prev?.name === 'groups/[groupId]/index' && (prev.params as { groupId?: string })?.groupId === groupId) router.back();
          else router.replace({ pathname: '/groups/[groupId]', params: { groupId } });
        }}
        hitSlop={6}
      >
        <Text style={{ color: t.accent, fontWeight: '600' }}>‹ {group.data?.name ?? 'Group'} · all contests</Text>
      </Pressable>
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

      <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>
        {(
          [
            ['points', 'By points'],
            ['category', 'By category'],
          ] as const
        ).map(([v, label]) => (
          <Pill
            key={v}
            label={label}
            active={view === v}
            onPress={() => {
              setView(v);
              saveView(v);
            }}
          />
        ))}
        <View style={{ width: 1, height: 24, backgroundColor: t.border, marginHorizontal: 4 }} />
        {(['all', 'unseen', 'seen'] as Filter[]).map((f) => (
          <Pill key={f} label={f[0].toUpperCase() + f.slice(1)} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>

      {movies.isLoading ? <Loading /> : null}
      <ErrorText error={movies.error ?? toggle.error ?? categories.error ?? nominations.error} />
      {movies.data?.length === 0 ? <Empty>No movies in this contest yet.</Empty> : null}

      {view === 'points' ? (
        <View style={{ gap: 8 }}>
          {movies.data?.filter(matchesFilter).map((m) => (
            <MovieRow
              key={m.contest_movie_id}
              movie={m}
              seen={seen.has(m.movie_id)}
              onToggle={() => onToggle(m)}
              detail={[
                m.movie.release_year,
                m.nomination_count ? `${m.nomination_count} nomination${m.nomination_count === 1 ? '' : 's'}` : null,
              ]}
            />
          ))}
        </View>
      ) : (
        <ByCategory
          movies={movies.data ?? []}
          categories={categories.data ?? []}
          nominations={nominations.data ?? []}
          extraPoints={contest.data.extra_points}
          seen={seen}
          matchesFilter={matchesFilter}
          onToggle={onToggle}
          loading={categories.isLoading || nominations.isLoading}
        />
      )}
    </Screen>
  );
}

function ByCategory({
  movies,
  categories,
  nominations,
  extraPoints,
  seen,
  matchesFilter,
  onToggle,
  loading,
}: {
  movies: ContestMovie[];
  categories: ReturnType<typeof useCategories>['data'] & object;
  nominations: ReturnType<typeof useNominations>['data'] & object;
  extraPoints: number;
  seen: Set<string>;
  matchesFilter: (m: ContestMovie) => boolean;
  onToggle: (m: ContestMovie) => void;
  loading: boolean;
}) {
  const t = useTheme();
  if (loading) return <Loading />;

  const byId = new Map(movies.map((m) => [m.contest_movie_id, m]));
  const sections = categories.map((c) => ({
    key: c.id,
    title: c.name,
    each: c.weight,
    entries: nominations
      .filter((n) => n.category_id === c.id && byId.has(n.contest_movie_id))
      .map((n) => ({ key: n.id, movie: byId.get(n.contest_movie_id)!, label: n.nominee_label }))
      .sort((a, b) => a.movie.movie.title.localeCompare(b.movie.movie.title) || (a.label ?? '').localeCompare(b.label ?? '')),
  }));
  const others = movies
    .filter((m) => m.nomination_count === 0)
    .sort((a, b) => a.movie.title.localeCompare(b.movie.title))
    .map((m) => ({ key: m.contest_movie_id, movie: m, label: null as string | null }));
  if (others.length) sections.push({ key: 'others', title: 'Other movies', each: extraPoints, entries: others });

  const visible = sections
    .map((s) => ({ ...s, shown: s.entries.filter((e) => matchesFilter(e.movie)) }))
    .filter((s) => s.shown.length > 0);

  if (!visible.length) {
    return <Empty>{sections.length ? 'Nothing here with this filter.' : 'No categories in this contest yet.'}</Empty>;
  }

  return (
    <View style={{ gap: 20 }}>
      {visible.map((s) => {
        const seenHere = new Set(s.entries.filter((e) => seen.has(e.movie.movie_id)).map((e) => e.movie.movie_id));
        const filmsHere = new Set(s.entries.map((e) => e.movie.movie_id));
        return (
          <View key={s.key} style={{ gap: 8 }}>
            <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'baseline' }]}>
              <Heading>
                {s.title} <Text style={{ color: t.muted, fontSize: 14, fontWeight: '600' }}>· {formatPoints(s.each)} pts each</Text>
              </Heading>
              <Body muted style={{ fontSize: 13 }}>
                {seenHere.size} of {filmsHere.size} seen
              </Body>
            </View>
            {s.shown.map((e) => (
              <MovieRow
                key={e.key}
                movie={e.movie}
                seen={seen.has(e.movie.movie_id)}
                onToggle={() => onToggle(e.movie)}
                detail={[e.label]}
                compact
              />
            ))}
          </View>
        );
      })}
    </View>
  );
}

/** A movie with its total points and the one-tap "seen" check. Tapping the movie opens its page. */
function MovieRow({
  movie: m,
  seen,
  onToggle,
  detail,
  compact,
}: {
  movie: ContestMovie;
  seen: boolean;
  onToggle: () => void;
  detail: (string | number | null | undefined)[];
  compact?: boolean;
}) {
  const t = useTheme();
  const sub = detail.filter((d) => d != null && d !== '').join(' · ');
  return (
    <Card style={{ padding: compact ? 8 : 10 }}>
      <View style={styles.row}>
        <Pressable
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          onPress={() => router.push({ pathname: '/movies/[movieId]', params: { movieId: m.movie_id } })}
        >
          <Poster path={m.movie.poster_path} size={compact ? 32 : 40} />
          <View style={{ flex: 1 }}>
            <Heading>{m.movie.title}</Heading>
            {sub ? <Body muted style={{ fontSize: 13 }}>{sub}</Body> : null}
            {!compact && m.sources.length ? <Body muted style={{ fontSize: 12 }}>{m.sources.join(' · ')}</Body> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: t.text, fontWeight: '800', fontSize: compact ? 16 : 18 }}>{formatPoints(m.points)}</Text>
            {compact ? <Text style={{ color: t.muted, fontSize: 11 }}>total</Text> : null}
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: seen }}
          accessibilityLabel={`Seen ${m.movie.title}`}
          hitSlop={8}
          onPress={onToggle}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            borderWidth: 2,
            borderColor: seen ? t.accent : t.border,
            backgroundColor: seen ? t.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {seen ? <Text style={{ color: t.accentText, fontSize: 20, fontWeight: '900' }}>✓</Text> : null}
        </Pressable>
      </View>
    </Card>
  );
}
