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
    let title = cleanLine(raw);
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

/** Of the results whose title matches exactly, the one released nearest the year hint. */
export function pickExact<R extends { title: string; release_year: number | null }>(
  title: string,
  results: R[],
  year?: number | null,
): R | undefined {
  const n = normalizeTitle(title);
  const exact = results.filter((r) => normalizeTitle(r.title) === n);
  if (!year) return exact[0];
  const dist = (r: R) => (r.release_year == null ? 99 : Math.abs(r.release_year - year));
  return [...exact].sort((a, b) => dist(a) - dist(b))[0];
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
    const line = cleanLine(raw);
    if (!line) {
      blockStart = true;
      return;
    }
    // Block-start headers need at least one line directly below them.
    const nextIsContinuation = cleanLine(rawLines[i + 1] ?? '') !== '';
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
