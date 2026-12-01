import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Desk and Jollof Studio share APP_ACCESS_SECRET. A cover link is a signed pass that names one
 * writer and one of their books: Desk signs it when the writer presses "Design in Jollof Studio",
 * Studio keeps it with the design, and hands it back (with the shared secret) to spend that
 * writer's credits and send the finished cover to that book. The browser carries the pass but
 * can do nothing with it alone, because every Desk route that takes it also needs the secret.
 */

export interface CoverLink {
  /** the Desk writer (users id) */
  u: string;
  /** the book (books id) */
  b: string;
  /** when it was made, seconds */
  t: number;
}

const b64 = (s: Buffer | string) => Buffer.from(s).toString("base64url");

function key(): Buffer | null {
  const secret = process.env.APP_ACCESS_SECRET ?? "";
  if (!secret) return null;
  return createHmac("sha256", secret).update("jollof-cover-link-v1").digest();
}

export function linkConfigured(): boolean {
  return Boolean(process.env.APP_ACCESS_SECRET);
}

export function signCoverLink(userId: string, bookId: string): string {
  const k = key();
  if (!k) throw new Error("APP_ACCESS_SECRET isn't set on the web server, so Desk can't link to Jollof Studio.");
  const body = b64(JSON.stringify({ u: userId, b: bookId, t: Math.floor(Date.now() / 1000) } satisfies CoverLink));
  return `${body}.${b64(createHmac("sha256", k).update(body).digest())}`;
}

/** How long a cover link works. Desk signs a fresh one every time the writer opens Studio from the book. */
export const LINK_DAYS = 90;

/** The writer and book a link names, or null when it was not signed by us. */
export function readCoverLink(link: string | null | undefined, now = Date.now()): CoverLink | null {
  const k = key();
  if (!k || !link || link.length > 400) return null;
  const [body, sig] = link.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", k).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as CoverLink;
    if (typeof v.t !== "number" || now / 1000 - v.t > LINK_DAYS * 86400) return null;
    return typeof v.u === "string" && typeof v.b === "string" && /^[a-z0-9]{15}$/.test(v.u) && /^[a-z0-9]{15}$/.test(v.b) ? v : null;
  } catch {
    return null;
  }
}

/** True when a server-to-server request carries APP_ACCESS_SECRET. */
export function trustedApp(req: Request): boolean {
  const secret = process.env.APP_ACCESS_SECRET ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || Buffer.byteLength(given) !== Buffer.byteLength(secret)) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

export const STUDIO_URL = (process.env.STUDIO_URL || "https://studio.jollofpages.com").replace(/\/$/, "");
