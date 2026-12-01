/**
 * Keyword ideas from what people really type into Amazon's search box. Amazon's own search
 * suggestions (the list that drops down under the search box) come from real shopper searches,
 * so every phrase here was typed by readers. We ask for the Books and Kindle Store lists only.
 */

export type Fetcher = (url: string, signal: AbortSignal) => Promise<unknown>;

/** Books (paperback and hardcover) and the Kindle Store. */
export const AMAZON_STORES = ["stripbooks", "digital-text"] as const;

export function suggestUrl(prefix: string, alias: string): string {
  const q = new URLSearchParams({
    prefix,
    mid: "ATVPDKIKX0DER",
    alias,
    limit: "11",
    "suggestion-type": "KEYWORD",
    "client-info": "amazon-search-ui",
  });
  return `https://completion.amazon.com/api/2017/suggestions?${q}`;
}

/** Turns a suggestions response into plain phrases. */
export function readSuggestions(body: unknown): string[] {
  const list = (body as { suggestions?: { value?: unknown }[] } | null)
    ?.suggestions;
  if (!Array.isArray(list)) return [];
  return list
    .map((s) =>
      typeof s?.value === "string" ? s.value.trim().toLowerCase() : "",
    )
    .filter(Boolean);
}

/** Things people search the book store for that aren't books for an adult reader of this one. */
const JUNK = [
  "shirt",
  "shirts",
  "gift",
  "gifts",
  "mugs",
  "posters",
  "necklaces",
  "bracelets",
  "jewellery",
  "plaque",
  "vinyl",
  "pants",
  "oil",
  "deck",
  "tweens",
  "español",
  "t-shirt",
  "tshirt",
  "hoodie",
  "sweatshirt",
  "sticker",
  "stickers",
  "mug",
  "poster",
  "necklace",
  "bracelet",
  "jewelry",
  "candle",
  "socks",
  "decor",
  "card",
  "cards",
  "dvd",
  "cd",
  "toy",
  "toys",
  "puzzle",
  "costume",
  "kids",
  "kid",
  "toddler",
  "toddlers",
  "children",
  "childrens",
  "children's",
  "baby",
  "teen",
  "teens",
  "boys",
  "girls",
  "coloring",
  "colouring",
  "audible",
  "audiobook",
  "unlimited",
  "used",
  "paperback",
  "hardcover",
  "kindle",
  "ebook",
  "pdf",
  "spanish",
  "edition",
];

/** True when the phrase is for a product, an age group or a format rather than a subject, unless the book itself is about that. */
export function isJunk(phrase: string, about: string): boolean {
  const words = phrase.split(/[^\p{L}\p{N}'-]+/u).filter(Boolean);
  const own = new Set(about.toLowerCase().split(/[^\p{L}\p{N}'-]+/u));
  return (
    words.some((w) => JUNK.includes(w) && !own.has(w)) ||
    /\b(19|20)\d\d\b|\bfor free\b|\b\d+ year old\b/.test(phrase)
  );
}

/**
 * Asks Amazon for the search suggestions under each seed (the seed alone and with a space after
 * it), in the Books and Kindle stores. Returns each phrase with how often it came up, most common
 * first. Phrases over KDP's 50-character box, and product or age-group searches, are dropped.
 */
export async function amazonSearches(
  seeds: string[],
  opts: {
    about?: string;
    fetcher?: Fetcher;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<{ phrase: string; hits: number }[]> {
  const fetcher: Fetcher =
    opts.fetcher ??
    (async (url, signal) => {
      const r = await fetch(url, {
        signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (!r.ok) throw new Error(`Amazon answered ${r.status}`);
      return r.json();
    });
  const about = `${opts.about ?? ""} ${seeds.join(" ")}`;
  const clean = [
    ...new Set(
      seeds
        .map((s) => s.trim().toLowerCase().replace(/\s+/g, " "))
        .filter((s) => s.length > 1),
    ),
  ].slice(0, 10);
  // Amazon gives about one finish per start, so like a reader typing we try each start with every
  // next letter in the Books store, and the start alone in both stores
  const letters = "abcdefghijklmnopqrstuvwxyz".split("");
  const urls = clean.flatMap((s, i) => [
    ...AMAZON_STORES.flatMap((a) => [s, `${s} `].map((p) => suggestUrl(p, a))),
    ...(i < 2 ? letters.map((l) => suggestUrl(`${s} ${l}`, "stripbooks")) : []),
  ]);
  const hits = new Map<string, number>();
  let answered = 0;
  // a few at a time, the way a quick typist would
  for (let i = 0; i < urls.length && !opts.signal?.aborted; i += 8) {
    await Promise.all(
      urls.slice(i, i + 8).map(async (url) => {
        const ctl = new AbortController();
        const stop = () => ctl.abort();
        opts.signal?.addEventListener("abort", stop);
        const t = setTimeout(stop, opts.timeoutMs ?? 6000);
        try {
          const phrases = readSuggestions(await fetcher(url, ctl.signal));
          answered++;
          for (const p of phrases) hits.set(p, (hits.get(p) ?? 0) + 1);
        } catch {
          // one store not answering is fine; we use what the others gave
        } finally {
          clearTimeout(t);
          opts.signal?.removeEventListener("abort", stop);
        }
      }),
    );
  }
  if (!answered)
    throw new Error(
      "Amazon's search suggestions didn't answer. Try again in a minute.",
    );
  return [...hits]
    .filter(([p]) => p.length <= 50 && p.includes(" ") && !isJunk(p, about))
    .map(([phrase, n]) => ({ phrase, hits: n }))
    .sort((a, b) => b.hits - a.hits);
}

/**
 * Keeps only the model's picks that are really in Amazon's list (written as Amazon wrote them),
 * then tops up with Amazon's most common phrases, so nothing invented ever reaches the author.
 */
export function keepReal(
  picks: string[],
  pool: { phrase: string }[],
  count: number,
): string[] {
  const real = new Set(pool.map((p) => p.phrase));
  const out: string[] = [];
  for (const p of picks.map((x) => x.trim().toLowerCase()))
    if (real.has(p) && !out.includes(p)) out.push(p);
  for (const { phrase } of pool) {
    if (out.length >= count) break;
    if (!out.includes(phrase)) out.push(phrase);
  }
  return out.slice(0, count);
}

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/** The real Amazon searches that a piece of writing contains word for word, longest first. */
export function phrasesIn(text: string, pool: { phrase: string }[]): string[] {
  const t = ` ${words(text).join(" ")} `;
  const found = pool
    .map((p) => p.phrase)
    .filter((p) => t.includes(` ${words(p).join(" ")} `))
    .sort((a, b) => b.length - a.length);
  // "anxiety relief" inside "christian anxiety relief" is the same find, so keep the longer one
  return found.filter(
    (p, i) => !found.slice(0, i).some((q) => ` ${q} `.includes(` ${p} `)),
  );
}

/** KDP allows 200 characters for the title and subtitle together. */
export const KDP_TITLE_LIMIT = 200;
export function fitsKdp(title: string, subtitle: string): boolean {
  return title.trim().length + subtitle.trim().length <= KDP_TITLE_LIMIT;
}
