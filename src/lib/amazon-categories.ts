/**
 * Real Amazon book categories, read from Amazon's public Best Sellers pages, in the Books store
 * and the Kindle store. The model proposes where a book belongs; we walk Amazon's own category
 * tree and keep only the parts that exist, so a ghost category (one with no Best Sellers page)
 * can never be suggested. For each category we can also read the rank of its #1 and #10 books.
 */

export type Node = { id: string; name: string };
/** A Best Sellers page: its sub-categories (or, on a leaf, its brothers and sisters) and its books in rank order. */
export type Page = { children: Node[]; leaf: boolean; asins: string[] };
export type PageFetcher = (
  url: string,
  signal?: AbortSignal,
) => Promise<string>;

export type StoreKey = "books" | "kindle";
export const STORES: Record<
  StoreKey,
  { path: string; root: string; label: string; rankIn: string }
> = {
  books: {
    path: "books",
    root: "https://www.amazon.com/Best-Sellers-Books/zgbs/books",
    label: "Books",
    rankIn: "Books",
  },
  kindle: {
    path: "digital-text",
    root: "https://www.amazon.com/Best-Sellers-Kindle-Store-eBooks/zgbs/digital-text/154606011",
    label: "Kindle Books",
    rankIn: "Kindle Store",
  },
};

export const pageUrl = (id?: string, store: StoreKey = "books") =>
  id
    ? `https://www.amazon.com/gp/bestsellers/${STORES[store].path}/${id}`
    : STORES[store].root;

const decode = (s: string) =>
  s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    // last, so "&amp;quot;" stays the text "&quot;"
    .replace(/&amp;/g, "&")
    .trim();

function checkBlocked(html: string) {
  if (
    /<title>[^<]*(robot check|captcha)/i.test(html) ||
    /api-services-support@amazon\.com|validateCaptcha/i.test(html)
  )
    throw new Error(
      "Amazon asked us to slow down. Try again in a few minutes.",
    );
}

/**
 * Reads the category list on a Best Sellers page. A category with sub-categories lists them; a
 * category with none lists its brothers and sisters instead and marks itself as the current one.
 */
export function readPage(html: string, store: StoreKey = "books"): Page {
  checkBlocked(html);
  // every character that means something in a pattern, backslash included
  const p = STORES[store].path.replace(/[\\^$.*+?()[\]{}|-]/g, "\\$&");
  const children: Node[] = [];
  const re = new RegExp(
    `/zgbs/${p}/(\\d+)/ref=zg_bs_nav_${p}_\\d+[^"]*"[^>]*>([^<]{1,120})<`,
    "g",
  );
  for (let m; (m = re.exec(html)); )
    if (!children.some((c) => c.id === m![1]))
      children.push({ id: m[1], name: decode(m[2]) });
  // the path above this page ("Books", "Self-Help") says how deep it is; a list at that same depth
  // is this category's brothers and sisters, so it has no sub-categories of its own
  const depth = Math.max(
    0,
    ...[...html.matchAll(new RegExp(`zg_bs_unv_${p}_(\\d+)`, "g"))].map((m) =>
      Number(m[1]),
    ),
  );
  const listed = html.match(new RegExp(`zg_bs_nav_${p}_(\\d+)`));
  const leaf = Boolean(listed) && Number(listed![1]) === depth;
  const asins: string[] = [];
  for (const m of html.matchAll(/data-asin="([A-Z0-9]{10})"/g))
    if (!asins.includes(m[1])) asins.push(m[1]);
  return { children, leaf, asins };
}

/** A book's overall Best Sellers Rank in its store, from its product page ("#24,232 in Kindle Store"). */
export function readRank(html: string, store: StoreKey): number | null {
  checkBlocked(html);
  const m = html.match(
    new RegExp(`#([\\d,]+)\\s+in\\s+${STORES[store].rankIn}\\b`),
  );
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bebooks?\b/g, "books")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Finds the Amazon category that a model's name for it means, or nothing. */
export function matchName(want: string, list: Node[]): Node | null {
  const w = norm(want);
  if (!w) return null;
  const exact = list.find((n) => norm(n.name) === w);
  if (exact) return exact;
  const part = list.find(
    (n) => norm(n.name).startsWith(w) || w.startsWith(norm(n.name)),
  );
  if (part) return part;
  const words = new Set(
    w.split(" ").filter((x) => x.length > 2 && x !== "and"),
  );
  let best: Node | null = null;
  let score = 0;
  for (const n of list) {
    const nw = norm(n.name)
      .split(" ")
      .filter((x) => x.length > 2 && x !== "and");
    if (!nw.length) continue;
    const s =
      nw.filter((x) => words.has(x)).length / Math.max(nw.length, words.size);
    if (s > score) [best, score] = [n, s];
  }
  return score > 0.5 ? best : null;
}

/** Category pages are kept for a day (the tree barely changes); book ranks for two hours (Amazon updates them about that often). */
const cache = new Map<string, { at: number; page: Page }>();
const ranks = new Map<string, { at: number; rank: number | null }>();
const DAY = 24 * 60 * 60 * 1000;
const TWO_HOURS = 2 * 60 * 60 * 1000;

/** Amazon pages are read one at a time with a short gap, like a person clicking, never in a burst. */
let lane: Promise<unknown> = Promise.resolve();
const GAP_MS = 800;
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = lane.then(job, job);
  lane = run
    .catch(() => undefined)
    .then(() => new Promise((r) => setTimeout(r, GAP_MS)));
  return run;
}

async function defaultFetch(
  url: string,
  signal?: AbortSignal,
): Promise<string> {
  return inTurn(async () => {
    const limit = AbortSignal.timeout(10000);
    const r = await fetch(url, {
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
      headers: { accept: "text/html", "accept-language": "en-US,en;q=0.9" },
      cache: "no-store",
    });
    if (r.status === 503 || r.status === 429)
      throw new Error(
        "Amazon asked us to slow down. Try again in a few minutes.",
      );
    if (!r.ok) throw new Error(`Amazon answered ${r.status}`);
    return r.text();
  });
}

/**
 * Amazon now and then answers a single page with "are you a robot?". We wait a few seconds and
 * ask once more, the way a person would reload; if it says so again we stop and tell the author.
 */
async function politely<T>(
  get: () => Promise<string>,
  read: (html: string) => T,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return read(await get());
  } catch (e) {
    if (!(e instanceof Error && /slow down/.test(e.message)) || signal?.aborted)
      throw e;
    await new Promise((r) => setTimeout(r, 4000));
    if (signal?.aborted) throw e;
    return read(await get());
  }
}

export function categoryWalker(
  fetcher: PageFetcher = defaultFetch,
  signal?: AbortSignal,
  store: StoreKey = "books",
) {
  async function page(id?: string): Promise<Page> {
    const key = `${store}:${id ?? "root"}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < DAY) return hit.page;
    const p = await politely(
      () => fetcher(pageUrl(id, store), signal),
      (html) => readPage(html, store),
      signal,
    );
    // an empty page is a hiccup or a quiet block, not Amazon's tree: don't keep it
    if (p.children.length) cache.set(key, { at: Date.now(), page: p });
    return p;
  }
  /** Follows a "A > B > C" path down Amazon's tree as far as it really goes. */
  async function walk(path: string): Promise<Node[]> {
    const parts = path
      .split(/\s*>\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    while (
      parts.length &&
      /^(books|kindle store|kindle ebooks|kindle books)$/i.test(parts[0])
    )
      parts.shift();
    const got: Node[] = [];
    let here = await page();
    for (const want of parts) {
      const n = matchName(want, here.children);
      // a leaf page lists its own brothers and sisters, so a match there is not a step deeper
      if (!n || here.leaf || got.some((g) => g.id === n.id)) break;
      got.push(n);
      here = await page(n.id);
      if (here.leaf) break;
    }
    return got;
  }
  /** The overall rank of one book in this store, or null when the page didn't show one. */
  async function rank(asin: string): Promise<number | null> {
    const key = `${store}:${asin}`;
    const hit = ranks.get(key);
    if (hit && Date.now() - hit.at < TWO_HOURS) return hit.rank;
    const r = await politely(
      () => fetcher(`https://www.amazon.com/dp/${asin}`, signal),
      (html) => readRank(html, store),
      signal,
    );
    if (r !== null) ranks.set(key, { at: Date.now(), rank: r });
    return r;
  }
  return { page, walk, rank, store };
}

export type RealCategory = {
  store: StoreKey;
  path: string;
  nodes: Node[];
  order: number;
};

/** Real categories for a list of proposed paths in one store, deepest first. Top-level shelves alone are left out. */
export async function realPaths(
  paths: string[],
  store: StoreKey,
  fetcher?: PageFetcher,
  signal?: AbortSignal,
): Promise<RealCategory[]> {
  const w = categoryWalker(fetcher, signal, store);
  const out: RealCategory[] = [];
  for (const [order, p] of paths.entries()) {
    let nodes: Node[];
    try {
      nodes = await w.walk(p);
    } catch (e) {
      // Amazon said slow down: keep what we already have rather than lose it all
      if (out.length) break;
      throw e;
    }
    // a top-level shelf on its own ("Self-Help") is too broad to rank in, so it isn't offered
    if (nodes.length < 2) continue;
    const path = nodes.map((n) => n.name).join(" > ");
    if (!out.some((o) => o.path === path))
      out.push({ store, path, nodes, order });
  }
  return out.sort(
    (a, b) => b.nodes.length - a.nodes.length || a.order - b.order,
  );
}

/** Real categories for a list of proposed paths, deepest first, written "Self-Help > Self-Esteem" (Books store). */
export async function realCategories(
  paths: string[],
  count: number,
  fetcher?: PageFetcher,
  signal?: AbortSignal,
): Promise<string[]> {
  return (await realPaths(paths, "books", fetcher, signal))
    .slice(0, count)
    .map((o) => o.path);
}

export function resetCategoryCache() {
  cache.clear();
  ranks.clear();
}
