/**
 * What readers really type into Amazon's search box. Amazon's own search autocomplete (the list
 * that drops down as you type on amazon.com) only offers phrases shoppers search for, so it is
 * the honest source for KDP keywords: not what a model guesses readers might type.
 */

/** Amazon.com's marketplace id, and the two stores a book is searched in. */
const US = "ATVPDKIKX0DER";
export const STORES = { kindle: "digital-text", books: "stripbooks" } as const;
type Store = (typeof STORES)[keyof typeof STORES];

/** KDP keyword boxes take at most 50 characters. */
export const KEYWORD_MAX = 50;

export function suggestionUrl(prefix: string, store: Store): string {
  const q = new URLSearchParams({
    limit: "11",
    prefix,
    "suggestion-type": "KEYWORD",
    "page-type": "Gateway",
    alias: store,
    "site-variant": "desktop",
    version: "3",
    event: "onkeypress",
    lop: "en_US",
    fb: "1",
    mid: US,
    "plain-mid": "1",
    "client-info": "amazon-search-ui",
  });
  return `https://completion.amazon.com/api/2017/suggestions?${q}`;
}

/** The phrases in one autocomplete answer. */
export function readSuggestions(body: unknown): string[] {
  const list = (body as { suggestions?: { value?: unknown; type?: unknown }[] } | null)?.suggestions;
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => (s.type ?? "KEYWORD") === "KEYWORD" && typeof s.value === "string")
    .map((s) => clean(s.value as string))
    .filter(Boolean);
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Phrases that work as KDP keywords: two words or more, short enough, no repeats. */
export function keepable(phrases: string[], titleWords: string[] = []): string[] {
  const seen = new Set<string>();
  const title = clean(titleWords.join(" "));
  const out: string[] = [];
  for (const p of phrases.map(clean)) {
    if (!p || seen.has(p)) continue;
    seen.add(p);
    if (p.length > KEYWORD_MAX || p.split(" ").length < 2) continue;
    // the title is already searched; a keyword that is just the title wastes a box
    if (title && (p === title || title.includes(p))) continue;
    out.push(p);
  }
  return out;
}

type Fetch = typeof fetch;

/** Autocomplete for one prefix in one store; nothing (not an error) when Amazon can't be reached. */
export async function suggestFor(prefix: string, store: Store, f: Fetch = fetch, signal?: AbortSignal): Promise<string[]> {
  const timeout = AbortSignal.timeout(5000);
  try {
    const res = await f(suggestionUrl(prefix, store), {
      headers: { "user-agent": "Mozilla/5.0 (compatible; JollofPages/1.0)", accept: "application/json" },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store",
    });
    if (!res.ok) return [];
    return readSuggestions(await res.json());
  } catch {
    return [];
  }
}

/**
 * Everything Amazon suggests for these starting words, in the Kindle store and in books, most
 * relevant first: each seed's own list in Amazon's order, seeds interleaved.
 */
export async function amazonSearches(seeds: string[], f: Fetch = fetch, signal?: AbortSignal): Promise<string[]> {
  const prefixes = [...new Set(seeds.map(clean).filter(Boolean))].slice(0, 10);
  const lists = await Promise.all(prefixes.flatMap((p) => [suggestFor(p, STORES.kindle, f, signal), suggestFor(p, STORES.books, f, signal)]));
  const out: string[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/** The model's picks, kept only when they are on Amazon's list, topped up from the list in order. */
export function pickFromList(picked: string[], searched: string[], count: number): string[] {
  const allowed = new Set(searched);
  const out: string[] = [];
  for (const p of picked.map(clean)) if (allowed.has(p) && !out.includes(p)) out.push(p);
  for (const s of searched) if (out.length < count && !out.includes(s)) out.push(s);
  return out.slice(0, count);
}
