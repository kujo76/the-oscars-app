import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Body, Button, ErrorText, Field, Screen } from '@/components/ui';
import { useCreateContest } from '@/lib/api';

export default function NewContest() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triedSubmit, setTriedSubmit] = useState(false);
  const missing = [!name.trim() && 'name', !description.trim() && 'description'].filter(Boolean);
  const create = useCreateContest();

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Create contest' }} />
      <Field label="Name (required)" value={name} onChangeText={setName} placeholder="2027 Oscar Challenge" />
      <Field
        label="Description (required)"
        value={description}
        onChangeText={setDescription}
        multiline
        placeholder="Each nominated movie is worth points based on its nominations."
      />
      <Body muted>Next you'll add movies and categories.</Body>
      {triedSubmit && missing.length ? <ErrorText error={`Please add a ${missing.join(' and ')}.`} /> : null}
      <ErrorText error={create.error} />
      <Button
        title="Create contest"
        loading={create.isPending}
        onPress={() => {
          setTriedSubmit(true);
          if (missing.length) return;
          create.mutate(
            { groupId, name, description },
            { onSuccess: (c) => router.replace({ pathname: '/contests/[contestId]/manage', params: { contestId: c.id } }) },
          );
        }}
      />
    </Screen>
  );
}
