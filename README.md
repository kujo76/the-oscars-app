# Novelty Buckets

A collection of bucket lists that can be gamified with contests. Make a list of films to see (or
anything else), check things off, and share lists with friends; a group can turn a list into a
contest with points and a leaderboard. The flagship is the Movies theme and the yearly Oscar
contest. See [Plan.md](Plan.md) for the vision and roadmap, and [HANDOFF.md](HANDOFF.md) for the
current state of work.

- **Client**: Expo (React Native + Expo Router, TypeScript), shipped as an installable **PWA**. The same code can later be built for iOS/Android with EAS.
- **Backend**: Supabase (Postgres, Row-Level Security, Google sign-in, Edge Functions).
- **Movie data**: TMDB, proxied through the `tmdb-search` Edge Function (typo-tolerant).
- **Invites**: email via Resend (`send-invites` Edge Function), plus shareable join links. Phone invites open your own Messages app with the link pre-filled.

## Data model

| Concept | Table / view |
| --- | --- |
| Item: a movie (TMDB) or a custom free-text entry (`novelty`, called the *theme* in the app) | `items` |
| Bucket: a list owned by a person (`owner_user_id`) or a group (`group_id`) | `buckets` |
| Items on a bucket, with optional per-item flat points | `bucket_items` |
| Invited members and managers of personal buckets | `bucket_members` |
| A person's check-off (a *drop*), rating and review of an item | `activity_logs` |
| Popular (ready-made) buckets, bundled with the app | `data/suggested/*.json` |
| Scoring (when `buckets.scoring_enabled`): weighted categories | `bucket_categories` |
| A nomination (an item can have several per category) | `nominations` |
| Item points = nomination weights if nominated, else flat/extra points | `bucket_item_points` view |
| Score per participant | `bucket_leaderboard` view |
| App admins (`profiles.is_app_admin`) and people an admin added (`profiles.added_by`) | `profiles`, `admin_*` functions |
| What admins did (added people, linked emails, viewed as someone) | `admin_actions` |

Seen is seen: a movie check-off counts in every bucket and contest containing that movie.
Custom items belong to one bucket. A contest is a bucket with scoring on (usually group-owned).

## Project layout

```
src/app/                Expo Router screens ((app)/ requires sign-in; buckets/ holds lists and contests)
src/lib/                Supabase client, auth, data hooks (api.ts), types
src/components/         UI kit, invite input, star rating
supabase/migrations/    Schema + RLS + scoring views
supabase/functions/     tmdb-search, send-invites, admin
tests/                  Scoring regression, RLS, bucket and parser tests (in-memory Postgres via PGlite)
scripts/                extract-2024.py (private xlsx → fixtures), import-2024.ts (demo contest)
data/                   Public/structural data (e.g. oscars-2024.json: categories, weights, nominations)
private/                Git-ignored source spreadsheets, personal data, and local DB backups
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
npx supabase functions deploy admin
```
Make yourself an app admin (SQL editor, after signing in once):
`update profiles set is_app_admin = true where email = 'you@example.com';`

### 3. Run the app
```sh
cp .env.example .env      # fill in EXPO_PUBLIC_SUPABASE_URL / _PUBLISHABLE_KEY / _APP_URL
npm install
npm run web               # http://localhost:8081
```

### 4. Deploy the PWA
`npm run build:web` writes a static site to `dist/`. `vercel.json` (Vercel) and `public/_redirects` (Netlify) already set up the single-page-app rewrites. Set the `EXPO_PUBLIC_*` env vars in your hosting provider. On a phone, open the site and choose **Add to Home Screen**.

### Add people who haven't signed up
App admins can add people one at a time under **People**. To add a list (e.g. past
contestants), or link their emails once you have them, with a JSON file of names
(`["Celeste S.", …]`) or names and emails (`[{ "name": "Celeste S.", "email": "…" }, …]`):
```sh
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/add-people.ts people.json you@example.com
```
New names are added; people an admin added get the email linked, so signing in with it opens
their account and history. Anyone whose email is already someone else's account is listed to
merge in the app (People › the person › Already signed up?). Safe to re-run.

### Optional: load the 2024 contest as a demo
Create a group in the app, copy its id from the URL, then:
```sh
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... TMDB_READ_TOKEN=... node scripts/import-2024.ts <groupId>
```

## Development
`npm run lint` (ESLint with eslint-config-expo), `npm run typecheck`, `npm test`.
```sh
npm test            # scoring regression (reproduces the 2024 spreadsheet) + RLS tests
                    # the contestant leaderboard check skips unless private/oscars-2024-contestants.json exists
                    # (regenerate it with: python3 scripts/extract-2024.py)
npm run typecheck
```

## Not in v1 yet
Recent Views feed (Supabase Realtime on `watch_logs`), Oscar ballot predictions (+0.5 per correct category), SMS invites via Twilio, native App Store builds, rewatch history, personal diary outside contests.
