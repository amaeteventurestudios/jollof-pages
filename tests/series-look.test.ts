import { describe, expect, it } from "vitest";
import { genreOf, parseSeriesLook, seriesParams } from "@/lib/series-look";
import { coverGeometry } from "@/lib/kdp";
import { artPrompts, artSpec } from "@/lib/cover-kit";

describe("series look", () => {
  it("keeps only what a series shares, and rejects junk", () => {
    expect(parseSeriesLook(JSON.stringify({ layout: "stack", style: "airport", number: 4, books: ["x"], perSeason: 3, seasons: ["The Pact", ""], genre: "Thriller" }))).toEqual({ layout: "stack", style: "airport", perSeason: 3, seasons: ["The Pact"], genre: "Thriller" });
    expect(parseSeriesLook("{")).toBeNull();
    expect(parseSeriesLook({ layout: "<script>", style: "airport" })).toBeNull();
    expect(parseSeriesLook(null)).toBeNull();
  });

  it("reads a plain genre from a category", () => {
    expect(genreOf(["Fiction / Thrillers / Suspense"])).toBe("Thriller");
    expect(genreOf(["Books > Mystery, Thriller & Suspense > Thrillers"])).toBe("Mystery, Thriller & Suspense");
    expect(genreOf([])).toBe("");
  });

  it("passes the series, its titles in order and the saved look", () => {
    const q = seriesParams(
      { id: "b2", series: "The Pact of Nine", series_number: 2, pitch: "Nine brothers.", praise: [{ quote: "Tense.", source: "A Reader", role: "author of X" }], categories: ["Fiction / Thrillers"] },
      [
        { id: "b2", title: "Zero Day", series_number: 2 },
        { id: "b1", title: "Nine Knots", series_number: 1 },
      ],
      { layout: "stack", style: "airport", perSeason: 3, seasons: ["The Pact", "The Hunt"] },
    );
    expect(q).toMatchObject({ series: "The Pact of Nine", num: "2", books: "Nine Knots|Zero Day", look: "stack.airport", perSeason: "3", seasons: "The Pact|The Hunt", genre: "Thriller", hook: "Nine brothers.", quote: "Tense.", quoteBy: "A Reader, author of X" });
    expect(seriesParams({ id: "x" }, [], null)).toEqual({});
  });

  it("asks the image tool for the book's genre, never non-fiction by default", () => {
    const spec = artSpec(coverGeometry("6x9", 200, "white"));
    expect(artPrompts(spec, { title: "Nine Knots", author: "M. Braulen", genre: "Thriller" }, false).front).toContain("a thriller book");
    expect(artPrompts(spec, { title: "Nine Knots", author: "M. Braulen" }, false).front).not.toContain("non-fiction");
  });
});
