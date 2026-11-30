#!/usr/bin/env python3
"""Extract the 2024 Oscar Challenge workbook (private/, not committed) into:

  data/oscars-2024.json                    categories, weights, nominations (public facts)
  private/oscars-2024-contestants.json     contestants' seen marks and expected scores

Stdlib only (reads the .xlsx as zipped XML). The fixtures drive the scoring
regression test (tests/scoring.test.ts) and the demo import script.

Usage: python3 scripts/extract-2024.py
"""
import csv
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / 'private' / '2024 Oscar Challenge.xlsx'
CSV = ROOT / 'private' / '2024 Oscar Challenge - Oscar Contest.csv'
OUT = ROOT / 'data' / 'oscars-2024.json'
OUT_PRIVATE = ROOT / 'private' / 'oscars-2024-contestants.json'
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

# Point System column -> category name (matches src/lib/oscarTemplate.ts).
COLUMNS = {
    'C': 'Best Picture', 'D': 'Lead Actor', 'E': 'Lead Actress', 'F': 'Supporting Actor',
    'G': 'Supporting Actress', 'H': 'Best Director', 'I': 'Animated Feature', 'J': 'Animated Short',
    'K': 'Adapted Screenplay', 'L': 'Original Screenplay', 'M': 'Cinematography',
    'N': 'Documentary Feature', 'O': 'Documentary Short', 'P': 'Live Action Short',
    'Q': 'International Feature Film', 'R': 'Film Editing', 'T': 'Production Design',
    'U': 'Original Score', 'V': 'Original Song', 'W': 'Makeup and Hairstyling',
    'X': 'Costume Design', 'Y': 'Visual Effects', 'Z': 'Sound',
}
# Category weights table (Point System!AB:AC) uses slightly different names.
WEIGHT_NAMES = {
    'Best Documentary Feature': 'Documentary Feature',
    'Best International Feature Film': 'International Feature Film',
    'Makeup and Hair': 'Makeup and Hairstyling',
    'Best Documentary Short Subject': 'Documentary Short',
    'Best Live Action Short Film': 'Live Action Short',
}


def read_sheet(zf: zipfile.ZipFile, name: str) -> dict[str, str]:
    strings = [
        ''.join(t.text or '' for t in si.iter(NS + 't'))
        for si in ET.fromstring(zf.read('xl/sharedStrings.xml')).findall(NS + 'si')
    ]
    wb = ET.fromstring(zf.read('xl/workbook.xml'))
    rels = ET.fromstring(zf.read('xl/_rels/workbook.xml.rels'))
    rid = next(s.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
               for s in wb.iter(NS + 'sheet') if s.get('name') == name)
    target = next(r.get('Target') for r in rels if r.get('Id') == rid).lstrip('/').removeprefix('xl/')
    cells = {}
    for c in ET.fromstring(zf.read('xl/' + target)).iter(NS + 'c'):
        v = c.find(NS + 'v')
        if v is None:
            continue
        cells[c.get('r')] = strings[int(v.text)] if c.get('t') == 's' else v.text
    return cells


def main():
    with zipfile.ZipFile(XLSX) as zf:
        cells = read_sheet(zf, 'Point System')

    rows = sorted({int(re.sub(r'\D', '', ref)) for ref in cells})
    weights = {}
    for r in rows:
        name, w = cells.get(f'AB{r}'), cells.get(f'AC{r}')
        if name and w and name != 'TOTAL' and r > 1:
            weights[WEIGHT_NAMES.get(name.strip(), name.strip())] = float(w)

    movies = []
    for r in rows:
        title = cells.get(f'A{r}')
        if r == 1 or not title or title == 'TOTAL' or title.startswith('Movies On'):
            continue
        expected = float(cells.get(f'B{r}', 0))
        nominations = []
        for col, cat in COLUMNS.items():
            if f'{col}{r}' in cells:
                count = round(float(cells[f'{col}{r}']) / weights[cat])
                nominations.append({'category': cat, 'count': count})
        flat = 0.0 if nominations else expected  # non-nominated "extras" carry flat points
        movies.append({'title': title.strip(), 'flat_points': flat, 'nominations': nominations, 'expected_points': expected})

    with CSV.open(newline='', encoding='utf-8-sig') as f:
        grid = list(csv.reader(f))
    names = [n.strip() for n in grid[0][2:]]
    seen = {n: [] for n in names}
    totals, bonus = {}, {}
    for row in grid[1:]:
        label = row[0].strip()
        if label == 'TOTAL POINTS':
            totals = dict(zip(names, (float(x or 0) for x in row[2:])))
        elif label.startswith('Bonus Points'):
            bonus = dict(zip(names, (float(x or 0) for x in row[2:])))
        elif row[1].strip() and not label.endswith('Point Movies'):
            for n, mark in zip(names, row[2:]):
                if mark.strip().lower() == 'x':
                    seen[n].append(label)

    contestants = [
        {'name': n, 'seen': seen[n], 'expected_movie_points': totals[n] - bonus.get(n, 0), 'ballot_bonus': bonus.get(n, 0)}
        for n in names
    ]
    OUT.write_text(json.dumps({
        'categories': [{'name': k, 'weight': v} for k, v in weights.items()],
        'movies': movies,
    }, indent=2, ensure_ascii=False) + '\n')
    OUT_PRIVATE.write_text(json.dumps({'contestants': contestants}, indent=2, ensure_ascii=False) + '\n')
    print(f'Wrote {OUT.relative_to(ROOT)}: {len(weights)} categories, {len(movies)} movies')
    print(f'Wrote {OUT_PRIVATE.relative_to(ROOT)}: {len(contestants)} contestants')


if __name__ == '__main__':
    main()
