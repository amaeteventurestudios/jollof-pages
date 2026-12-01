import { createHash } from "node:crypto";
import { caller } from "@/lib/server/credits";
import { resolve, streamReply } from "@/lib/server/assistant";
import { bearer } from "@/lib/server/load-book";
import { serverPb } from "@/lib/pb-server";
import { sortChapters } from "@/lib/book-model";
import { elementKind } from "@/lib/elements";
import { plainText } from "@/lib/doc/types";
import { withoutSuggestions } from "@/lib/doc/suggestions";
import { SUGGEST, parseList, type SuggestKind } from "@/lib/assistant";
import { amazonSearches, fitsKdp, keepReal, phrasesIn } from "@/lib/amazon-searches";
import { STORES, categoryWalker, realPaths, type RealCategory, type StoreKey } from "@/lib/amazon-categories";
import { perDayText, salesPerDay } from "@/lib/rank-sales";
import { isAdmin } from "@/lib/server/admin";
import { coverIdeasAsk } from "@/lib/cover-ai";
import type { Book, Chapter } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * POST { kind, bookId?, context? }: a short list of suggestions (titles, a description, keywords,
 * cover prompts…) from the writer's own model, using the book when there is one and whatever the
 * writer has typed so far.
 */
export async function POST(req: Request) {
  const me = await caller(bearer(req));
  if (!me) return json({ error: "Sign in first." }, 401);
  const b = (await req.json().catch(() => ({}))) as { kind?: SuggestKind; bookId?: string; context?: Record<string, string>; options?: Record<string, string> };
  const spec = b.kind && SUGGEST[b.kind];
  if (!spec) return json({ error: "Unknown suggestion." }, 400);
  const r = await resolve(me);
  if (typeof r === "string") return json({ error: r, setup: true }, 400);

  const facts: string[] = [];
  if (b.bookId) {
    const pb = serverPb(me.token);
    const book = await pb
      .collection("books")
      .getOne<Book>(b.bookId, { expand: "author" })
      .catch(() => null);
    if (!book) return json({ error: "This book could not be opened." }, 404);
    const chapters = sortChapters(await pb.collection("chapters").getFullList<Chapter>({ filter: pb.filter("book = {:b}", { b: book.id }) })).filter((c) => !elementKind(c.kind).smart);
    facts.push(`Title: ${book.title}`);
    if (book.subtitle) facts.push(`Subtitle: ${book.subtitle}`);
    if (book.series) facts.push(`Series: ${book.series}`);
    if (book.pitch) facts.push(`Hook: ${book.pitch}`);
    if (book.description) facts.push(`Description:\n${book.description.slice(0, 3000)}`);
    if (book.keywords?.length) facts.push(`Keywords already chosen: ${book.keywords.join("; ")}`);
    if (book.categories?.length) facts.push(`Categories: ${book.categories.join("; ")}`);
    if (chapters.length) facts.push(`Sections:\n${chapters.map((c) => `- ${c.title || elementKind(c.kind).label}`).join("\n")}`);
    // a taste of the writing, for voice and subject
    const sample = chapters
      .filter((c) => c.kind === "chapter" || !c.kind)
      .map((c) => plainText(withoutSuggestions(c.content ?? null), "\n\n").trim())
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 6000);
    if (sample) facts.push(`Opening of the manuscript:\n<manuscript>\n${sample}\n</manuscript>`);
  }
  for (const [k, v] of Object.entries(b.context ?? {})) {
    const val = String(v ?? "")
      .trim()
      .slice(0, 3000);
    if (val) facts.push(`${k}: ${val}`);
  }
  if (!facts.length) return json({ error: "Type a working title or a line about the book first, so there is something to go on." }, 400);
  // the shared Amazon search belongs to this book as it reads now: a new title starts a fresh one (not the subtitle, which these buttons write)
  const about = facts.filter((f) => /^Title\b[^:\n]*:/i.test(f)).join("\n").toLowerCase();
  const poolKey = b.bookId ? `${me.id}:${b.bookId}:${createHash("sha1").update(about).digest("hex").slice(0, 12)}` : `${me.id}:`;
  const usesAmazon = b.kind === "keywords" || b.kind === "categories" || (WRITTEN.has(b.kind!) && !keptPool(poolKey));
  // out of Amazon runs: the writing buttons still write, just without searches; the finders stop
  const amazonOk = !usesAmazon || amazonTurn(me.id);
  if (!amazonOk && !WRITTEN.has(b.kind!)) return json({ error: "That's a lot of Amazon searches in a short time. Give it ten minutes and try again." }, 429);

  const system = [
    "You help authors publish their books in Jollof Pages. You make suggestions the author chooses from.",
    "Base everything on the book details given. Never invent facts about the author. Match the book's genre and audience.",
    `Answer with a JSON array of exactly ${spec.count} strings and nothing else: no preamble, no numbering, no markdown.`,
  ].join(" ");
  const run = async (sys: string, prompt: string) => {
    const stream = await streamReply(r, sys, [{ role: "user", content: prompt }], req.signal);
    let text = "";
    const reader = stream.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      text += value;
    }
    return text;
  };
  try {
    if (b.kind === "keywords") return json({ items: await amazonKeywords(facts, run, req.signal, poolKey), source: "amazon" });
    if (WRITTEN.has(b.kind!)) return json({ ...(await amazonWritten(b.kind!, facts, run, req.signal, amazonOk ? poolKey : null)), source: "amazon" });
    // sales numbers mean reading Amazon's book pages; only the owner's own accounts do that for now
    if (b.kind === "categories") return json({ ...(await amazonCategories(facts, run, req.signal, await isAdmin(me.email))), source: "amazon" });
    const ask = b.kind === "cover" ? coverIdeasAsk(String(b.options?.style ?? ""), String(b.options?.target ?? "front"), spec.count) : spec.ask;
    const items = parseList(await run(system, `${facts.join("\n\n")}\n\n${ask}`), spec.count);
    if (!items.length) return json({ error: "The model didn't return any suggestions. Try again." }, 502);
    return json({ items });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
}

/** Each author gets a few Amazon searches per ten minutes, so the server stays a light visitor. */
const AMAZON_TURNS = 5;
const amazonRuns = new Map<string, number[]>();
function amazonTurn(who: string): boolean {
  const since = Date.now() - 10 * 60 * 1000;
  const runs = (amazonRuns.get(who) ?? []).filter((t) => t > since);
  if (runs.length >= AMAZON_TURNS) return false;
  runs.push(Date.now());
  amazonRuns.set(who, runs);
  return true;
}

/**
 * Keywords come only from Amazon: the model reads the book and names the short phrases a reader
 * would start typing, Amazon's search box says how real readers finish them, and the model then
 * picks the seven that fit this book best from Amazon's list. Anything not on that list is dropped.
 */
async function amazonKeywords(facts: string[], run: (sys: string, prompt: string) => Promise<string>, signal: AbortSignal, poolKey: string): Promise<string[]> {
  const book = facts.join("\n\n");
  // "Search again" on keywords really searches again; the fresh result is shared with the writing buttons
  const pool = await searchPool(facts, run, signal, poolKey, true);
  const list = pool.slice(0, 80).map((p) => p.phrase);
  const picks = parseList(
    await run(
      SEED_SYS,
      `${book}\n\nThese are real searches people typed into Amazon's book and Kindle stores:\n${list.map((p) => `- ${p}`).join("\n")}\n\nPick the 7 that a reader of THIS book is most likely to use and that this book honestly answers. Prefer specific phrases of 3 to 5 words over broad ones, and spread them across different angles. Copy each one exactly as written in the list.`,
    ),
    10,
  );
  return keepReal(picks, pool, 7);
}

const SEED_SYS = "You help authors find what readers type into Amazon's search box. Answer with a JSON array of strings and nothing else.";
type Pool = { phrase: string; hits: number }[];

/** A book's real Amazon searches are kept for a few hours, so the keywords, subtitle, hook and description buttons share one search. */
const pools = new Map<string, { at: number; pool: Pool }>();
const POOL_HOURS = 6;
function keptPool(key: string): Pool | null {
  if (key.endsWith(":")) return null; // no book yet, nothing to share
  const hit = pools.get(key);
  return hit && Date.now() - hit.at < POOL_HOURS * 3600_000 ? hit.pool : null;
}

/** The model names what a reader would start typing; Amazon's search box says how real readers finish it. */
async function searchPool(facts: string[], run: (sys: string, prompt: string) => Promise<string>, signal: AbortSignal, key: string, fresh = false): Promise<Pool> {
  const kept = fresh ? null : keptPool(key);
  if (kept) return kept;
  const book = facts.join("\n\n");
  const seedSys = SEED_SYS;
  const seeds = parseList(
    await run(
      seedSys,
      `${book}\n\nA reader who would love this book goes to Amazon and starts typing in the search box. Give 10 different short starts (1 to 3 words each) they might type, covering the subject, the problem it solves, who it is for and the kind of book it is (for example "workbook", "devotional", "guide"). Plain lowercase words, no titles or author names.`,
    ),
    10,
  );
  if (!seeds.length) throw new Error("The model didn't return any search ideas. Try again.");
  const pool = await amazonSearches(seeds, { about: facts.filter((f) => /^(Title|Subtitle|Hook|Description)\b[^:\n]*:/i.test(f)).join("\n"), signal });
  if (!pool.length) throw new Error("Amazon had no book searches for this subject. Add a subtitle or a line about the book and try again.");
  if (!key.endsWith(":")) {
    for (const [k, v] of pools) if (Date.now() - v.at >= POOL_HOURS * 3600_000) pools.delete(k);
    pools.set(key, { at: Date.now(), pool });
  }
  return pool;
}

const WRITTEN = new Set<SuggestKind>(["subtitle", "pitch", "description"]);
const WRITE_ASK: Partial<Record<SuggestKind, (title: string) => string>> = {
  subtitle: (title) =>
    `Write 5 subtitles for this book. Each one says who the book is for and what it helps them do, and works in 2 or 3 of the searches above, word for word, so they read naturally (not a list of keywords). Title and subtitle together must stay under 200 characters; the title is "${title}", so keep each subtitle under ${Math.max(40, 190 - title.length)} characters. For fiction, a short tagline that still uses a search. No colon at the start.`,
  pitch: () =>
    "Write 4 one-line hooks for this book, about 20 words each, that make a browser want to read it. Each one works in at least one of the searches above, word for word, the way a person would say it.",
  description: () =>
    "Write 2 different book descriptions (blurbs) for the Amazon store page, 150 to 220 words each. Open with a strong hook, keep paragraphs short, end with a call to read. Work in 4 to 6 different searches from the list above, word for word, where they read naturally; never stack them or repeat one. Separate paragraphs with a blank line. Plain text, no headings or markdown.",
};

/**
 * Subtitle, hook and description are written by the author's model around real Amazon searches,
 * and under each one we show which searches it really contains, so the author sees the reason.
 */
async function amazonWritten(
  kind: SuggestKind,
  facts: string[],
  run: (sys: string, prompt: string) => Promise<string>,
  signal: AbortSignal,
  poolKey: string | null,
): Promise<{ items: string[]; details: string[] }> {
  // if Amazon is unreachable or has nothing on this subject, the author still gets options, marked as such
  const pool = poolKey === null ? ([] as Pool) : await searchPool(facts, run, signal, poolKey).catch((e) => {
    if (signal.aborted) throw e;
    return [] as Pool;
  });
  const title = (facts.find((f) => f.startsWith("Title (as typed):")) ?? facts.find((f) => f.startsWith("Title:")) ?? "").replace(/^[^:]*:\s*/, "").trim();
  const count = SUGGEST[kind].count;
  const sys = [
    "You help authors publish their books in Jollof Pages. You write options the author chooses from.",
    "Base everything on the book details given. Never invent facts about the author or promise what the book doesn't deliver.",
    `Answer with a JSON array of exactly ${count} strings and nothing else: no preamble, no numbering, no markdown.`,
  ].join(" ");
  const list = pool.slice(0, 60).map((p) => `- ${p.phrase}`).join("\n");
  const prompt = pool.length
    ? `${facts.join("\n\n")}\n\nThese are real searches people typed into Amazon's book and Kindle stores, most common first:\n${list}\n\nUse only the searches that this book honestly answers. ${WRITE_ASK[kind]!(title)}`
    : `${facts.join("\n\n")}\n\n${SUGGEST[kind].ask}${kind === "subtitle" && title ? ` Title and subtitle together must stay under 200 characters; the title is "${title}".` : ""}`;
  const raw = parseList(await run(sys, prompt), count + 2);
  const items = raw
    .map((t) => (kind === "subtitle" ? t.replace(/^[:\s]+/, "").replace(/\.$/, "").trim() : t))
    .filter((t) => kind !== "subtitle" || fitsKdp(title, t))
    .map((t) => ({ t, found: phrasesIn(t, pool) }))
    // options that really carry a search come first
    .sort((a, b) => Number(b.found.length > 0) - Number(a.found.length > 0))
    .slice(0, count);
  if (!items.length)
    throw new Error(
      kind === "subtitle" && title.length > 150
        ? `Your title is ${title.length} characters, which leaves almost no room for a subtitle under KDP's 200-character limit. Try a shorter title first.`
        : "The model didn't return anything that fits. Try again.",
    );
  return {
    items: items.map((i) => i.t),
    details: items.map(({ t, found }) =>
      [
        !pool.length
          ? "Amazon's searches couldn't be read this time, so this one is written without them."
          : found.length
            ? `Real Amazon searches in it: ${found.map((f) => `"${f}"`).join(", ")}`
            : "No exact Amazon search in this one.",
        kind === "subtitle" && title ? `${title.length + t.length} of 200 characters with the title.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    ),
  };
}

/**
 * Categories come only from Amazon's own category trees, in the Books and Kindle stores. The
 * model picks the shelves this book belongs on from Amazon's real list, we open those shelves to
 * see their real sub-categories, the model picks paths, we open the deepest ones once more so it
 * can go narrower, and every path is walked down Amazon's tree before it is shown. For the owner
 * we also read the rank of each category's #1 and #10 books and turn it into sales a day.
 */
async function amazonCategories(
  facts: string[],
  run: (sys: string, prompt: string) => Promise<string>,
  signal: AbortSignal,
  withSales: boolean,
): Promise<{ items: string[]; details: string[] }> {
  const book = facts.join("\n\n");
  const sys = "You help authors place their books in Amazon's categories. Answer with a JSON array of strings and nothing else.";
  const w = categoryWalker(undefined, signal, "books");
  const top = (await w.page()).children.filter((c) => !/^(books on cd|calendars|new, used & rental textbooks|libros en español)$/i.test(c.name));
  if (!top.length) throw new Error("Amazon's category list didn't load. Try again in a minute.");
  const shelves = parseList(
    await run(sys, `${book}\n\nThese are Amazon's top-level book categories:\n${top.map((c) => `- ${c.name}`).join("\n")}\n\nPick the 3 where this book honestly belongs, best fit first. Copy the names exactly.`),
    3,
  )
    .map((n) => top.find((c) => c.name.toLowerCase() === n.toLowerCase()))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  if (!shelves.length) throw new Error("The model couldn't place this book on Amazon's shelves. Add a subtitle or a line about the book and try again.");
  const tree: string[] = [];
  for (const s of shelves) {
    const kids = (await w.page(s.id)).children;
    tree.push(`${s.name}\n${kids.map((k) => `  - ${s.name} > ${k.name}`).join("\n")}`);
  }
  const first = parseList(
    await run(
      sys,
      `${book}\n\nThese are real Amazon book categories and their sub-categories:\n${tree.join("\n")}\n\nSuggest 8 category paths for this book, written like "Self-Help > Self-Esteem", using these exact names. Only where the book honestly fits. Best fit first.`,
    ),
    8,
  );
  // go narrower: open each chosen category and offer its own sub-categories as well
  const found = await realPaths(first, "books", undefined, signal);
  const options = new Set<string>();
  for (const f of found) {
    options.add(f.path);
    // if Amazon pushes back here, keep the category and just skip going narrower under it
    const here = await w.page(f.nodes[f.nodes.length - 1].id).catch((e) => {
      if (signal.aborted) throw e;
      return null;
    });
    if (here && !here.leaf) for (const k of here.children) options.add(`${f.path} > ${k.name}`);
  }
  let paths = first;
  if (options.size > found.length) {
    const list = [...options].slice(0, 150);
    const picked = parseList(
      await run(
        sys,
        `${book}\n\nThese are real Amazon book categories:\n${list.map((p) => `- ${p}`).join("\n")}\n\nPick the 6 where this book honestly fits, preferring the narrowest (longest) path that still fits, because narrow categories need far fewer sales to reach #1. Spread them across different subjects rather than three neighbours. Copy each one exactly.`,
      ),
      6,
    ).filter((p) => options.has(p));
    if (picked.length) paths = picked;
  }
  const books = (await realPaths(paths, "books", undefined, signal)).slice(0, 4);
  // the Kindle store has its own tree with mostly the same names
  const kindle = (await realPaths(paths, "kindle", undefined, signal).catch(() => [] as RealCategory[])).slice(0, 4);
  if (!books.length && !kindle.length) throw new Error("None of the suggested categories matched Amazon's list. Try again.");

  type Row = RealCategory & { first?: number; tenth?: number };
  const rows: Row[] = [...kindle, ...books];
  if (withSales) {
    // sales take three page reads per category; past this point the author waits too long, so the rest go without
    const until = Date.now() + 25_000;
    for (const r of rows) {
      if (Date.now() > until || signal.aborted) break;
      try {
        const cw = categoryWalker(undefined, signal, r.store);
        const pg = await cw.page(r.nodes[r.nodes.length - 1].id);
        const [a1, a10] = [pg.asins[0], pg.asins[9]];
        const [r1, r10] = await Promise.all([a1 ? cw.rank(a1) : null, a10 ? cw.rank(a10) : null]);
        if (r1) r.first = salesPerDay(r1);
        if (r10) r.tenth = salesPerDay(r10);
      } catch (e) {
        // a robot check stops the reading for everyone; other hiccups just leave this row without numbers
        if (e instanceof Error && /slow down/.test(e.message)) break;
      }
    }
  }
  const ease = (r: Row) => r.first ?? Number.POSITIVE_INFINITY;
  const pick = (store: StoreKey) =>
    rows
      .filter((r) => r.store === store)
      .sort((a, b) => ease(a) - ease(b))
      .slice(0, 3);
  const chosen = [...pick("kindle"), ...pick("books")];
  return {
    items: chosen.map((r) => `${STORES[r.store].label} > ${r.path}`),
    details: chosen.map((r) =>
      r.first === undefined
        ? withSales
          ? "Sales numbers couldn't be read this time."
          : ""
        : `To be #1: ${perDayText(r.first)}. Top 10: ${r.tenth === undefined ? "unknown" : perDayText(r.tenth)}. (Estimate)`,
    ),
  };
}
