import { describe, expect, it } from "vitest";
import { parseSpreadsheetUrl } from "../src/services/lark/url.js";

describe("parseSpreadsheetUrl", () => {
  it("extracts the token from a Lark sheets URL", () => {
    expect(
      parseSpreadsheetUrl("https://company.larksuite.com/sheets/shtcnAbCdEfGhIjKlMnOp/edit"),
    ).toBe("shtcnAbCdEfGhIjKlMnOp");
  });

  it("accepts a raw spreadsheet token", () => {
    expect(parseSpreadsheetUrl("shtcnAbCdEfGhIjKlMnOp")).toBe("shtcnAbCdEfGhIjKlMnOp");
  });

  it("rejects non-Lark URLs", () => {
    expect(() => parseSpreadsheetUrl("https://docs.google.com/spreadsheets/d/abc/edit")).toThrow(
      /Lark/,
    );
  });
});
