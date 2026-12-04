"use client";

import { useState } from "react";
import Link from "next/link";
import { FileText, Loader2, Upload } from "lucide-react";
import { defaultDesign, type CoverDesign } from "./cover-designer";
import { BookCover } from "@/components/book-cover";
import { coverGeometry, getTrim, hardcoverTrim, inches } from "@/lib/kdp";
import { bookFormat, printEdition } from "@/lib/types";
import { errorMessage, fileUrl, pb } from "@/lib/pb";
import { cn } from "@/lib/utils";
import { usePageCount } from "./format-tab";
import type { Workspace } from "./workspace";
import { StudioCoverCard, StudioCoverPreview, blurbOf } from "./studio-cover-card";

/**
 * The Cover tab: covers are designed in Jollof Studio. This tab shows what Studio is given (the
 * book's words and print size), the one button that opens it, the cover that came back, and a
 * way to upload a cover made somewhere else.
 */
export function CoverTab({ ws }: { ws: Workspace }) {
  const { book } = ws;
  const f = bookFormat(book);
  const [mode, setMode] = useState<"ebook" | "print" | "hardcover">("ebook");
  const binding = mode === "hardcover" ? "hardcover" : "paperback";
  const { pages, estimated } = usePageCount(ws, binding);
  const edition = printEdition(f, binding);
  const g = coverGeometry(edition.trim, pages, edition.paper, binding);
  const modes = f.hardcover || mode === "hardcover" ? (["ebook", "print", "hardcover"] as const) : (["ebook", "print"] as const);
  const editionName = mode === "ebook" ? "Ebook" : binding === "hardcover" ? "Hardcover" : "Paperback";
  // earlier colour and font choices still go to Studio as its starting point
  const design: CoverDesign = { ...defaultDesign(), ...((book.cover_design as Partial<CoverDesign>) ?? {}) };
  const fromStudio = Boolean((book.cover_studio ?? {})[binding]?.sentAt);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const author = book.expand?.author?.name || "";
  const blurb = blurbOf(book.pitch || "", book.description || "", 280);
  const trim = binding === "hardcover" ? hardcoverTrim(edition.trim) : getTrim(edition.trim);
  const wrapFile = binding === "hardcover" ? book.cover_hardcover : book.cover_full;
  const field = mode === "ebook" ? "cover" : binding === "hardcover" ? "cover_hardcover" : "cover_full";

  async function uploadOwn(file: File) {
    setBusy(true);
    setMsg("");
    try {
      const updated = await ws.track(
        pb()
          .collection("books")
          .update(book.id, { [field]: file }),
      );
      ws.setBook((b) => (b ? { ...b, [field]: updated[field] } : b));
      setMsg(`${editionName} cover uploaded.`);
    } catch (e) {
      setMsg(`Upload failed: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, string, string][] = [
    ["Title", book.title, "details"],
    ["Subtitle", book.subtitle || "None", "details"],
    ["Author", author || "No author yet", "details"],
    ...(mode === "ebook"
      ? []
      : ([
          ["Back cover text", blurb || "None yet: add a hook or description", "details"],
          ["Size", `${trim.label} ${binding === "hardcover" ? "hardcover" : "paperback"}`, "format"],
          ["Pages", `${pages}${estimated ? " (estimated)" : ""}`, "format"],
          ["Spine", `${inches(g.spine, 3)} wide`, "format"],
        ] as [string, string, string][])),
  ];

  return (
    <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-6 sm:px-8 lg:grid-cols-[22rem_1fr]">
      <aside className="grid h-fit gap-6">
        <div role="tablist" aria-label="Cover type" className={cn("grid gap-1 rounded-md bg-paper-2 p-1", modes.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {modes.map((m) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn("rounded px-3 py-1.5 text-sm", mode === m ? "bg-card font-medium" : "text-ink-2")}
            >
              {m === "ebook" ? "Ebook" : m === "print" ? "Paperback" : "Hardcover"}
            </button>
          ))}
        </div>

        <StudioCoverCard ws={ws} binding={binding} pages={pages} design={design} />

        <div className="grid gap-2 text-sm" data-testid="cover-goes-to-studio">
          <p className="font-medium">What goes on the cover</p>
          <p className="text-[13px] text-soft">Studio takes these from your book. Change them here and open Studio again.</p>
          <dl className="grid gap-2 rounded-md border border-border bg-card p-3">
            {rows.map(([label, value, tab]) => (
              <div key={label} className="grid grid-cols-[6.5rem_1fr_auto] gap-2 text-[13px]">
                <dt className="text-soft">{label}</dt>
                <dd className="min-w-0 line-clamp-3 break-words">{value}</dd>
                <dd>
                  <Link href={`/desk/books/${book.id}?tab=${tab}`} scroll={false} className="text-primary underline-offset-2 hover:underline">
                    Change
                  </Link>
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="grid gap-1 border-t border-border pt-4 text-[13px]">
          <label className="inline-flex cursor-pointer items-center gap-2 text-ink-2 hover:text-primary">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Already have a finished {mode === "ebook" ? "front cover" : "cover PDF"}? Upload it
            <input
              type="file"
              className="sr-only"
              accept={mode === "ebook" ? "image/jpeg,image/png,image/webp" : "application/pdf,image/jpeg,image/png"}
              onChange={(e) => e.target.files?.[0] && uploadOwn(e.target.files[0])}
            />
          </label>
          {msg && (
            <p className="text-ink-2" role="status">
              {msg}
            </p>
          )}
        </div>
      </aside>

      <section className="min-w-0">
        {fromStudio ? (
          <StudioCoverPreview book={book} mode={mode} g={g} pages={pages} />
        ) : mode === "ebook" && book.cover ? (
          <div className="grid gap-4">
            <p className="text-sm text-ink-2">Your ebook cover. It is also the cover on your website.</p>
            <div className="flex justify-center rounded-md bg-paper p-4">
              <div className="w-full max-w-[340px] shadow-lg">
                <BookCover book={book} thumb="960x0" />
              </div>
            </div>
          </div>
        ) : mode !== "ebook" && wrapFile ? (
          <div className="grid gap-4 rounded-md bg-paper p-6 text-sm">
            <p className="text-ink-2">Your {editionName.toLowerCase()} cover file is ready.</p>
            <a className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline" href={fileUrl(book, wrapFile)} target="_blank" rel="noreferrer">
              <FileText className="size-4" /> Open the cover PDF
            </a>
            <p className="text-soft">KDP needs {inches(g.width)} x {inches(g.height)} in for {pages} pages. The Publish tab checks it the way KDP does.</p>
          </div>
        ) : (
          <div className="grid place-items-center gap-3 rounded-md border border-dashed border-border bg-paper p-12 text-center" data-testid="cover-empty">
            <p className="text-base font-medium">No {editionName.toLowerCase()} cover yet</p>
            <p className="max-w-md text-sm text-soft">
              Press <span className="font-medium text-ink">Design in Jollof Studio</span>. Your title, author{mode === "ebook" ? "" : ", back cover text and exact print size"} are set up for you there. When you press Send to Jollof Pages in Studio, the cover shows up here.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
