import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Card, ConfirmDialog, Empty, ErrorText, Field, Heading, Loading, Pill, Screen, styles } from '@/components/ui';
import {
  type Person,
  personStatus,
  useAllGroups,
  useDeletePerson,
  useLinkEmail,
  useMergePerson,
  usePeople,
  useRenamePerson,
  useSetGroupMember,
  useStartViewingAs,
} from '@/lib/admin';
import { useUserId } from '@/lib/auth';
import { normalizeTitle } from '@/lib/importParsing';

/** App admins: one person's name, email, groups; view the app as them; merge or delete. */
export default function PersonScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const people = usePeople();
  const me = useUserId();
  const person = people.data?.find((p) => p.id === userId);

  if (people.isLoading) return <Loading />;
  if (!person) return <Screen><ErrorText error={people.error ?? 'Person not found'} /></Screen>;
  const isSelf = person.id === me;

  return (
    <Screen>
      <Stack.Screen options={{ title: person.display_name || 'Person' }} />
      <Body muted>{personStatus(person)}</Body>
      {!person.is_app_admin && !isSelf ? <ViewAs person={person} /> : null}
      <NameCard person={person} />
      <GroupsCard person={person} />
      {person.added_by ? (
        <>
          <EmailCard person={person} />
          <MergeCard person={person} people={people.data ?? []} />
          <DeleteCard person={person} />
        </>
      ) : null}
    </Screen>
  );
}

function ViewAs({ person }: { person: Person }) {
  const start = useStartViewingAs();
  return (
    <Card>
      <Button
        title={`View the app as ${person.display_name}`}
        loading={start.isPending}
        onPress={() => start.mutate({ id: person.id, name: person.display_name })}
      />
      <Body muted style={{ fontSize: 13 }}>
        Check off movies, rate them and join buckets as if you were them. A bar at the top takes you back.
      </Body>
      <ErrorText error={start.error} />
    </Card>
  );
}

function NameCard({ person }: { person: Person }) {
  const rename = useRenamePerson();
  const [name, setName] = useState(person.display_name);
  const changed = name.trim() !== person.display_name && !!name.trim();
  return (
    <Card>
      <Field label="Name" value={name} onChangeText={setName} />
      {changed ? (
        <Button title="Save name" small loading={rename.isPending} onPress={() => rename.mutate({ userId: person.id, name })} />
      ) : null}
      <ErrorText error={rename.error} />
    </Card>
  );
}

function GroupsCard({ person }: { person: Person }) {
  const groups = useAllGroups();
  const set = useSetGroupMember();
  const role = new Map(person.groups.map((g) => [g.id, g.role]));
  return (
    <Card>
      <Heading>Groups</Heading>
      <Body muted style={{ fontSize: 13 }}>Tap to add or remove. Group members are on every contest's leaderboard in the group.</Body>
      {groups.isLoading ? <Loading /> : null}
      {groups.data?.length === 0 ? <Empty>No groups yet.</Empty> : null}
      <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>
        {groups.data?.map((g) => {
          const r = role.get(g.id);
          return (
            <Pill
              key={g.id}
              label={r ? `✓ ${g.name}${r === 'member' ? '' : ` (${r})`}` : `+ ${g.name}`}
              active={!!r}
              onPress={r === 'owner' ? undefined : () => set.mutate({ userId: person.id, groupId: g.id, member: !r })}
            />
          );
        })}
      </View>
      <ErrorText error={set.error ?? groups.error} />
    </Card>
  );
}

function EmailCard({ person }: { person: Person }) {
  const link = useLinkEmail();
  const merge = useMergePerson();
  const [email, setEmail] = useState('');
  const [conflict, setConflict] = useState<{ id: string; display_name: string } | null>(null);
  return (
    <Card>
      <Heading>Email</Heading>
      <Body muted style={{ fontSize: 14 }}>
        {person.email
          ? `Linked to ${person.email}. Signing in with it (Google or an email link) opens this account.`
          : `When ${person.display_name} signs in with the email you link here (Google or an email link), this account becomes theirs, with everything entered for them.`}
      </Body>
      <Field
        value={email}
        onChangeText={setEmail}
        placeholder={person.email ? 'A different email' : 'name@example.com'}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
      />
      <Button
        title={person.email ? 'Change email' : 'Link email'}
        small
        disabled={!email.trim()}
        loading={link.isPending}
        onPress={() =>
          link.mutate(
            { userId: person.id, email },
            { onSuccess: (r) => ('conflict' in r ? setConflict(r.conflict) : setEmail('')) },
          )
        }
      />
      <ErrorText error={link.error ?? merge.error} />
      <ConfirmDialog
        visible={!!conflict}
        title="Already signed up"
        message={
          conflict
            ? `${email.trim()} already belongs to ${conflict.display_name}. Move ${person.display_name}'s seen movies, ratings and groups to ${conflict.display_name}, and remove ${person.display_name}?`
            : ''
        }
        confirmLabel="Merge"
        loading={merge.isPending}
        onCancel={() => setConflict(null)}
        onConfirm={() =>
          conflict &&
          merge.mutate(
            { fromId: person.id, intoId: conflict.id },
            { onSuccess: () => router.replace({ pathname: '/admin/[userId]', params: { userId: conflict.id } }), onSettled: () => setConflict(null) },
          )
        }
      />
    </Card>
  );
}

/** For when they signed up with an address you didn't expect: pick their account and merge. */
function MergeCard({ person, people }: { person: Person; people: Person[] }) {
  const merge = useMergePerson();
  const [query, setQuery] = useState('');
  const [into, setInto] = useState<Person | null>(null);
  const q = normalizeTitle(query);
  const matches = q
    ? people.filter((p) => p.id !== person.id && normalizeTitle(`${p.display_name} ${p.email ?? ''}`).includes(q)).slice(0, 6)
    : [];
  return (
    <Card>
      <Heading>Already signed up?</Heading>
      <Body muted style={{ fontSize: 14 }}>
        If {person.display_name} made their own account, merge this one into it: their seen movies, ratings and groups move over.
      </Body>
      <Field value={query} onChangeText={setQuery} placeholder="Find their account by name or email" autoCorrect={false} />
      {matches.map((p) => (
        <Card key={p.id} style={{ padding: 10 }} onPress={() => setInto(p)}>
          <Heading>{p.display_name}</Heading>
          <Body muted style={{ fontSize: 13 }}>{personStatus(p)}</Body>
        </Card>
      ))}
      {q && !matches.length ? <Empty>No one matches.</Empty> : null}
      <ErrorText error={merge.error} />
      <ConfirmDialog
        visible={!!into}
        title="Merge accounts?"
        message={
          into
            ? `Move ${person.display_name}'s seen movies, ratings and groups to ${into.display_name}${into.email ? ` (${into.email})` : ''}, and remove ${person.display_name}? This can't be undone.`
            : ''
        }
        confirmLabel="Merge"
        destructive
        loading={merge.isPending}
        onCancel={() => setInto(null)}
        onConfirm={() =>
          into &&
          merge.mutate(
            { fromId: person.id, intoId: into.id },
            { onSuccess: () => router.replace({ pathname: '/admin/[userId]', params: { userId: into.id } }), onSettled: () => setInto(null) },
          )
        }
      />
    </Card>
  );
}

function DeleteCard({ person }: { person: Person }) {
  const del = useDeletePerson();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button title={`Delete ${person.display_name}`} variant="danger" onPress={() => setConfirming(true)} />
      <ErrorText error={del.error} />
      <ConfirmDialog
        visible={confirming}
        title="Delete this person?"
        message={`Delete ${person.display_name} and everything they've checked off? They drop off every leaderboard. This can't be undone.`}
        confirmLabel="Delete"
        destructive
        loading={del.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => del.mutate(person.id, { onSuccess: () => router.back(), onSettled: () => setConfirming(false) })}
      />
    </>
  );
}
