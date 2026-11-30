# Novelty Buckets

A group movie-logging app with configurable, point-based contests. v1 targets the 2027 Oscar contest:
log the nominated movies you've seen, and each movie scores the sum of its weighted nominations.

- **Client**: Expo (React Native + Expo Router, TypeScript), shipped as an installable **PWA**. The same code can later be built for iOS/Android with EAS.
- **Backend**: Supabase (Postgres, Row-Level Security, Google sign-in, Edge Functions).
- **Movie data**: TMDB, proxied through the `tmdb-search` Edge Function.
- **Invites**: email via Resend (`send-invites` Edge Function), plus shareable join links. Phone invites open your own Messages app with the link pre-filled.

## How scoring works

| Concept | Where |
| --- | --- |
| Category weights (Best Picture 4, Lead Actor 3, …) | `contest_categories.weight` |
| A nomination (a movie can have several per category) | `nominations` |
| Flat points for movies counted without a nomination | `contest_movies.flat_points` |
| Movie points = flat points + sum of its nominations' weights | `contest_movie_points` view |
| Contestant score = sum of the points of movies they've logged | `contest_leaderboard` view |

Watch logs (seen, star rating, review) belong to the user and movie, not to a contest. A single check-off counts in every contest that includes that movie.

## Project layout

```
src/app/                Expo Router screens ((app)/ requires sign-in)
src/lib/                Supabase client, auth, data hooks (api.ts), types
src/components/         UI kit, invite input, star rating
supabase/migrations/    Schema + RLS + scoring views
supabase/functions/     tmdb-search, send-invites
tests/                  Scoring regression + RLS tests (in-memory Postgres via PGlite)
scripts/                extract-2024.py (private xlsx → fixtures), import-2024.ts (demo contest)
data/                   Public/structural data (e.g. oscars-2024.json: categories, weights, nominations)
private/                Git-ignored source spreadsheets and anything with participants' personal data
```

## Setup

### 1. Accounts and keys
1. **Supabase**: create a project at supabase.com. Note the project URL, the publishable (anon) key, and the service role key.
2. **Google OAuth**: in Google Cloud Console → APIs & Services → Credentials, create an OAuth client ID of type *Web application*.
   - Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`
   - Then in Supabase → Authentication → Sign In / Providers → Google, paste the client ID and secret.
3. **Supabase redirect URLs**: in Authentication → URL Configuration, set the Site URL to your deployed app URL and add `http://localhost:8081/**` plus your deployed URL with `/**` as redirect URLs.
4. **TMDB**: create an account at themoviedb.org → Settings → API. Copy the *API Read Access Token* (the long v4 token).
5. **Resend** (email invites): create an API key at resend.com. Until you verify a domain, Resend only delivers to your own address.

### 2. Database and functions
```sh
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push                     # applies supabase/migrations
npx supabase secrets set TMDB_READ_TOKEN=... RESEND_API_KEY=... INVITE_FROM_EMAIL="Novelty Buckets <invites@yourdomain.com>"
npx supabase functions deploy tmdb-search
npx supabase functions deploy send-invites
```

### 3. Run the app
```sh
cp .env.example .env      # fill in EXPO_PUBLIC_SUPABASE_URL / _PUBLISHABLE_KEY / _APP_URL
npm install
npm run web               # http://localhost:8081
```

### 4. Deploy the PWA
`npm run build:web` writes a static site to `dist/`. `vercel.json` (Vercel) and `public/_redirects` (Netlify) already set up the single-page-app rewrites. Set the `EXPO_PUBLIC_*` env vars in your hosting provider. On a phone, open the site and choose **Add to Home Screen**.

### Optional: load the 2024 contest as a demo
Create a group in the app, copy its id from the URL, then:
```sh
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... TMDB_READ_TOKEN=... node scripts/import-2024.ts <groupId>
```

## Development
```sh
npm test            # scoring regression (reproduces the 2024 spreadsheet) + RLS tests
                    # the contestant leaderboard check skips unless private/oscars-2024-contestants.json exists
                    # (regenerate it with: python3 scripts/extract-2024.py)
npm run typecheck
```

## Not in v1 yet
Recent Views feed (Supabase Realtime on `watch_logs`), Oscar ballot predictions (+0.5 per correct category), SMS invites via Twilio, native App Store builds, rewatch history, personal diary outside contests.
