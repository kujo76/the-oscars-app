import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Body, Button, ErrorText, Field, Screen } from '@/components/ui';
import { useCreateContest } from '@/lib/api';

export default function NewContest() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const create = useCreateContest();

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Create contest' }} />
      <Field label="Name" value={name} onChangeText={setName} placeholder="2027 Oscar Challenge" />
      <Field
        label="Description"
        value={description}
        onChangeText={setDescription}
        multiline
        placeholder="Each nominated movie is worth points based on its nominations."
      />
      <Body muted>Next you'll add movies and categories.</Body>
      <ErrorText error={create.error} />
      <Button
        title="Create contest"
        disabled={!name.trim() || !description.trim()}
        loading={create.isPending}
        onPress={() =>
          create.mutate(
            { groupId, name, description },
            { onSuccess: (c) => router.replace({ pathname: '/contests/[contestId]/manage', params: { contestId: c.id } }) },
          )
        }
      />
    </Screen>
  );
}
