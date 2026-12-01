import { NextResponse } from "next/server";
import { STYLES, buildCoverPrompt, nearestAspect, type Quality, type StyleId, type Target } from "@/lib/cover-ai";
import { runCoverJob } from "@/lib/server/cover-generate";
import { linkedBook } from "@/lib/server/cover-link-book";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 200;

const HEX = /^#[0-9a-f]{6}$/i;

interface Body {
  link?: string;
  style?: string;
  /** what the writer wants to see, in their words */
  idea?: string;
  target?: Target;
  quality?: Quality;
  count?: number;
  usePalette?: boolean;
  lettering?: boolean;
  /** the panel's size, so the picture comes back in its shape */
  width?: number;
  height?: number;
  palette?: { bg?: string; fg?: string; accent?: string };
}

/**
 * POST, for Jollof Studio (Bearer APP_ACCESS_SECRET): makes cover pictures for a linked book on the
 * writer's Jollof Pages credits, with the same styles and prompt Desk writes. The pictures also
 * show under "Your pictures" on the book's Cover tab.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const r = await linkedBook(req, b.link);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  const { book, writer } = r;
  const target: Target = b.target === "back" ? "back" : "front";
  const quality: Quality = b.quality === "print" ? "print" : "draft";
  const count = Math.min(4, Math.max(1, Math.floor(Number(b.count) || 1)));
  const style = (STYLES.find((s) => s.id === b.style)?.id ?? "photo") as StyleId;
  const idea = String(b.idea ?? "").slice(0, 1500);
  const d = (book.cover_design ?? {}) as { bg?: string; fg?: string; accent?: string };
  const pick = (v: string | undefined, saved: string | undefined, fallback: string) => (HEX.test(v ?? "") ? v! : HEX.test(saved ?? "") ? saved! : fallback);
  const palette = { bg: pick(b.palette?.bg, d.bg, "#ad3a17"), fg: pick(b.palette?.fg, d.fg, "#ffffff"), accent: pick(b.palette?.accent, d.accent, "#f2c14e") };
  const w = Number(b.width) || 2;
  const h = Number(b.height) || 3;
  const aspect = nearestAspect(w, h);
  const prompt = buildCoverPrompt({
    target,
    style,
    idea,
    book: { title: book.title, subtitle: book.subtitle || undefined, author: book.expand?.author?.name || "", description: book.description || undefined },
    palette,
    usePalette: b.usePalette !== false,
    lettering: Boolean(b.lettering),
    aspect,
    edgePercent: 5,
    matchReference: false,
  });
  const out = await runCoverJob({ writer, book, prompt, target, quality, aspect, count, palette, source: "studio" });
  if (!out.ok) return NextResponse.json({ error: out.error, credits: out.credits, ...(out.needCredits ? { needCredits: out.needCredits } : {}) }, { status: out.status });
  return NextResponse.json({ images: out.images, credits: out.credits, charged: out.charged, test: out.test, prompt });
}
