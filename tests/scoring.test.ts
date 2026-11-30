// Regression test: loading the 2024 Oscar Challenge into the schema must reproduce
// the spreadsheet's per-movie points and each contestant's movie points.
// Contestant marks live in private/ (not committed); that test skips without them.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { asUser, createDb, createUser, type Db } from './db.ts';

type Fixture = {
  categories: { name: string; weight: number }[];
  movies: { title: string; flat_points: number; nominations: { category: string; count: number }[]; expected_points: number }[];
};
type Contestant = { name: string; seen: string[]; expected_movie_points: number };

const ROOT = join(import.meta.dirname, '..');
const fixture: Fixture = JSON.parse(readFileSync(join(ROOT, 'data', 'oscars-2024.json'), 'utf8'));
const PRIVATE_FIXTURE = join(ROOT, 'private', 'oscars-2024-contestants.json');
const contestants: Contestant[] = existsSync(PRIVATE_FIXTURE)
  ? JSON.parse(readFileSync(PRIVATE_FIXTURE, 'utf8')).contestants
  : [];
const OWNER = contestants.length ? 'Beth S.' : 'Owner';

// Known spreadsheet quirk: Ian P.'s El Conde mark was " X" (leading space), which the
// sheet's COUNTIF ignored. The app counts it, so he gets El Conde's 1 point.
const SHEET_CORRECTIONS: Record<string, number> = { 'Ian P.': 1 };

let db: Db;
let contestId: string;
const userIds = new Map<string, string>();

before(async () => {
  db = await createDb();
  for (const name of new Set([OWNER, ...contestants.map((c) => c.name)])) userIds.set(name, await createUser(db, name));
  const owner = userIds.get(OWNER)!;

  await asUser(db, owner, async (tx) => {
    const g = await tx.query<{ id: string }>(
      `insert into groups (name, description, owner_id) values ('Oscar Club', 'Test group', $1) returning id`,
      [owner],
    );
    const c = await tx.query<{ id: string }>(
      `insert into contests (group_id, name, description, created_by) values ($1, '2024 Oscar Challenge', 'Regression', $2) returning id`,
      [g.rows[0].id, owner],
    );
    contestId = c.rows[0].id;

    const catIds = new Map<string, string>();
    for (const [i, cat] of fixture.categories.entries()) {
      const r = await tx.query<{ id: string }>(
        `insert into contest_categories (contest_id, name, weight, sort_order) values ($1, $2, $3, $4) returning id`,
        [contestId, cat.name, cat.weight, i],
      );
      catIds.set(cat.name, r.rows[0].id);
    }
    for (const [i, m] of fixture.movies.entries()) {
      const movie = await tx.query<{ upsert_movie: string }>(`select upsert_movie($1, $2, 2023, null, null)`, [i + 1, m.title]);
      const cm = await tx.query<{ id: string }>(
        `insert into contest_movies (contest_id, movie_id, flat_points) values ($1, $2, $3) returning id`,
          // Extras rely on the contest's extra_points (0.5) rather than a per-movie override.
        [contestId, movie.rows[0].upsert_movie, m.flat_points === 0.5 || !m.flat_points ? null : m.flat_points],
      );
      for (const n of m.nominations) {
        for (let k = 0; k < n.count; k++) {
          await tx.query(`insert into nominations (category_id, contest_movie_id) values ($1, $2)`, [catIds.get(n.category), cm.rows[0].id]);
        }
      }
    }
    // Everyone joins via the group's join code.
    const code = (await tx.query<{ join_code: string }>(`select join_code from groups where id = $1`, [g.rows[0].id])).rows[0].join_code;
    for (const c of contestants) {
      if (c.name === OWNER) continue;
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userIds.get(c.name)]);
      await tx.query(`select join_group($1)`, [code]);
    }
  });

  const movieIds = new Map(
    (await db.query<{ id: string; title: string }>(`select id, title from movies`)).rows.map((r) => [r.title, r.id]),
  );
  for (const c of contestants) {
    await asUser(db, userIds.get(c.name)!, async (tx) => {
      for (const title of c.seen) {
        await tx.query(`insert into watch_logs (user_id, movie_id) values ($1, $2)`, [userIds.get(c.name), movieIds.get(title)]);
      }
    });
  }
});

test('movie points match the Point System sheet', async () => {
  const { rows } = await db.query<{ title: string; points: string }>(
    `select m.title, p.points from contest_movie_points p join movies m on m.id = p.movie_id where p.contest_id = $1`,
    [contestId],
  );
  const got = new Map(rows.map((r) => [r.title, Number(r.points)]));
  assert.equal(got.size, fixture.movies.length);
  for (const m of fixture.movies) assert.equal(got.get(m.title), m.expected_points, m.title);
  assert.equal(got.get('Oppenheimer'), 23);
  assert.equal([...got.values()].reduce((a, b) => a + b, 0), 230.5);
});

test('nominations replace extra points instead of adding to them', async () => {
  // Barbie as a precursor-show "extra" (flat 0.5) that then got Oscar nominations.
  await db.query(
    `update contest_movies set flat_points = 0.5 where contest_id = $1 and movie_id = (select id from movies where title = 'Barbie')`,
    [contestId],
  );
  const { rows } = await db.query<{ points: string }>(
    `select p.points from contest_movie_points p join movies m on m.id = p.movie_id where p.contest_id = $1 and m.title = 'Barbie'`,
    [contestId],
  );
  assert.equal(Number(rows[0].points), 14);
  // Changing the contest-wide extra value moves every un-nominated movie without an override.
  await db.query(`update contests set extra_points = 1 where id = $1`, [contestId]);
  const extra = await db.query<{ points: string }>(
    `select p.points from contest_movie_points p join movies m on m.id = p.movie_id where p.contest_id = $1 and m.title = 'Saltburn'`,
    [contestId],
  );
  assert.equal(Number(extra.rows[0].points), 1);
  await db.query(`update contests set extra_points = 0.5 where id = $1`, [contestId]);
});

test('leaderboard reproduces contestant movie points and ranks', { skip: !contestants.length && 'private/oscars-2024-contestants.json not present' }, async () => {
  const rows = await asUser(db, userIds.get('Kris J.')!, async (tx) =>
    (await tx.query<{ display_name: string; points: string; rank: number }>(
      `select display_name, points, rank from contest_leaderboard where contest_id = $1 order by rank`,
      [contestId],
    )).rows,
  );
  assert.equal(rows.length, contestants.length);
  const got = new Map(rows.map((r) => [r.display_name, Number(r.points)]));
  for (const c of contestants) {
    assert.equal(got.get(c.name), c.expected_movie_points + (SHEET_CORRECTIONS[c.name] ?? 0), c.name);
  }
  assert.equal(got.get('Kris J.'), 222.5);
  assert.equal(rows[0].display_name, 'Kris J.'); // movie points only; the sheet's ballot bonus is not modeled yet
});
