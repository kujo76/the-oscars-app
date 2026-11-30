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
  pickExact,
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

test('prefers the exact title released nearest the year hint', () => {
  const results = [
    { title: 'The After', release_year: 2024 },
    { title: 'The Morning After', release_year: 2023 },
    { title: 'The After', release_year: 2023 },
  ];
  assert.equal(pickExact('The After', results, 2023)?.release_year, 2023);
  assert.equal(pickExact('The After', results)?.release_year, 2024);
  assert.equal(pickExact('Nope', results, 2023), undefined);
});
