// https://docs.expo.dev/guides/using-eslint/
import { defineConfig } from 'eslint/config';
import expoConfig from 'eslint-config-expo/flat.js';

export default defineConfig([
  expoConfig,
  {
    // Edge Functions run on Deno (npm: and relative .ts imports), not in the app bundle.
    ignores: ['dist/*', '.expo/*', 'supabase/functions/*', 'private/*'],
  },
  {
    rules: {
      // Apostrophes in copy ("You're not in any groups") are fine in React Native <Text>;
      // the rule is about HTML.
      'react/no-unescaped-entities': 'off',
    },
  },
  {
    // Node scripts and tests read real environment variables; the rule is for EXPO_PUBLIC_*
    // values that Expo inlines into the app bundle.
    files: ['scripts/**', 'tests/**'],
    rules: { 'expo/no-env-var-destructuring': 'off' },
  },
]);
