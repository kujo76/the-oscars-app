// Proxies TMDB movie search so the API key never ships to the client.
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

async function search(query: string, year?: number, limit = 20) {
  if (typeof query !== 'string' || query.trim().length < 2) return [];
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
