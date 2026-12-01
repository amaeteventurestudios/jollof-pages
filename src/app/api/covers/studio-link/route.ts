import { NextResponse } from "next/server";
import { serverPb } from "@/lib/pb-server";
import { bearer } from "@/lib/server/load-book";
import { caller } from "@/lib/server/credits";
import { linkConfigured, signCoverLink } from "@/lib/server/studio-link";
import { adminPb } from "@/lib/server/credits";
import type { Book, CoverStudio } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { bookId }: a signed link that lets Jollof Studio design this book's cover on the writer's credits. */
export async function POST(req: Request) {
  const me = await caller(bearer(req));
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!linkConfigured()) return NextResponse.json({ error: "Jollof Studio isn't connected to Desk on this server yet (APP_ACCESS_SECRET)." }, { status: 503 });
  const { bookId } = (await req.json().catch(() => ({}))) as { bookId?: string };
  if (!bookId) return NextResponse.json({ error: "bookId is required" }, { status: 400 });
  const book = await serverPb(me.token)
    .collection("books")
    .getOne<Book>(bookId, { fields: "id,owner,cover_studio" })
    .catch(() => null);
  if (!book || book.owner !== me.id) return NextResponse.json({ error: "Book not found or not yours." }, { status: 404 });
  // The writer is opening Studio from the book themselves: the next Studio account to use the link is theirs.
  const studio = (book.cover_studio ?? {}) as CoverStudio;
  if (studio.studioUser) {
    const { studioUser: _old, ...rest } = studio;
    void _old;
    await (await adminPb()).collection("books").update(book.id, { cover_studio: rest });
  }
  return NextResponse.json({ link: signCoverLink(me.id, book.id) });
}
