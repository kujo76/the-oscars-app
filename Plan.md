# Novelty Buckets — Plan

## Vision

Novelty Buckets is a **collection of bucket lists**, any of which can be **gamified with contests**.

- A **bucket** is a list of things you want to do: films to see before you die, restaurants to
  try this year, national parks, concerts, experiences. You fill a bucket by checking items off.
  Items start unchecked.
- A **novelty** is the type of a bucket: what kind of thing it holds and where those things come
  from. Each novelty can plug into a knowledge source to make lists easy to build: **Movies**
  (TMDB) first, then TV, books, games, places, restaurants, experiences. **Custom** buckets
  hold free-text items for anything without a source.
- A bucket is owned by **a person or a group**. The owner can **invite people** to it. Everyone
  on a bucket keeps **their own status** (what they've checked off); only the bucket's
  **managers** can change the list itself.
- A **contest** is a bucket with **scoring turned on**: points per item (flat, or weighted by
  categories as in the Oscar contest) and a leaderboard among the bucket's members. Competition
  is on the honor system. Nobody verifies anything; the fun is the shared list, the leaderboard,
  and talking about it. A contest is usually a group-owned bucket, but any shared bucket can be
  gamified.
- **Cloning** copies any bucket you can see into a new, independent bucket owned by you or your
  group, so you can share or gamify a variation without changing the original. Example: clone
  "My 2026 movies" into "Crew's 2026 movie race", trim it, turn on scoring and invite the group,
  while your personal list keeps its own purpose. Cloning a contest can bring its categories
  and scoring along.
- **Groups and novelties are independent.** A group isn't tied to one novelty: the same friends
  can run an Oscar movie contest, then a restaurant contest. Buckets are personal by default and
  don't need a group.
- **Suggested buckets** give people a head start: curated lists such as *Best Picture Winners*
  or the *AFI 100 (2007)*. Starting from one clones it into an editable bucket of your own.

A person's **activity log** (what they've seen or done, with ratings and reviews) belongs to
them. For sourced novelties like Movies, a check-off is a fact about the person ("I've seen
*Sinners*"), so it shows in every bucket and contest containing that item. Seen is seen: when
you watched doesn't matter for now (watch dates are recorded for later use). Custom-bucket
items have no shared identity, so their check-offs belong to that bucket.

The **Movies novelty, with the Oscar contest, is the flagship**. It's built first and most
deeply; other novelties follow the same model.

Guiding principles:

- **Easy**: sign in once per device, check something off in a couple of taps.
- **Flexible**: people shape their own lists, and contest admins shape the rules, without code changes.
- **Social**: leaderboards, reviews, and (later) a feed of what friends just logged.
- **Private by default**: buckets are personal and groups are invite-only.

### Concepts at a glance

| Concept | What it is | Example |
| --- | --- | --- |
| Novelty | A bucket type and its knowledge source | Movies (TMDB), Custom |
| Bucket | A named list of items, owned by a person or group, shareable by invite | "Films to see before I die" |
| Bucket member / manager | Members track their own status; managers edit the list | You manage, friends follow along |
| Suggested bucket | A curated list anyone can clone | Best Picture Winners, AFI 100 (2007) |
| Clone | An independent copy of a bucket you can edit | "Crew's 2026 movie race" |
| Item | One thing on a list | *Casablanca* (TMDB 289) |
| Activity log | A person's check-off, rating and review for an item | Seen 2026-02-01, 4.5★ |
| Group | People who compete together | Beth's Movie Crew |
| Contest | A bucket with scoring on and a leaderboard among its members | 2026 Oscar Contest |

## Phase 1 — Oscar contest (done, pending deploy)

- PWA (Expo web) + Supabase; Google or email-link sign-in with persistent sessions
- Groups with owner/admin/member roles, email invites, join links, SMS via the user's own Messages app
- Contests: TMDB movie search, weighted categories (Oscar template), nominations,
  "extra" points for un-nominated movies (nominations replace extra points)
- Bulk-add movies from a pasted list (tagged by source); paste-in nominations import that can
  create categories; confidence-ranked, typo-tolerant title matching
- Checklist by points or by category, star ratings and reviews, leaderboard
- Editable nomination details; navigation that always leads home
- Tests that reproduce the 2024 spreadsheet's scoring, plus row-level security tests

Remaining before the 2027 contest: TMDB attribution notice; deploy (hosted Supabase project and
static hosting on noveltybuckets.com); Google OAuth credentials; Resend domain for invite email.

## Phase 2 — Buckets (in progress)

Done (steps 1–2, 2026-11-30):
- [x] **Data model reshaped**: movies → `items` (novelty: movie or custom), watch logs →
  `activity_logs`, contests → `buckets` owned by a person or a group, with `bucket_members`
  (manager/member) and `scoring_enabled`. Existing contests migrated intact as group-owned
  movie buckets with scoring on (verified: identical points and leaderboards).
- [x] **Personal buckets**: homepage with Your buckets (progress per bucket) and Your groups;
  Create a bucket ("What kind of bucket?" Movies or Custom, name, optional description); movie
  buckets filled by search or paste-a-list; custom buckets with quick-add (one or many lines);
  check-offs and progress ("1 of 3 seen" / "1 of 2 done"); edit list, rename, delete.

Next:
- [ ] **3. Sharing**: invite people to a personal bucket (email/link, reusing the group invite
  flow); member vs manager roles in the UI; see members' progress on a shared bucket
- [ ] **4. Scoring on any bucket**: "Turn on scoring" for a personal bucket (categories,
  weights, extras, imports, leaderboard), not only group contests
- [ ] **5. Clone a bucket** (optionally with its scoring) into a bucket owned by you or a group
- [ ] **6. Suggested buckets**: Best Picture Winners (Wikidata: 98 winners with TMDB IDs) and
  AFI 100 (2007) (Wikipedia, matched to TMDB), reviewed once and stored in `data/`; "Start from
  a suggested bucket" clones one

## Phase 3 — Contest season polish

- Recent Views feed (who logged what, live, via Supabase Realtime)
- Ballot predictions: members pick winners per category before the ceremony; correct picks earn
  bonus points (0.5 per category in the 2024 contest)
- Contest windows (start/end dates enforced on the leaderboard) and closing/archiving contests
- Admin tightening: category reordering ("Oscar order"), duplicate detection, bulk edits
- Bucket sharing polish: invite a friend directly, suggested-list updates offered to clones
  ("add this year's winner?")

## Phase 4 — More novelties and sources

- **Scavenger hunt mode**: a group-owned bucket invites other groups; each group shares one
  status on the list, and anyone in a group can check an item off for their team
- Candidates: TV (TMDB), books (Open Library), games (IGDB), places and restaurants (a maps or
  places API), live events
- Import from external lists where sources allow it (e.g. any public TMDB list by ID); more
  suggested film lists (Sight and Sound 2022 top 100, TSPDT 1,000 Greatest Films)
- Suggested buckets per novelty

## Phase 5 — More contest styles

Candidates, each with its own scoring rules on top of the same groups, items and logs:
- **Prediction** (pick winners or outcomes ahead of time; score when results are known)
- **Bingo** (complete rows or columns on a card of items)
- **Streak / habit** (points for consistency over time)
- **Bracket** (head-to-head voting rounds)

## Phase 6 — Platform

- Native iOS/Android builds from the same Expo codebase (EAS), push notifications
- Paid SMS invites (Twilio) if needed
- Shared contest and bucket templates ("2028 Oscars", "Summer reading")
- Personal stats and year-in-review

## Decisions (Phase 2)

- Seen counts everywhere for sourced items; custom items are per bucket.
- Seen is seen; watch dates and rewatches are not tracked per bucket for now.
- Suggested buckets are cloned into an editable copy.
- A contest is a bucket (usually group-owned) with scoring on; buckets can be cloned to make
  variations; buckets are private by default and shared by invite.
- Homepage: Your buckets and Your groups sections.
