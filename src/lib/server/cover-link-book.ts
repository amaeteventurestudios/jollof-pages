import "server-only";
import { adminConfigured, adminPb } from "./credits";
import { readCoverLink, trustedApp } from "./studio-link";
import type { Book, CoverStudio } from "../types";

export interface LinkedBook {
  writer: { id: string; email: string };
  book: Book;
}

/**
 * The writer and book behind a Jollof Studio request: it must carry the shared secret and a cover
 * link we signed, and the book must still belong to that writer. Returns an error to send otherwise.
 *
 * The link lives inside the Studio design, so it could travel with a shared or copied design. The
 * first Studio account to use it after the writer opens Studio from the book is the one it works
 * for (Studio sends its signed-in user as x-studio-user); any other account is turned away.
 */
export async function linkedBook(req: Request, link: string | null | undefined): Promise<LinkedBook | { status: number; error: string }> {
  if (!trustedApp(req)) return { status: 401, error: "Not allowed." };
  if (!adminConfigured()) return { status: 503, error: "Desk is missing its PocketBase superuser login." };
  const l = readCoverLink(link);
  if (!l) return { status: 403, error: "This cover isn't linked to a Jollof Pages book any more. Open it again from the book's Cover tab." };
  const pb = await adminPb();
  const [book, user] = await Promise.all([
    pb.collection("books").getOne<Book>(l.b, { expand: "author" }).catch(() => null),
    pb.collection("users").getOne<{ id: string; email: string; suspended?: boolean }>(l.u, { fields: "id,email,suspended" }).catch(() => null),
  ]);
  if (!book || !user || book.owner !== user.id || book.trashed) return { status: 404, error: "That book is no longer in Jollof Pages." };
  if (user.suspended) return { status: 403, error: "This Jollof Pages account is suspended." };
  const studioUser = (req.headers.get("x-studio-user") ?? "").slice(0, 40);
  if (!studioUser) return { status: 400, error: "Jollof Studio didn't say who is signed in." };
  const studio = (book.cover_studio ?? {}) as CoverStudio;
  if (!studio.studioUser) {
    const next = { ...studio, studioUser };
    await pb.collection("books").update(book.id, { cover_studio: next });
    book.cover_studio = next;
  } else if (studio.studioUser !== studioUser) {
    return { status: 403, error: "This cover is linked to another Jollof Studio account. Open it again from the book's Cover tab in Jollof Pages." };
  }
  return { writer: { id: user.id, email: String(user.email ?? "") }, book };
}
