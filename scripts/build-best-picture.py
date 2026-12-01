#!/usr/bin/env python3
"""Build the "Best Picture Winners" suggested bucket: data/suggested/best-picture-winners.json

Winners and their TMDB ids come from Wikidata (award received = Academy Award for Best
Picture, one film per ceremony). Titles, years, posters and overviews come from TMDB so
the app can add the movies without searching. Re-run after each Oscars ceremony.

Needs TMDB_READ_TOKEN in supabase/functions/.env. Stdlib only.

Usage: python3 scripts/build-best-picture.py
"""
import json
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'suggested' / 'best-picture-winners.json'
UA = 'NoveltyBuckets/0.1 (dataset build script)'

QUERY = """
SELECT ?film ?tmdb ?ceremonyLabel WHERE {
  ?film p:P166 ?st . ?st ps:P166 wd:Q102427 ; pq:P805 ?ceremony .
  ?film wdt:P4947 ?tmdb .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
"""


def tmdb_token() -> str:
    for line in (ROOT / 'supabase' / 'functions' / '.env').read_text().splitlines():
        if line.startswith('TMDB_READ_TOKEN='):
            return line.split('=', 1)[1].strip().strip('"')
    raise SystemExit('TMDB_READ_TOKEN missing from supabase/functions/.env')


def get_json(url: str, headers: dict) -> dict:
    req = urllib.request.Request(url, headers={'User-Agent': UA, **headers})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.load(res)


def winners() -> list[tuple[int, int]]:
    """(ceremony number, tmdb id), one per ceremony."""
    url = 'https://query.wikidata.org/sparql?' + urllib.parse.urlencode({'query': QUERY})
    rows = get_json(url, {'Accept': 'application/sparql-results+json'})['results']['bindings']
    by_ceremony: dict[int, int] = {}
    for r in rows:
        m = re.match(r'(\d+)', r['ceremonyLabel']['value'])
        if m:
            by_ceremony.setdefault(int(m.group(1)), int(r['tmdb']['value']))
    return sorted(by_ceremony.items())


def main() -> None:
    token = tmdb_token()
    found = winners()
    expected = set(range(1, max(c for c, _ in found) + 1))
    missing = expected - {c for c, _ in found}
    if missing:
        raise SystemExit(f'Wikidata has no winner for ceremonies {sorted(missing)}')

    def details(item: tuple[int, int]) -> dict:
        ceremony, tmdb_id = item
        m = get_json(
            f'https://api.themoviedb.org/3/movie/{tmdb_id}',
            {'Authorization': f'Bearer {token}', 'Accept': 'application/json'},
        )
        return {
            'ceremony': ceremony,
            'tmdb_id': tmdb_id,
            'title': m['title'],
            'release_year': int(m['release_date'][:4]) if m.get('release_date') else None,
            'poster_path': m.get('poster_path'),
            'overview': m.get('overview') or None,
        }

    with ThreadPoolExecutor(6) as pool:
        movies = list(pool.map(details, found))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        'id': 'best-picture-winners',
        'name': 'Best Picture Winners',
        'description': f'Every Academy Award for Best Picture winner, from Wings to {movies[-1]["title"]}.',
        'novelty': 'movie',
        'source': 'Wikidata (winners) and TMDB (movie details)',
        'movies': movies,
    }, indent=1, ensure_ascii=False) + '\n')
    print(f'Wrote {len(movies)} winners to {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
