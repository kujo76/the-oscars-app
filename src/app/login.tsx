import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Body, Button, ErrorText, Field, Loading, Screen, Title } from '@/components/ui';
import { signInWithEmailLink, signInWithGoogle, useAuth } from '@/lib/auth';

export default function Login() {
  const { session, loading } = useAuth();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [email, setEmail] = useState('');
  const [showEmail, setShowEmail] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (loading) return <Loading />;
  if (session) return <Redirect href={(next as never) ?? '/'} />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ gap: 12, marginTop: 64 }}>
        <Title>🎬 Novelty Buckets</Title>
        <Body muted>Track the movies you watch with your group, and compete in contests like the Oscar challenge.</Body>
      </View>
      <Button title="Continue with Google" onPress={() => run(() => signInWithGoogle(next))} loading={busy && !showEmail} />
      {showEmail ? (
        sent ? (
          <Body>Check {email} for a sign-in link.</Body>
        ) : (
          <View style={{ gap: 12 }}>
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              placeholder="you@example.com"
            />
            <Button
              title="Email me a sign-in link"
              variant="secondary"
              disabled={!email.includes('@')}
              loading={busy}
              onPress={() => run(async () => { await signInWithEmailLink(email, next); setSent(true); })}
            />
          </View>
        )
      ) : (
        <Button title="No Google account? Use email" variant="ghost" onPress={() => setShowEmail(true)} />
      )}
      <ErrorText error={error} />
      <Body muted>You'll stay signed in on this device — no passwords to remember.</Body>
    </Screen>
  );
}
