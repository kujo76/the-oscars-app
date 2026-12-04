import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Body, Button, Empty, ErrorText, Field, styles, useTheme } from '@/components/ui';
import { type BucketSummary, useAddItemToBucket, useCreateBucket, useManageableBuckets, useMyBuckets } from '@/lib/api';
import { THEMES } from '@/lib/themes';
import type { Item } from '@/lib/types';

const openBucket = (bucketId: string) => router.push({ pathname: '/buckets/[bucketId]', params: { bucketId } });

/**
 * Which of your buckets an item is in, plus "Add to {current bucket}" (when opened from a
 * bucket) and "Add to a (different) bucket", which picks any bucket you manage or a new one.
 */
export function AddToBucket({ item, contextBucketId }: { item: Item; contextBucketId?: string }) {
  const t = useTheme();
  const visible = useMyBuckets();
  const manageable = useManageableBuckets(item.novelty);
  const add = useAddItemToBucket();
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);

  const inBuckets = visible.data?.filter((b) => b.itemIds.includes(item.id)) ?? [];
  const current = contextBucketId ? manageable.data?.find((b) => b.id === contextBucketId) : undefined;
  const canAddToCurrent = !!current && !current.itemIds.includes(item.id);

  return (
    <View style={{ gap: 8 }}>
      {visible.data ? (
        inBuckets.length ? (
          <Text style={{ color: t.muted, fontSize: 15 }}>
            In{' '}
            {inBuckets.map((b, i) => (
              <Text key={b.id}>
                {i ? ', ' : ''}
                <Text style={{ color: t.accent, fontWeight: '600' }} onPress={() => openBucket(b.id)}>
                  {b.name}
                </Text>
              </Text>
            ))}
          </Text>
        ) : (
          <Body muted>Not in any of your buckets yet.</Body>
        )
      ) : null}
      {canAddToCurrent ? (
        <Button
          title={`Add to ${current.name}`}
          variant="secondary"
          loading={add.isPending}
          onPress={() =>
            add.mutate({ bucketId: current.id, itemId: item.id }, { onSuccess: () => setAdded({ id: current.id, name: current.name }) })
          }
        />
      ) : null}
      <Button title={current ? 'Add to a different bucket' : 'Add to a bucket'} variant="secondary" onPress={() => setPicking(true)} />
      {added ? (
        <Text style={{ color: t.accent, fontWeight: '600' }} onPress={() => openBucket(added.id)}>
          ✓ Added to {added.name} ›
        </Text>
      ) : null}
      <ErrorText error={add.error} />
      <BucketPicker
        visible={picking}
        item={item}
        buckets={manageable.data ?? []}
        onClose={() => setPicking(false)}
        onAdded={(b) => {
          setPicking(false);
          setAdded(b);
        }}
      />
    </View>
  );
}

/** Pick one of your buckets in the item's theme (searchable), or name a new one. */
function BucketPicker({
  visible,
  item,
  buckets,
  onClose,
  onAdded,
}: {
  visible: boolean;
  item: Item;
  buckets: BucketSummary[];
  onClose: () => void;
  onAdded: (b: { id: string; name: string }) => void;
}) {
  const t = useTheme();
  const add = useAddItemToBucket();
  const create = useCreateBucket();
  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const theme = THEMES[item.novelty].title.toLowerCase();
  const shown = buckets.filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase()));

  const close = () => {
    setQuery('');
    setNewName(null);
    add.reset();
    create.reset();
    onClose();
  };
  const addTo = (b: { id: string; name: string }) =>
    add.mutate(
      { bucketId: b.id, itemId: item.id },
      {
        onSuccess: () => {
          setQuery('');
          setNewName(null);
          onAdded(b);
        },
      },
    );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={[styles.dialog, { backgroundColor: t.card, borderColor: t.border, maxHeight: '85%' }]} onPress={() => {}}>
          <Text style={[styles.heading, { color: t.text }]}>Add {item.title} to a bucket</Text>
          <Field value={query} onChangeText={setQuery} placeholder={`Search your ${theme} buckets`} autoCorrect={false} />
          <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: 6 }}>
            {shown.map((b) => {
              const has = b.itemIds.includes(item.id);
              return (
                <Pressable
                  key={b.id}
                  disabled={has || add.isPending}
                  onPress={() => addTo(b)}
                  style={({ pressed }) => [
                    styles.card,
                    { borderColor: t.border, backgroundColor: pressed ? t.border : t.bg, opacity: has ? 0.5 : 1 },
                  ]}
                >
                  <Body style={{ fontWeight: '600' }}>{b.name}</Body>
                  <Body muted style={{ fontSize: 13 }}>
                    {has ? '✓ Already in this bucket' : `${b.itemIds.length} ${b.itemIds.length === 1 ? theme.replace(/s$/, '') : theme}${b.groupName ? ` · ${b.groupName}` : ''}`}
                  </Body>
                </Pressable>
              );
            })}
            {!shown.length ? <Empty>{buckets.length ? 'No buckets match.' : `You don't have any ${theme} buckets yet.`}</Empty> : null}
          </ScrollView>

          {newName == null ? (
            <Button title="+ New bucket" variant="secondary" onPress={() => setNewName(query.trim())} />
          ) : (
            <View style={{ gap: 8 }}>
              <Field label="New bucket name" value={newName} onChangeText={setNewName} placeholder="Films to see before I die" autoFocus />
              <Button
                title="Create and add"
                disabled={!newName.trim()}
                loading={create.isPending || add.isPending}
                onPress={() =>
                  create.mutate({ name: newName, novelty: item.novelty }, { onSuccess: (b) => addTo({ id: b.id, name: b.name }) })
                }
              />
            </View>
          )}
          <ErrorText error={add.error ?? create.error} />
          <View style={[styles.row, { justifyContent: 'flex-end' }]}>
            <Button title="Cancel" variant="ghost" small onPress={close} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
