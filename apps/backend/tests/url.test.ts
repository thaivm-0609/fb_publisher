import { describe, expect, it } from "vitest";
import { parsePlannerUrl, parseSpreadsheetUrl } from "../src/services/lark/url.js";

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

describe("parsePlannerUrl", () => {
  it("parses a Wiki Base URL with table and view query params", () => {
    expect(
      parsePlannerUrl(
        "https://goldenphoenixvn.sg.larksuite.com/wiki/WNw9wKmiWiu8P9kLWWRldZDjgWe?base_hp_from=larktab&table=tblgOB0mALvuh6Bp&view=vewlEu5CM0#time-settings",
      ),
    ).toEqual({
      kind: "wiki",
      nodeToken: "WNw9wKmiWiu8P9kLWWRldZDjgWe",
      tableId: "tblgOB0mALvuh6Bp",
      viewId: "vewlEu5CM0",
    });
  });

  it("parses a direct Base URL", () => {
    expect(
      parsePlannerUrl("https://company.larksuite.com/base/bascnAbCdEfGhIjKlMn?table=tblABC123&view=vewXYZ789"),
    ).toEqual({
      kind: "base",
      appToken: "bascnAbCdEfGhIjKlMn",
      tableId: "tblABC123",
      viewId: "vewXYZ789",
    });
  });
});
