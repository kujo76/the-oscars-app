// Row-level security: who can see and change what.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { asUser, createDb, createUser, type Db } from './db.ts';

let db: Db;
let owner: string, admin: string, member: string, outsider: string, invitee: string;
let groupId: string, contestId: string, joinCode: string;

before(async () => {
  db = await createDb();
  owner = await createUser(db, 'Owner');
  admin = await createUser(db, 'Admin');
  member = await createUser(db, 'Member');
  outsider = await createUser(db, 'Outsider');

  await asUser(db, owner, async (tx) => {
    const g = await tx.query<{ id: string; join_code: string }>(
      `insert into groups (name, description, owner_id) values ('G', 'D', $1) returning id, join_code`,
      [owner],
    );
    groupId = g.rows[0].id;
    joinCode = g.rows[0].join_code;
  });
  for (const u of [admin, member]) await asUser(db, u, (tx) => tx.query(`select join_group($1)`, [joinCode]));
  await asUser(db, owner, async (tx) => {
    await tx.query(`select set_member_role($1, $2, 'admin')`, [groupId, admin]);
    await tx.query(`insert into group_invites (group_id, email, invited_by) values ($1, 'new.person@example.com', $2)`, [groupId, owner]);
  });
  invitee = await createUser(db, 'New Person', 'New.Person@example.com');
  await asUser(db, member, async (tx) => {
    const c = await tx.query<{ id: string }>(
      `insert into contests (group_id, name, description, created_by) values ($1, 'C', 'D', $2) returning id`,
      [groupId, member],
    );
    contestId = c.rows[0].id;
  });
});

const count = async (tx: Db, sql: string, params: unknown[] = []) =>
  Number((await tx.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);

test('creator becomes owner; non-members cannot see the group', async () => {
  const role = await asUser(db, owner, async (tx) =>
    (await tx.query<{ role: string }>(`select role from group_members where group_id = $1 and user_id = $2`, [groupId, owner])).rows[0].role,
  );
  assert.equal(role, 'owner');
  assert.equal(await asUser(db, outsider, (tx) => count(tx, `select * from groups where id = $1`, [groupId])), 0);
  assert.equal(await asUser(db, outsider, (tx) => count(tx, `select * from contests where group_id = $1`, [groupId])), 0);
  assert.equal(await asUser(db, member, (tx) => count(tx, `select * from groups where id = $1`, [groupId])), 1);
});

test('only the owner can grant admin', async () => {
  await assert.rejects(
    asUser(db, admin, (tx) => tx.query(`select set_member_role($1, $2, 'admin')`, [groupId, member])),
    /only the group owner/,
  );
});

test('pending email invites are claimed on sign-in (case-insensitive)', async () => {
  const joined = await asUser(db, invitee, async (tx) => (await tx.query(`select * from claim_email_invites()`)).rows.length);
  assert.equal(joined, 1);
  assert.equal(await asUser(db, invitee, (tx) => count(tx, `select * from groups where id = $1`, [groupId])), 1);
});

test('members cannot see invites or edit contests they did not create', async () => {
  assert.equal(await asUser(db, member, (tx) => count(tx, `select * from group_invites`)), 0);
  assert.equal(await asUser(db, admin, (tx) => count(tx, `select * from group_invites`)), 1);

  // invitee is a plain member; the contest belongs to `member`.
  const updated = await asUser(db, invitee, (tx) =>
    tx.query(`update contests set name = 'hacked' where id = $1 returning id`, [contestId]),
  );
  assert.equal(updated.rows.length, 0);
  await assert.rejects(
    asUser(db, invitee, (tx) =>
      tx.query(`insert into contest_categories (contest_id, name, weight) values ($1, 'X', 1)`, [contestId]),
    ),
    /row-level security/,
  );
  // The contest creator and group admins can.
  for (const u of [member, admin]) {
    const r = await asUser(db, u, (tx) =>
      tx.query(`insert into contest_categories (contest_id, name, weight) values ($1, 'Best Picture', 4) returning id`, [contestId]),
    );
    assert.equal(r.rows.length, 1);
  }
});

test('users can only write their own watch logs; group-mates can read them', async () => {
  const movieId = await asUser(db, member, async (tx) =>
    (await tx.query<{ upsert_movie: string }>(`select upsert_movie(1, 'Oppenheimer', 2023, null, null)`)).rows[0].upsert_movie,
  );
  await asUser(db, member, (tx) => tx.query(`insert into watch_logs (movie_id, rating, review) values ($1, 4.5, 'Great')`, [movieId]));
  await assert.rejects(
    asUser(db, outsider, (tx) => tx.query(`insert into watch_logs (user_id, movie_id) values ($1, $2)`, [member, movieId])),
    /row-level security/,
  );
  assert.equal(await asUser(db, owner, (tx) => count(tx, `select * from watch_logs where user_id = $1`, [member])), 1);
  assert.equal(await asUser(db, outsider, (tx) => count(tx, `select * from watch_logs where user_id = $1`, [member])), 0);
  await assert.rejects(
    asUser(db, member, (tx) => tx.query(`update watch_logs set rating = 3.3 where movie_id = $1`, [movieId])),
    /check constraint/,
  );
});

test('invalid join tokens are rejected', async () => {
  await assert.rejects(asUser(db, outsider, (tx) => tx.query(`select join_group('nope')`)), /invalid or expired/);
});

test('bulk import RPCs: managers only, atomic, idempotent with replace', async () => {
  const [m1, m2] = await asUser(db, member, async (tx) => [
    (await tx.query<{ id: string }>(`select upsert_movie(101, 'Film A', 2026, null, null) as id`)).rows[0].id,
    (await tx.query<{ id: string }>(`select upsert_movie(102, 'Film B', 2026, null, null) as id`)).rows[0].id,
  ]);
  // Plain members (invitee) can't import into someone else's contest.
  await assert.rejects(
    asUser(db, invitee, (tx) => tx.query(`select add_contest_movies($1, $2, 'Globes')`, [contestId, [m1]])),
    /not allowed/,
  );
  const added = await asUser(db, member, async (tx) =>
    (await tx.query<{ n: number }>(`select add_contest_movies($1, $2, 'Golden Globes') as n`, [contestId, [m1, m2]])).rows[0].n,
  );
  assert.equal(added, 2);
  // Re-adding is a no-op for movies but still tags the new source.
  await asUser(db, member, (tx) => tx.query(`select add_contest_movies($1, $2, 'BAFTA')`, [contestId, [m1]]));
  assert.equal(await asUser(db, owner, (tx) => count(tx, `select * from contest_movie_sources`)), 3);

  const cat = await asUser(db, member, async (tx) =>
    (await tx.query<{ id: string }>(`insert into contest_categories (contest_id, name, weight) values ($1, 'Lead Actor', 3) returning id`, [contestId])).rows[0].id,
  );
  const rows = JSON.stringify([
    { category_id: cat, movie_id: m1, nominee_label: 'Someone' },
    { category_id: cat, movie_id: m2, nominee_label: '' },
  ]);
  for (let i = 0; i < 2; i++) {
    await asUser(db, member, (tx) => tx.query(`select import_nominations($1, $2::jsonb, true)`, [contestId, rows]));
  }
  assert.equal(await asUser(db, member, (tx) => count(tx, `select * from nominations where category_id = $1`, [cat])), 2);

  // A category from another contest is rejected and nothing is written.
  const other = await asUser(db, admin, async (tx) =>
    (await tx.query<{ id: string }>(`insert into contests (group_id, name, description, created_by) values ($1, 'C2', 'D', $2) returning id`, [groupId, admin])).rows[0].id,
  );
  await assert.rejects(
    asUser(db, admin, (tx) => tx.query(`select import_nominations($1, $2::jsonb)`, [other, rows])),
    /does not belong/,
  );
});

test('import_nominations creates new categories atomically', async () => {
  const film = await asUser(db, member, async (tx) =>
    (await tx.query<{ id: string }>(`select upsert_movie(201, 'Film C', 2026, null, null) as id`)).rows[0].id,
  );
  const n = await asUser(db, member, async (tx) =>
    (await tx.query<{ n: number }>(`select import_nominations($1, $2::jsonb, true, $3::jsonb) as n`, [
      contestId,
      JSON.stringify([{ category_key: 'k1', movie_id: film, nominee_label: null }]),
      JSON.stringify([{ key: 'k1', name: 'Casting', weight: 1.5 }]),
    ])).rows[0].n,
  );
  assert.equal(n, 1);
  const cat = await asUser(db, member, async (tx) =>
    (await tx.query<{ weight: string }>(`select weight from contest_categories where contest_id = $1 and name = 'Casting'`, [contestId])).rows,
  );
  assert.deepEqual(cat.map((c) => Number(c.weight)), [1.5]);

  // A bad row rolls back the new category too.
  await assert.rejects(
    asUser(db, member, (tx) =>
      tx.query(`select import_nominations($1, $2::jsonb, true, $3::jsonb)`, [
        contestId,
        JSON.stringify([{ category_key: 'missing', movie_id: film }]),
        JSON.stringify([{ key: 'k2', name: 'Stunts', weight: 1 }]),
      ]),
    ),
    /does not belong/,
  );
  assert.equal(await asUser(db, member, (tx) => count(tx, `select * from contest_categories where name = 'Stunts'`)), 0);
});
