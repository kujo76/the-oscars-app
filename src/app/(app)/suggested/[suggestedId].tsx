import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { Body, Button, Card, ErrorText, Heading, Poster, Screen, styles, useTheme } from '@/components/ui';
import { useMyDrops, useStartSuggestedBucket } from '@/lib/api';
import { suggestedById } from '@/lib/suggested';

/** Preview a ready-made bucket (with what you've already seen) and add your own copy. */
export default function SuggestedBucketScreen() {
  const { suggestedId } = useLocalSearchParams<{ suggestedId: string }>();
  const t = useTheme();
  const s = suggestedById(suggestedId);
  const drops = useMyDrops(s?.novelty ?? 'movie');
  const start = useStartSuggestedBucket();
  const seen = useMemo(() => new Set(drops.data?.map((d) => d.item.tmdb_id)), [drops.data]);

  if (!s) return <Screen><ErrorText error="This bucket isn't available." /></Screen>;
  const count = s.movies.filter((m) => seen.has(m.tmdb_id)).length;
  // Newest first, like a list of winners usually reads.
  const movies = [...s.movies].reverse();

  return (
    <Screen>
      <Stack.Screen options={{ title: s.name }} />
      <Body muted>{s.description}</Body>
      <Card>
        <Text style={{ color: t.accent, fontSize: 28, fontWeight: '800' }}>
          {count} <Text style={{ color: t.muted, fontSize: 18, fontWeight: '600' }}>of {s.movies.length} already seen</Text>
        </Text>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: t.border, overflow: 'hidden' }}>
          <View style={{ width: `${(count / s.movies.length) * 100}%`, height: '100%', backgroundColor: t.accent }} />
        </View>
      </Card>
      <Button
        title="Add to my buckets"
        loading={start.isPending}
        onPress={() =>
          start.mutate(s, {
            onSuccess: (b) => router.replace({ pathname: '/buckets/[bucketId]', params: { bucketId: b.id } }),
          })
        }
      />
      <ErrorText error={start.error} />
      <Body muted style={{ fontSize: 13 }}>You get your own copy: add or remove movies, rename it, or share it later.</Body>

      <Heading>In this bucket</Heading>
      <View style={{ gap: 8 }}>
        {movies.map((m) => {
          const isSeen = seen.has(m.tmdb_id);
          return (
            <Card key={m.tmdb_id} style={{ padding: 10 }}>
              <View style={styles.row}>
                <Poster path={m.poster_path} size={40} />
                <View style={{ flex: 1 }}>
                  <Heading>{m.title}</Heading>
                  <Body muted style={{ fontSize: 13 }}>
                    {[m.release_year, m.ceremony ? `${ordinal(m.ceremony)} Academy Awards` : null].filter(Boolean).join(' · ')}
                  </Body>
                </View>
                {isSeen ? <Text style={{ color: t.accent, fontWeight: '800' }}>✓ Seen</Text> : null}
              </View>
            </Card>
          );
        })}
      </View>
      <Body muted style={{ fontSize: 12 }}>Source: {s.source}.</Body>
    </Screen>
  );
}

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
