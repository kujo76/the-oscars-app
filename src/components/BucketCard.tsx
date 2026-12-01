import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { Body, Card, Heading, styles, useTheme } from '@/components/ui';
import type { BucketSummary } from '@/lib/api';
import { doneWords } from '@/lib/format';
import { THEMES } from '@/lib/themes';

/** A bucket in a list: theme icon, name, whose it is (contests), and your progress. */
export function BucketCard({ bucket: b, done }: { bucket: BucketSummary; done: Set<string> }) {
  const t = useTheme();
  const count = b.itemIds.filter((id) => done.has(id)).length;
  const pct = b.itemIds.length ? count / b.itemIds.length : 0;
  return (
    <Card onPress={() => router.push({ pathname: '/buckets/[bucketId]', params: { bucketId: b.id } })}>
      <View style={styles.row}>
        <Text style={{ fontSize: 24 }}>{THEMES[b.novelty].icon}</Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Heading>{b.name}</Heading>
          <Body muted style={{ fontSize: 13 }}>
            {count} of {b.itemIds.length} {doneWords(b).done}
            {b.groupName ? ` · ${b.scoring_enabled ? 'Contest' : 'Bucket'} in ${b.groupName}` : ''}
          </Body>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: t.border, overflow: 'hidden' }}>
            <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: t.accent }} />
          </View>
        </View>
      </View>
    </Card>
  );
}
