import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Body, Button, Card, Empty, ErrorText, Field, Heading, Loading, Screen, styles, useTheme } from '@/components/ui';
import { type Person, personStatus, useCreatePerson, usePeople } from '@/lib/admin';
import { normalizeTitle } from '@/lib/importParsing';

/** App admins: everyone in the app, and adding people who haven't signed up yet. */
export default function PeopleScreen() {
  const people = usePeople();
  const create = useCreatePerson();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [query, setQuery] = useState('');

  const q = normalizeTitle(query);
  const shown = people.data?.filter((p) => !q || normalizeTitle(`${p.display_name} ${p.email ?? ''}`).includes(q));
  const add = () =>
    create.mutate(
      { name: name.trim(), email: email.trim() || undefined },
      {
        onSuccess: ({ id }) => {
          setName('');
          setEmail('');
          router.push({ pathname: '/admin/[userId]', params: { userId: id } });
        },
      },
    );

  return (
    <Screen>
      <Stack.Screen options={{ title: 'People' }} />
      <Card>
        <Heading>Add a person</Heading>
        <Body muted style={{ fontSize: 14 }}>
          For someone who hasn't signed up yet, like last year's contestants. Put them in a group and view the app as them to
          enter what they've seen. When you link their email, the account becomes theirs.
        </Body>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Celeste S." onSubmitEditing={() => name.trim() && add()} />
        <Field
          label="Email (optional, can be added later)"
          value={email}
          onChangeText={setEmail}
          placeholder="celeste@example.com"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
        />
        <Button title="Add person" disabled={!name.trim()} loading={create.isPending} onPress={add} />
        <ErrorText error={create.error} />
      </Card>

      <Heading>Everyone{people.data ? ` (${people.data.length})` : ''}</Heading>
      <Field value={query} onChangeText={setQuery} placeholder="Search by name or email" autoCorrect={false} />
      {people.isLoading ? <Loading /> : null}
      <ErrorText error={people.error} />
      {shown?.length === 0 ? <Empty>No one matches.</Empty> : null}
      <View style={{ gap: 8 }}>
        {shown?.map((p) => <PersonRow key={p.id} person={p} />)}
      </View>
    </Screen>
  );
}

function PersonRow({ person: p }: { person: Person }) {
  const t = useTheme();
  return (
    <Card style={{ padding: 12 }} onPress={() => router.push({ pathname: '/admin/[userId]', params: { userId: p.id } })}>
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Heading>{p.display_name || 'No name'}</Heading>
          <Body muted style={{ fontSize: 13 }}>{personStatus(p)}</Body>
          {p.groups.length ? <Body muted style={{ fontSize: 13 }}>{p.groups.map((g) => g.name).join(', ')}</Body> : null}
        </View>
        <Text style={{ fontSize: 22, opacity: 0.4, color: t.text }}>›</Text>
      </View>
    </Card>
  );
}
