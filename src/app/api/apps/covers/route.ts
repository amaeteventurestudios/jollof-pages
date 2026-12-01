import { NextResponse } from "next/server";
import { CREDIT_PACKS, STYLES, creditsFor, packReach } from "@/lib/cover-ai";
import { balance, isFree } from "@/lib/server/credits";
import { falConfigured } from "@/lib/server/fal";
import { linkedBook } from "@/lib/server/cover-link-book";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET ?link=…, for Jollof Studio (Bearer APP_ACCESS_SECRET): the linked book, the writer's credit
 * balance and prices, and the art styles, so Studio's cover panel matches Desk's.
 */
export async function GET(req: Request) {
  const r = await linkedBook(req, new URL(req.url).searchParams.get("link"));
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  const { book, writer } = r;
  const d = (book.cover_design ?? {}) as { bg?: string; fg?: string; accent?: string; font?: string };
  return NextResponse.json({
    book: {
      id: book.id,
      title: book.title,
      subtitle: book.subtitle || "",
      author: book.expand?.author?.name || "",
      colors: { bg: d.bg || "#ad3a17", fg: d.fg || "#ffffff", accent: d.accent || "#f2c14e" },
      font: d.font || "",
    },
    credits: await balance(writer.id),
    free: isFree(writer.email),
    testImages: !falConfigured(),
    costs: { draft: creditsFor("draft"), print: creditsFor("print") },
    packs: CREDIT_PACKS.map((p) => ({ ...p, ...packReach(p) })),
    styles: STYLES.map((s) => ({ id: s.id, label: s.label, typeLed: "typeLed" in s ? Boolean(s.typeLed) : false })),
  });
}
