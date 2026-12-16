# Handoff — 2026-11-30

Where things stand after Phase 2 steps 1–2 (buckets) and the themes/drops redesign. Read with
[Plan.md](Plan.md) (vision, roadmap, decisions) and [README.md](README.md) (setup, data model).

## Latest: lint, 2024 contestants added, bulk email linking (2026-12-15)

- **ESLint** set up (`npm run lint`, `eslint.config.js`, eslint-config-expo) and clean. Fixes it
  prompted: form fields mirroring saved values now reset during render (`useSyncedState`)
  rather than in an effect; nomination review headings no longer mutate a variable in render.
- **All 27 contestants from the 2024 spreadsheet added** as people (no email, no groups yet)
  with `scripts/add-people.ts`. "Kris J." is the user's real account (badger and tester are test accounts; don't merge
  Kris J. into badger). When the user links their real email to Kris J., make that account an
  app admin (`is_app_admin`).
- `scripts/add-people.ts` also **links emails in bulk** (`[{ name, email }]`): links emails for
  added people, adds new names, and lists anyone who already signed up with that email to merge
  in the app.
- **Verified locally**: an added person with a seen movie and a rating, email linked, then a
  real email-link sign-in at that address → same account, their name, movie and rating. Google
  sign-in relies on Supabase linking a Google identity to the existing confirmed email (not
  testable locally without Google credentials; check once OAuth is set up).

## Latest: remove button, app admin, people and "view as" (2026-12-12)

- **Remove from a bucket**: ⋯ › **Remove movies** (or Remove items) turns each row's check into
  a ✕ with a confirm, until **Done**. Works in plain lists and both contest views.
- **App admins** (`profiles.is_app_admin`; badger@noveltybuckets.com locally) get a **People**
  button on Home → `/admin`:
  - **Add a person** (name, optional email): a real auth user created by the new `admin` Edge
    Function, with a placeholder `…@people.noveltybuckets.invalid` address until an email is
    linked (`profiles.email` stays null; `profiles.added_by` marks them).
  - Person page (`/admin/[userId]`): rename, **Groups** (tap to add/remove; owners can't be
    removed), **View the app as …**, **Email** (link/change; if the address already has an
    account, offers to merge), **Already signed up?** (merge into any account), **Delete**.
  - **View as**: the Edge Function issues a one-time sign-in token for that person (nothing is
    emailed); the admin's own session is set aside in local storage (`novelty-view-as`) and a
    bar at the top says "Viewing as …" with **Back to admin** (ends the borrowed session and
    restores the admin's). Admins can't view as other admins.
  - **Linking an email** makes the account theirs: signing in with Google or an email link at
    that address opens it, with everything entered for them. **Merge** (`admin_merge_person`)
    moves seen history (keeping the real account's entry on overlap, filling in a missing
    rating/review), groups, bucket memberships and ownership, then deletes the added user.
  - Every admin action is logged in `admin_actions`.
- Migration `20261212000000_app_admin.sql` (applied locally; backup first at
  `private/backups/pre-app-admin-20261212.dump`). A trigger stops anyone making themselves an
  admin. `tests/admin.test.ts` covers access, the trigger, groups and merging (35 tests pass).
- Verified in the browser: added a person, put them in Test Group, viewed as them and dropped a
  movie, went back, linked an email, hit the "already signed up" merge, deleted a person. Test
  people and the test drop were removed afterwards.
- **Run locally**: OrbStack, `npx supabase start`, and `npx supabase functions serve --env-file
  supabase/functions/.env` (the edge runtime container doesn't stay up on its own here).
- Hosted: deploy the `admin` function and set `is_app_admin` for your account (see README).

## Latest: bucket search and "Add to a bucket" (2026-12-03, no database changes)

- **Bucket search** (everyone): one box under the progress bar filters the bucket's list as you
  type (works with the pills and both contest views). Below the list, after "View movies or
  drop them in the bucket:", TMDB matches not already in the bucket. Tapping a card opens the
  movie page (`useEnsureMovie` caches it first); managers get a **+** to add it, and a movie
  added from the search stays in place with "✓ Added" so cards don't slide under your finger.
  Custom buckets offer "Drop it in the bucket:" with what you typed (Enter also adds).
- **Movie page** (`components/AddToBucket.tsx`): "In {your buckets}" links; when opened from a
  bucket (`?bucketId=`), **Add to {bucket}** and **Add to a different bucket**, otherwise
  **Add to a bucket**. The picker searches the buckets you manage in that theme
  (`useManageableBuckets`) or creates a new one (**+ New bucket** → Create and add).
- The old inline "add a movie" search with a confirm dialog is gone from the bucket page (the
  manage page's search still confirms).
- Verified in the browser on throwaway buckets (removed after); the 2026 contest wasn't changed.
- Found while checking: the user's "Kiss of the Spider Woman" went into the 2026 Oscar Contest
  as the **1985** film (TMDB 11703), not the 2025 one. Not changed; the user can swap it.

## Latest: themes, drops, popular buckets (no database changes)

- **Home** (`src/app/(app)/index.tsx`): Your themes (🎬 Movies, 📝 Custom, with drop and bucket
  counts) and Your groups. "Create a bucket" → `/buckets/new`: **Pick a theme**, name,
  description → lands in the theme section with the new bucket open on top (back goes to
  the theme's Your buckets).
- **Theme section** (`src/app/(app)/themes/[theme].tsx`, `?tab=drops|buckets|popular`):
  - *Your drops*: everything you've checked off in the theme (`useMyDrops`), newest first, with
    rating and which buckets it's in. Movies: search and **drop** a movie you've seen without
    it being in any bucket (`useDropMovie`, with a confirm).
  - *Your buckets*: all buckets you can see in the theme, including group contests
    (`useMyBuckets` now returns group buckets too, with `groupName`).
  - *Popular buckets*: ready-made buckets from `src/lib/suggested.ts`.
- **Popular bucket preview** (`src/app/(app)/suggested/[suggestedId].tsx`): how many you've
  seen, the full list, **Add to my buckets** (`useStartSuggestedBucket`: your own copy).
  **Best Picture Winners**: 98 films in `data/suggested/best-picture-winners.json`, built by
  `python3 scripts/build-best-picture.py` (Wikidata winners + TMDB details; re-run after each
  ceremony).
- **Bucket page**: no Edit/Manage header button. Managers get the movie search right under the
  progress bar (`components/MovieSearch.tsx`; custom buckets keep quick-add) and a ⋯ menu
  (`components/MoreMenu.tsx`) at the right of the pills: Add multiple, Categories &
  nominations (contests), Edit details. These open the manage page on that tab
  (`manage?tab=categories|details`). Deleting a bucket lands on the theme's Your buckets.
- Verified in the browser: drop (Scream 3), popular preview (1 of 98 seen), add a copy (98
  movies), ⋯ menu, edit details, delete, create → bucket → add Jaws → back to Movies. Test
  bucket and drop removed afterwards; 2026 contest unchanged (55 of 234).
- Not done yet (planned): adding people / Crew, publishing, retiring groups (Plan.md Phase 2
  steps 3–8). A copied popular bucket lists movies alphabetically (all added at once), not by
  year.

## What was done this session

**Step 1: data model reshaped around buckets** (`supabase/migrations/20261201000000_buckets.sql`)
- Renamed in place, so all data was kept: `movies → items` (+ `novelty`), `watch_logs →
  activity_logs`, `contests → buckets` (+ `novelty`, `owner_user_id`, `scoring_enabled`),
  `contest_movies → bucket_items`, `contest_categories → bucket_categories`,
  `contest_movie_sources → bucket_item_sources`.
- New: `bucket_members` (manager/member), `bucket_participants` view, permission helpers
  (`can_view_bucket`, `can_manage_bucket`, `shares_bucket_with`), `add_custom_items`,
  `add_bucket_items` and `import_nominations` (bucket versions), views `bucket_item_points` and
  `bucket_leaderboard`.
- Custom items are deleted with their bucket (trigger), along with their check-offs; movies
  and people's seen history are never deleted.
- **Verified on your local data**: the 2026 and 2027 contests became group-owned movie buckets
  with scoring on; every movie's points and the leaderboard were identical before and after
  (snapshots in `private/backups/points-*.txt` and `leaderboard-*.txt`).

**Step 2: personal buckets in the app**
- Routes moved from `/contests/...` to `/buckets/...` (`src/app/(app)/buckets/`).
- Homepage: **Your buckets** (icon, name, progress bar) with **Create a bucket**, then **Your
  groups**.
- `/buckets/new`: "What kind of bucket?" (🎬 Movies / 📝 Custom), name (required), description
  (optional). From a group (`?groupId=`) it creates that group's contest (scoring on).
- Bucket screen: contests keep the full contest view (score, leaderboard, by points / by
  category). Plain lists show "N of M seen/done" with a progress bar, All / Unseen / Seen (or
  To do / Done) filters, and one-tap check-offs. Custom buckets have a quick-add box (Enter to
  add; paste several lines to add many). Empty movie buckets offer **Add movies**.
- Edit / Manage: Movies (search + paste-a-list) or Items (custom) tab; Categories tab only for
  scoring buckets; a new **Details** tab to rename, edit the description, or delete the bucket.
- Data hooks renamed to match (`useBucket`, `useBucketItems`, `useMyBuckets`, `useMyActivity`,
  `useToggleDone`, `useAddCustomItems`, `useDeleteBucket`…) in `src/lib/api.ts`; types in
  `src/lib/types.ts` (`Item`, `Bucket`, `BucketItem`, `ActivityLog`, `Novelty`).

**Checks**
- `npm test`: 31 pass (2024 scoring regression, RLS, new `tests/buckets.test.ts` for
  ownership, custom-item privacy, managers vs members, shared seen status, deletes).
- `npm run typecheck` and `npx expo export -p web` pass.
- Tried in the browser as your test account: created a movie bucket, pasted 3 titles (3/3
  exact), checked one off (1 of 3 seen); created a custom bucket, quick-added 2 items, checked
  one (1 of 2 done); homepage progress correct; 2026 contest and leaderboard unchanged (55 of
  234 points); deleted a bucket from Details. Test buckets and check-offs were removed after.

## Your local environment

- Local Supabase (OrbStack) has the new migration applied. **Do not run `npx supabase db
  reset`** unless you want to wipe your 2026/2027 contest data. A full backup taken before
  the migration is at `private/backups/pre-buckets-20261130.dump` (restore with `pg_restore
  --data-only` into a fresh schema if ever needed).
- To run: `npx supabase start` (if stopped), then `npm run web` → http://localhost:8081.
  Sign in with email; the link arrives at http://127.0.0.1:54324.
- TMDB token lives in `supabase/functions/.env` (git-ignored).

## Known gaps and notes

- **Sharing isn't in the UI yet.** The database supports members and managers on personal
  buckets (`bucket_members`), but there's no invite screen, acceptance step or Crew yet
  (step 3 will need a pending-invitation table or status).
- **Group admin pages still say "contest"** in places; group buckets are still created via the
  group's **Create contest** button (movie novelty, scoring on).
- **Category order** in imported contests is by creation; reordering is a Phase 3 item.
- **Possible duplicate in the 2026 contest**: "Relentless" (Other movies) vs. "Diane Warren:
  Relentless" (Original Song).
- **Cosmetic**: after some back-navigation the address bar can show `/?bucketId=…`; harmless.
- **Not yet verified against a hosted Supabase project.** Migrations are tested from scratch
  in PGlite with a stand-in auth schema, and incrementally on the local Supabase stack.

## Next steps (from Plan.md)

3. **Add people and the Crew**: add people from the bucket page; invitations must be accepted;
   accepting adds each other to your Crew (contacts)
4. **Scoring on any bucket** (gamify)
5. **Clone a bucket**, optionally with scoring
6. **Publish a bucket**: to your Crew to clone, or gamified as a contest to join
7. **Retire static groups** in favour of Crew + bucket sharing
8. **More popular buckets**: AFI 100 (2007)

Before the 2027 contest: TMDB attribution notice, hosted Supabase + noveltybuckets.com deploy,
Google OAuth credentials, Resend sending domain.
