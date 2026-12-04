import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AddToBucket } from '@/components/AddToBucket';
import { StarRating } from '@/components/StarRating';
import { Body, Button, Card, Empty, ErrorText, Field, Heading, Loading, Poster, Screen, styles } from '@/components/ui';
import { useItem, useItemActivity, useSaveReview, useToggleDone } from '@/lib/api';
import { useUserId } from '@/lib/auth';

/** A movie: mark it seen, rate and review it, add it to buckets, and see what others thought. */
export default function MovieDetail() {
  // bucketId: the bucket this was opened from, offered as "Add to {bucket}".
  const { movieId, bucketId } = useLocalSearchParams<{ movieId: string; bucketId?: string }>();
  const userId = useUserId();
  const movie = useItem(movieId);
  const logs = useItemActivity(movieId);
  const save = useSaveReview();
  const toggle = useToggleDone();

  const mine = logs.data?.find((l) => l.user_id === userId);
  const others = logs.data?.filter((l) => l.user_id !== userId) ?? [];
  const [rating, setRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setRating(mine?.rating ?? null);
    setReview(mine?.review ?? '');
  }, [mine?.rating, mine?.review]);

  if (movie.isLoading) return <Loading />;
  if (!movie.data) return <Screen><ErrorText error={movie.error ?? 'Movie not found'} /></Screen>;

  const dirty = rating !== (mine?.rating ?? null) || review.trim() !== (mine?.review ?? '');

  return (
    <Screen>
      <Stack.Screen options={{ title: movie.data.title }} />
      <View style={[styles.row, { alignItems: 'flex-start' }]}>
        <Poster path={movie.data.poster_path} size={110} />
        <View style={{ flex: 1, gap: 6 }}>
          <Heading>
            {movie.data.title}
            {movie.data.release_year ? ` (${movie.data.release_year})` : ''}
          </Heading>
          <Body muted style={{ fontSize: 14 }} numberOfLines={8}>{movie.data.overview}</Body>
        </View>
      </View>

      <Button
        title={mine ? '✓ Seen — tap to undo' : 'Mark as seen'}
        variant={mine ? 'secondary' : 'primary'}
        loading={toggle.isPending}
        onPress={() => toggle.mutate({ itemId: movieId, watched: !mine })}
      />

      <AddToBucket item={movie.data} contextBucketId={bucketId} />

      <Heading>Your rating & review</Heading>
      <StarRating value={rating} onChange={(v) => { setRating(v); setSaved(false); }} size={34} />
      <Field
        value={review}
        onChangeText={(v) => { setReview(v); setSaved(false); }}
        multiline
        placeholder="What did you think?"
      />
      <ErrorText error={save.error ?? toggle.error} />
      <Button
        title={saved && !dirty ? 'Saved' : mine ? 'Save' : 'Save (also marks as seen)'}
        disabled={!dirty}
        loading={save.isPending}
        onPress={() => save.mutate({ itemId: movieId, rating, review }, { onSuccess: () => setSaved(true) })}
      />

      <Heading>From people you share with</Heading>
      {logs.isLoading ? <Loading /> : null}
      {others.length === 0 ? <Empty>No one you share groups or buckets with has logged this yet.</Empty> : null}
      {others.map((l) => (
        <Card key={l.id}>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Body style={{ fontWeight: '600' }}>{l.profile.display_name}</Body>
            {l.rating ? <StarRating value={l.rating} size={16} /> : <Body muted style={{ fontSize: 13 }}>Seen</Body>}
          </View>
          {l.review ? <Body>{l.review}</Body> : null}
          <Body muted style={{ fontSize: 12 }}>{new Date(l.watched_at).toLocaleDateString()}</Body>
        </Card>
      ))}
    </Screen>
  );
}
