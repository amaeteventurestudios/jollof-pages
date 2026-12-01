import { describe, expect, it } from "vitest";
import { checkCoverSheet, checkEbookCover, editionSheet } from "@/lib/cover-check";
import { coverGeometry } from "@/lib/kdp";

describe("ebook cover check", () => {
  it("passes Amazon's ideal size", () => {
    expect(checkEbookCover({ width: 1600, height: 2560, type: "image/jpeg" })).toEqual({ ok: true, problems: [], notes: [] });
  });
  it("passes a 6 x 9 front at 300 dpi too", () => {
    const r = checkEbookCover({ width: 1838, height: 2775, type: "image/jpeg" });
    expect(r.ok).toBe(true);
    expect(r.notes).toEqual([]);
  });
  it("fails a picture that is too small or landscape", () => {
    expect(checkEbookCover({ width: 500, height: 800 }).ok).toBe(false);
    expect(checkEbookCover({ width: 3000, height: 2000 }).ok).toBe(false);
  });
});

describe("cover PDF check", () => {
  const g = coverGeometry("6x9", 230, "cream");
  const want = { width: g.width, height: g.height, spine: g.spine, pageCount: 230 };
  it("passes a sheet the right size", () => {
    expect(checkCoverSheet({ width: g.width + 0.004, height: g.height, pages: 1 }, want).ok).toBe(true);
  });
  it("names the spine when the page count changed", () => {
    const old = coverGeometry("6x9", 200, "cream");
    const r = checkCoverSheet({ width: old.width, height: old.height, pages: 1 }, want);
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatch(/spine/);
    expect(r.problems[0]).toMatch(/230 pages/);
  });
  it("wants one page", () => {
    expect(checkCoverSheet({ width: g.width, height: g.height, pages: 2 }, want).ok).toBe(false);
  });
});

describe("edition sheet", () => {
  it("uses the built page count when there is one", () => {
    const s = editionSheet({ format: { trim: "6x9", paper: "white" } as never, page_count: 300, word_count: 0 }, 10);
    expect(s.estimated).toBe(false);
    expect(s.pageCount).toBe(300);
    expect(s.spine).toBeCloseTo(300 * 0.002252, 4);
  });
});
