import { Redirect, router, Stack, usePathname } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { Loading, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';

/** Shown in place of the back arrow when there's no history (refresh, shared link, installed app). */
function HomeButton() {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Home"
      onPress={() => router.replace('/')}
      hitSlop={8}
      style={{ paddingHorizontal: 12, paddingVertical: 6 }}
    >
      <Text style={{ color: t.accent, fontWeight: '700', fontSize: 15 }}>⌂ Home</Text>
    </Pressable>
  );
}

// Deep links (refresh, shared link, installed app) still get Home underneath them,
// so the back arrow always leads home.
export const unstable_settings = { initialRouteName: 'index' };

export default function AppLayout() {
  const { session, loading } = useAuth();
  const pathname = usePathname();
  const t = useTheme();

  if (loading) return <Loading />;
  if (!session) return <Redirect href={{ pathname: '/login', params: pathname === '/' ? {} : { next: pathname } }} />;

  return (
    <Stack
      screenOptions={({ navigation, route }) => ({
        headerStyle: { backgroundColor: t.card },
        headerTintColor: t.text,
        contentStyle: { backgroundColor: t.bg },
        headerBackButtonDisplayMode: 'minimal',
        headerLeft: route.name !== 'index' && !navigation.canGoBack() ? () => <HomeButton /> : undefined,
      })}
    >
      <Stack.Screen name="index" options={{ title: 'Novelty Buckets' }} />
    </Stack>
  );
}
