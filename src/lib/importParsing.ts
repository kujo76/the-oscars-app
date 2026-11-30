// Parsing for pasted lists: movie titles (award-show nominees) and nomination lists
// (category headers followed by nominee lines). Pure functions; no app imports so
// they can be unit-tested with node --test.

/** Lowercase, strip accents/punctuation, "&" → "and", drop a leading "the". */
export function normalizeTitle(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

/** Strip list decoration: bullets, numbering, winner marks, surrounding quotes. */
export function cleanLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*•·★☆✓✔]+|\d+[.)])\s*/, '')
    .replace(/\s*[(\[]?\bwinner\b[)\]]?\s*$/i, '')
    .replace(/^\s*[(\[]?\bwinner\b[)\]]?[:\s-]*/i, '')
    .replace(/[*†‡]+$/, '')
    .replace(/^["“”']+|["“”']+$/g, '')
    .trim();
}

export type TitleLine = { raw: string; title: string; year: number | null };

/** One title per line (or comma/semicolon separated if pasted on one line); "(2026)" becomes a year hint. */
export function parseTitleList(text: string): TitleLine[] {
  const lines = text.split(/\r?\n/);
  const parts = lines.length === 1 && /[;,]/.test(lines[0]) && !/\(\d{4}\)/.test(lines[0]) ? lines[0].split(/[;,]/) : lines;
  const seen = new Set<string>();
  const out: TitleLine[] = [];
  for (const raw of parts) {
    let title = cleanLine(titleCell(raw));
    if (!title) continue;
    let year: number | null = null;
    const m = title.match(/\s*[(\[](\d{4})[)\]]\s*$/);
    if (m) {
      year = Number(m[1]);
      title = title.slice(0, m.index).trim();
    }
    const key = normalizeTitle(title) + '|' + (year ?? '');
    if (!title || seen.has(key)) continue;
    seen.add(key);
    out.push({ raw: raw.trim(), title, year });
  }
  return out;
}

/**
 * Spreadsheet rows paste as tab-separated cells ("Hamnet⇥16⇥X⇥…"): keep the first cell
 * that looks like a title, i.e. one containing a letter that isn't just an "x" mark.
 */
export function titleCell(line: string): string {
  if (!line.includes('\t')) return line;
  const cells = line.split('\t').map((c) => c.trim());
  return cells.find((c) => /[a-z]/i.test(c) && !/^x$/i.test(c)) ?? '';
}

// ---------------------------------------------------------------------------
// Fuzzy matching
// ---------------------------------------------------------------------------

/**
 * A way of reading a pasted line as a title, tried in order:
 * - full: the line as typed
 * - trimmedNumbers: trailing numbers/marks removed ("Hamnet 16" → "Hamnet"); an exact match still counts as exact
 * - trimmedWords: trailing words removed; at best a close match
 * - reading: one interpretation of a nominee line ("Person, Film" → "Film")
 */
export type Variant = { text: string; kind: 'full' | 'trimmedNumbers' | 'trimmedWords' | 'reading'; label?: string | null };

const MARK_TOKEN = /^(?:[\d.,½]+|x|✓|✔)$/i;

/** The line, then progressively shorter versions with trailing tokens dropped. */
export function titleVariants(text: string, max = 4): Variant[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const out: Variant[] = [];
  let droppedWord = false;
  for (let n = tokens.length; n >= 1 && out.length < max; n--) {
    if (n < tokens.length && !MARK_TOKEN.test(tokens[n])) droppedWord = true;
    const t = tokens.slice(0, n).join(' ');
    if (normalizeTitle(t).length < 2) break;
    out.push({ text: t, kind: n === tokens.length ? 'full' : droppedWord ? 'trimmedWords' : 'trimmedNumbers' });
  }
  return out;
}

function bigrams(s: string): string[] {
  const t = ` ${s} `;
  return Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2));
}

/** Dice coefficient over character pairs of the normalized titles (0–1). */
export function similarity(a: string, b: string): number {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const counts = new Map<string, number>();
  for (const g of bigrams(x)) counts.set(g, (counts.get(g) ?? 0) + 1);
  let overlap = 0;
  const by = bigrams(y);
  for (const g of by) {
    const c = counts.get(g);
    if (c) {
      overlap++;
      counts.set(g, c - 1);
    }
  }
  return (2 * overlap) / (bigrams(x).length + by.length);
}

export type Confidence = 'exact' | 'close' | 'none';

export type Ranked<R> = { result: R; variant: Variant; variantIndex: number; score: number; confidence: Confidence };

/** Below this, a non-exact result isn't suggested at all. */
export const CLOSE_THRESHOLD = 0.6;

function rate<R extends { title: string; release_year: number | null }>(
  variant: Variant,
  variantIndex: number,
  result: R,
  year?: number | null,
): Ranked<R> {
  const q = normalizeTitle(variant.text);
  const t = normalizeTitle(result.title);
  const exact = q === t;
  // "War Is Over!" vs "War Is Over! Inspired by the Music of John & Yoko": the typed title is the main title.
  const prefix = !exact && q.length >= 4 && (t.startsWith(q + ' ') || q.startsWith(t + ' '));
  let score = exact ? 1 : Math.max(similarity(q, t), prefix ? 0.8 : 0);
  if (year && result.release_year) {
    const d = Math.abs(result.release_year - year);
    score += d === 0 ? 0.06 : d === 1 ? 0.04 : d > 3 ? -0.1 : 0;
  }
  const confidence: Confidence =
    exact && variant.kind !== 'trimmedWords' ? 'exact' : exact || score >= CLOSE_THRESHOLD ? 'close' : 'none';
  return { result, variant, variantIndex, score, confidence };
}

const TIER: Record<Confidence, number> = { exact: 0, close: 1, none: 2 };

/**
 * Ranks every search result across all searched variants. Exact matches come first (earlier
 * variants, then nearer release year), then close matches by score, then the rest.
 */
export function rankResults<R extends { title: string; release_year: number | null; tmdb_id: number }>(
  searched: { variant: Variant; variantIndex: number; results: R[] }[],
  year?: number | null,
): Ranked<R>[] {
  const best = new Map<number, Ranked<R>>();
  for (const s of searched) {
    for (const r of s.results) {
      const rated = rate(s.variant, s.variantIndex, r, year);
      const prev = best.get(r.tmdb_id);
      if (!prev || compare(rated, prev) < 0) best.set(r.tmdb_id, rated);
    }
  }
  return [...best.values()].sort(compare);
}

function compare<R>(a: Ranked<R>, b: Ranked<R>): number {
  return (
    TIER[a.confidence] - TIER[b.confidence] ||
    (a.confidence === 'exact' ? a.variantIndex - b.variantIndex : 0) ||
    b.score - a.score
  );
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

/** Alternate names (as published by the Academy, Wikipedia, press) for the template categories. */
const CATEGORY_ALIASES: Record<string, string[]> = {
  'best picture': ['picture', 'motion picture', 'best motion picture'],
  'lead actor': ['actor in a leading role', 'leading actor', 'actor', 'best actor'],
  'lead actress': ['actress in a leading role', 'leading actress', 'actress', 'best actress'],
  'supporting actor': ['actor in a supporting role'],
  'supporting actress': ['actress in a supporting role'],
  'best director': ['directing', 'director'],
  'animated feature': ['animated feature film'],
  'documentary feature': ['documentary feature film'],
  'international feature film': ['international feature', 'foreign language film'],
  'adapted screenplay': ['writing adapted screenplay', 'screenplay adapted'],
  'original screenplay': ['writing original screenplay', 'screenplay original'],
  'original score': ['music original score', 'score'],
  'original song': ['music original song', 'song'],
  'makeup and hairstyling': ['makeup and hair', 'makeup'],
  'documentary short': ['documentary short film', 'documentary short subject'],
  'live action short': ['live action short film'],
  'animated short': ['animated short film'],
  'production design': ['prod design', 'art direction'],
  'film editing': ['editing'],
  'sound': ['sound mixing', 'sound editing'],
  casting: ['achievement in casting'],
};

function categoryKey(s: string): string {
  return normalizeTitle(s)
    .replace(/^achievement in /, '')
    .replace(/^best /, '')
    .replace(/ (?:category|nominees|nominations)$/, '')
    .trim();
}

/** Every key a category answers to: its own name plus template aliases. */
function categoryKeys(name: string): Set<string> {
  const keys = new Set([categoryKey(name)]);
  for (const [canonical, aliases] of Object.entries(CATEGORY_ALIASES)) {
    const all = [canonical, ...aliases].map(categoryKey);
    if (all.includes(categoryKey(name))) all.forEach((k) => keys.add(k));
  }
  return keys;
}

export function matchCategory<C extends { id: string; name: string }>(header: string, categories: C[]): C | null {
  const key = categoryKey(header.replace(/:\s*$/, ''));
  if (!key) return null;
  return categories.find((c) => categoryKeys(c.name).has(key)) ?? null;
}

/**
 * Name and points to suggest for a pasted category the contest doesn't have yet: the
 * standard Oscar name and weight when it's a known Academy category, else the header
 * as written (ALL CAPS turned into Title Case) at 1 point.
 */
export function suggestCategory(header: string, template: { name: string; weight: number }[]): { name: string; weight: number } {
  const known = matchCategory(header, template.map((t) => ({ ...t, id: t.name })));
  if (known) return { name: known.name, weight: known.weight };
  const name = header.replace(/:\s*$/, '').trim();
  const titled = name === name.toUpperCase() ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : name;
  return { name: titled, weight: 1 };
}

/** Categories whose nominees are people or songs ("Name, Film"), not just a film. */
export function isNomineeCategory(name: string): boolean {
  return /\b(actor|actress|direct|song)/.test(normalizeTitle(name));
}

// ---------------------------------------------------------------------------
// Nominee lines
// ---------------------------------------------------------------------------

export type NomineeGuess = { film: string; label: string | null };

const SEPARATOR = /\s+[–—-]\s+|,\s+|;\s+|:\s+/g;

/** All ways to split a line into (film, label) at a separator, either orientation. */
function splits(line: string): { left: string; right: string }[] {
  const out: { left: string; right: string }[] = [];
  for (const m of line.matchAll(SEPARATOR)) {
    out.push({ left: line.slice(0, m.index).trim(), right: line.slice(m.index! + m[0].length).trim() });
  }
  return out;
}

/** "Oppenheimer as J. Robert Oppenheimer" → "Oppenheimer" (Wikipedia acting format). */
const stripRole = (s: string) => s.replace(/\s+as\s+.+$/i, '').trim();

/**
 * Resolve a nominee line against titles already known (e.g. movies in the contest).
 * Returns the film title as written in the line, plus the nominee label, or null.
 */
export function matchKnownTitle(line: string, known: Set<string>): NomineeGuess | null {
  if (known.has(normalizeTitle(line))) return { film: line, label: null };
  const candidates = splits(line);
  // Prefer the split that leaves the longest film title (handles titles containing commas).
  const hits: NomineeGuess[] = [];
  for (const { left, right } of candidates) {
    if (known.has(normalizeTitle(right))) hits.push({ film: right, label: left });
    else if (known.has(normalizeTitle(stripRole(right)))) hits.push({ film: stripRole(right), label: left });
    if (known.has(normalizeTitle(left))) hits.push({ film: left, label: right });
  }
  hits.sort((a, b) => b.film.length - a.film.length);
  return hits[0] ?? null;
}

/**
 * Candidate (film, label) readings for a line that doesn't match a known title, most
 * likely first. The caller searches TMDB for each candidate film and keeps the first
 * exact title match.
 */
export function nomineeCandidates(line: string, nomineeCategory: boolean): NomineeGuess[] {
  const s = splits(line);
  const out: NomineeGuess[] = [];
  const push = (film: string, label: string | null) => {
    film = stripRole(film);
    if (film && !out.some((g) => normalizeTitle(g.film) === normalizeTitle(film))) out.push({ film, label: label || null });
  };
  const last = s[s.length - 1];
  const first = s[0];
  if (nomineeCategory) {
    if (last) push(last.right, last.left); // "Cillian Murphy, Oppenheimer"
    if (first) push(first.left, first.right); // "Oppenheimer – Christopher Nolan"
    push(line, null);
  } else {
    push(line, null); // "Red, White and Blue"
    if (first) push(first.left, first.right); // "Oppenheimer – Emma Thomas, …, Producers"
    if (last) push(last.right, last.left);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Nomination lists
// ---------------------------------------------------------------------------

export type ParsedBlock<C> = {
  header: string;
  category: C | null;
  lines: string[];
};

export type ParsedNominations<C> = { blocks: ParsedBlock<C>[]; orphanLines: string[] };

/**
 * Splits pasted text into category blocks. A line is a category header when it names
 * one of the contest's categories, ends with ":", or starts a blank-line-separated
 * block (as in the spreadsheet's nominations tab) and isn't itself a known title.
 */
export function parseNominations<C extends { id: string; name: string }>(
  text: string,
  categories: C[],
  known: Set<string> = new Set(),
): ParsedNominations<C> {
  const blocks: ParsedBlock<C>[] = [];
  const orphanLines: string[] = [];
  let current: ParsedBlock<C> | null = null;
  let blockStart = true;

  const rawLines = text.split(/\r?\n/);
  rawLines.forEach((raw, i) => {
    const line = cleanLine(titleCell(raw));
    if (!line) {
      blockStart = true;
      return;
    }
    // Block-start headers need at least one line directly below them.
    const nextIsContinuation = cleanLine(titleCell(rawLines[i + 1] ?? '')) !== '';
    const category = matchCategory(line, categories);
    const isHeader =
      !!category ||
      /:\s*$/.test(line) ||
      (blockStart && nextIsContinuation && !known.has(normalizeTitle(line)) && !matchKnownTitle(line, known));
    blockStart = false;

    if (isHeader) {
      current = { header: line.replace(/:\s*$/, ''), category, lines: [] };
      blocks.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      orphanLines.push(line);
    }
  });

  return { blocks: blocks.filter((b) => b.lines.length > 0 || b.category), orphanLines };
}
