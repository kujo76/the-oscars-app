// Native: expo-sqlite provides a persistent localStorage implementation.
import 'expo-sqlite/localStorage/install';

export const storage = globalThis.localStorage;
