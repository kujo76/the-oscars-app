import { Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { Text, View } from 'react-native';
import { Body, Card, Empty, ErrorText, Loading, Screen, styles, useTheme } from '@/components/ui';
import { useContest, useLeaderboard } from '@/lib/api';
import { useUserId } from '@/lib/auth';
import { formatPoints } from '@/lib/format';

export default function Leaderboard() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const t = useTheme();
  const userId = useUserId();
  const contest = useContest(contestId);
  const board = useLeaderboard(contestId);

  return (
    <Screen>
      <Stack.Screen options={{ title: contest.data ? `${contest.data.name} · Leaderboard` : 'Leaderboard' }} />
      {board.isLoading ? <Loading /> : null}
      <ErrorText error={board.error} />
      {board.data?.length === 0 ? <Empty>No one has joined yet.</Empty> : null}
      <View style={{ gap: 8 }}>
        {board.data?.map((r) => (
          <Card key={r.user_id} style={r.user_id === userId ? { borderColor: t.accent, borderWidth: 2 } : undefined}>
            <View style={styles.row}>
              <Text style={{ width: 32, fontSize: 18, fontWeight: '800', color: r.rank <= 3 ? t.accent : t.muted }}>{r.rank}</Text>
              {r.avatar_url ? (
                <Image source={{ uri: r.avatar_url }} style={{ width: 32, height: 32, borderRadius: 16 }} />
              ) : (
                <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: t.border }} />
              )}
              <View style={{ flex: 1 }}>
                <Body style={{ fontWeight: '600' }}>{r.display_name}</Body>
                <Body muted style={{ fontSize: 13 }}>{r.movies_seen} movies</Body>
              </View>
              <Text style={{ fontSize: 20, fontWeight: '800', color: t.text }}>{formatPoints(r.points)}</Text>
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
