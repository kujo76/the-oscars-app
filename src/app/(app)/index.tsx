import { router, Stack } from 'expo-router';
import { View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Heading, Loading, Screen } from '@/components/ui';
import { useMyGroups } from '@/lib/api';
import { signOut } from '@/lib/auth';

export default function Home() {
  const groups = useMyGroups();
  return (
    <Screen>
      <Stack.Screen
        options={{ headerRight: () => <Button title="Sign out" variant="ghost" small onPress={() => signOut()} /> }}
      />
      <Heading right={<Button title="Create group" small onPress={() => router.push('/groups/new')} />}>Your groups</Heading>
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
