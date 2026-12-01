"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, Loader2, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { pb } from "@/lib/pb";
import { SUGGEST, type SuggestKind } from "@/lib/assistant";
import { cn } from "@/lib/utils";

type State = { at: "idle" } | { at: "loading" } | { at: "items"; items: string[]; details?: string[]; kept?: boolean; filled?: boolean } | { at: "error"; error: string; setup?: boolean };

const THINKING = ["Reading your book", "Thinking like a reader", "Trying a few ideas", "Picking the best ones"];
const WRITING = ["Reading your title, subtitle and description", "Searching Amazon", "Reading what readers type", "Writing around real searches"];
const SEARCHING = ["Reading your title, subtitle and description", "Searching Amazon", "Reading what readers type", "Picking the best fits for your book"];

/** Fields filled from Amazon itself rather than made up by a model. */
const FROM_AMAZON: Partial<Record<SuggestKind, { heading: string; note: string; button?: string }>> = {
  subtitle: { heading: "Subtitles built on Amazon searches", note: "Written for your book around phrases readers really type into Amazon. Under each one: the searches it contains.", button: "Write from Amazon searches" },
  pitch: { heading: "Hooks built on Amazon searches", note: "Written for your book around phrases readers really type into Amazon.", button: "Write from Amazon searches" },
  description: { heading: "Descriptions built on Amazon searches", note: "Written for your book with real Amazon searches worked in naturally, never stuffed.", button: "Write from Amazon searches" },
  keywords: { heading: "Phrases people type into Amazon", note: "Real searches from Amazon's Books and Kindle search box, chosen for your book." },
  categories: { heading: "Amazon categories for your book", note: "Real categories from Amazon's Best Sellers lists, narrowest first." },
};

/** Suggestions are kept per book, so a reload or a closed box never means paying for them twice. */
const keyFor = (bookId: string | undefined, kind: SuggestKind, variant?: string) =>
  bookId ? `jp-suggest:${bookId}:${kind}${FROM_AMAZON[kind] ? ":amazon" : ""}${variant ? `:${variant}` : ""}` : "";
function readKept(key: string): { items: string[]; details?: string[]; picked: string | null } | null {
  if (!key) return null;
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null") as { items?: string[]; details?: string[]; picked?: string | null } | null;
    return v?.items?.length ? { items: v.items, details: v.details, picked: v.picked ?? null } : null;
  } catch {
    return null;
  }
}
function writeKept(key: string, items: string[], picked: string | null, details?: string[]) {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify({ items, picked, details }));
  } catch {
    // storage full or blocked: suggestions still work, they just aren't kept
  }
}

/**
 * A "Suggest" button beside a field. It asks the writer's own model for a few options and shows
 * them as cards with a "Use this" button. The last batch is kept for this book, so opening the box
 * again shows the same ideas for free; the refresh button asks for new ones.
 */
export function AiSuggest({
  kind,
  bookId,
  context,
  onPick,
  onPickAll,
  label,
  autoFill,
  onUndo,
  onDone,
  options,
  className,
  align = "right",
}: {
  kind: SuggestKind;
  bookId?: string;
  /** what the writer has typed so far, read when the button is pressed */
  context?: () => Record<string, string>;
  onPick: (item: string) => void;
  /** when given, a "Use all" button hands over the whole list (keywords, outlines) */
  onPickAll?: (items: string[]) => void;
  label?: string;
  /** search and fill the fields straight away (through onPickAll), with the list shown to check */
  autoFill?: boolean;
  /** puts back what the fields held before an automatic fill */
  onUndo?: () => void;
  /** the box closed: the fill is settled, so the next one starts a fresh undo */
  onDone?: () => void;
  /** choices that change what is asked for (a cover's style and side): ideas are kept apart for each */
  options?: Record<string, string>;
  className?: string;
  align?: "left" | "right";
}) {
  const [state, setState] = useState<State>({ at: "idle" });
  const [picked, setPicked] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const open = state.at !== "idle";
  const variant = options ? Object.entries(options).map(([k, v]) => `${k}=${v}`).sort().join(",") : "";
  const key = keyFor(bookId, kind, variant);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setState({ at: "idle" });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setState({ at: "idle" });
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!open) done.current?.();
  }, [open]);

  // bring the whole box into view when it opens near the bottom of the screen
  useEffect(() => {
    if (open) pop.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);

  useEffect(() => {
    if (state.at !== "loading") return;
    const t = setInterval(() => setTick((n) => n + 1), 1600);
    return () => clearInterval(t);
  }, [state.at]);

  function openBox() {
    const kept = autoFill ? null : readKept(key);
    if (kept) {
      setPicked(kept.picked);
      setState({ at: "items", items: kept.items, details: kept.details, kept: true });
    } else ask();
  }

  async function ask() {
    setState({ at: "loading" });
    setTick(0);
    setPicked(null);
    try {
      const res = await fetch("/api/assistant/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb().authStore.token },
        body: JSON.stringify({ kind, bookId, context: context?.(), options }),
      });
      const body = (await res.json().catch(() => ({}))) as { items?: string[]; details?: string[]; error?: string; setup?: boolean };
      if (!res.ok || !body.items) setState({ at: "error", error: body.error || `Request failed (${res.status}).`, setup: body.setup });
      else {
        writeKept(key, body.items, null, body.details);
        const filled = Boolean(autoFill && onPickAll);
        if (filled) onPickAll!(body.items);
        setState({ at: "items", items: body.items, details: body.details, filled });
      }
    } catch (e) {
      setState({ at: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  function use(item: string) {
    onPick(item);
    setPicked(item);
    if (state.at === "items") writeKept(key, state.items, item, state.details);
  }

  const long = kind === "description" || kind === "cover";
  const what = SUGGEST[kind].label;
  const amazon = FROM_AMAZON[kind];
  const steps = amazon?.button ? WRITING : amazon ? SEARCHING : THINKING;
  return (
    <div ref={box} className={cn("relative inline-block", className)}>
      <button
        type="button"
        onClick={() => (open ? setState({ at: "idle" }) : openBox())}
        aria-expanded={open}
        title={amazon ? `Search Amazon for ${what} that fit this book` : `Suggest ${what} with AI`}
        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-primary hover:bg-primary-soft [&_svg]:size-3.5"
      >
        {state.at === "loading" ? <Loader2 className="animate-spin" aria-hidden /> : amazon ? <Search aria-hidden /> : <Sparkles aria-hidden />}
        {label ?? amazon?.button ?? (amazon ? "Find on Amazon" : "Suggest")}
      </button>
      {open && (
        <div
          ref={pop}
          role="dialog"
          aria-label={`Suggested ${what}`}
          className={cn(
            "jp-pop absolute top-full z-40 mt-2 flex max-h-[min(32rem,70vh)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-sm text-ink shadow-2xl",
            long ? "w-[min(36rem,calc(100vw-2rem))]" : "w-[min(24rem,calc(100vw-2rem))]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <style>{`
            .jp-pop { animation: jp-pop .18s cubic-bezier(.2,.8,.2,1) }
            .jp-card { animation: jp-rise .35s cubic-bezier(.2,.8,.2,1) both }
            .jp-shimmer { background: linear-gradient(90deg, var(--color-paper-2, #eee) 0%, var(--color-muted, #f6f3ef) 50%, var(--color-paper-2, #eee) 100%); background-size: 200% 100%; animation: jp-sh 1.2s linear infinite }
            @keyframes jp-pop { from { opacity: 0; transform: translateY(-4px) scale(.98) } }
            @keyframes jp-rise { from { opacity: 0; transform: translateY(8px) } }
            @keyframes jp-sh { to { background-position: -200% 0 } }
            @media (prefers-reduced-motion: reduce) { .jp-pop, .jp-card, .jp-shimmer { animation: none } }
          `}</style>
          <div className="flex shrink-0 items-center gap-2 border-b border-border bg-gradient-to-r from-primary-soft to-transparent px-4 py-3">
            <span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
              <Sparkles className="size-3.5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="font-semibold">{amazon ? amazon.heading : `Ideas for your ${what}`}</p>
              <p className="text-[12px] text-soft">
                {state.at === "loading"
                  ? `${steps[Math.min(tick, steps.length - 1)]}…`
                  : state.at === "items"
                    ? state.filled
                      ? `Put into your ${what} boxes. ${amazon?.note ?? ""}`
                      : state.kept
                      ? amazon
                        ? `${amazon.note} Kept from last time.`
                        : "Kept from last time, so they cost nothing to see again."
                      : amazon
                        ? amazon.note
                        : "Saved here for this book. Pick one, or ask for fresh ideas."
                    : "Something went wrong."}
              </p>
            </div>
            {state.at !== "loading" && (
              <button
                type="button"
                onClick={ask}
                title={amazon?.button ? "Write new ones from the same Amazon searches (uses your AI)" : amazon ? "Search Amazon again (uses your AI to read the book)" : "Get new ideas (uses your AI)"}
                aria-label={amazon?.button ? "Write again" : amazon ? "Search again" : "Get new ideas"}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[12.5px] font-medium text-ink-2 hover:border-primary/50 hover:text-primary"
              >
                <RefreshCw className="size-3.5" /> {amazon?.button ? "Write again" : amazon ? "Search again" : "New ideas"}
              </button>
            )}
            <button type="button" onClick={() => setState({ at: "idle" })} aria-label="Close" className="grid size-8 place-items-center rounded-md text-soft hover:bg-muted hover:text-ink">
              <X className="size-4" />
            </button>
          </div>
          {/* min-h-0 lets the list shrink below its content so it, not the page, scrolls */}
          <div className="grid min-h-0 flex-1 content-start gap-2.5 overflow-y-auto overscroll-contain p-3">
            {state.at === "loading" &&
              Array.from({ length: long ? 2 : 4 }, (_, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-border p-3" style={{ opacity: 1 - i * 0.18 }}>
                  <div className="jp-shimmer h-3 w-11/12 rounded" />
                  <div className="jp-shimmer h-3 w-8/12 rounded" />
                  {long && <div className="jp-shimmer h-3 w-10/12 rounded" />}
                </div>
              ))}
            {state.at === "error" && (
              <div className="grid gap-2 p-1">
                <p className={state.setup ? "text-ink-2" : "text-destructive"}>{state.error}</p>
                {state.setup && (
                  <Link href="/desk/assistant" className="font-medium text-primary hover:underline">
                    Set up the AI assistant
                  </Link>
                )}
              </div>
            )}
            {state.at === "items" && (
              <>
                {state.items.map((item, i) => {
                  const on = picked === item;
                  return (
                    <div
                      key={item}
                      className={cn(
                        "jp-card group grid gap-2 rounded-lg border p-3 transition-colors",
                        on ? "border-primary bg-primary-soft" : "border-border bg-card hover:border-primary/50",
                        !long && "grid-cols-[1fr_auto] items-center",
                      )}
                      style={{ animationDelay: `${i * 60}ms` }}
                    >
                      <div className="min-w-0">
                        <p className={cn("cursor-text text-[14px] leading-relaxed text-ink select-text", long && "whitespace-pre-line")}>{item}</p>
                        {state.details?.[i] && <p className="mt-0.5 text-[12px] text-soft">{state.details[i]}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 justify-self-end">
                        <button
                          type="button"
                          onClick={() =>
                            navigator.clipboard?.writeText(item).then(
                              () => {
                                setCopied(item);
                                setTimeout(() => setCopied((c) => (c === item ? null : c)), 1600);
                              },
                              () => {},
                            )
                          }
                          title="Copy this idea"
                          aria-label="Copy this idea"
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-medium text-ink-2 hover:border-primary/50 hover:text-primary"
                        >
                          {copied === item ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                          {long && (copied === item ? "Copied" : "Copy")}
                        </button>
                        <button
                          type="button"
                          onClick={() => use(item)}
                          className={cn(
                            "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-[12.5px] font-semibold transition-colors",
                            on ? "bg-primary text-primary-foreground" : "border border-primary/50 text-primary hover:bg-primary hover:text-primary-foreground",
                          )}
                        >
                          {on ? (
                            <>
                              <Check className="size-3.5" /> Using this
                            </>
                          ) : (
                            "Use this"
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {state.filled ? (
                  <div className="grid grid-cols-2 gap-2">
                    {onUndo && (
                      <button
                        type="button"
                        onClick={() => {
                          onUndo();
                          setState({ at: "idle" });
                        }}
                        className="h-9 rounded-md border border-border text-[13px] font-medium text-ink-2 hover:border-primary/50 hover:text-primary"
                      >
                        Put my old {what} back
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setState({ at: "idle" })}
                      className={cn("h-9 rounded-md bg-primary text-[13px] font-semibold text-primary-foreground hover:bg-primary/90", !onUndo && "col-span-2")}
                    >
                      Done
                    </button>
                  </div>
                ) : onPickAll && (
                  <button
                    type="button"
                    onClick={() => {
                      onPickAll(state.items);
                      setState({ at: "idle" });
                    }}
                    className="h-9 rounded-md bg-primary text-[13px] font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    {`Use all ${state.items.length}`}
                  </button>
                )}
              </>
            )}
          </div>
          {state.at === "items" && !state.filled && <p className="shrink-0 border-t border-border px-4 py-2 text-[12px] text-soft">These ideas stay here for this book. You can still edit what you use.</p>}
        </div>
      )}
    </div>
  );
}
