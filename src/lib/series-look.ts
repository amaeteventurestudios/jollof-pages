/**
 * A series' cover look, kept with each of its books so the next book opens in Jollof Studio
 * already in it. Studio's cover library (packages/templates covers.ts) draws the cover; Jollof
 * Pages only stores which layout and style, and the series settings, and passes them on the link.
 */

export interface SeriesLook {
  layout: string;
  style: string;
  motif?: string;
  perSeason?: number;
  seasons?: string[];
  genre?: string;
}

const ID = /^[a-z]{2,20}$/;
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** A look sent back from Studio, checked and trimmed to what a series shares (not the book's own number or titles). */
export function parseSeriesLook(v: unknown): SeriesLook | null {
  let o = v;
  if (typeof v === "string") {
    try {
      o = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  if (typeof r.layout !== "string" || typeof r.style !== "string" || !ID.test(r.layout) || !ID.test(r.style)) return null;
  const per = Number(r.perSeason);
  const look: SeriesLook = { layout: r.layout, style: r.style };
  const motif = str(r.motif, 40);
  if (motif && ID.test(motif)) look.motif = motif;
  if (Number.isInteger(per) && per >= 1 && per <= 50) look.perSeason = per;
  if (Array.isArray(r.seasons)) {
    const s = r.seasons.map((x) => str(x, 120)).filter((x): x is string => Boolean(x)).slice(0, 20);
    if (s.length) look.seasons = s;
  }
  const genre = str(r.genre, 120);
  if (genre) look.genre = genre;
  return look;
}

/** A plain genre from the book's first category, e.g. "Fiction / Thrillers / Suspense" gives "Thriller". */
export function genreOf(categories: string[] | null | undefined): string {
  const first = (categories ?? []).find((c) => c.trim());
  if (!first) return "";
  const parts = first
    .split(/\s*(?:\/|>|›|»)\s*/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(books|kindle store|kindle ebooks|kindle books|fiction|literature & fiction)$/i.test(p));
  const g = parts[0] ?? "";
  return g.replace(/(\w+)ers\b/i, "$1er").replace(/ies\b/i, "y").slice(0, 60);
}

interface BookLike {
  id: string;
  series?: string;
  series_number?: number;
  pitch?: string;
  imprint?: string;
  categories?: string[] | null;
  praise?: { quote: string; source: string; role?: string }[] | null;
  reviews?: { quote: string; source: string; role?: string }[] | null;
}

/**
 * What Studio needs on the link for the series: the look (when the series has one), the book's
 * number and the series' titles in order, and the back cover's hook, praise and imprint.
 */
export function seriesParams(book: BookLike, siblings: { id: string; title: string; series_number?: number }[], look: SeriesLook | null): Record<string, string> {
  const q: Record<string, string> = {};
  const series = book.series?.trim();
  if (series) {
    q.series = series;
    if (book.series_number && book.series_number > 0) q.num = String(book.series_number);
    const titles = siblings
      .filter((s) => s.series_number && s.series_number > 0)
      .sort((a, b) => (a.series_number ?? 0) - (b.series_number ?? 0))
      .map((s) => s.title.replace(/\|/g, " ").trim())
      .filter(Boolean);
    if (titles.length > 1) q.books = titles.join("|").slice(0, 1500);
  }
  if (look) {
    q.look = `${look.layout}.${look.style}`;
    if (look.motif) q.motif = look.motif;
    if (look.perSeason) q.perSeason = String(look.perSeason);
    if (look.seasons?.length) q.seasons = look.seasons.map((s) => s.replace(/\|/g, " ")).join("|").slice(0, 1200);
  }
  const genre = look?.genre || genreOf(book.categories);
  if (genre) q.genre = genre;
  if (book.pitch?.trim()) q.hook = book.pitch.trim().slice(0, 200);
  const praise = [...(book.praise ?? []), ...(book.reviews ?? [])].find((p) => p.quote?.trim());
  if (praise) {
    q.quote = praise.quote.trim().slice(0, 400);
    const by = [praise.source, praise.role].filter((x) => x?.trim()).join(", ");
    if (by) q.quoteBy = by.slice(0, 200);
  }
  if (book.imprint?.trim()) q.imprint = book.imprint.trim().slice(0, 200);
  return q;
}
