import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { storage } from './storage';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    // On web the OAuth redirect lands back on the app with a ?code= to exchange.
    detectSessionInUrl: Platform.OS === 'web',
    flowType: 'pkce',
  },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export const appUrl =
  process.env.EXPO_PUBLIC_APP_URL ?? (typeof window !== 'undefined' ? window.location.origin : '');

export const tmdbImage = (path: string | null | undefined, size: 'w92' | 'w185' | 'w342' = 'w185') =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;
