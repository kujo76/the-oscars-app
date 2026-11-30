// Imports the 2024 Oscar Challenge (data/oscars-2024.json) into an existing group
// as a demo contest: categories with weights, movies matched on TMDB, nominations
// and flat-point extras. Contestants' watch marks are not imported (they aren't app users).
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... TMDB_READ_TOKEN=... \
//     node scripts/import-2024.ts <groupId>
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Fixture = {
  categories: { name: string; weight: number }[];
  movies: { title: string; flat_points: number; nominations: { category: string; count: number }[] }[];
};

const groupId = process.argv[2];
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TMDB_READ_TOKEN } = process.env;
if (!groupId || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !TMDB_READ_TOKEN) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... TMDB_READ_TOKEN=... node scripts/import-2024.ts <groupId>');
  process.exit(1);
}

const fixture: Fixture = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'data', 'oscars-2024.json'), 'utf8'));
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped client (no generated DB types)
function check(res: { data: any; error: { message: string } | null }, what: string): any {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  if (res.data == null) throw new Error(`${what}: no data`);
  return res.data;
}

/** 2024 ceremony films were mostly released in 2023; fall back to any year, then a stub row. */
async function findOnTmdb(title: string) {
  for (const year of [2023, 2022, undefined]) {
    const params = new URLSearchParams({ query: title, include_adult: 'false' });
    if (year) params.set('primary_release_year', String(year));
    const res = await fetch(`https://api.themoviedb.org/3/search/movie?${params}`, {
      headers: { Authorization: `Bearer ${TMDB_READ_TOKEN}` },
    });
    const { results } = (await res.json()) as { results: { id: number; title: string; release_date?: string; poster_path: string | null; overview: string }[] };
    if (results?.length) return results[0];
  }
  return null;
}

const group = check(await db.from('groups').select('id, name, owner_id').eq('id', groupId).single(), 'load group');
const contest = check(
  await db
    .from('contests')
    .insert({
      group_id: group.id,
      name: '2024 Oscar Challenge (demo)',
      description: "Imported from the 2024 spreadsheet. Points per movie = the weights of each of its nominations.",
      created_by: group.owner_id,
      status: 'closed',
    })
    .select()
    .single(),
  'create contest',
);
console.log(`Created contest ${contest.id} in "${group.name}"`);

const cats = check(
  await db
    .from('contest_categories')
    .insert(fixture.categories.map((c, i) => ({ contest_id: contest.id, name: c.name, weight: c.weight, sort_order: i + 1 })))
    .select('id, name'),
  'create categories',
);
const catId = new Map<string, string>(cats.map((c: { id: string; name: string }) => [c.name, c.id]));

for (const m of fixture.movies) {
  const hit = await findOnTmdb(m.title);
  const row: { tmdb_id: number | null; title: string; release_year: number | null; poster_path: string | null; overview: string | null } = hit
    ? { tmdb_id: hit.id, title: hit.title, release_year: hit.release_date ? Number(hit.release_date.slice(0, 4)) : null, poster_path: hit.poster_path, overview: hit.overview }
    : { tmdb_id: null, title: m.title, release_year: null, poster_path: null, overview: null };
  const movie = hit
    ? check(await db.from('movies').upsert(row, { onConflict: 'tmdb_id' }).select('id').single(), `movie ${m.title}`)
    : check(await db.from('movies').insert(row).select('id').single(), `movie ${m.title}`);
  const cm = check(
    await db.from('contest_movies').insert({ contest_id: contest.id, movie_id: movie.id, flat_points: m.flat_points }).select('id').single(),
    `contest movie ${m.title}`,
  );
  const noms = m.nominations.flatMap((n) => Array.from({ length: n.count }, () => ({ category_id: catId.get(n.category), contest_movie_id: cm.id })));
  if (noms.length) {
    const { error } = await db.from('nominations').insert(noms);
    if (error) throw new Error(`nominations ${m.title}: ${error.message}`);
  }
  console.log(`${hit ? '✓' : '?'} ${m.title}${hit && hit.title !== m.title ? ` → ${hit.title}` : ''}`);
}
console.log('Done. Titles marked ? were not found on TMDB and were added without a poster.');
