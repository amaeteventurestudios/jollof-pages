"use client";

import { BrandName } from "@/components/brand";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, BookPlus, CheckSquare, ExternalLink, FileUp, Globe, GraduationCap, Library, LifeBuoy, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { ConfirmTwice } from "@/components/studio/confirm-twice";
import { Checkbox } from "@/components/ui/checkbox";
import { StudioNav } from "@/components/studio/studio-nav";
import { Welcome } from "@/components/studio/welcome";
import { JollofPlate } from "@/components/studio/jollof-plate";
import { IsbnDialog } from "@/components/studio/isbn-dialog";
import { useMySite } from "@/components/studio/use-my-site";
import { PENDING_BOOK, type PendingBook } from "@/components/site/site-tryout";
import { BookCover } from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { AiSuggest } from "@/components/studio/ai-suggest";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createBook, createBoxSet, createChapter, inPool, deleteBooksForever, listAuthors, listBooks, listSharedBooks, listTrashedBooks, loadLogs, restoreBooks, TRASH_DAYS, trashBooks, userId } from "@/lib/studio";
import { isCollaboratorOnly } from "@/components/studio/auth-gate";
import { ROLE_INFO, roleOf } from "@/lib/collab";
import { BOOK_STATUSES, bookGoal, type Author, type Book, type Section, type WritingLog } from "@/lib/types";
import { fmt, lastDays, streak, wordsByDay } from "@/lib/progress";
import { today } from "@/lib/slug";
import { errorMessage, fileUrl, pb } from "@/lib/pb";
import { IMPORT_ACCEPT, IMPORT_EXT } from "@/lib/import/formats";
import type { ImportedElement } from "@/lib/import/docx";
import { TUTORIALS, loadDone } from "@/lib/tutorials";
import { cn } from "@/lib/utils";
import { languageName } from "@/lib/translate";

const DEMO_AUTHOR_SLUGS = ["tola-ekanem", "sample-author"];

export default function StudioHome() {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [logs, setLogs] = useState<WritingLog[]>([]);
  const [error, setError] = useState("");
  const [importError, setImportError] = useState("");
  // a book they typed on the homepage before signing up opens straight away
  const [pending] = useState<PendingBook | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(PENDING_BOOK) ?? "null") as PendingBook | null;
    } catch {
      return null;
    }
  });
  const [dialog, setDialog] = useState<null | "new" | "import" | "isbn" | "boxset">(() => (pending && !isCollaboratorOnly() ? "isbn" : null));
  const [shared, setShared] = useState<Book[]>([]);
  const [trash, setTrash] = useState<Book[]>([]);
  // choosing books to delete: tick boxes on every cover, and the books waiting for the double check
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [toTrash, setToTrash] = useState<Book[]>([]);
  const guest = isCollaboratorOnly();

  const load = useCallback(() => {
    Promise.all([guest ? [] : listBooks(), guest ? [] : loadLogs(60), listSharedBooks().catch(() => []), guest ? [] : listTrashedBooks().catch(() => [])])
      .then(([b, l, s, t]) => {
        setBooks(b);
        setLogs(l);
        setShared(s);
        setTrash(t);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [guest]);
  useEffect(load, [load]);
  // translated editions: once there is more than one language, books can be shown one language at a time
  const [lang, setLang] = useState("");
  const langs = [...new Set((books ?? []).map((b) => b.language || "en"))].sort((a, b) => (a === "en" ? -1 : b === "en" ? 1 : languageName(a).localeCompare(languageName(b))));
  // drop a manuscript anywhere on the page to import it
  const [dropped, setDropped] = useState<File | null>(null);
  // a book sent from Storypot (?import=): fetched and opened in Import a manuscript, for the writer to confirm
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("import");
    if (!raw || guest) return;
    window.history.replaceState(null, "", window.location.pathname);
    (async () => {
      try {
        const { storypotImportUrl, fetchStorypotManuscript } = await import("@/lib/import/from-storypot");
        const url = storypotImportUrl(raw);
        if (!url) return setImportError("That import link is not from Storypot.");
        setDropped(await fetchStorypotManuscript(url, params.get("title")));
        setDialog("import");
      } catch (e) {
        setImportError(errorMessage(e));
      }
    })();
  }, [guest]);
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (!hasFiles(e) || isCollaboratorOnly()) return;
      e.preventDefault();
      setDialog((d) => (d === null ? "import" : d));
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || isCollaboratorOnly()) return;
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f) {
        setDropped(f);
        setDialog("import");
      }
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // books the seed script made for trying the app, credited to a made-up pen name
  const demoBooks = (books ?? []).filter((b) => DEMO_AUTHOR_SLUGS.includes(b.expand?.author?.slug ?? ""));
  const shown = (books ?? []).filter((b) => !lang || (b.language || "en") === lang);

  const byDay = wordsByDay(logs);
  const week = lastDays(7).reduce((s, d) => s + Math.max(byDay.get(d) ?? 0, 0), 0);
  const total = (books ?? []).reduce((s, b) => s + (b.word_count || 0), 0);

  if (guest)
    return (
      <>
        <StudioNav />
        <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight tracking-[-0.02em]">Shared with you</h1>
          <p className="mt-1 text-soft">Books other authors invited you to work on.</p>
          {error && <p className="mt-6 rounded bg-danger-soft p-3 text-sm text-destructive">Could not load the books: {error}</p>}
          {books === null && !error ? (
            <p className="mt-10 text-soft" role="status">
              Loading books…
            </p>
          ) : shared.length ? (
            <SharedGrid books={shared} />
          ) : (
            <div className="mt-10 border border-border bg-card p-10 text-center">
              <h2 className="text-xl">Nothing shared with you yet</h2>
              <p className="mx-auto mt-2 max-w-md text-soft">When an author invites you to a book, open the link in their email and the book appears here.</p>
            </div>
          )}
        </main>
      </>
    );

  return (
    <>
      <StudioNav />
      <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight tracking-[-0.02em]">Your books</h1>
            <p className="mt-1 text-soft">Draft, format and publish from one place.</p>
          </div>
          <div className="flex flex-wrap gap-2 app:grid app:w-full app:grid-cols-1 app:sm:flex">
            <Button variant="outline" onClick={() => setDialog("import")}>
              <FileUp /> Import a manuscript
            </Button>
            {(books ?? []).length > 0 && (
              <Button
                variant={selecting ? "secondary" : "outline"}
                aria-pressed={selecting}
                onClick={() => {
                  setSelecting((v) => !v);
                  setPicked(new Set());
                }}
              >
                <CheckSquare /> {selecting ? "Done selecting" : "Select"}
              </Button>
            )}
            {(books ?? []).filter((b) => !b.box_set).length >= 2 && (
              <Button variant="outline" onClick={() => setDialog("boxset")}>
                <Library /> Box set
              </Button>
            )}
            <Button onClick={() => setDialog("new")} className="app:order-first app:h-12 app:text-base">
              <Plus /> New book
            </Button>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-md bg-border sm:grid-cols-4">
          {[
            ["Words today", fmt(Math.max(byDay.get(today()) ?? 0, 0))],
            ["Last 7 days", fmt(week)],
            ["Writing streak", `${streak(byDay)} ${streak(byDay) === 1 ? "day" : "days"}`],
            ["Words across books", fmt(total)],
          ].map(([k, v]) => (
            <div key={k} className="bg-card p-4 sm:p-5">
              <dt className="text-sm text-soft">{k}</dt>
              <dd className="tabular mt-1 text-2xl tracking-tight">{v}</dd>
            </div>
          ))}
        </dl>

        {!pending && <Welcome />}
        <TesterNote />
        <WebsiteCard live={(books ?? []).filter((b) => b.published).length} onAddBook={() => setDialog("isbn")} />
        <LearnCard />

        {demoBooks.length > 0 && (
          <section className="mt-4 flex flex-wrap items-center gap-4 border border-border bg-card p-5 sm:p-6" aria-labelledby="demo-h">
            <div className="min-w-0 flex-1">
              <h2 id="demo-h" className="text-lg font-medium">
                {demoBooks.length === 1 ? "1 sample book is in your Desk" : `${demoBooks.length} sample books are in your Desk`}
              </h2>
              <p className="mt-0.5 text-soft">They are credited to a made-up pen name and are only here to try things out. Remove them once your own books are in; they come off your website too.</p>
            </div>
            <Button variant="outline" onClick={() => setToTrash(demoBooks)}>
              <Trash2 /> Remove sample books
            </Button>
          </section>
        )}

        {error && <p className="mt-6 rounded bg-danger-soft p-3 text-sm text-destructive">Could not load your books: {error}</p>}
        {importError && <p className="mt-6 rounded bg-danger-soft p-3 text-sm text-destructive">Could not bring in the book from Storypot: {importError}</p>}

        {books === null && !error ? (
          <p className="mt-10 text-soft" role="status">
            Loading books…
          </p>
        ) : books && books.length === 0 ? (
          <div className="mt-10 rounded-md bg-card p-10 text-center">
            <h2 className="text-xl">Start your first book</h2>
            <p className="mx-auto mt-2 max-w-md text-soft">Create a book with the usual front and back matter already in place, or bring in a manuscript you wrote in Word.</p>
            <div className="mt-6 flex justify-center gap-2">
              <Button variant="outline" onClick={() => setDialog("import")}>
                <FileUp /> Import a manuscript
              </Button>
              <Button onClick={() => setDialog("new")}>
                <Plus /> New book
              </Button>
            </div>
          </div>
        ) : (
          <>
          {langs.length > 1 && (
            <div className="mt-10 flex flex-wrap items-center gap-2" role="group" aria-label="Show books in">
              {[{ code: "", name: "All languages" }, ...langs.map((code) => ({ code, name: languageName(code) }))].map((l) => (
                <button
                  key={l.code || "all"}
                  type="button"
                  aria-pressed={lang === l.code}
                  onClick={() => setLang(l.code)}
                  className={cn("border px-3 py-1.5 text-sm transition-colors", lang === l.code ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-ink-2 hover:border-primary/60")}
                >
                  {l.name}
                </button>
              ))}
            </div>
          )}
          {selecting && (
            <div className="sticky top-14 z-20 mt-6 flex flex-wrap items-center gap-3 border app:top-0 border-border bg-card px-4 py-3 shadow-sm" role="toolbar" aria-label="Selected books">
              <span className="text-sm font-medium">{picked.size === 0 ? "Tick the books you want to delete" : picked.size === 1 ? "1 book selected" : `${picked.size} books selected`}</span>
              <Button size="sm" variant="ghost" onClick={() => setPicked(picked.size === shown.length ? new Set() : new Set(shown.map((b) => b.id)))}>
                {picked.size === shown.length && shown.length > 0 ? "Clear" : "Select all"}
              </Button>
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="destructive" disabled={picked.size === 0} onClick={() => setToTrash((books ?? []).filter((b) => picked.has(b.id)))}>
                  <Trash2 /> Delete {picked.size > 1 ? `${picked.size} books` : "book"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => (setSelecting(false), setPicked(new Set()))}>
                  <X /> Cancel
                </Button>
              </div>
            </div>
          )}
          <ul className={cn("grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-5", selecting ? "mt-6" : langs.length > 1 ? "mt-6" : "mt-10")}>
            {shown.map((b) => {
              const goal = bookGoal(b);
              const pct = goal.targetWords ? Math.min(100, Math.round(((b.word_count || 0) / goal.targetWords) * 100)) : 0;
              const on = picked.has(b.id);
              const toggle = () =>
                setPicked((p) => {
                  const n = new Set(p);
                  if (n.has(b.id)) n.delete(b.id);
                  else n.add(b.id);
                  return n;
                });
              return (
                <li key={b.id} className="group/book relative">
                  {selecting ? (
                    <label className="absolute top-2 left-2 z-10 grid size-9 cursor-pointer place-items-center bg-card/95 shadow-sm">
                      <Checkbox checked={on} onCheckedChange={toggle} aria-label={`Select ${b.title}`} className="size-5" />
                    </label>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setToTrash([b])}
                      aria-label={`Delete ${b.title}`}
                      title="Delete this book"
                      className="absolute top-2 right-2 z-10 grid size-9 place-items-center bg-card/95 text-ink-2 opacity-0 shadow-sm transition-opacity group-hover/book:opacity-100 hover:text-destructive focus-visible:opacity-100 app:opacity-100"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                  <Link
                    href={`/desk/books/${b.id}`}
                    onClick={(e) => {
                      if (!selecting) return;
                      e.preventDefault();
                      toggle();
                    }}
                    aria-pressed={selecting ? on : undefined}
                    className="group block rounded focus-visible:outline-offset-4"
                  >
                    <div className={cn("overflow-hidden rounded-sm bg-paper-2 transition-transform duration-200 group-hover:-translate-y-1", selecting && on && "ring-4 ring-primary ring-offset-2 ring-offset-background")}>
                      <BookCover book={b} sizes="(min-width: 1024px) 240px, 45vw" />
                    </div>
                    <div className="mt-3 flex items-start justify-between gap-2">
                      <h2 className="leading-snug font-medium text-ink group-hover:text-primary">{b.title}</h2>
                      {langs.length > 1 && <Badge>{languageName(b.language || "en")}</Badge>}
                      {b.box_set && <Badge>Box set</Badge>}
                      {b.published && <Badge variant="success">Live</Badge>}
                    </div>
                    <p className="mt-0.5 text-sm text-soft">{BOOK_STATUSES.find((s) => s.id === b.status)?.label ?? "Drafting"}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2" aria-hidden>
                      <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="tabular mt-1.5 text-sm text-soft">
                      {fmt(b.word_count || 0)} of {fmt(goal.targetWords)} words
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
          </>
        )}

        {trash.length > 0 && <TrashSection books={trash} onChange={load} />}

        {shared.length > 0 && (
          <section className="mt-14" aria-labelledby="shared-h">
            <div className="flex items-baseline justify-between gap-4 border-b border-border pb-2">
              <h2 id="shared-h" className="text-xl tracking-tight">
                Shared with you
              </h2>
              <Link href="/desk/collaboration" className="text-sm text-primary hover:underline">
                Collaboration
              </Link>
            </div>
            <SharedGrid books={shared} />
          </section>
        )}
      </main>
      <ConfirmTwice
        open={toTrash.length > 0}
        onClose={() => setToTrash([])}
        title={toTrash.length === 1 ? `Delete “${toTrash[0].title}”?` : `Delete ${toTrash.length} books?`}
        continueLabel={toTrash.length === 1 ? "Yes, delete this book" : `Yes, delete ${toTrash.length} books`}
        confirmLabel={toTrash.length === 1 ? "Delete book" : `Delete ${toTrash.length} books`}
        onConfirm={async () => {
          await trashBooks(toTrash.map((b) => b.id));
          setSelecting(false);
          setPicked(new Set());
          load();
        }}
      >
        <p>You are about to delete:</p>
        <ul className="max-h-48 list-disc overflow-y-auto pl-5 font-medium text-ink">
          {toTrash.map((b) => (
            <li key={b.id}>
              {b.title}
              {b.published && <span className="font-normal text-soft"> (live on your website)</span>}
            </li>
          ))}
        </ul>
        <p>
          {toTrash.length === 1 ? "It goes" : "They go"} to Trash, at the bottom of this page, and {toTrash.some((b) => b.published) ? "come off your website straight away. " : ""}You can bring {toTrash.length === 1 ? "it" : "them"} back for {TRASH_DAYS} days. After that {toTrash.length === 1 ? "it is" : "they are"} deleted for good, with every chapter and note.
        </p>
      </ConfirmTwice>
      <NewBookDialog open={dialog === "new"} onClose={() => setDialog(null)} />
      <ImportDialog open={dialog === "import"} dropped={dropped} onClose={() => (setDialog(null), setDropped(null))} />
      <BoxSetDialog open={dialog === "boxset"} books={(books ?? []).filter((b) => !b.box_set)} onClose={() => setDialog(null)} />
      <IsbnDialog
        open={dialog === "isbn"}
        initial={pending}
        onClose={() => {
          localStorage.removeItem(PENDING_BOOK);
          setDialog(null);
        }}
      />
    </>
  );
}

/** Deleted books, kept for 30 days so a slip can be undone. */
function TrashSection({ books, onChange }: { books: Book[]; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [forever, setForever] = useState<Book[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());
  const daysLeft = (b: Book) => Math.max(0, TRASH_DAYS - Math.floor((now - new Date((b.trashed || "").replace(" ", "T")).getTime()) / 86400000));

  async function restore(ids: string[]) {
    setBusy(ids.join());
    setError("");
    try {
      await restoreBooks(ids);
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="mt-14" aria-labelledby="trash-h">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-border pb-2">
        <h2 id="trash-h" className="text-xl tracking-tight">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-2 hover:text-primary">
            <Trash2 className="size-5" /> Trash <span className="text-base text-soft">({books.length})</span>
          </button>
        </h2>
        <p className="text-sm text-soft">Deleted books wait here for {TRASH_DAYS} days, then they are gone for good.</p>
      </div>
      {open && (
        <>
          {error && <p className="mt-4 rounded bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
          <ul className="mt-4 divide-y divide-border border border-border bg-card">
            {books.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="w-10 shrink-0 overflow-hidden bg-paper-2 opacity-70">
                  <BookCover book={b} sizes="40px" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{b.title}</p>
                  <p className="text-sm text-soft">{daysLeft(b) === 0 ? "Deleted for good tonight" : daysLeft(b) === 1 ? "1 day left to restore" : `${daysLeft(b)} days left to restore`}</p>
                </div>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => restore([b.id])}>
                  <RotateCcw /> Restore
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={!!busy} onClick={() => setForever([b])}>
                  Delete for good
                </Button>
              </li>
            ))}
          </ul>
          {books.length > 1 && (
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => restore(books.map((b) => b.id))}>
                <RotateCcw /> Restore all
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={!!busy} onClick={() => setForever(books)}>
                Empty Trash
              </Button>
            </div>
          )}
          <p className="mt-3 text-sm text-soft">A restored book comes back to Your books. If it was on your website, publish it again from its Publish tab.</p>
        </>
      )}
      <ConfirmTwice
        open={forever.length > 0}
        onClose={() => setForever([])}
        title={forever.length === 1 ? `Delete “${forever[0].title}” for good?` : `Delete ${forever.length} books for good?`}
        continueLabel="Yes, delete for good"
        confirmLabel="Delete for good"
        onConfirm={async () => {
          await deleteBooksForever(forever.map((b) => b.id));
          onChange();
        }}
      >
        <p>
          This can&apos;t be undone. {forever.length === 1 ? "The book" : "These books"}, every chapter, note, cover and file in {forever.length === 1 ? "it" : "them"} will be erased. Download a copy from the Export tab first if you might want it later.
        </p>
      </ConfirmTwice>
    </section>
  );
}

/** Other authors' books this person works on, with their part in each. */
function SharedGrid({ books }: { books: Book[] }) {
  const me = userId();
  return (
    <ul className="mt-6 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
      {books.map((b) => {
        const role = roleOf(b, me);
        return (
          <li key={b.id}>
            <Link href={`/desk/books/${b.id}`} className="group block focus-visible:outline-offset-4">
              <div className="overflow-hidden bg-paper-2 transition-transform duration-200 group-hover:-translate-y-1">
                <BookCover book={b} sizes="(min-width: 1024px) 240px, 45vw" />
              </div>
              <h3 className="mt-3 leading-snug font-medium text-ink group-hover:text-primary">{b.title}</h3>
              <p className="mt-0.5 text-sm text-soft">
                {b.expand?.author?.name ? `${b.expand.author.name} · ` : ""}
                {role && role !== "owner" ? ROLE_INFO[role].label : "Shared"}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Tutorials: where to start, and how far along the author is. Kept quiet once every guide is done. */
/** The writer's free author website: where it lives, what's on it, and the two things to do next. */
function WebsiteCard({ live, onAddBook }: { live: number; onAddBook: () => void }) {
  const { site, url } = useMySite();
  const ready = Boolean(site && (site.subdomain || site.custom_domain || site.home));
  return (
    <section aria-labelledby="site-h" className="relative mt-4 grid overflow-hidden border border-border bg-card sm:grid-cols-[1fr_auto]">
      <div className="relative flex gap-4 p-5 sm:p-6">
        <span className="grid size-12 shrink-0 place-items-center bg-ink text-card">
          <Globe className="size-6" />
        </span>
        <div className="min-w-0">
          <h2 id="site-h" className="text-lg font-medium">
            Your author website
          </h2>
          {ready ? (
            <p className="mt-0.5 text-soft">
              <a href={url} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
                {url.replace(/^https?:\/\//, "")}
              </a>{" "}
              {site?.paused && <Badge className="mx-1">Turned off</Badge>}· {live === 1 ? "1 book" : `${live} books`} on it.{" "}
              {live ? "Add the books you published before, so readers find them all in one place." : "Add a book you already published, or publish one from its Publish tab, and it shows here with a button to buy it."}
            </p>
          ) : (
            <p className="mt-0.5 text-soft">Every Desk comes with a free website for your books. Pick its address and look, and add the books you already published with their ISBN or ASIN.</p>
          )}
        </div>
      </div>
      <div className="relative flex flex-wrap items-center gap-2 px-5 pb-5 sm:p-6">
        <Button variant="outline" onClick={onAddBook}>
          <BookPlus /> Add a book you already published
        </Button>
        <Button asChild variant={ready ? "outline" : "default"}>
          <Link href="/desk/site">{ready ? "Edit website" : "Set up your website"}</Link>
        </Button>
        {ready && (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 px-3 text-sm text-ink-2 hover:bg-muted [&_svg]:size-4" aria-label="Open your website">
            <ExternalLink /> View
          </a>
        )}
      </div>
    </section>
  );
}

function LearnCard() {
  const [done] = useState(loadDone);
  const next = TUTORIALS.find((t) => !done.has(t.id));
  const pct = Math.round((done.size / TUTORIALS.length) * 100);
  if (!next)
    return (
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-soft">
        <span className="inline-flex items-center gap-1.5">
          <GraduationCap className="size-4 text-primary" /> You have finished every guide.
        </span>
        <Link href="/desk/learn" className="text-primary hover:underline">
          Revisit the guides
        </Link>
        <Link href="/desk/help" className="text-primary hover:underline">
          Help and support
        </Link>
      </p>
    );
  return (
    <section aria-labelledby="learn-h" className="relative mt-4 grid overflow-hidden border border-border bg-card sm:grid-cols-[1fr_auto]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-[0.07] [background-image:radial-gradient(var(--primary)_1.2px,transparent_1.6px)] [background-size:16px_16px] max-sm:hidden"
      />
      <div className="relative flex gap-4 p-5 sm:p-6">
        <span className="grid size-12 shrink-0 place-items-center bg-primary text-primary-foreground">
          <GraduationCap className="size-6" />
        </span>
        <div className="min-w-0">
          <h2 id="learn-h" className="text-lg font-medium">
            Learn how to use <BrandName />
          </h2>
          <p className="mt-0.5 text-soft">
            {done.size
              ? `${done.size} of ${TUTORIALS.length} guides done. Next up: ${next.title}.`
              : `Ten short guides take you from first chapter to published book. Start with \u201c${next.title}\u201d.`}
          </p>
          <div className="mt-3 h-1.5 max-w-sm overflow-hidden bg-paper-2" aria-hidden>
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
      <div className="relative flex flex-wrap items-center gap-2 px-5 pb-5 sm:p-6">
        <Link href="/desk/help" className="inline-flex h-9 items-center gap-1.5 px-3 text-sm text-ink-2 hover:bg-muted [&_svg]:size-4">
          <LifeBuoy /> Help
        </Link>
        <Button asChild>
          <Link href="/desk/learn">
            {done.size ? "Continue" : "Start learning"} <ArrowRight />
          </Link>
        </Button>
      </div>
    </section>
  );
}

const NEW_PEN = "__new";

function NewBookDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [idea, setIdea] = useState("");
  const [starter, setStarter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [authors, setAuthors] = useState<Author[]>([]);
  const [author, setAuthor] = useState("");
  const [penName, setPenName] = useState("");
  const [tab, setTab] = useState<"fresh" | "import">("fresh");
  const [importing, setImporting] = useState(false);
  const newName = !authors.length || author === NEW_PEN;
  const newBookContext = () => ({ "About the book": idea, "Working title": title, Subtitle: subtitle });
  useEffect(() => {
    if (open)
      listAuthors()
        .then((a) => setAuthors(a))
        .catch(() => {});
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !importing && onClose()}>
      <DialogContent>
        <DialogTitle>New book</DialogTitle>
        <Tabs value={tab} onValueChange={(v) => !importing && setTab(v as "fresh" | "import")}>
          <TabsList>
            <TabsTrigger value="fresh">
              <Plus className="mr-1.5 size-4" /> Start from scratch
            </TabsTrigger>
            <TabsTrigger value="import">
              <FileUp className="mr-1.5 size-4" /> Import a manuscript
            </TabsTrigger>
          </TabsList>
          <TabsContent value="import">
            <ImportForm onClose={onClose} onBusy={setImporting} />
          </TabsContent>
          <TabsContent value="fresh">
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError("");
                try {
                  const book = await createBook({
                    title: title.trim(),
                    subtitle: subtitle.trim(),
                    pitch: idea.trim().slice(0, 300),
                    author: newName ? undefined : author || undefined,
                    newAuthorName: newName ? penName : undefined,
                    withStarter: starter,
                  });
                  router.push(`/desk/books/${book.id}`);
                } catch (err) {
                  setError(errorMessage(err));
                  setBusy(false);
                }
              }}
            >
              <DialogDescription>You can change all of this later. Already written it? Use Import a manuscript above.</DialogDescription>
              <div className="grid gap-1.5">
                <Label htmlFor="nb-idea">What is it about?</Label>
                <Textarea
                  id="nb-idea"
                  rows={3}
                  autoFocus
                  value={idea}
                  maxLength={1000}
                  onChange={(e) => setIdea(e.target.value)}
                  placeholder="A line or two about the book, its readers and genre. Optional, but it helps the AI suggest a title."
                />
              </div>
              <div className="grid gap-1.5">
                <div className="-my-1 flex items-center justify-between gap-2">
                  <Label htmlFor="nb-title">Title</Label>
                  <AiSuggest kind="title" context={newBookContext} onPick={setTitle} />
                </div>
                <Input id="nb-title" required value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <div className="-my-1 flex items-center justify-between gap-2">
                  <Label htmlFor="nb-sub">Subtitle</Label>
                  <AiSuggest kind="subtitle" context={newBookContext} onPick={setSubtitle} />
                </div>
                <Input id="nb-sub" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <div className="-my-1 flex items-center justify-between gap-2">
                  <Label htmlFor={newName ? "nb-pen" : "nb-author"}>Pen name</Label>
                  <AiSuggest
                    kind="penname"
                    context={newBookContext}
                    onPick={(v) => {
                      setAuthor(NEW_PEN);
                      setPenName(v);
                    }}
                  />
                </div>
                {authors.length > 0 && (
                  <select id="nb-author" value={author || authors[0].id} onChange={(e) => setAuthor(e.target.value)} className="h-9 rounded-md border border-input bg-card px-3 text-sm">
                    {authors.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                    <option value={NEW_PEN}>New pen name…</option>
                  </select>
                )}
                {newName && <Input id="nb-pen" value={penName} maxLength={120} onChange={(e) => setPenName(e.target.value)} placeholder="The name on the cover" />}
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={starter} onChange={(e) => setStarter(e.target.checked)} />
                <span>Add title page, copyright, dedication, contents, introduction, a first chapter, acknowledgments and about the author.</span>
              </label>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || !title.trim()}>
                  {busy ? "Creating…" : "Create book"}
                </Button>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/** Pick two or more books, put them in order, and get one book holding them all. */
function BoxSetDialog({ open, books, onClose }: { open: boolean; books: Book[]; onClose: () => void }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [busy, setBusy] = useState<[number, number] | null>(null);
  const [error, setError] = useState("");
  const byId = new Map(books.map((b) => [b.id, b]));
  const chosen = picked.map((id) => byId.get(id)).filter((b): b is Book => !!b);

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }
  function move(i: number, d: -1 | 1) {
    setPicked((p) => {
      const next = [...p];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            setBusy([0, 1]);
            try {
              const book = await createBoxSet({
                title: title.trim() || `${chosen[0]?.title} and more`,
                subtitle: subtitle.trim() || `${chosen.length} books in one`,
                author: chosen[0]?.author,
                bookIds: picked,
                onProgress: (d, t) => setBusy([d, t]),
              });
              router.push(`/desk/books/${book.id}`);
            } catch (err) {
              setError(errorMessage(err));
              setBusy(null);
            }
          }}
        >
          <div>
            <DialogTitle>Make a box set</DialogTitle>
            <DialogDescription className="mt-1">
              One book holding several of yours, each opening with its own &ldquo;Book One&rdquo;, &ldquo;Book Two&rdquo; page and its chapters numbered from one again. The box set gets its own title
              page, contents and cover; the original books are not changed.
            </DialogDescription>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">1. Choose the books</legend>
            <ul className="grid max-h-56 gap-1 overflow-y-auto border border-border p-1">
              {books.map((b) => (
                <li key={b.id}>
                  <label className={cn("flex cursor-pointer items-center gap-3 px-2 py-1.5 hover:bg-paper", picked.includes(b.id) && "bg-primary-soft")}>
                    <input type="checkbox" checked={picked.includes(b.id)} onChange={() => toggle(b.id)} className="size-4 accent-[var(--primary)]" />
                    <span className="min-w-0 flex-1 truncate">{b.title}</span>
                    <span className="tabular text-sm text-soft">{fmt(b.word_count || 0)} words</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {chosen.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium">2. Put them in order</p>
              <ol className="grid gap-1">
                {chosen.map((b, i) => (
                  <li key={b.id} className="flex items-center gap-3 border border-border bg-card px-3 py-2">
                    <span className="text-[13px] font-medium tracking-[0.08em] text-primary uppercase">Book {i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{b.title}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${b.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${b.title} down`} disabled={i === chosen.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown />
                    </Button>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="grid gap-3">
            <p className="text-sm font-medium">3. Name the box set</p>
            <div className="grid gap-1.5">
              <Label htmlFor="bs-title">Title</Label>
              <Input id="bs-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={chosen[0] ? `${chosen[0].title} and more` : "e.g. The Complete Kitchen Series"} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="bs-sub">Subtitle</Label>
              <Input id="bs-sub" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder={chosen.length ? `${chosen.length} books in one` : "e.g. Books 1 to 3"} />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {busy && (
            <div role="status" aria-live="polite">
              <p className="text-sm text-soft">
                Copying chapters… {busy[0]} of {busy[1]}
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden bg-paper-2">
                <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round((busy[0] / busy[1]) * 100)}%` }} />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={!!busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={!!busy || chosen.length < 2}>
              {busy ? "Building…" : chosen.length < 2 ? "Choose at least two books" : `Make a box set of ${chosen.length}`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Lines that run while a manuscript is saved, in cooking order. */
const COOKING = ["Washing the rice", "Blending the peppers", "Frying the tomato stew", "Stirring in the rice", "Letting it steam", "Adding the chicken", "Frying the plantain", "Plating up"];

function ImportDialog({ open, onClose, dropped }: { open: boolean; onClose: () => void; dropped?: File | null }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>Bring in a manuscript</DialogTitle>
        <ImportForm dropped={dropped} onClose={onClose} onBusy={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

/** "my-book_final-v2.md" -> "My book final v2": a readable starting title from a file name. */
function titleFromFileName(name: string): string {
  const t = name
    .replace(IMPORT_EXT, "")
    .replace(/-[A-Za-z0-9]{8,}$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}

/**
 * Saves a manuscript as a new book. The file is read while the book record is created, and the
 * chapters go up six at a time, so a 30-chapter book is a handful of round trips, not thirty.
 */
async function importManuscript(file: File, title: string, onStep: (status: string, done: number, total: number) => void): Promise<Book> {
  onStep("Reading the manuscript…", 0, 1);
  const bookP = createBook({ title: title.trim() || titleFromFileName(file.name) || "Imported manuscript", withStarter: false });
  bookP.catch(() => {}); // a failure is reported where it is awaited
  const { fileToElements } = await import("@/lib/import/formats");
  // pictures inside the manuscript belong to the book, so they wait for it
  const elements = await fileToElements(file, async (blob, type) => {
    const book = await bookP;
    const rec = await pb()
      .collection("assets")
      .create({ owner: userId(), book: book.id, file: new File([blob], `image.${type.split("/")[1]?.replace("+xml", "") || "png"}`, { type }) });
    return fileUrl(rec, rec.file);
  });
  const book = await bookP;
  const has = (kind: string) => elements.some((el) => el.kind === kind);
  // a title page, copyright and contents only where the manuscript did not bring its own
  const planned: (Pick<ImportedElement, "kind" | "section" | "title"> & { content?: ImportedElement["content"] })[] = [];
  if (!has("title_page")) planned.push({ kind: "title_page", title: "Title page", section: "front" });
  if (!has("copyright")) planned.push({ kind: "copyright", title: "Copyright", section: "front" });
  if (!has("contents")) planned.push({ kind: "contents", title: "Contents", section: "front" });
  planned.push(...elements);
  const counters: Record<Section, number> = { front: 0, body: 0, back: 0 };
  const jobs = planned.map((el) => ({ el, order: counters[el.section]++ }));
  let done = 0;
  onStep(`Saving ${jobs.length} chapters…`, 0, jobs.length);
  await inPool(jobs, 6, async ({ el, order }) => {
    await createChapter(book, { kind: el.kind, title: el.title, order, content: el.content });
    done++;
    onStep(`${el.title || "Untitled"} · ${done} of ${jobs.length}`, done, jobs.length);
  });
  return book;
}

/** The manuscript drop zone and its import, shared by Import a manuscript and the New book dialog. */
function ImportForm({ onClose, onBusy, dropped }: { onClose: () => void; onBusy?: (busy: boolean) => void; dropped?: File | null }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusyState] = useState(false);
  const setBusy = (b: boolean) => {
    setBusyState(b);
    onBusy?.(b);
  };
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const choose = useCallback((f: File | null) => {
    if (f && !IMPORT_EXT.test(f.name)) {
      setStatus("That file type can't be imported. Use .docx, .md, .epub, .rtf, .odt, .html or .txt.");
      return;
    }
    setStatus("");
    setFile(f);
    if (f) setTitle((t) => t || titleFromFileName(f.name));
  }, []);
  // a file dropped anywhere on Your books arrives here
  const [taken, setTaken] = useState<File | null>(null);
  if (dropped && dropped !== taken) {
    setTaken(dropped);
    choose(dropped);
  }

  const fraction = progress && progress.total ? progress.done / progress.total : 0.05;
  const line = COOKING[Math.min(COOKING.length - 1, Math.floor(fraction * COOKING.length))];

  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file) return;
        setBusy(true);
        setProgress(null);
        try {
          const book = await importManuscript(file, title, (s, done, total) => {
            setStatus(s);
            setProgress({ done, total });
          });
          setStatus("Served. Opening your book…");
          router.push(`/desk/books/${book.id}`);
        } catch (err) {
          setStatus(`Import failed: ${errorMessage(err)}`);
          setProgress(null);
          setBusy(false);
        }
      }}
    >
      <DialogDescription>
        Word, Markdown (such as one written with ChatGPT), EPUB (from Atticus, Vellum or anywhere else), RTF, OpenDocument, web page or plain text. Each top heading becomes its own chapter, and sections
        like Introduction and Acknowledgments go to the front or back of the book.
      </DialogDescription>
      <label
        htmlFor="imp-file"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!busy) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          if (!busy) choose(e.dataTransfer.files?.[0] ?? null);
        }}
        className={cn(
          "import-drop grid cursor-pointer justify-items-center gap-1 border-2 border-dashed px-4 pt-2 pb-4 text-center transition-colors",
          over ? "border-primary bg-primary-soft" : file ? "border-primary/50 bg-card" : "border-border bg-card hover:border-primary/60",
          busy && "pointer-events-none",
        )}
      >
        <JollofPlate fill={busy ? fraction : 1} hot={over || busy} className="h-40 w-auto" />
        {busy ? (
          <>
            <span className="text-lg font-semibold text-ink" aria-live="polite">
              {line}…
            </span>
            <span className="w-full max-w-sm truncate text-sm text-soft" role="status">
              {status}
            </span>
            <span className="mt-1 h-1.5 w-full max-w-sm overflow-hidden bg-border">
              <span className="block h-full bg-primary transition-[width] duration-300" style={{ width: `${Math.round(Math.max(0.04, fraction) * 100)}%` }} />
            </span>
          </>
        ) : file ? (
          <>
            <span className="text-lg font-semibold text-ink">{file.name}</span>
            <span className="text-sm text-soft">Ready to cook. Drop another file or click to change it.</span>
          </>
        ) : (
          <>
            <span className="text-lg font-semibold text-ink">{over ? "Let it go, we'll take it from here" : "Drop your manuscript here"}</span>
            <span className="text-sm text-soft">
              or <span className="font-medium text-primary underline underline-offset-4">choose a file</span> (.docx, .md, .epub, .rtf, .odt, .html or .txt)
            </span>
          </>
        )}
        <input id="imp-file" type="file" className="sr-only" accept={IMPORT_ACCEPT} disabled={busy} onChange={(e) => choose(e.target.files?.[0] ?? null)} />
      </label>
      <div className="grid gap-1.5">
        <Label htmlFor="imp-title">Book title</Label>
        <Input id="imp-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
      </div>
      {status && !busy && (
        <p className="text-sm text-soft" role="status">
          {status}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !file}>
          {busy ? "Cooking…" : "Import"}
        </Button>
      </div>
    </form>
  );
}

/** Beta testers came in through an invite link: point them at the two places their feedback goes. */
function TesterNote() {
  // the Desk only renders in the browser, after the sign-in check, so both are readable here
  const [hidden, setHidden] = useState(() => !pb().authStore.record?.tester_invite || localStorage.getItem("jp-tester-note") === "hide");
  if (hidden) return null;
  return (
    <aside className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border border-primary/40 bg-primary-soft p-4 text-sm">
      <p className="min-w-60 flex-1 text-ink">
        <strong>
          You are a <BrandName /> beta tester.
        </strong> Every feature is open to you, and Jollof Studio, our design tool, is free with its own account. When something breaks, confuses you or delights you, tell us. It shapes what we build next.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link href="/desk/help#contact">
            <LifeBuoy /> Report a problem
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/desk/ideas">Suggest a feature</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <a href="https://studio.jollofpages.com" target="_blank" rel="noopener">
            Design in Jollof Studio
          </a>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            localStorage.setItem("jp-tester-note", "hide");
            setHidden(true);
          }}
        >
          Hide
        </Button>
      </div>
    </aside>
  );
}
