import { describe, expect, it } from "vitest";
import { readRank } from "@/lib/amazon-categories";
import { perDayText, salesPerDay } from "@/lib/rank-sales";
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
      asins: [],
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

describe("Kindle store and book ranks", () => {
  it("reads the Kindle tree and a page's books in rank order", () => {
    const html =
      '<a href="/zgbs/digital-text/ref=zg_bs_unv_digital-text_0_x">up</a><a href="/zgbs/digital-text/154606011/ref=zg_bs_unv_digital-text_1_x">up</a>' +
      '<a href="/zgbs/digital-text/156563011/ref=zg_bs_nav_digital-text_2_154606011">Self-Help</a>' +
      '<div data-asin="B014DUR7L2"></div><div data-asin="B014DUR7L2"></div><div data-asin="0063443910"></div>';
    expect(readPage(html, "kindle")).toEqual({
      children: [{ id: "156563011", name: "Self-Help" }],
      leaf: false,
      asins: ["B014DUR7L2", "0063443910"],
    });
  });
  it("reads a book's overall rank in its store", () => {
    const html =
      "Best Sellers Rank: #24,232 in Kindle Store (See Top 100) #1 in Self-Esteem";
    expect(readRank(html, "kindle")).toBe(24232);
    expect(readRank("#103 in Books (See Top 100 in Books)", "books")).toBe(103);
    expect(readRank("no rank here", "books")).toBeNull();
  });
});

describe("rank to sales", () => {
  it("passes through the published sample points and keeps falling", () => {
    expect(Math.round(salesPerDay(66433))).toBe(4);
    expect(Math.round(salesPerDay(10567))).toBe(15);
    expect(salesPerDay(5000)).toBeLessThan(salesPerDay(1000));
    expect(salesPerDay(5000)).toBeGreaterThan(salesPerDay(10567));
    expect(salesPerDay(3_000_000)).toBeGreaterThan(0);
  });
  it("says it plainly", () => {
    expect(perDayText(0.4)).toBe("less than 1 a day");
    expect(perDayText(12.4)).toBe("about 12 a day");
    expect(perDayText(237)).toBe("about 250 a day");
  });
});

describe("writing around real searches", () => {
  const pool = [
    { phrase: "confidence for women", hits: 3 },
    { phrase: "self esteem workbook", hits: 2 },
    { phrase: "confidence for women over 40", hits: 1 },
    { phrase: "anxiety", hits: 1 },
  ];
  it("finds whole searches word for word and keeps the longest", async () => {
    const { phrasesIn } = await import("../src/lib/amazon-searches");
    expect(phrasesIn("Real Confidence for Women Over 40: a Self-Esteem Workbook", pool)).toEqual([
      "confidence for women over 40",
      "self esteem workbook",
    ]);
    expect(phrasesIn("Confident women win", pool)).toEqual([]);
  });
  it("checks KDP's 200 characters for title and subtitle", async () => {
    const { fitsKdp } = await import("../src/lib/amazon-searches");
    expect(fitsKdp("a".repeat(100), "b".repeat(100))).toBe(true);
    expect(fitsKdp("a".repeat(100), "b".repeat(101))).toBe(false);
  });
});
