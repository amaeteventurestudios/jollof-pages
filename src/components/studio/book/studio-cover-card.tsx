"use client";

import { useEffect, useState } from "react";
import { ExternalLink, FileText, Loader2, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BookCover } from "@/components/book-cover";
import type { CoverDesign } from "./cover-designer";
import type { Workspace } from "./workspace";
import { errorMessage, fileUrl, pb } from "@/lib/pb";
import type { Binding } from "@/lib/kdp";
import { bookFormat, printEdition, type CoverStudio } from "@/lib/types";

export const STUDIO_URL = (process.env.NEXT_PUBLIC_STUDIO_URL || "https://studio.jollofpages.com").replace(/\/$/, "");

/** "2 minutes ago", for when a cover came back from Studio. */
function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function newDesignId(): string {
  const raw = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return `ds_${raw}`;
}

/** The back-cover blurb: the one-line hook, then the description, cut at a sentence to fit the back. */
function blurbOf(pitch: string, description: string, max = 1100): string {
  const text = [pitch.trim(), description.trim()].filter(Boolean).join("\n\n");
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const stop = cut.lastIndexOf(". ");
  return stop > max / 2 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "") + "…";
}

/**
 * The way into Jollof Studio for this book's cover: one button opens the full wrap (back, spine and
 * front) with the book's details, format and cover choices already in place, and the cover comes
 * back here when the writer presses Send in Studio.
 */
export function StudioCoverCard({ ws, binding, pages, design }: { ws: Workspace; binding: Binding; pages: number; design: CoverDesign }) {
  const { book } = ws;
  const studio = (book.cover_studio ?? {}) as CoverStudio;
  const entry = studio[binding];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The writer comes back from the Studio tab: pick up the cover they sent.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      pb()
        .collection("books")
        .getOne(book.id, { fields: "cover,cover_full,cover_hardcover,cover_studio,updated", requestKey: null })
        .then((r) => {
          if (r.updated === book.updated) return;
          ws.setBook((b) => (b ? { ...b, cover: r.cover, cover_full: r.cover_full, cover_hardcover: r.cover_hardcover, cover_studio: r.cover_studio, updated: r.updated } : b));
        })
        .catch(() => undefined);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [book.id, book.updated, ws]);

  async function open() {
    setError("");
    setBusy(true);
    // opened straight away, so the browser doesn't treat it as a pop-up
    const tab = window.open("about:blank", "_blank");
    try {
      const res = await fetch("/api/covers/studio-link", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: pb().authStore.token },
        body: JSON.stringify({ bookId: book.id }),
      });
      const body = (await res.json()) as { link?: string; error?: string };
      if (!res.ok || !body.link) throw new Error(body.error || `Desk answered ${res.status}`);
      let design_ = entry?.design;
      if (!design_) {
        design_ = newDesignId();
        await ws.saveBook({ cover_studio: { ...studio, [binding]: { ...(entry ?? {}), design: design_ } } });
      }
      const f = bookFormat(book);
      const ed = printEdition(f, binding);
      const q = new URLSearchParams({
        cover: "1",
        binding,
        trim: ed.trim,
        pages: String(pages),
        paper: ed.paper,
        title: book.title,
        author: book.expand?.author?.name || "",
        desk: body.link,
        book: book.id,
        back: `${window.location.origin}/desk/books/${book.id}?tab=cover`,
      });
      if (book.subtitle) q.set("subtitle", book.subtitle);
      const blurb = blurbOf(book.pitch || "", book.description || "");
      if (blurb) q.set("blurb", blurb);
      q.set("bg", design.bg);
      q.set("fg", design.fg);
      q.set("accent", design.accent);
      q.set("font", design.font);
      if (design.imageUrl) q.set("art", design.imageUrl);
      if (design.backImageUrl) q.set("backArt", design.backImageUrl);
      if (design.imageUrl && !design.frontText) q.set("lettered", "1");
      const url = `${STUDIO_URL}/design/${design_}?${q}`;
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setError(`Couldn't open Jollof Studio: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const wrapFile = binding === "hardcover" ? book.cover_hardcover : book.cover_full;
  return (
    <div className="grid gap-3 rounded-md border border-primary/30 bg-card p-4 text-sm" data-testid="studio-cover-card">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Palette className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="font-medium">Design in Jollof Studio</p>
          <p className="text-[13px] text-soft">
            Front, spine and back on one sheet, with full control of fonts, placement and AI artwork. Your book details, format and colours go with it, and your credits work there too.
          </p>
        </div>
      </div>
      {entry?.sentAt ? (
        <div className="flex items-center gap-3 rounded-md bg-paper-2 p-2">
          {book.cover && (
            <div className="w-12 shrink-0">
              <BookCover book={book} thumb="480x0" />
            </div>
          )}
          <div className="min-w-0 text-[13px]">
            <p className="font-medium">Designed in Jollof Studio</p>
            <p className="text-soft">Sent {ago(entry.sentAt)}</p>
            {wrapFile && (
              <a className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline" href={fileUrl(book, wrapFile)} target="_blank" rel="noreferrer">
                <FileText className="size-3.5" /> {binding === "hardcover" ? "Hardcover" : "Paperback"} cover PDF
              </a>
            )}
          </div>
        </div>
      ) : null}
      <Button onClick={open} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <ExternalLink />} {entry?.design ? "Open in Jollof Studio" : "Design in Jollof Studio"}
      </Button>
      {error && (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
