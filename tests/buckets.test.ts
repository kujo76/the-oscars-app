// Personal buckets: ownership, privacy of custom items, shared "seen" status, members vs managers.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { asUser, createDb, createUser, type Db } from './db.ts';

let db: Db;
let alice: string, bob: string, carol: string;
let movieBucket: string, customBucket: string, casablanca: string;

const count = async (tx: Db, sql: string, params: unknown[] = []) =>
  Number((await tx.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);

before(async () => {
  db = await createDb();
  alice = await createUser(db, 'Alice');
  bob = await createUser(db, 'Bob');
  carol = await createUser(db, 'Carol');
  await asUser(db, alice, async (tx) => {
    movieBucket = (await tx.query<{ id: string }>(
      `insert into buckets (owner_user_id, created_by, name, novelty) values ($1, $1, 'Films to see before I die', 'movie') returning id`,
      [alice],
    )).rows[0].id;
    customBucket = (await tx.query<{ id: string }>(
      `insert into buckets (owner_user_id, created_by, name, novelty) values ($1, $1, 'Life goals', 'custom') returning id`,
      [alice],
    )).rows[0].id;
    casablanca = (await tx.query<{ id: string }>(`select upsert_movie(289, 'Casablanca', 1942, null, null) as id`)).rows[0].id;
    await tx.query(`select add_bucket_items($1, $2)`, [movieBucket, [casablanca]]);
    await tx.query(`select add_custom_items($1, $2)`, [customBucket, ['Propose to Sam', '  ', 'See the aurora']]);
  });
});

test('owners create and read their own personal buckets; others cannot see them', async () => {
  assert.equal(await asUser(db, alice, (tx) => count(tx, `select * from buckets where owner_user_id = $1`, [alice])), 2);
  assert.equal(await asUser(db, bob, (tx) => count(tx, `select * from buckets`)), 0);
  // You can't create a bucket owned by someone else.
  await assert.rejects(
    asUser(db, bob, (tx) => tx.query(`insert into buckets (owner_user_id, created_by, name) values ($1, $2, 'x')`, [alice, bob])),
    /row-level security/,
  );
});

test('custom items are private to their bucket; movies are public reference data', async () => {
  assert.equal(await asUser(db, alice, (tx) => count(tx, `select * from items where novelty = 'custom'`)), 2); // blank title skipped
  assert.equal(await asUser(db, bob, (tx) => count(tx, `select * from items where novelty = 'custom'`)), 0);
  assert.equal(await asUser(db, bob, (tx) => count(tx, `select * from items where id = $1`, [casablanca])), 1);
});

test('only managers can change a bucket list', async () => {
  await assert.rejects(asUser(db, bob, (tx) => tx.query(`select add_custom_items($1, $2)`, [customBucket, ['Hack']])), /not allowed/);
  await asUser(db, alice, (tx) => tx.query(`insert into bucket_members (bucket_id, user_id, role) values ($1, $2, 'member'), ($1, $3, 'manager')`, [movieBucket, bob, carol]));
  // Bob (member) can see the bucket and its items but not edit it.
  assert.equal(await asUser(db, bob, (tx) => count(tx, `select * from bucket_items where bucket_id = $1`, [movieBucket])), 1);
  await assert.rejects(asUser(db, bob, (tx) => tx.query(`select add_bucket_items($1, $2)`, [movieBucket, [casablanca]])), /not allowed/);
  const deleted = await asUser(db, bob, (tx) => tx.query(`delete from bucket_items where bucket_id = $1 returning id`, [movieBucket]));
  assert.equal(deleted.rows.length, 0);
  // Carol (manager) can.
  const godfather = await asUser(db, carol, async (tx) => (await tx.query<{ id: string }>(`select upsert_movie(238, 'The Godfather', 1972, null, null) as id`)).rows[0].id);
  assert.equal(await asUser(db, carol, async (tx) => (await tx.query<{ n: number }>(`select add_bucket_items($1, $2) as n`, [movieBucket, [godfather]])).rows[0].n), 1);
});

test('seen is shared across buckets; members see each other\'s progress', async () => {
  await asUser(db, bob, (tx) => tx.query(`insert into activity_logs (item_id) values ($1)`, [casablanca]));
  // Alice shares a bucket with Bob, so she sees his check-off and his profile.
  assert.equal(await asUser(db, alice, (tx) => count(tx, `select * from activity_logs where user_id = $1`, [bob])), 1);
  assert.equal(await asUser(db, alice, (tx) => count(tx, `select * from profiles where id = $1`, [bob])), 1);
  const board = await asUser(db, alice, async (tx) =>
    (await tx.query<{ display_name: string; items_done: number }>(
      `select display_name, items_done from bucket_leaderboard where bucket_id = $1 order by display_name`,
      [movieBucket],
    )).rows,
  );
  assert.deepEqual(board.map((r) => [r.display_name, r.items_done]), [['Alice', 0], ['Bob', 1], ['Carol', 0]]);
});

test('members can leave; owners stay', async () => {
  await asUser(db, bob, (tx) => tx.query(`delete from bucket_members where bucket_id = $1 and user_id = $2`, [movieBucket, bob]));
  assert.equal(await asUser(db, bob, (tx) => count(tx, `select * from buckets where id = $1`, [movieBucket])), 0);
});

test('deleting a bucket removes its custom items and their check-offs, but not movies', async () => {
  const items = await asUser(db, alice, async (tx) => (await tx.query<{ id: string }>(`select item_id as id from bucket_items where bucket_id = $1`, [customBucket])).rows);
  await asUser(db, alice, (tx) => tx.query(`insert into activity_logs (item_id) values ($1)`, [items[0].id]));
  await asUser(db, alice, (tx) => tx.query(`delete from buckets where id = $1`, [customBucket]));
  assert.equal(Number((await db.query<{ n: number }>(`select count(*)::int as n from items where novelty = 'custom'`)).rows[0].n), 0);
  assert.equal(Number((await db.query<{ n: number }>(`select count(*)::int as n from activity_logs where item_id = $1`, [items[0].id])).rows[0].n), 0);
  await asUser(db, alice, (tx) => tx.query(`delete from buckets where id = $1`, [movieBucket]));
  assert.equal(Number((await db.query<{ n: number }>(`select count(*)::int as n from items where id = $1`, [casablanca])).rows[0].n), 1);
});
