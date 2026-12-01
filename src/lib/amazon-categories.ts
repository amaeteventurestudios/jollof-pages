/**
 * Real Amazon book categories, read from Amazon's public Best Sellers pages. The model proposes
 * where a book belongs; we walk Amazon's own category tree and keep only the parts that exist, so
 * every category handed to the author is one they can find in KDP and on Amazon.
 */

export type Node = { id: string; name: string };
export type Page = { children: Node[]; leaf: boolean };
export type PageFetcher = (
  url: string,
  signal?: AbortSignal,
) => Promise<string>;

const ROOT = "https://www.amazon.com/Best-Sellers-Books/zgbs/books";
export const pageUrl = (id?: string) =>
  id ? `https://www.amazon.com/gp/bestsellers/books/${id}` : ROOT;

const decode = (s: string) =>
  s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    // last, so "&amp;quot;" stays the text "&quot;"
    .replace(/&amp;/g, "&")
    .trim();

/**
 * Reads the category list on a Best Sellers page. A category with sub-categories lists them; a
 * category with none lists its brothers and sisters instead and marks itself as the current one.
 */
export function readPage(html: string): Page {
  if (
    /<title>[^<]*(robot check|captcha)/i.test(html) ||
    /api-services-support@amazon\.com|validateCaptcha/i.test(html)
  )
    throw new Error(
      "Amazon asked us to slow down. Try again in a few minutes.",
    );
  const children: Node[] = [];
  const re =
    /\/zgbs\/books\/(\d+)\/ref=zg_bs_nav_books_\d+[^"]*"[^>]*>([^<]{1,120})</g;
  for (let m; (m = re.exec(html)); )
    if (!children.some((c) => c.id === m[1]))
      children.push({ id: m[1], name: decode(m[2]) });
  // the path above this page ("Books", "Self-Help") says how deep it is; a list at that same depth
  // is this category's brothers and sisters, so it has no sub-categories of its own
  const depth = Math.max(
    0,
    ...[...html.matchAll(/zg_bs_unv_books_(\d+)/g)].map((m) => Number(m[1])),
  );
  const listed = html.match(/zg_bs_nav_books_(\d+)/);
  const leaf = Boolean(listed) && Number(listed![1]) === depth;
  return { children, leaf };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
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

/** Pages are kept for a day: the category tree barely changes, and this keeps our visits few. */
const cache = new Map<string, { at: number; page: Page }>();
const DAY = 24 * 60 * 60 * 1000;

async function defaultFetch(
  url: string,
  signal?: AbortSignal,
): Promise<string> {
  const limit = AbortSignal.timeout(10000);
  const r = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
    headers: { accept: "text/html", "accept-language": "en-US,en;q=0.9" },
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Amazon answered ${r.status}`);
  return r.text();
}

export function categoryWalker(
  fetcher: PageFetcher = defaultFetch,
  signal?: AbortSignal,
) {
  async function page(id?: string): Promise<Page> {
    const key = id ?? "root";
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < DAY) return hit.page;
    const p = readPage(await fetcher(pageUrl(id), signal));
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
    if (parts.length && /^(books|kindle store|kindle ebooks)$/i.test(parts[0]))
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
  return { page, walk };
}

/** Real categories for a list of proposed paths, deepest first, written "Self-Help > Self-Esteem". */
export async function realCategories(
  paths: string[],
  count: number,
  fetcher?: PageFetcher,
  signal?: AbortSignal,
): Promise<string[]> {
  const w = categoryWalker(fetcher, signal);
  const out: { path: string; depth: number; order: number }[] = [];
  for (const [order, p] of paths.entries()) {
    const nodes = await w.walk(p);
    // a top-level shelf on its own ("Self-Help") is too broad to rank in, so it isn't offered
    if (nodes.length < 2) continue;
    const path = nodes.map((n) => n.name).join(" > ");
    if (!out.some((o) => o.path === path))
      out.push({ path, depth: nodes.length, order });
  }
  return out
    .sort((a, b) => b.depth - a.depth || a.order - b.order)
    .slice(0, count)
    .map((o) => o.path);
}

export function resetCategoryCache() {
  cache.clear();
}
