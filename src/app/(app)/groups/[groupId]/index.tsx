import { router, Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Heading, Loading, Screen } from '@/components/ui';
import { useGroup, useGroupContests, useGroupMembers, useMyRole } from '@/lib/api';

export default function GroupHome() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const group = useGroup(groupId);
  const contests = useGroupContests(groupId);
  const members = useGroupMembers(groupId);
  const role = useMyRole(groupId);
  const isAdmin = role === 'owner' || role === 'admin';

  if (group.isLoading) return <Loading />;
  if (!group.data) return <Screen><ErrorText error={group.error ?? 'Group not found'} /></Screen>;

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: group.data.name,
          headerRight: isAdmin
            ? () => <Button title="Admin" variant="ghost" small onPress={() => router.push({ pathname: '/groups/[groupId]/admin', params: { groupId } })} />
            : undefined,
        }}
      />
      <Body muted>{group.data.description}</Body>
      <Body muted style={{ fontSize: 13 }}>{members.data ? `${members.data.length} member${members.data.length === 1 ? '' : 's'}` : '…'}</Body>

      <Heading
        right={
          <Button title="Create contest" small onPress={() => router.push({ pathname: '/contests/new', params: { groupId } })} />
        }
      >
        Contests
      </Heading>
      {contests.isLoading ? <Loading /> : null}
      <ErrorText error={contests.error} />
      {contests.data?.length === 0 ? <Empty>No contests yet.</Empty> : null}
      <View style={{ gap: 10 }}>
        {contests.data?.map((c) => (
          <Card key={c.id} onPress={() => router.push({ pathname: '/contests/[contestId]', params: { contestId: c.id } })}>
            <Heading>{c.name}</Heading>
            <Body muted>{c.description}</Body>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
