import "server-only";
import { adminConfigured, adminPb } from "./credits";
import { readCoverLink, trustedApp } from "./studio-link";
import type { Book } from "../types";

export interface LinkedBook {
  writer: { id: string; email: string };
  book: Book;
}

/**
 * The writer and book behind a Jollof Studio request: it must carry the shared secret and a cover
 * link we signed, and the book must still belong to that writer. Returns an error to send otherwise.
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
  return { writer: { id: user.id, email: String(user.email ?? "") }, book };
}
