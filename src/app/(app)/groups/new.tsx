import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { InviteInput, InviteResults, type InviteList } from '@/components/InviteInput';
import { Body, Button, ErrorText, Field, Screen } from '@/components/ui';
import { useCreateGroup, type InviteResult } from '@/lib/api';
import { supabase, appUrl } from '@/lib/supabase';
import type { Group } from '@/lib/types';

export default function NewGroup() {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triedSubmit, setTriedSubmit] = useState(false);
  const missing = [!name.trim() && 'title', !description.trim() && 'description'].filter(Boolean);
  const [invites, setInvites] = useState<InviteList>({ emails: [], phones: [] });
  const [created, setCreated] = useState<{ group: Group; results: InviteResult[] } | null>(null);
  const [inviteError, setInviteError] = useState<unknown>(null);
  const createGroup = useCreateGroup();

  const submit = async () => {
    const group = await createGroup.mutateAsync({ name, description });
    let results: InviteResult[] = [];
    let err: unknown = null;
    if (invites.emails.length || invites.phones.length) {
      // Invoked directly (not via the hook) because the group id only exists now.
      const { data, error } = await supabase.functions.invoke('send-invites', {
        body: { groupId: group.id, ...invites, appUrl },
      });
      if (error || data?.error) err = error ?? new Error(data.error);
      results = data?.invites ?? [];
    }
    setInviteError(err);
    if (results.length || err) setCreated({ group, results });
    else router.replace({ pathname: '/groups/[groupId]', params: { groupId: group.id } });
  };

  if (created) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Group created' }} />
        <Body>
          <Body style={{ fontWeight: '700' }}>{created.group.name}</Body> is ready. Email invites have been sent; use the
          buttons below to text invite links to phone numbers.
        </Body>
        <ErrorText error={inviteError} />
        <InviteResults results={created.results} groupName={created.group.name} />
        <Button
          title="Go to group"
          onPress={() => router.replace({ pathname: '/groups/[groupId]', params: { groupId: created.group.id } })}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Create group' }} />
      <Field label="Title (required)" value={name} onChangeText={setName} placeholder="Beth's Oscar Club" />
      <Field
        label="Description (required)"
        value={description}
        onChangeText={setDescription}
        placeholder="Watch as many nominees as you can before the ceremony!"
        multiline
      />
      <InviteInput value={invites} onChange={setInvites} />
      {triedSubmit && missing.length ? <ErrorText error={`Please add a ${missing.join(' and ')}.`} /> : null}
      <ErrorText error={createGroup.error} />
      <Button
        title="Create group"
        onPress={() => {
          setTriedSubmit(true);
          if (!missing.length) submit();
        }}
        loading={createGroup.isPending}
      />
    </Screen>
  );
}
