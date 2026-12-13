import { router, Stack } from 'expo-router';
import { Text, View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Heading, Loading, Screen, styles } from '@/components/ui';
import { useIsAppAdmin, useViewingAs } from '@/lib/admin';
import { useMyBuckets, useMyDrops, useMyGroups } from '@/lib/api';
import { signOut } from '@/lib/auth';
import { THEME_ORDER, THEMES } from '@/lib/themes';
import type { Novelty } from '@/lib/types';

/** Home: your themes (each opens its section of drops and buckets), then your groups. */
export default function Home() {
  const groups = useMyGroups();
  const isAdmin = useIsAppAdmin();
  const viewingAs = useViewingAs();

  return (
    <Screen>
      <Stack.Screen
        options={{
          // While viewing as someone, the bar at the top is the way out instead.
          headerRight: viewingAs
            ? undefined
            : () => (
                <View style={styles.row}>
                  {isAdmin ? <Button title="People" variant="ghost" small onPress={() => router.push('/admin')} /> : null}
                  <Button title="Sign out" variant="ghost" small onPress={() => signOut()} />
                </View>
              ),
        }}
      />

      <Heading right={<Button title="Create a bucket" small onPress={() => router.push('/buckets/new')} />}>Your themes</Heading>
      <View style={{ gap: 10 }}>
        {THEME_ORDER.map((theme) => (
          <ThemeCard key={theme} theme={theme} />
        ))}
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

function ThemeCard({ theme }: { theme: Novelty }) {
  const info = THEMES[theme];
  const drops = useMyDrops(theme);
  const buckets = useMyBuckets();
  const bucketCount = buckets.data?.filter((b) => b.novelty === theme).length;
  const stats = [
    drops.data ? `${drops.data.length} ${info.drop}` : null,
    bucketCount != null ? `${bucketCount} bucket${bucketCount === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  return (
    <Card onPress={() => router.push({ pathname: '/themes/[theme]', params: { theme } })}>
      <View style={styles.row}>
        <Text style={{ fontSize: 28 }}>{info.icon}</Text>
        <View style={{ flex: 1 }}>
          <Heading>{info.title}</Heading>
          <Body muted style={{ fontSize: 13 }}>{stats.join(' · ') || info.blurb}</Body>
        </View>
        <Text style={{ fontSize: 22, opacity: 0.4 }}>›</Text>
      </View>
    </Card>
  );
}
