import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Body, Button, ErrorText, Field, Heading, Screen, styles, useTheme } from '@/components/ui';
import { useCreateBucket, useGroup } from '@/lib/api';
import type { Novelty } from '@/lib/types';

const NOVELTIES: { value: Novelty; icon: string; title: string; blurb: string }[] = [
  { value: 'movie', icon: '🎬', title: 'Movies', blurb: 'Search films and check them off as you see them.' },
  { value: 'custom', icon: '📝', title: 'Custom', blurb: 'Anything else: places, experiences, restaurants, goals.' },
];

/**
 * Create a bucket. On its own it's a personal list (choose a novelty and name it); opened
 * from a group (?groupId=) it's that group's contest: a movie bucket with scoring on.
 */
export default function NewBucket() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const t = useTheme();
  const group = useGroup(groupId ?? '');
  const create = useCreateBucket();
  const [novelty, setNovelty] = useState<Novelty>('movie');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triedSubmit, setTriedSubmit] = useState(false);
  const isContest = !!groupId;
  const missing = [!name.trim() && 'name', isContest && !description.trim() && 'description'].filter(Boolean);

  const submit = () => {
    setTriedSubmit(true);
    if (missing.length) return;
    create.mutate(
      { name, description, novelty: isContest ? 'movie' : novelty, groupId },
      {
        onSuccess: (b) =>
          router.replace(
            isContest
              ? { pathname: '/buckets/[bucketId]/manage', params: { bucketId: b.id } }
              : { pathname: '/buckets/[bucketId]', params: { bucketId: b.id } },
          ),
      },
    );
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: isContest ? 'Create contest' : 'Create a bucket' }} />
      {isContest ? (
        <Body muted>A contest for {group.data?.name ?? 'your group'}. Next you'll add movies and categories.</Body>
      ) : (
        <>
          <Heading>What kind of bucket?</Heading>
          <View style={{ gap: 8 }}>
            {NOVELTIES.map((n) => {
              const active = novelty === n.value;
              return (
                <Pressable
                  key={n.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => setNovelty(n.value)}
                  style={[
                    styles.card,
                    styles.row,
                    { backgroundColor: t.card, borderColor: active ? t.accent : t.border, borderWidth: active ? 2 : 1 },
                  ]}
                >
                  <Text style={{ fontSize: 28 }}>{n.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Body style={{ fontWeight: '700' }}>{n.title}</Body>
                    <Body muted style={{ fontSize: 14 }}>{n.blurb}</Body>
                  </View>
                  <Text style={{ color: active ? t.accent : t.border, fontSize: 20 }}>{active ? '◉' : '○'}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
      <Field
        label="Name (required)"
        value={name}
        onChangeText={setName}
        placeholder={isContest ? '2027 Oscar Challenge' : novelty === 'movie' ? 'Films to see before I die' : 'Restaurants to try'}
      />
      <Field
        label={isContest ? 'Description (required)' : 'Description (optional)'}
        value={description}
        onChangeText={setDescription}
        multiline
        placeholder={isContest ? 'Each nominated movie is worth points based on its nominations.' : ''}
      />
      {triedSubmit && missing.length ? <ErrorText error={`Please add a ${missing.join(' and ')}.`} /> : null}
      <ErrorText error={create.error} />
      <Button title={isContest ? 'Create contest' : 'Create bucket'} loading={create.isPending} onPress={submit} />
    </Screen>
  );
}
