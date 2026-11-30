// Proxies TMDB movie search so the API key never ships to the client.
// Body: { query: string, year?: number }
import { corsHeaders, json } from '../_shared/cors.ts';

const TMDB_TOKEN = Deno.env.get('TMDB_READ_TOKEN');

type TmdbMovie = {
  id: number;
  title: string;
  release_date?: string;
  poster_path: string | null;
  overview: string;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (!TMDB_TOKEN) return json({ error: 'TMDB_READ_TOKEN is not configured' }, 500);

  const { query, year } = await req.json().catch(() => ({}));
  if (typeof query !== 'string' || query.trim().length < 2) return json({ results: [] });

  const params = new URLSearchParams({ query: query.trim(), include_adult: 'false', language: 'en-US', page: '1' });
  if (year) params.set('primary_release_year', String(year));

  const res = await fetch(`https://api.themoviedb.org/3/search/movie?${params}`, {
    headers: { Authorization: `Bearer ${TMDB_TOKEN}`, Accept: 'application/json' },
  });
  if (!res.ok) return json({ error: `TMDB error ${res.status}` }, 502);

  const data = (await res.json()) as { results: TmdbMovie[] };
  return json({
    results: data.results.slice(0, 20).map((m) => ({
      tmdb_id: m.id,
      title: m.title,
      release_year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
      poster_path: m.poster_path,
      overview: m.overview,
    })),
  });
});
