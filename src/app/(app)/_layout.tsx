import { Redirect, Stack, usePathname } from 'expo-router';
import { Loading, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function AppLayout() {
  const { session, loading } = useAuth();
  const pathname = usePathname();
  const t = useTheme();

  if (loading) return <Loading />;
  if (!session) return <Redirect href={{ pathname: '/login', params: pathname === '/' ? {} : { next: pathname } }} />;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.card },
        headerTintColor: t.text,
        contentStyle: { backgroundColor: t.bg },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Novelty Buckets' }} />
    </Stack>
  );
}
