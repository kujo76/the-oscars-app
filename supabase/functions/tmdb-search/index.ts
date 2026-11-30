// Proxies TMDB movie search so the API key never ships to the client.
// TMDB requires every word to match, so a single typo ("One Floo over the Cuckoo's Nest")
// returns nothing. When that happens we retry with each word left out in turn and rank
// the combined results by spelling similarity to the original query.
// Body: { query: string, year?: number }                → { results: Movie[] }
//   or: { queries: { query: string, year?: number }[] } → { batches: { results: Movie[] }[] }  (max 60)
import { corsHeaders, json } from '../_shared/cors.ts';

const TMDB_TOKEN = Deno.env.get('TMDB_READ_TOKEN');
const MAX_BATCH = 60;
const CONCURRENCY = 6;

type TmdbMovie = {
  id: number;
  title: string;
  release_date?: string;
  poster_path: string | null;
  overview: string;
};

type Movie = { tmdb_id: number; title: string; release_year: number | null; poster_path: string | null; overview: string };

const normalize = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Dice coefficient over character pairs (same measure the client uses to rank). */
function similarity(a: string, b: string) {
  const pairs = (s: string) => Array.from({ length: s.length + 1 }, (_, i) => ` ${s} `.slice(i, i + 2));
  const x = pairs(normalize(a));
  const counts = new Map<string, number>();
  for (const g of x) counts.set(g, (counts.get(g) ?? 0) + 1);
  let overlap = 0;
  const y = pairs(normalize(b));
  for (const g of y) {
    const c = counts.get(g);
    if (c) {
      overlap++;
      counts.set(g, c - 1);
    }
  }
  return (2 * overlap) / (x.length + y.length);
}

const MAX_FUZZY_WORDS = 8;
const FUZZY_MIN_SIMILARITY = 0.5;

async function search(query: string, year?: number, limit = 20): Promise<Movie[]> {
  if (typeof query !== 'string' || query.trim().length < 2) return [];
  const exact = await searchOnce(query, year, 20);
  if (exact.length) return exact.slice(0, limit);

  // Typo fallback: leave each word out in turn.
  const words = query.trim().split(/\s+/);
  if (words.length < 2 || words.length > MAX_FUZZY_WORDS) return [];
  const variants = words.map((_, i) => words.filter((__, j) => j !== i).join(' ')).filter((v) => normalize(v).length >= 2);
  const merged = new Map<number, Movie>();
  for (const results of await Promise.all(variants.map((v) => searchOnce(v, year, 20)))) {
    for (const m of results) merged.set(m.tmdb_id, m);
  }
  const ranked = [...merged.values()].sort((a, b) => similarity(query, b.title) - similarity(query, a.title));
  // Nothing resembling the query (e.g. only unrelated films from the hinted year): report no
  // results so the caller can retry without the year.
  if (!ranked.length || similarity(query, ranked[0].title) < FUZZY_MIN_SIMILARITY) return [];
  return ranked.slice(0, limit);
}

async function searchOnce(query: string, year: number | undefined, limit: number): Promise<Movie[]> {
  const params = new URLSearchParams({ query: query.trim(), include_adult: 'false', language: 'en-US', page: '1' });
  if (year) params.set('year', String(year));
  const res = await fetch(`https://api.themoviedb.org/3/search/movie?${params}`, {
    headers: { Authorization: `Bearer ${TMDB_TOKEN}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`TMDB error ${res.status}`);
  const data = (await res.json()) as { results: TmdbMovie[] };
  return data.results.slice(0, limit).map((m) => ({
    tmdb_id: m.id,
    title: m.title,
    release_year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
    poster_path: m.poster_path,
    overview: m.overview,
  }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!TMDB_TOKEN) return json({ error: 'TMDB_READ_TOKEN is not configured' }, 500);

  const body = await req.json().catch(() => ({}));
  try {
    if (Array.isArray(body.queries)) {
      const queries = (body.queries as { query: string; year?: number }[]).slice(0, MAX_BATCH);
      const batches: { results: Awaited<ReturnType<typeof search>> }[] = new Array(queries.length);
      let next = 0;
      await Promise.all(
        Array.from({ length: CONCURRENCY }, async () => {
          while (next < queries.length) {
            const i = next++;
            // A year hint that finds nothing (e.g. festival vs. release year) falls back to any year.
            let results = await search(queries[i].query, queries[i].year, 5);
            if (!results.length && queries[i].year) results = await search(queries[i].query, undefined, 5);
            batches[i] = { results };
          }
        }),
      );
      return json({ batches });
    }
    return json({ results: await search(body.query, body.year) });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
