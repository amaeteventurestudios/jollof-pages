// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { markdownToElements } from "@/lib/import/markdown";

const md = `\`\`\`markdown
# Introduction

Why this book exists.

# Chapter 1: Know your reader

Start with **one** reader.[^1]

## A smaller heading

- first
- second

---

After the break.

# Acknowledgments

Thanks.

[^1]: Not everyone & their aunt.
\`\`\``;

describe("markdown import", () => {
  const els = markdownToElements(md);
  it("splits chapters on # and places front and back matter", () => {
    expect(els.map((e) => [e.kind, e.section, e.title])).toEqual([
      ["introduction", "front", "Introduction"],
      ["chapter", "body", "Know your reader"],
      ["acknowledgments", "back", "Acknowledgments"],
    ]);
  });
  it("keeps headings, lists, scene breaks and footnotes", () => {
    const json = JSON.stringify(els[1].content);
    expect(json).toContain('"level":2');
    expect(json).toContain("bulletList");
    expect(json).toContain("horizontalRule");
    expect(json).toContain('"text":"Not everyone & their aunt."');
    expect(json).toContain('"type":"bold"');
  });
});

describe("tagged boxes in markdown", () => {
  const els = markdownToElements(`# Chapter 1: Quiet doubt

Intro.

> [!EXERCISE] The mirror minute
> Stand in front of a mirror for one minute.

> [!key idea]
> Confidence is built, not born.

> [!CHECKLIST]
> - Say no once
> - Speak first in one meeting

> [!QUOTE]
> Courage is fear that has said its prayers.
> — Dorothy Bernstein

> [!SOMETHING]
> stays a quote

> Plain quote.
`);
  const nodes = (els[0].content.content ?? []) as { type: string; attrs?: Record<string, unknown>; content?: unknown[] }[];
  const boxes = nodes.filter((n) => n.type === "box");
  it("turns tagged quote blocks into the matching styled blocks", () => {
    expect(boxes.map((b) => b.attrs?.variant)).toEqual(["exercise", "key_idea", "checklist", "epigraph_quote"]);
    expect(boxes[0].attrs?.label).toBe("The mirror minute");
    expect(JSON.stringify(boxes[0].content)).toContain("Stand in front of a mirror");
    expect(JSON.stringify(boxes[0].content)).not.toContain("[!");
    expect(JSON.stringify(boxes[2].content)).toContain("bulletList");
  });
  it("moves a quotation's closing source line into its label", () => {
    expect(boxes[3].attrs?.label).toBe("— Dorothy Bernstein");
    expect(JSON.stringify(boxes[3].content)).not.toContain("Bernstein");
  });
  it("leaves unknown tags and plain quotes as quotes", () => {
    expect(nodes.filter((n) => n.type === "blockquote")).toHaveLength(2);
  });
});

describe("tagged box edge cases", () => {
  const els = markdownToElements(`# One

> [!EXERCISE] The **mirror** minute
> Stand still.

> [!QUOTE]
> Faith is *trust* — even in the dark.

> [!TIP]
> Just the tip.
`);
  const boxes = ((els[0].content.content ?? []) as { type: string; attrs?: Record<string, unknown>; content?: unknown[] }[]).filter((n) => n.type === "box");
  it("keeps formatted words in the heading", () => {
    expect(boxes[0].attrs?.label).toBe("The mirror minute");
    const body = JSON.stringify(boxes[0].content);
    expect(body).toContain("Stand still.");
    expect(body).not.toContain("mirror");
  });
  it("does not treat a dash inside a sentence as the source", () => {
    expect(boxes[1].attrs?.label ?? null).toBeNull();
    expect(JSON.stringify(boxes[1].content)).toContain("even in the dark");
  });
  it("a tag alone on its line gives no heading", () => {
    expect(boxes[2].attrs?.label ?? null).toBeNull();
    expect(JSON.stringify(boxes[2].content)).toContain("Just the tip.");
  });
});

describe("tagged box keeps footnotes on the heading line", () => {
  const els = markdownToElements(`# One

> [!TIP] As **Mandela** said[^1]
> Keep going.

[^1]: Long Walk to Freedom.
`);
  const box = ((els[0].content.content ?? []) as { type: string; attrs?: Record<string, unknown>; content?: unknown[] }[]).find((n) => n.type === "box");
  it("leaves the footnote in the box", () => {
    expect(box?.attrs?.label).toBe("As Mandela said");
    expect(JSON.stringify(box?.content)).toContain("Long Walk to Freedom.");
  });
});
