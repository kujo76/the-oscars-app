// App admins: only admins can use the admin_* functions, nobody can make themselves an admin,
// and merging an added person moves their history onto the real account.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { asUser, createDb, createUser, type Db } from './db.ts';

let db: Db;
let admin: string, real: string, added: string, group: string;
let movieA: string, movieB: string;

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0];

before(async () => {
  db = await createDb();
  admin = await createUser(db, 'Admin');
  real = await createUser(db, 'Celeste');
  // What the Edge Function does for "Add a person": an auth user, then mark who added them.
  added = await createUser(db, 'Celeste S.', 'person-1@people.noveltybuckets.invalid');
  await db.query(`update profiles set is_app_admin = true where id = $1`, [admin]);
  await db.query(`update profiles set added_by = $1, email = null where id = $2`, [admin, added]);
  group = (await asUser(db, admin, (tx) => one<{ id: string }>(tx, `insert into groups (name, description, owner_id) values ('Crew', 'x', $1) returning id`, [admin]))).id;
  await asUser(db, admin, async (tx) => {
    movieA = (await one<{ id: string }>(tx, `select upsert_movie(1, 'Oppenheimer', 2023, null, null) as id`)).id;
    movieB = (await one<{ id: string }>(tx, `select upsert_movie(2, 'Barbie', 2023, null, null) as id`)).id;
  });
});

test('only app admins can list people or change groups', async () => {
  const rows = await asUser(db, admin, (tx) => tx.query<{ id: string; groups: unknown[] }>(`select * from admin_people()`));
  assert.equal(rows.rows.length, 3);
  await assert.rejects(asUser(db, real, (tx) => tx.query(`select * from admin_people()`)), /App admins only/);
  await assert.rejects(
    asUser(db, real, (tx) => tx.query(`select admin_set_group_member($1, $2, true)`, [real, group])),
    /App admins only/,
  );
});

test('people cannot make themselves admins, but can still rename themselves', async () => {
  await assert.rejects(
    asUser(db, real, (tx) => tx.query(`update profiles set is_app_admin = true where id = $1`, [real])),
    /Only an app admin/,
  );
  await asUser(db, real, (tx) => tx.query(`update profiles set display_name = 'Celeste' where id = $1`, [real]));
});

test('admins add people to groups (never removing the owner) and rename them', async () => {
  await asUser(db, admin, (tx) => tx.query(`select admin_set_group_member($1, $2, true)`, [added, group]));
  await asUser(db, admin, (tx) => tx.query(`select admin_rename_person($1, 'Celeste Smith')`, [added]));
  const p = await asUser(db, admin, (tx) => one<{ display_name: string; groups: { name: string }[] }>(tx, `select * from admin_people() where id = $1`, [added]));
  assert.equal(p.display_name, 'Celeste Smith');
  assert.deepEqual(p.groups.map((g) => g.name), ['Crew']);
  await assert.rejects(
    asUser(db, admin, (tx) => tx.query(`select admin_set_group_member($1, $2, false)`, [admin, group])),
    /owner can't be removed/,
  );
});

test('merging moves seen history and groups, keeping the real account’s entry on overlap', async () => {
  // Entered for the added person (while an admin viewed as them): both movies, Barbie rated.
  await asUser(db, added, async (tx) => {
    await tx.query(`insert into activity_logs (item_id) values ($1)`, [movieA]);
    await tx.query(`insert into activity_logs (item_id, rating) values ($1, 4)`, [movieB]);
  });
  // The real account had already checked off Barbie, unrated.
  await asUser(db, real, (tx) => tx.query(`insert into activity_logs (item_id) values ($1)`, [movieB]));

  await assert.rejects(
    asUser(db, admin, (tx) => tx.query(`select admin_merge_person($1, $2)`, [real, added])),
    /Only a person an admin added/,
  );
  await asUser(db, admin, (tx) => tx.query(`select admin_merge_person($1, $2)`, [added, real]));

  const logs = await db.query<{ item_id: string; rating: string | null }>(
    `select item_id, rating from activity_logs where user_id = $1 order by item_id`,
    [real],
  );
  assert.equal(logs.rows.length, 2);
  assert.equal(Number(logs.rows.find((r) => r.item_id === movieB)!.rating), 4);
  assert.equal(Number((await one<{ n: number }>(db, `select count(*)::int n from activity_logs where user_id = $1`, [added])).n), 0);
  assert.equal(Number((await one<{ n: number }>(db, `select count(*)::int n from group_members where user_id = $1 and group_id = $2`, [real, group])).n), 1);
  assert.equal(Number((await one<{ n: number }>(db, `select count(*)::int n from group_members where user_id = $1`, [added])).n), 0);
});
