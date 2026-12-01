import { describe, expect, it } from "vitest";
import {
  amazonSearches,
  isJunk,
  keepReal,
  readSuggestions,
  suggestUrl,
} from "@/lib/amazon-searches";
import {
  matchName,
  readPage,
  realCategories,
  resetCategoryCache,
} from "@/lib/amazon-categories";

describe("Amazon search phrases", () => {
  it("asks the Books and Kindle search boxes", () => {
    const u = new URL(suggestUrl("confidence ", "digital-text"));
    expect(u.searchParams.get("prefix")).toBe("confidence ");
    expect(u.searchParams.get("alias")).toBe("digital-text");
  });
  it("reads suggestions", () => {
    expect(
      readSuggestions({
        suggestions: [{ value: "Confidence For Women " }, { value: 3 }],
      }),
    ).toEqual(["confidence for women"]);
    expect(readSuggestions(null)).toEqual([]);
  });
  it("drops product, age-group and format searches unless the book is about them", () => {
    expect(isJunk("confidence t-shirt", "")).toBe(true);
    expect(isJunk("confidence books for kids", "")).toBe(true);
    expect(
      isJunk("confidence books for kids", "a confidence book for kids"),
    ).toBe(false);
    expect(isJunk("self worth books for women", "")).toBe(false);
    expect(isJunk("confidence planner 2027", "")).toBe(true);
  });
  it("counts what comes up, longest-standing first, and keeps only real multi-word phrases", async () => {
    const fetcher = async (url: string) => {
      const p = new URL(url).searchParams.get("prefix")!.replace(/ [a-z]$/, "");
      return {
        suggestions: [
          { value: `${p.trim()} for women` },
          { value: "confidence" },
          { value: "confidence stickers for women" },
        ],
      };
    };
    const pool = await amazonSearches(["Confidence", "self worth"], {
      fetcher,
    });
    expect(pool[0]).toEqual({ phrase: "confidence for women", hits: 30 });
    expect(pool.map((p) => p.phrase)).toEqual([
      "confidence for women",
      "self worth for women",
    ]);
  });
  it("says so when Amazon doesn't answer at all", async () => {
    await expect(
      amazonSearches(["x y"], {
        fetcher: async () => Promise.reject(new Error("down")),
      }),
    ).rejects.toThrow(/didn't answer/);
  });
  it("never lets an invented phrase through", () => {
    const pool = [
      { phrase: "confidence for women" },
      { phrase: "self worth workbook" },
      { phrase: "inner critic" },
    ];
    expect(
      keepReal(["Self Worth Workbook", "made up phrase"], pool, 2),
    ).toEqual(["self worth workbook", "confidence for women"]);
  });
});

const nav = (depth: number, parent: string, items: [string, string][]) =>
  items
    .map(
      ([id, n]) =>
        `<a href="/zgbs/books/${id}/ref=zg_bs_nav_books_${depth}_${parent}">${n}</a>`,
    )
    .join("");
const unv = (levels: number) =>
  Array.from(
    { length: levels + 1 },
    (_, i) => `<a href="/zgbs/books/ref=zg_bs_unv_books_${i}_x">up</a>`,
  ).join("");
const PAGES: Record<string, string> = {
  root:
    unv(0) +
    nav(1, "", [
      ["4736", "Self-Help"],
      ["10", "Health, Fitness &amp; Dieting"],
    ]),
  "4736":
    unv(1) +
    nav(2, "4736", [
      ["4746", "Self-Esteem"],
      ["4744", "Motivational"],
    ]),
  "4746":
    unv(2) +
    nav(2, "4746", [
      ["4744", "Motivational"],
      ["4747", "Stress Management"],
    ]),
  "10": unv(1) + nav(2, "10", [["4672", "Women&#x27;s Health"]]),
  "4672":
    unv(2) +
    nav(3, "4672", [
      ["1", "General"],
      ["2", "Menopause"],
    ]),
};
const fetchPage = async (url: string) =>
  PAGES[url.match(/books\/(\d+)$/)?.[1] ?? "root"] ?? PAGES.root;

describe("Amazon categories", () => {
  it("reads a category page and knows when it has no sub-categories", () => {
    expect(readPage(PAGES["4736"])).toEqual({
      children: [
        { id: "4746", name: "Self-Esteem" },
        { id: "4744", name: "Motivational" },
      ],
      leaf: false,
    });
    expect(readPage(PAGES["4746"]).leaf).toBe(true);
    expect(() => readPage("<title>Robot Check</title>")).toThrow(/slow down/);
  });
  it("matches loosely written names to Amazon's", () => {
    const list = [
      { id: "1", name: "Health, Fitness & Dieting" },
      { id: "2", name: "Self-Help" },
    ];
    expect(matchName("health fitness and dieting", list)?.id).toBe("1");
    expect(matchName("Self Help", list)?.id).toBe("2");
    expect(matchName("Romance", list)).toBeNull();
  });
  it("keeps only paths that exist, cut to where Amazon's tree really goes, deepest first", async () => {
    resetCategoryCache();
    const got = await realCategories(
      [
        "Books > Self-Help > Self-Esteem > Women",
        "Self-Help",
        "Health, Fitness and Dieting > Women's Health > General",
        "Romance > Billionaires",
      ],
      5,
      fetchPage,
    );
    expect(got).toEqual([
      "Health, Fitness & Dieting > Women's Health > General",
      "Self-Help > Self-Esteem",
    ]);
  });
});
