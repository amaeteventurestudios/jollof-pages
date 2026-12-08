import { describe, expect, it } from "vitest";
import { COPYRIGHT_TEMPLATES, PRESET_LAYOUTS, defaultContent, elementKind } from "@/lib/elements";
import { plainText } from "@/lib/doc/types";

const ctx = { title: "3N+1", author: "Michael Braulen", year: 2026, imprint: "Jollof Pages", isbnPaperback: "978-1-23456-789-7" };

describe("the ⋮ add menu", () => {
  it("offers five copyright wordings, each with the notice and the ISBN", () => {
    expect(COPYRIGHT_TEMPLATES.map((t) => t.id)).toEqual(["simple", "fiction", "nonfiction", "public_domain", "ai_human"]);
    for (const t of COPYRIGHT_TEMPLATES) {
      const text = plainText(defaultContent("copyright", ctx, t.id));
      expect(text).toContain("2026");
      expect(text).toContain("978-1-23456-789-7");
    }
    expect(plainText(defaultContent("copyright", ctx, "fiction"))).toContain("work of fiction");
    expect(plainText(defaultContent("copyright", ctx, "nonfiction"))).toContain("professional");
    expect(plainText(defaultContent("copyright", ctx, "public_domain"))).toContain("public domain");
    expect(plainText(defaultContent("copyright", ctx, "ai_human"))).toContain("AI");
    expect(plainText(defaultContent("copyright", ctx))).toBe(plainText(defaultContent("copyright", ctx, "simple")));
  });

  it("lists preset pages that all exist, with prologue and epilogue in the body and unnumbered", () => {
    for (const p of PRESET_LAYOUTS) expect(elementKind(p.kind).id).toBe(p.kind);
    for (const id of ["prologue", "epilogue"]) {
      expect(elementKind(id).section).toBe("body");
      expect(elementKind(id).numbered).toBe(false);
    }
  });
});
