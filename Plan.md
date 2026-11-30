# Novelty Buckets — Plan

## Vision

Novelty Buckets is an **honor-system tracking contest app**. A group of friends agrees on a set of
things worth doing, assigns them points, and each person checks off what they've done. Nobody
verifies anything: the fun comes from the shared list, the running leaderboard, and talking
about what everyone did.

Contests are described along two axes:

- **Contest category**: the subject area. **Entertainment** comes first (movies, starting with
  the Oscar contest). Later categories could include books, TV, games, live music, food and
  restaurants, travel, or the outdoors.
- **Contest style**: the rules for earning points. The first style is **Achievement Tracker**:
  a curated list of items, each worth points; you earn an item's points by marking it done.
  Item values can come from weighted categories (Oscar nominations) or a flat value ("extras").

Groups own contests. A group can run any number of contests, of any category and style, over
any time period. A person's activity log (what they watched, read, visited…, plus ratings and
reviews) belongs to them, not to a contest. One check-off counts toward every contest that
includes that item, and the log is also useful outside contests.

Guiding principles:

- **Easy**: sign in once per device, log something in a couple of taps.
- **Flexible**: contest admins shape the rules (categories, weights, extras) without code changes.
- **Social**: leaderboards, reviews, and (later) a feed of what friends just logged.
- **Private by default**: groups are invite-only.

## Current phase — Phase 1: Oscar contest (Entertainment / Achievement Tracker, movies)

Done:
- PWA (Expo web) + Supabase; Google or email-link sign-in with persistent sessions
- Groups with owner/admin/member roles, email invites, join links, SMS via the user's own Messages app
- Contests: TMDB movie search, weighted categories (Oscar template), nominations,
  "extra" points for un-nominated movies (nominations replace extra points)
- Checklist, star ratings and reviews, leaderboard
- Tests that reproduce the 2024 spreadsheet's scoring, plus row-level security tests
- Bulk-add movies from a pasted list (e.g. precursor award show nominees), tagged by source
- Paste-in import of Oscar nominations (official or spreadsheet formats, review before import)

Remaining for the 2027 contest:
- TMDB attribution notice; deploy (hosted Supabase project + static hosting on noveltybuckets.com);
  Google OAuth credentials; Resend domain for invite email

## Future phases

### Phase 2: Contest season polish
- Recent Views feed (who logged what, live, via Supabase Realtime)
- Ballot predictions: members pick winners per category before the ceremony; correct picks earn
  bonus points (0.5 per category in the 2024 contest)
- Contest windows (start/end dates enforced on the leaderboard) and closing/archiving contests
- "Suggest from Wikidata" shortcut for loading award-show nominees

### Phase 3: Generalize the model (contest categories and styles)
- Introduce **contest category** and **contest style** as first-class contest settings
- Generalize "movie" into **item**, with item types per category (movie, TV series, book,
  game, place…), each with a pluggable metadata source (TMDB, Open Library, IGDB, maps…)
- Generalize watch logs into **activity logs** (done / date / rating / review per item)
- Keep Achievement Tracker as the default style; contests choose an item type

### Phase 4: More contest styles
Candidates, each with its own scoring rules on top of the same groups, items and logs:
- **Prediction** (pick winners or outcomes ahead of time; score when results are known)
- **Bingo** (complete rows or columns on a card of items)
- **Streak / habit** (points for consistency over time)
- **Bracket** (head-to-head voting rounds)

### Phase 5: Platform
- Native iOS/Android builds from the same Expo codebase (EAS), push notifications
- Paid SMS invites (Twilio) if needed
- Contest templates that groups can share ("2028 Oscars", "Summer reading")
- Personal stats and year-in-review
