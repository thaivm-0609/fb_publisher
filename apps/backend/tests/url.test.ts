import { describe, expect, it } from "vitest";
import { parseSpreadsheetUrl } from "../src/services/google-sheets/url.js";

describe("parseSpreadsheetUrl", () => {
  it("extracts the ID from a standard edit URL", () => {
    expect(
      parseSpreadsheetUrl(
        "https://docs.google.com/spreadsheets/d/1AbCdefGhIJkLmnopQRstuVWxyz0123456789/edit#gid=0",
      ),
    ).toBe("1AbCdefGhIJkLmnopQRstuVWxyz0123456789");
  });

  it("accepts a raw spreadsheet ID", () => {
    expect(parseSpreadsheetUrl("1AbCdefGhIJkLmnopQRstuVWxyz0123456789")).toBe(
      "1AbCdefGhIJkLmnopQRstuVWxyz0123456789",
    );
  });

  it("rejects non-Google URLs", () => {
    expect(() => parseSpreadsheetUrl("https://example.com/sheet")).toThrow(
      /Google Sheets/,
    );
  });
});