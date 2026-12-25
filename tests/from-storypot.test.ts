import { describe, expect, it } from "vitest";
import { manuscriptFileName, storypotImportUrl } from "../src/lib/import/from-storypot";

describe("import from Storypot", () => {
  it("fetches only from our own domains", () => {
    expect(storypotImportUrl("https://storypot.jollofpages.com/api/handoff/a/b")?.hostname).toBe("storypot.jollofpages.com");
    expect(storypotImportUrl("https://storypot.app/api/handoff/a/b")?.hostname).toBe("storypot.app");
    expect(storypotImportUrl("https://storypot.app.evil.com/api/handoff/a/b")).toBeNull();
    expect(storypotImportUrl("http://localhost:4700/api/handoff/a/b")).not.toBeNull();
    expect(storypotImportUrl("https://evil.example.com/x")).toBeNull();
    expect(storypotImportUrl("https://jollofpages.com/api/handoff/a/b")).toBeNull();
    expect(storypotImportUrl("https://storypot.jollofpages.com/other/path")).toBeNull();
    expect(storypotImportUrl("https://jollofpages.com.evil.com/x")).toBeNull();
    expect(storypotImportUrl("http://storypot.jollofpages.com/x")).toBeNull();
    expect(storypotImportUrl("javascript:alert(1)")).toBeNull();
    expect(storypotImportUrl(null)).toBeNull();
  });
  it("makes a safe file name", () => {
    expect(manuscriptFileName("The Pepper Soup Ledger")).toBe("The Pepper Soup Ledger.md");
    expect(manuscriptFileName("../../etc/<x>")).toBe("etcx.md");
    expect(manuscriptFileName(null)).toBe("Storypot manuscript.md");
  });
});
