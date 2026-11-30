import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { InviteInput, InviteResults, shareLink, type InviteList } from '@/components/InviteInput';
import { Body, Button, Card, ConfirmDialog, Empty, ErrorText, Field, Heading, Loading, Screen, styles } from '@/components/ui';
import {
  joinLink,
  useGroup,
  useGroupInvites,
  useGroupMembers,
  useMyRole,
  useRemoveMember,
  useRevokeInvite,
  useSendInvites,
  useSetMemberRole,
  useUpdateGroup,
} from '@/lib/api';
import { useUserId } from '@/lib/auth';
import type { GroupMember } from '@/lib/types';

export default function GroupAdmin() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const userId = useUserId();
  const group = useGroup(groupId);
  const members = useGroupMembers(groupId);
  const role = useMyRole(groupId);
  const isAdmin = role === 'owner' || role === 'admin';
  const invites = useGroupInvites(groupId, isAdmin);
  const updateGroup = useUpdateGroup(groupId);
  const sendInvites = useSendInvites(groupId);
  const revoke = useRevokeInvite(groupId);
  const setRole = useSetMemberRole(groupId);
  const removeMember = useRemoveMember(groupId);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [newInvites, setNewInvites] = useState<InviteList>({ emails: [], phones: [] });
  const [toRemove, setToRemove] = useState<GroupMember | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (group.data) {
      setName(group.data.name);
      setDescription(group.data.description);
    }
  }, [group.data]);

  if (group.isLoading || members.isLoading) return <Loading />;
  if (!group.data) return <Screen><ErrorText error={group.error ?? 'Group not found'} /></Screen>;
  if (role && !isAdmin) return <Screen><Body>Only group admins can view this page.</Body></Screen>;

  const isOwner = role === 'owner';
  const dirty = name !== group.data.name || description !== group.data.description;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Group admin' }} />

      <Heading>Details</Heading>
      <Field label="Title" value={name} onChangeText={setName} />
      <Field label="Description" value={description} onChangeText={setDescription} multiline />
      <ErrorText error={updateGroup.error} />
      {dirty ? (
        <Button
          title="Save details"
          onPress={() => updateGroup.mutate({ name: name.trim(), description: description.trim() })}
          disabled={!name.trim() || !description.trim()}
          loading={updateGroup.isPending}
        />
      ) : null}

      <Heading>Invite people</Heading>
      <Card>
        <Body muted>Anyone with this link can join the group:</Body>
        <Body selectable>{joinLink(group.data.join_code)}</Body>
        <Button
          small
          variant="secondary"
          title={copied ? 'Copied!' : 'Share join link'}
          onPress={async () => {
            const how = await shareLink(joinLink(group.data.join_code), `Join my Novelty Buckets group "${group.data.name}":`);
            setCopied(how === 'copied');
          }}
        />
      </Card>
      <InviteInput value={newInvites} onChange={setNewInvites} />
      <ErrorText error={sendInvites.error} />
      <Button
        title="Send invites"
        disabled={!newInvites.emails.length && !newInvites.phones.length}
        loading={sendInvites.isPending}
        onPress={() => sendInvites.mutate(newInvites, { onSuccess: () => setNewInvites({ emails: [], phones: [] }) })}
      />
      <InviteResults results={sendInvites.data ?? []} groupName={group.data.name} />

      {invites.data?.length ? (
        <>
          <Heading>Pending invites</Heading>
          {invites.data.map((inv) => (
            <View key={inv.id} style={[styles.row, { justifyContent: 'space-between' }]}>
              <Body style={{ flex: 1 }}>{inv.email ?? inv.phone}</Body>
              <Button small variant="ghost" title="Revoke" onPress={() => revoke.mutate(inv.id)} />
            </View>
          ))}
        </>
      ) : null}

      <Heading>Members</Heading>
      {!isOwner ? <Body muted>Only the owner can grant or remove admin access.</Body> : null}
      <ErrorText error={setRole.error ?? removeMember.error} />
      {members.data?.length === 0 ? <Empty>No members.</Empty> : null}
      {members.data?.map((m) => (
        <Card key={m.user_id}>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <View style={{ flex: 1 }}>
              <Body>{m.profile.display_name || m.profile.email}</Body>
              <Body muted style={{ fontSize: 13 }}>{m.role === 'owner' ? 'Owner' : m.role === 'admin' ? 'Admin' : 'Member'}</Body>
            </View>
            {isOwner && m.role !== 'owner' ? (
              <Button
                small
                variant="secondary"
                title={m.role === 'admin' ? 'Remove admin' : 'Make admin'}
                onPress={() => setRole.mutate({ userId: m.user_id, role: m.role === 'admin' ? 'member' : 'admin' })}
              />
            ) : null}
            {m.role !== 'owner' && m.user_id !== userId && (isOwner || m.role === 'member') ? (
              <Button small variant="danger" title="Remove" onPress={() => setToRemove(m)} />
            ) : null}
          </View>
        </Card>
      ))}

      <ConfirmDialog
        visible={!!toRemove}
        title="Remove member?"
        message={`Remove ${toRemove?.profile.display_name} from ${group.data.name}?`}
        confirmLabel="Remove"
        destructive
        loading={removeMember.isPending}
        onCancel={() => setToRemove(null)}
        onConfirm={() => toRemove && removeMember.mutate(toRemove.user_id, { onSettled: () => setToRemove(null) })}
      />
    </Screen>
  );
}
