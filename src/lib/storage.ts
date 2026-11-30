// Web: the browser's localStorage keeps the Supabase session across visits.
export const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
