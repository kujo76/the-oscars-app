import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanLine,
  isNomineeCategory,
  matchCategory,
  matchKnownTitle,
  nomineeCandidates,
  normalizeTitle,
  parseNominations,
  parseTitleList,
  CLOSE_THRESHOLD,
  rankResults,
  similarity,
  suggestCategory,
  titleCell,
  titleVariants,
} from '../src/lib/importParsing.ts';
import { OSCAR_CATEGORIES } from '../src/lib/oscarTemplate.ts';

const categories = OSCAR_CATEGORIES.map((c, i) => ({ id: `c${i}`, name: c.name }));
const known = new Set(['Oppenheimer', 'Barbie', 'Red, White and Blue', 'Nǎi Nai and Wài Pó', 'The Holdovers'].map(normalizeTitle));

test('normalizes titles for matching', () => {
  assert.equal(normalizeTitle('Nǎi Nai & Wài Pó'), 'nai nai and wai po');
  assert.equal(normalizeTitle('The Holdovers'), 'holdovers');
  assert.equal(normalizeTitle("Bobi Wine: The People's President"), 'bobi wine the people s president');
});

test('cleans list decoration', () => {
  assert.equal(cleanLine('  • Oppenheimer *'), 'Oppenheimer');
  assert.equal(cleanLine('3. Barbie'), 'Barbie');
  assert.equal(cleanLine('WINNER: Oppenheimer'), 'Oppenheimer');
  assert.equal(cleanLine('Oppenheimer (winner)'), 'Oppenheimer');
});

test('parses title lists with year hints and dedupes', () => {
  const r = parseTitleList('Oppenheimer (2023)\n- Barbie\n\nbarbie\nPoor Things');
  assert.deepEqual(r.map((t) => [t.title, t.year]), [['Oppenheimer', 2023], ['Barbie', null], ['Poor Things', null]]);
  assert.deepEqual(parseTitleList('Saltburn, Wonka; Air').map((t) => t.title), ['Saltburn', 'Wonka', 'Air']);
});

test('matches Academy and press category names', () => {
  const name = (h: string) => matchCategory(h, categories)?.name;
  assert.equal(name('Actor in a Leading Role'), 'Lead Actor');
  assert.equal(name('Best Actress'), 'Lead Actress');
  assert.equal(name('Directing'), 'Best Director');
  assert.equal(name('Writing (Adapted Screenplay)'), 'Adapted Screenplay');
  assert.equal(name('Music (Original Song):'), 'Original Song');
  assert.equal(name('Best Documentary Short Subject'), 'Documentary Short');
  assert.equal(name('Makeup and Hair'), 'Makeup and Hairstyling');
  assert.equal(name('Best Picture'), 'Best Picture');
  assert.equal(name('Oppenheimer'), undefined);
  assert.ok(isNomineeCategory('Supporting Actress'));
  assert.ok(!isNomineeCategory('Cinematography'));
});

test('matches nominee lines against known titles in either order', () => {
  assert.deepEqual(matchKnownTitle('Cillian Murphy, Oppenheimer', known), { film: 'Oppenheimer', label: 'Cillian Murphy' });
  assert.deepEqual(matchKnownTitle('Oppenheimer — Christopher Nolan', known), { film: 'Oppenheimer', label: 'Christopher Nolan' });
  assert.deepEqual(matchKnownTitle('Red, White and Blue', known), { film: 'Red, White and Blue', label: null });
  assert.deepEqual(matchKnownTitle("I'm Just Ken, Barbie", known), { film: 'Barbie', label: "I'm Just Ken" });
  assert.deepEqual(matchKnownTitle('Paul Giamatti – The Holdovers as Paul Hunham', known), { film: 'The Holdovers', label: 'Paul Giamatti' });
  assert.equal(matchKnownTitle('Poor Things', known), null);
});

test('offers candidate readings for unknown films', () => {
  assert.deepEqual(nomineeCandidates('Emma Stone, Poor Things', true)[0], { film: 'Poor Things', label: 'Emma Stone' });
  assert.deepEqual(nomineeCandidates('Poor Things – Yorgos Lanthimos', true)[1], { film: 'Poor Things', label: 'Yorgos Lanthimos' });
  assert.deepEqual(nomineeCandidates('Society of the Snow', false)[0], { film: 'Society of the Snow', label: null });
});

test('splits the spreadsheet-style list into category blocks', () => {
  const text = `Best Picture
American Fiction
Oppenheimer

Lead Actor
Cillian Murphy, Oppenheimer
Paul Giamatti, The Holdovers

Original Song
I'm Just Ken, Barbie

Casting
Oppenheimer`;
  const { blocks, orphanLines } = parseNominations(text, categories, known);
  assert.deepEqual(orphanLines, []);
  assert.deepEqual(
    blocks.map((b) => [b.header, b.category?.name ?? null, b.lines.length]),
    [['Best Picture', 'Best Picture', 2], ['Lead Actor', 'Lead Actor', 2], ['Original Song', 'Original Song', 1], ['Casting', null, 1]],
  );
});

test('handles official-format headers without blank lines', () => {
  const text = `ACTOR IN A LEADING ROLE
Bradley Cooper – Maestro
Cillian Murphy – Oppenheimer
DIRECTING
Oppenheimer – Christopher Nolan`;
  const { blocks } = parseNominations(text, categories, known);
  assert.deepEqual(blocks.map((b) => [b.category?.name, b.lines]), [
    ['Lead Actor', ['Bradley Cooper – Maestro', 'Cillian Murphy – Oppenheimer']],
    ['Best Director', ['Oppenheimer – Christopher Nolan']],
  ]);
});

test('reads the title cell from spreadsheet rows', () => {
  assert.deepEqual(parseTitleList('Hamnet\t16\nF1\t7\nOppenheimer\t23\tX\tX\t\tX').map((t) => t.title), ['Hamnet', 'F1', 'Oppenheimer']);
  assert.equal(titleCell('16\tHamnet'), 'Hamnet');
});

test('builds trimmed title variants', () => {
  assert.deepEqual(titleVariants('Hamnet 16').map((v) => [v.text, v.kind]), [['Hamnet 16', 'full'], ['Hamnet', 'trimmedNumbers']]);
  assert.deepEqual(titleVariants('F1 7').map((v) => [v.text, v.kind]), [['F1 7', 'full'], ['F1', 'trimmedNumbers']]);
  assert.deepEqual(
    titleVariants('Sinners extended cut').map((v) => [v.text, v.kind]),
    [['Sinners extended cut', 'full'], ['Sinners extended', 'trimmedWords'], ['Sinners', 'trimmedWords']],
  );
});

test('ranks results into exact / close / none', () => {
  const r = (title: string, release_year: number, tmdb_id: number) => ({ title, release_year, tmdb_id });
  const f1 = rankResults(
    [
      { variant: { text: 'F1 7', kind: 'full' }, variantIndex: 0, results: [r('Delta Force One: The Lost Patrol', 2000, 1)] },
      { variant: { text: 'F1', kind: 'trimmedNumbers' }, variantIndex: 1, results: [r('F1', 2025, 2), r('F1: The Movie Special', 2025, 3)] },
    ],
    2025,
  );
  assert.deepEqual(f1.map((x) => [x.result.title, x.confidence]), [
    ['F1', 'exact'],
    ['F1: The Movie Special', 'none'], // too short to trust as a prefix match
    ['Delta Force One: The Lost Patrol', 'none'],
  ]);
  const war = rankResults([{ variant: { text: 'War Is Over!', kind: 'full' }, variantIndex: 0, results: [r('WAR IS OVER! Inspired by the Music of John & Yoko', 2023, 4)] }]);
  assert.equal(war[0].confidence, 'close');
  const trimmed = rankResults([{ variant: { text: 'Sinners', kind: 'trimmedWords' }, variantIndex: 2, results: [r('Sinners', 2025, 5)] }]);
  assert.equal(trimmed[0].confidence, 'close');
  assert.ok(similarity('F1 7', 'Delta Force One: The Lost Patrol') < CLOSE_THRESHOLD);
});

test('among exact matches, prefers the release year nearest the hint', () => {
  const r = (title: string, release_year: number, tmdb_id: number) => ({ title, release_year, tmdb_id });
  const ranked = rankResults(
    [{ variant: { text: 'The After', kind: 'full' }, variantIndex: 0, results: [r('The After', 2024, 1), r('The Morning After', 2023, 2), r('The After', 2023, 3)] }],
    2023,
  );
  assert.equal(ranked[0].result.tmdb_id, 3);
});

test('typos rank as close matches, not exact or none', () => {
  const r = (title: string, release_year: number, tmdb_id: number) => ({ title, release_year, tmdb_id });
  const nv = rankResults(
    [{ variant: { text: 'Novella Vague', kind: 'full' }, variantIndex: 0, results: [r('Nouvelle Vague', 2025, 1), r('Nouvelle Vague', 1990, 2)] }],
    2025,
  );
  assert.deepEqual([nv[0].result.tmdb_id, nv[0].confidence], [1, 'close']);
  const cuckoo = rankResults([
    { variant: { text: "One Floo over the Cuckoo's Nest", kind: 'full' }, variantIndex: 0, results: [r("One Flew Over the Cuckoo's Nest", 1975, 3)] },
  ]);
  assert.equal(cuckoo[0].confidence, 'close');
});

test('suggests names and points for new categories', () => {
  assert.deepEqual(suggestCategory('ACTOR IN A LEADING ROLE', OSCAR_CATEGORIES), { name: 'Lead Actor', weight: 3 });
  assert.deepEqual(suggestCategory('Best Picture', OSCAR_CATEGORIES), { name: 'Best Picture', weight: 4 });
  assert.deepEqual(suggestCategory('CASTING', OSCAR_CATEGORIES), { name: 'Casting', weight: 1 });
  assert.deepEqual(suggestCategory('Best Stunt Design:', OSCAR_CATEGORIES), { name: 'Best Stunt Design', weight: 1 });
});
