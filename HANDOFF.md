# Handoff — 2026-11-30

Where things stand after Phase 2 steps 1–2 (buckets). Read with [Plan.md](Plan.md) (vision,
roadmap, decisions) and [README.md](README.md) (setup, data model).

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

- **Sharing isn't in the UI yet.** The database supports invited members and managers on
  personal buckets (`bucket_members`), but there's no invite screen yet (step 3).
- **Group admin pages still say "contest"** in places; group buckets are still created via the
  group's **Create contest** button (movie novelty, scoring on).
- **Category order** in imported contests is by creation; reordering is a Phase 3 item.
- **Possible duplicate in the 2026 contest**: "Relentless" (Other movies) vs. "Diane Warren:
  Relentless" (Original Song).
- **Cosmetic**: after some back-navigation the address bar can show `/?bucketId=…`; harmless.
- **Not yet verified against a hosted Supabase project.** Migrations are tested from scratch
  in PGlite with a stand-in auth schema, and incrementally on the local Supabase stack.

## Next steps (from Plan.md)

3. **Sharing**: invite people to a bucket (email/link), member/manager roles, members' progress
4. **Scoring on any bucket**: "Turn on scoring" for personal buckets
5. **Clone a bucket**, optionally with scoring
6. **Suggested buckets**: Best Picture Winners and AFI 100 (2007)

Before the 2027 contest: TMDB attribution notice, hosted Supabase + noveltybuckets.com deploy,
Google OAuth credentials, Resend sending domain.
