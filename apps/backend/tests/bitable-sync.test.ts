import { afterEach, describe, expect, it } from "vitest";
import { posts } from "../src/database/schema/index.js";
import { mapContentMasterRecords } from "../src/services/lark/bitable-map.js";
import type {
  ManagedSheetFields,
  PlannerConnection,
  ResolvePlannerInput,
  SpreadsheetApi,
  SpreadsheetMeta,
} from "../src/services/spreadsheet/api.js";
import { createTestApp, removeDirs, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];
const WIKI_URL =
  "https://goldenphoenixvn.sg.larksuite.com/wiki/WNw9wKmiWiu8P9kLWWRldZDjgWe?table=tblgOB0mALvuh6Bp&view=vewlEu5CM0";
const STORED_ID = "base:bascnAppToken123|table:tblgOB0mALvuh6Bp|view:vewlEu5CM0";

afterEach(() => {
  removeDirs(tempDirs);
});

class FakeBaseApi implements SpreadsheetApi {
  grid = mapContentMasterRecords({
    tableId: "tblgOB0mALvuh6Bp",
    timezone: "Asia/Ho_Chi_Minh",
    records: [
      {
        recordId: "rec1",
        fields: {
          "Content ID": "PST001_mar26",
          Text: "If you could hold onto joy",
          Format: "Img",
          "Page Name": "Sunflowerly",
          Status: "Done content",
          "Publish Date": "03/03/2026",
          "Publish Time": "6:30pm",
        },
      },
    ],
  });

  async resolveConnection(_input: ResolvePlannerInput): Promise<PlannerConnection> {
    return {
      spreadsheetId: STORED_ID,
      sheetName: "FB Page",
      title: "Insight & Creative Factory",
    };
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    return { spreadsheetId, title: "Insight & Creative Factory" };
  }

  async readGrid(): Promise<string[][]> {
    return this.grid.map((row) => [...row]);
  }

  async updateManagedRow(
    _spreadsheetId: string,
    _sheetName: string,
    _rowNumber: number,
    _fields: ManagedSheetFields,
  ): Promise<void> {
    /* Content Master has no managed status columns */
  }
}

describe("Lark Base Content Master sync", () => {
  it("connects a Wiki Base URL and imports Content Master rows", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new FakeBaseApi();
    const { app, sqlite, db } = await createTestApp({ dataDir, sheetsApi });

    const connect = await app.inject({
      method: "POST",
      url: "/api/sheets/connect",
      payload: {
        spreadsheetUrl: WIKI_URL,
        sheetName: "FB Page",
        viewName: "Content Master",
        timezone: "Asia/Ho_Chi_Minh",
      },
    });
    expect(connect.statusCode).toBe(201);
    expect(connect.json().spreadsheetId).toBe(STORED_ID);
    expect(connect.json().sheetName).toBe("FB Page");

    const sync = await app.inject({
      method: "POST",
      url: "/api/sheets/sync",
      payload: {},
    });
    expect(sync.statusCode).toBe(200);
    expect(sync.json().status).toBe("success");
    expect(sync.json().processedRows).toBe(1);

    const stored = await db.select().from(posts);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.postKey).toBe("PST001_mar26");
    expect(stored[0]?.content).toBe("If you could hold onto joy");
    expect(stored[0]?.scheduledAt).toBe("2026-03-03T11:30:00.000Z");
    expect(stored[0]?.publishMode).toBe("local");

    await app.close();
    sqlite.close();
  });
});

