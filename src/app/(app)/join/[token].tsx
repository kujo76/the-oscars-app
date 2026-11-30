import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Body, Button, ErrorText, Loading, Screen } from '@/components/ui';
import { useJoinGroup } from '@/lib/api';

/** Invite / join-code landing page. Signed-out visitors are sent through login and back here. */
export default function Join() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const join = useJoinGroup();
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !token) return;
    started.current = true;
    join.mutate(token, {
      onSuccess: (groupId) => router.replace({ pathname: '/groups/[groupId]', params: { groupId } }),
    });
  }, [token, join]);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Join group' }} />
      {join.isError ? (
        <>
          <ErrorText error={join.error} />
          <Body muted>Ask the group owner for a new invite link.</Body>
          <Button title="Go home" variant="secondary" onPress={() => router.replace('/')} />
        </>
      ) : (
        <Loading />
      )}
    </Screen>
  );
}
