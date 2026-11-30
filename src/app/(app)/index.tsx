import { router, Stack } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Heading, Loading, Screen, styles, useTheme } from '@/components/ui';
import { useMyActivity, useMyBuckets, useMyGroups } from '@/lib/api';
import { signOut } from '@/lib/auth';
import { doneWords } from '@/lib/format';

const ICON = { movie: '🎬', custom: '📝' } as const;

/** Home: your buckets (create one, or open one to fill it) and your groups. */
export default function Home() {
  const t = useTheme();
  const buckets = useMyBuckets();
  const groups = useMyGroups();
  const activity = useMyActivity();
  const done = useMemo(() => new Set(activity.data?.map((a) => a.item_id)), [activity.data]);

  return (
    <Screen>
      <Stack.Screen
        options={{ headerRight: () => <Button title="Sign out" variant="ghost" small onPress={() => signOut()} /> }}
      />

      <Heading right={<Button title="Create a bucket" small onPress={() => router.push('/buckets/new')} />}>Your buckets</Heading>
      {buckets.isLoading ? <Loading /> : null}
      <ErrorText error={buckets.error} />
      {buckets.data?.length === 0 ? (
        <Empty>No buckets yet. Create one for films to see, places to go, or anything else you want to check off.</Empty>
      ) : null}
      <View style={{ gap: 10 }}>
        {buckets.data?.map((b) => {
          const count = b.itemIds.filter((id) => done.has(id)).length;
          const pct = b.itemIds.length ? count / b.itemIds.length : 0;
          return (
            <Card key={b.id} onPress={() => router.push({ pathname: '/buckets/[bucketId]', params: { bucketId: b.id } })}>
              <View style={styles.row}>
                <Text style={{ fontSize: 24 }}>{ICON[b.novelty]}</Text>
                <View style={{ flex: 1, gap: 4 }}>
                  <Heading>{b.name}</Heading>
                  <Body muted style={{ fontSize: 13 }}>
                    {count} of {b.itemIds.length} {doneWords(b).done}
                  </Body>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: t.border, overflow: 'hidden' }}>
                    <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: t.accent }} />
                  </View>
                </View>
              </View>
            </Card>
          );
        })}
      </View>

      <View style={{ height: 8 }} />
      <Heading right={<Button title="Create group" small variant="secondary" onPress={() => router.push('/groups/new')} />}>
        Your groups
      </Heading>
      <Body muted style={{ fontSize: 13 }}>Groups run contests: shared buckets with points and a leaderboard.</Body>
      {groups.isLoading ? <Loading /> : null}
      <ErrorText error={groups.error} />
      {groups.data?.length === 0 ? (
        <Empty>You're not in any groups yet. Create one, or open an invite link from a friend.</Empty>
      ) : null}
      <View style={{ gap: 10 }}>
        {groups.data?.map((g) => (
          <Card key={g.id} onPress={() => router.push({ pathname: '/groups/[groupId]', params: { groupId: g.id } })}>
            <Heading>{g.name}</Heading>
            <Body muted>{g.description}</Body>
            {g.role !== 'member' ? <Body muted style={{ fontSize: 13 }}>{g.role === 'owner' ? 'Owner' : 'Admin'}</Body> : null}
          </Card>
        ))}
      </View>
    </Screen>
  );
}
