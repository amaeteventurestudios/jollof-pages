"use client";

import { useState } from "react";
import { Loader2, Search, Undo2 } from "lucide-react";
import { pb } from "@/lib/pb";

type State = { at: "idle" } | { at: "looking" } | { at: "done"; note: string; before: string[] } | { at: "error"; error: string; setup?: boolean };

const pad7 = (items: string[]) => [...items, "", "", "", "", "", "", ""].slice(0, 7);

/**
 * "Find Amazon keywords": goes to Amazon's search, collects the phrases shoppers really type that
 * match this book's title, subtitle and description, and fills the seven KDP keyword boxes with the
 * best seven. One click back puts the old keywords back.
 */
export function AmazonKeywords({ bookId, context, current, onFill }: { bookId: string; context: () => Record<string, string>; current: string[]; onFill: (items: string[]) => void }) {
  const [state, setState] = useState<State>({ at: "idle" });

  async function find() {
    setState({ at: "looking" });
    try {
      const res = await fetch("/api/assistant/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb().authStore.token },
        body: JSON.stringify({ kind: "keywords", bookId, context: context() }),
      });
      const body = (await res.json().catch(() => ({}))) as { items?: string[]; error?: string; setup?: boolean; note?: string };
      if (!res.ok || !body.items?.length) return setState({ at: "error", error: body.error || `Request failed (${res.status}).`, setup: body.setup });
      const before = [...current];
      onFill(pad7(body.items));
      setState({ at: "done", note: body.note ?? "", before });
    } catch (e) {
      setState({ at: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div className="flex flex-col items-end gap-1 text-right">
      <button
        type="button"
        onClick={find}
        disabled={state.at === "looking"}
        title="Look up the searches people really type into Amazon for this book, and fill the seven boxes"
        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-primary hover:bg-primary-soft disabled:opacity-70 [&_svg]:size-3.5"
      >
        {state.at === "looking" ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
        {state.at === "looking" ? "Searching Amazon…" : "Find Amazon keywords"}
      </button>
      <p role="status" className="max-w-md text-[12px] leading-snug">
        {state.at === "done" && (
          <span className="text-soft">
            {state.note}{" "}
            <button
              type="button"
              onClick={() => {
                onFill(pad7(state.before));
                setState({ at: "idle" });
              }}
              className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
            >
              <Undo2 className="size-3" aria-hidden /> Put my old keywords back
            </button>
          </span>
        )}
        {state.at === "error" && (
          <span className={state.setup ? "text-ink-2" : "text-destructive"}>
            {state.error}{" "}
            {state.setup && (
              <a href="/desk/assistant" className="font-medium text-primary hover:underline">
                Set up the AI assistant
              </a>
            )}
          </span>
        )}
      </p>
    </div>
  );
}
