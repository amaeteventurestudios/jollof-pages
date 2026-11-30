"use client";

import { marked } from "marked";
import { htmlToElements, type ImportedElement } from "./docx";
import { BOXES } from "../blocks";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A Markdown manuscript, such as one written with ChatGPT, as book elements. Chapters split on the
 * top heading level used more than once, exactly as the Word import does; `[^1]` footnotes become
 * the editor's inline footnotes.
 */
export function markdownToElements(text: string): ImportedElement[] {
  const notes = new Map<string, string>();
  const body = text
    .replace(/\r\n?/g, "\n")
    // a leading "```markdown" fence that chat apps sometimes wrap the whole answer in
    .replace(/^\s*```(?:markdown|md)?\n([\s\S]*?)\n```\s*$/, "$1")
    .replace(/^\[\^([^\]]+)\]:[ \t]*(.*(?:\n(?: {2,}|\t).*)*)/gm, (_, id: string, note: string) => {
      notes.set(id, note.replace(/\n\s+/g, " ").trim());
      return "";
    })
    .replace(/\[\^([^\]]+)\]/g, (m, id: string) => (notes.has(id) ? `<span data-footnote="" data-text="${escape(notes.get(id)!)}"></span>` : m));
  const html = marked.parse(body, { async: false, gfm: true }) as string;
  return htmlToElements(html, taggedBoxes);
}

/** Tag names a manuscript may use beyond the block ids themselves ("> [!QUOTE]" is a quotation with source). */
const TAG_ALIASES: Record<string, string> = {
  quote: "epigraph_quote",
  quotation: "epigraph_quote",
  caution: "warning",
  keyidea: "key_idea",
  journal: "journal_prompt",
  prompt: "journal_prompt",
  reflect: "reflection",
  action: "action_step",
  next_step: "action_step",
  summary: "summary_box",
  in_short: "summary_box",
  case_study: "case_box",
  fact: "fact_box",
  facts: "fact_box",
  lines: "writing_lines",
  pullquote: "pull_quote",
  verse: "scripture",
};

/** The block id a "[!TAG]" names, or null when it names none. */
export function boxForTag(tag: string): string | null {
  const t = tag.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const id = TAG_ALIASES[t] ?? TAG_ALIASES[t.replace(/_/g, "")] ?? t;
  return BOXES.some((b) => b.id === id) ? id : null;
}

const TAG = /^\s*\[!([A-Za-z][A-Za-z _-]*)\][ \t]*([^\n]*)\n?/;
const SOURCE = /(?:^|\n)[ \t]*(?:\u2014|\u2013|--?)[ \t]*([^\n]+?)[ \t]*$/;

/**
 * A quote block that starts with a tag, as ChatGPT writes callouts ("> [!EXERCISE]" then the text),
 * becomes the matching styled block: exercise, key idea, reflection and so on. Words after the tag
 * become the block's heading; a closing "— Name" line on a quotation, scripture or letter becomes
 * its source line. Quote blocks without a known tag stay plain quotes.
 */
function taggedBoxes(root: HTMLElement) {
  root.querySelectorAll("blockquote").forEach((bq) => {
    const first = bq.firstElementChild;
    const text = first?.firstChild;
    if (!first || first.tagName !== "P" || !text || text.nodeType !== 3) return;
    const m = (text.textContent ?? "").match(TAG);
    const variant = m && boxForTag(m[1]);
    if (!m || !variant) return;
    // the heading is the rest of the tag's line, bold and italic words included
    let label = m[2];
    if (!m[0].endsWith("\n") && m[2] !== undefined) {
      text.textContent = "";
      let next = text.nextSibling;
      while (next) {
        const t = next.textContent ?? "";
        const nl = next.nodeType === 3 ? t.indexOf("\n") : -1;
        if (next.nodeName === "BR") {
          next.remove();
          break;
        }
        // a footnote or picture on the tag line stays in the box, not lost in the heading
        if (next.nodeType === 1 && ((next as Element).matches("img,span[data-footnote]") || (next as Element).querySelector("img,span[data-footnote]"))) break;
        if (nl >= 0) {
          label += t.slice(0, nl);
          next.textContent = t.slice(nl + 1);
          break;
        }
        label += t;
        const gone = next;
        next = next.nextSibling;
        gone.remove();
      }
    } else text.textContent = (text.textContent ?? "").slice(m[0].length);
    label = label.trim();
    if (!first.textContent?.trim() && !first.querySelector("img,span[data-footnote]")) first.remove();

    const box = root.ownerDocument.createElement("div");
    box.setAttribute("data-box", "");
    box.setAttribute("data-variant", variant);
    if (!label && BOXES.find((b) => b.id === variant)?.box?.labelAtEnd) {
      const last = Array.from(bq.children).at(-1);
      const tail = last?.lastChild;
      const found = tail?.nodeType === 3 ? (tail.textContent ?? "").match(SOURCE) : null;
      // only a dash that starts its own line: not "*trust* — even in the dark"
      const startsLine = !!found && (found[0].startsWith("\n") || tail === last?.firstChild || tail?.previousSibling?.nodeName === "BR");
      const src = startsLine ? found : null;
      if (last && tail && src) {
        tail.textContent = (tail.textContent ?? "").slice(0, src.index).replace(/\s+$/, "");
        label = `\u2014 ${src[1]}`;
        if (!last.textContent?.trim()) last.remove();
      }
    }
    if (label) box.setAttribute("data-label", label);
    while (bq.firstChild) box.appendChild(bq.firstChild);
    if (!box.children.length) box.innerHTML = "<p></p>";
    bq.replaceWith(box);
  });
}
