import { describe, expect, it } from "vitest";
import { amazonSearches, keepable, pickFromList, readSuggestions, suggestionUrl } from "@/lib/server/amazon-search";

const answer = (values: string[]) => ({ alias: "digital-text", suggestions: values.map((value) => ({ type: "KEYWORD", value })) });

describe("Amazon search suggestions", () => {
  it("asks Amazon.com's autocomplete for the Kindle store or books", () => {
    const u = new URL(suggestionUrl("self confidence", "digital-text"));
    expect(u.host).toBe("completion.amazon.com");
    expect(u.searchParams.get("prefix")).toBe("self confidence");
    expect(u.searchParams.get("alias")).toBe("digital-text");
    expect(u.searchParams.get("mid")).toBe("ATVPDKIKX0DER");
  });

  it("reads the keyword phrases and ignores anything else", () => {
    expect(readSuggestions({ suggestions: [{ type: "KEYWORD", value: " Self  Confidence Books " }, { type: "WIDGET", value: "x" }, { value: 3 }] })).toEqual(["self confidence books"]);
    expect(readSuggestions(null)).toEqual([]);
    expect(readSuggestions({ nope: true })).toEqual([]);
  });

  it("keeps phrases that fit a KDP keyword box", () => {
    const long = "a".repeat(30) + " " + "b".repeat(30);
    expect(keepable(["confidence", "self confidence books", "Self confidence books", long, "confidence for women"], ["Confidence for Women"])).toEqual(["self confidence books"]);
  });

  it("interleaves each start's list across both stores and survives a store that fails", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      const u = new URL(url);
      const key = `${u.searchParams.get("prefix")}|${u.searchParams.get("alias")}`;
      calls.push(key);
      if (key === "anxiety|stripbooks") throw new Error("offline");
      const lists: Record<string, string[]> = {
        "confidence|digital-text": ["confidence for women", "confidence books"],
        "confidence|stripbooks": ["confidence workbook"],
        "anxiety|digital-text": ["anxiety relief"],
      };
      return new Response(JSON.stringify(answer(lists[key] ?? [])), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await amazonSearches(["Confidence", "anxiety", "confidence"], fake);
    expect(calls).toHaveLength(4);
    expect(out).toEqual(["confidence for women", "confidence workbook", "anxiety relief", "confidence books"]);
  });

  it("keeps only picks that are on Amazon's list, topped up in Amazon's order", () => {
    const searched = ["confidence for women", "confidence workbook", "anxiety relief", "confidence books"];
    expect(pickFromList(["Confidence Workbook", "made up phrase", "confidence workbook"], searched, 3)).toEqual(["confidence workbook", "confidence for women", "anxiety relief"]);
    expect(pickFromList([], searched, 7)).toEqual(searched);
  });
});
