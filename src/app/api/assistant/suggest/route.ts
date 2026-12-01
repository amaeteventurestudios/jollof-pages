import { caller } from "@/lib/server/credits";
import { resolve, streamReply } from "@/lib/server/assistant";
import { bearer } from "@/lib/server/load-book";
import { serverPb } from "@/lib/pb-server";
import { sortChapters } from "@/lib/book-model";
import { elementKind } from "@/lib/elements";
import { plainText } from "@/lib/doc/types";
import { withoutSuggestions } from "@/lib/doc/suggestions";
import { SUGGEST, parseList, type SuggestKind } from "@/lib/assistant";
import { amazonSearches, keepReal } from "@/lib/amazon-searches";
import { categoryWalker, realCategories } from "@/lib/amazon-categories";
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
  if ((b.kind === "keywords" || b.kind === "categories") && !amazonTurn(me.id)) return json({ error: "That's a lot of Amazon searches in a short time. Give it ten minutes and try again." }, 429);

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
    if (b.kind === "keywords") return json({ items: await amazonKeywords(facts, run, req.signal), source: "amazon" });
    if (b.kind === "categories") return json({ items: await amazonCategories(facts, run, req.signal), source: "amazon" });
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
async function amazonKeywords(facts: string[], run: (sys: string, prompt: string) => Promise<string>, signal: AbortSignal): Promise<string[]> {
  const book = facts.join("\n\n");
  const seedSys =
    "You help authors find what readers type into Amazon's search box. Answer with a JSON array of strings and nothing else.";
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
  const list = pool.slice(0, 80).map((p) => p.phrase);
  const picks = parseList(
    await run(
      seedSys,
      `${book}\n\nThese are real searches people typed into Amazon's book and Kindle stores:\n${list.map((p) => `- ${p}`).join("\n")}\n\nPick the 7 that a reader of THIS book is most likely to use and that this book honestly answers. Prefer specific phrases of 3 to 5 words over broad ones, and spread them across different angles. Copy each one exactly as written in the list.`,
    ),
    10,
  );
  return keepReal(picks, pool, 7);
}

/**
 * Categories come only from Amazon's own category tree: the model picks the shelves this book
 * belongs on from Amazon's real list, we open those shelves to see their real sub-categories, the
 * model picks the narrowest honest fits, and every path is checked against Amazon before it is shown.
 */
async function amazonCategories(facts: string[], run: (sys: string, prompt: string) => Promise<string>, signal: AbortSignal): Promise<string[]> {
  const book = facts.join("\n\n");
  const sys = "You help authors place their books in Amazon's categories. Answer with a JSON array of strings and nothing else.";
  const w = categoryWalker(undefined, signal);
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
  const paths = parseList(
    await run(
      sys,
      `${book}\n\nThese are real Amazon book categories and their sub-categories:\n${tree.join("\n")}\n\nSuggest 8 category paths for this book, written like "Self-Help > Self-Esteem", using these exact names. You may go one level deeper than shown if you are sure the deeper Amazon category exists. Prefer narrow sub-categories where a new book can reach the top 100 with a handful of sales, and only where the book honestly fits. Best fit first.`,
    ),
    8,
  );
  const items = await realCategories(paths, 5, undefined, signal);
  if (!items.length) throw new Error("None of the suggested categories matched Amazon's list. Try again.");
  return items;
}
