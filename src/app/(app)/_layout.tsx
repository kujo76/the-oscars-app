import { Redirect, router, Stack, usePathname } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorText, Loading, useTheme } from '@/components/ui';
import { useStopViewingAs, useViewingAs } from '@/lib/admin';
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

/** While an admin views the app as someone else: who, and the way back. */
function ViewingAsBar() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const viewing = useViewingAs();
  const stop = useStopViewingAs();
  if (!viewing) return null;
  return (
    <View style={{ backgroundColor: t.accent, paddingTop: insets.top + 8, paddingBottom: 8, paddingHorizontal: 16, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Text style={{ color: t.accentText, fontWeight: '700', flex: 1 }}>Viewing as {viewing.name}</Text>
        <Pressable accessibilityRole="button" onPress={() => stop.mutate()} disabled={stop.isPending} hitSlop={8}>
          <Text style={{ color: t.accentText, fontWeight: '800', textDecorationLine: 'underline' }}>
            {stop.isPending ? 'Switching…' : 'Back to admin'}
          </Text>
        </Pressable>
      </View>
      <ErrorText error={stop.error} />
    </View>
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
    <View style={{ flex: 1 }}>
      <ViewingAsBar />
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
    </View>
  );
}
