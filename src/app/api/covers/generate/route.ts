import { NextResponse } from "next/server";
import { serverPb } from "@/lib/pb-server";
import { DEFAULT_OPENROUTER_IMAGE_MODEL, isOpenRouterModel, type Quality, type Target } from "@/lib/cover-ai";
import { bearer } from "@/lib/server/load-book";
import { adminConfigured, caller } from "@/lib/server/credits";
import { runCoverJob } from "@/lib/server/cover-generate";
import { resolve } from "@/lib/server/assistant";
import type { Book } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 200;

const ASPECTS = new Set(["2:3", "3:4", "4:5", "9:16", "1:1"]);
const HEX = /^#[0-9a-f]{6}$/i;

interface Body {
  bookId?: string;
  prompt?: string;
  target?: Target;
  quality?: Quality;
  aspect?: string;
  count?: number;
  /** a picture to match: a PocketBase file URL, such as the current front artwork or an earlier result */
  referenceUrl?: string;
  palette?: { bg?: string; fg?: string; accent?: string };
  /** "openrouter" runs on the writer's own OpenRouter key and spends no credits */
  engine?: "credits" | "openrouter";
  /** the OpenRouter image model, e.g. google/gemini-2.5-flash-image */
  model?: string;
}

/** POST: makes 1–4 pictures for a book's cover, spending the writer's credits or using their own OpenRouter key. */
export async function POST(req: Request) {
  const token = bearer(req);
  const me = await caller(token);
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!adminConfigured()) return NextResponse.json({ error: "AI covers are not set up on the server yet (PB_SUPERUSER_EMAIL / PB_SUPERUSER_PASSWORD)." }, { status: 503 });

  const b = (await req.json().catch(() => ({}))) as Body;
  const prompt = (b.prompt ?? "").trim();
  const target: Target = b.target === "back" ? "back" : "front";
  const quality: Quality = b.quality === "print" ? "print" : "draft";
  const aspect = ASPECTS.has(b.aspect ?? "") ? b.aspect! : "2:3";
  const count = Math.min(4, Math.max(1, Math.floor(Number(b.count) || 1)));
  if (!b.bookId) return NextResponse.json({ error: "bookId is required" }, { status: 400 });
  if (prompt.length < 10) return NextResponse.json({ error: "Describe the picture first." }, { status: 400 });
  if (prompt.length > 5000) return NextResponse.json({ error: "The prompt is too long (5000 characters at most)." }, { status: 400 });

  let book: Book;
  try {
    book = await serverPb(me.token).collection("books").getOne<Book>(b.bookId);
    if (book.owner !== me.id) throw new Error("not owner");
  } catch {
    return NextResponse.json({ error: "Book not found or not yours." }, { status: 404 });
  }

  const palette = {
    bg: HEX.test(b.palette?.bg ?? "") ? b.palette!.bg! : "#ad3a17",
    fg: HEX.test(b.palette?.fg ?? "") ? b.palette!.fg! : "#ffffff",
    accent: HEX.test(b.palette?.accent ?? "") ? b.palette!.accent! : "#f2c14e",
  };
  let openrouter: { key: string; model: string } | null = null;
  if (b.engine === "openrouter") {
    const r = await resolve(me, "openrouter");
    if (typeof r === "string") return NextResponse.json({ error: "Add your OpenRouter API key on the AI assistant page first (account menu, AI assistant)." }, { status: 400 });
    const model = String(b.model ?? "").trim() || DEFAULT_OPENROUTER_IMAGE_MODEL;
    if (!isOpenRouterModel(model)) return NextResponse.json({ error: "That does not look like an OpenRouter model name (vendor/model)." }, { status: 400 });
    openrouter = { key: r.key, model };
  }
  const r = await runCoverJob({ writer: me, book, prompt, target, quality, aspect, count, palette, referenceUrl: b.referenceUrl, readToken: me.token, openrouter, source: "desk" });
  if (!r.ok) return NextResponse.json({ error: r.error, credits: r.credits, ...(r.needCredits ? { needCredits: r.needCredits } : {}) }, { status: r.status });
  return NextResponse.json({ images: r.images, credits: r.credits, charged: r.charged, test: r.test });
}
