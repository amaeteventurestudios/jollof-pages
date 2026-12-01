import { caller } from "@/lib/server/credits";
import { resolve, streamReply } from "@/lib/server/assistant";
import { bearer } from "@/lib/server/load-book";
import { serverPb } from "@/lib/pb-server";
import { sortChapters } from "@/lib/book-model";
import { elementKind } from "@/lib/elements";
import { plainText } from "@/lib/doc/types";
import { withoutSuggestions } from "@/lib/doc/suggestions";
import { SUGGEST, parseList, type SuggestKind } from "@/lib/assistant";
import type { Book, Chapter } from "@/lib/types";
import { amazonSearches, keepable, pickFromList } from "@/lib/server/amazon-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * POST { kind, bookId?, context? }: a short list of suggestions (titles, a description, keywords,
 * cover prompts…) from the writer's own model, using the book when there is one and whatever the
 * writer has typed so far.
 */
/** Short starting words for Amazon's search box, which Amazon then completes with real searches. */
const KEYWORD_SEEDS =
  "Using the title, subtitle and description above first, then the manuscript, list 10 short search starts (1 to 3 words each) that a reader looking for this book would begin typing into the Amazon Kindle search box: the problem it solves, the result it promises, who it is for, its topic and its genre. Plain everyday words a shopper would use. No author or brand names.";
const KEYWORD_PICK =
  "Choose the 7 searches from that list that best match what this book really delivers and who it is for, the most specific first. Copy each one exactly as written. Skip searches that are another book's title, an author's name, a brand, or about something this book does not cover.";

export async function POST(req: Request) {
  const me = await caller(bearer(req));
  if (!me) return json({ error: "Sign in first." }, 401);
  const b = (await req.json().catch(() => ({}))) as { kind?: SuggestKind; bookId?: string; context?: Record<string, string> };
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

  const system = (count: number) =>
    [
      "You help authors publish their books in Jollof Pages. You make suggestions the author chooses from.",
      "Base everything on the book details given. Never invent facts about the author. Match the book's genre and audience.",
      `Answer with a JSON array of exactly ${count} strings and nothing else: no preamble, no numbering, no markdown.`,
    ].join(" ");
  const askModel = async (ask: string, count: number) => {
    const stream = await streamReply(r, system(count), [{ role: "user", content: ask }], req.signal);
    let text = "";
    const reader = stream.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      text += value;
    }
    return parseList(text, count);
  };
  const book = facts.join("\n\n");
  try {
    if (b.kind === "keywords") {
      // keywords come from what shoppers really type into Amazon, not from the model's guesses
      const seeds = await askModel(`${book}\n\n${KEYWORD_SEEDS}`, 10);
      const title = facts.find((f) => f.startsWith("Title: "))?.slice(7) ?? "";
      const searched = keepable(await amazonSearches(seeds, fetch, req.signal), [title]);
      if (searched.length) {
        const list = searched.slice(0, 80);
        const picked = await askModel(`${book}\n\nThese are real searches shoppers typed into Amazon's Kindle and book search:\n${list.map((p) => `- ${p}`).join("\n")}\n\n${KEYWORD_PICK}`, spec.count).catch(() => [] as string[]);
        const items = pickFromList(picked, list, spec.count);
        return json({ items, note: `Filled from Amazon’s search box: these are phrases shoppers type into Amazon, chosen from ${list.length} Amazon offered for your title, subtitle and description.` });
      }
      return json({ error: "Amazon's search couldn't be reached just now, so there are no real searches to show. Try again in a minute." }, 502);
    }
    const items = await askModel(`${book}\n\n${spec.ask}`, spec.count);
    if (!items.length) return json({ error: "The model didn't return any suggestions. Try again." }, 502);
    return json({ items });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
}
