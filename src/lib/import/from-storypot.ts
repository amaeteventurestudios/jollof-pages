/**
 * "Send to Jollof Pages" from Storypot: Storypot opens the Desk with `?import=<link>`, a short-lived link to the
 * book as Markdown (# per chapter). Only links on our own domains are fetched; the manuscript then goes through the
 * normal Import a manuscript dialog, so the writer sees it and confirms before anything is saved.
 */
export function storypotImportUrl(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    // only Storypot's own hand-off links; a local Storypot only while developing
    const handoff = u.pathname.startsWith("/api/handoff/");
    const ours = u.protocol === "https:" && ["storypot.app", "storypot.jollofpages.com"].includes(u.hostname);
    const local = process.env.NODE_ENV !== "production" && u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname);
    return handoff && (ours || local) ? u : null;
  } catch {
    return null;
  }
}

/** A safe file name for the manuscript, from the title Storypot sent. */
export function manuscriptFileName(title: string | null): string {
  const t = (title ?? "").replace(/[^\p{L}\p{N} '\-]/gu, "").trim().slice(0, 80);
  return `${t || "Storypot manuscript"}.md`;
}

export async function fetchStorypotManuscript(url: URL, title: string | null): Promise<File> {
  const res = await fetch(url.toString(), { credentials: "omit" });
  if (!res.ok) throw new Error(res.status === 404 || res.status === 410 ? "The link from Storypot has expired. Send the book again from Storypot." : `Storypot answered ${res.status}.`);
  const text = await res.text();
  if (!text.trim()) throw new Error("The manuscript from Storypot was empty.");
  return new File([text], manuscriptFileName(title), { type: "text/markdown" });
}
