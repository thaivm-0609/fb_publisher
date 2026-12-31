import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { posts } from "../src/database/schema/index.js";
import { InMemorySpreadsheetApi } from "../src/services/spreadsheet/memory.js";
import { createTestApp, removeDirs, sampleGrid, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];
const SPREADSHEET_ID = "shtcnAbCdEfGhIjKlMnOp";
const TAB = "Content Calendar";

afterEach(() => {
  removeDirs(tempDirs);
});

function dataRow(overrides: {
  postKey: string;
  title?: string;
  content?: string;
  image?: string;
  scheduled?: string;
  mode?: string;
}): string[] {
  return [
    overrides.postKey,
    overrides.title ?? "Title",
    overrides.content ?? "Caption",
    overrides.image ?? "",
    overrides.scheduled ?? "2026-12-26 15:00",
    overrides.mode ?? "local",
    "pending",
    "",
    "",
    "",
  ];
}

describe("Lark Sheets connect and sync", () => {
  it("connects, imports posts, and writes managed status columns", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemorySpreadsheetApi();
    sheetsApi.seed(
      SPREADSHEET_ID,
      "Test Sheet",
      TAB,
      sampleGrid([
        dataRow({ postKey: "POST001", content: "Holiday caption", image: "https://example.com/a.jpg" }),
        dataRow({ postKey: "POST002", content: "Family caption", mode: "facebook", scheduled: "2026-12-26 16:00" }),
      ]),
    );

    const { app, sqlite, db } = await createTestApp({ dataDir, sheetsApi });

    const connect = await app.inject({
      method: "POST",
      url: "/api/sheets/connect",
      payload: {
        spreadsheetUrl: `https://company.larksuite.com/sheets/${SPREADSHEET_ID}`,
        sheetName: TAB,
        timezone: "Asia/Ho_Chi_Minh",
      },
    });
    expect(connect.statusCode).toBe(201);
    expect(connect.json().spreadsheetId).toBe(SPREADSHEET_ID);

    const sync = await app.inject({
      method: "POST",
      url: "/api/sheets/sync",
      payload: {},
    });
    expect(sync.statusCode).toBe(200);
    expect(sync.json().status).toBe("success");
    expect(sync.json().processedRows).toBe(2);

    const stored = await db.select().from(posts);
    expect(stored).toHaveLength(2);
    const first = stored.find((p) => p.postKey === "POST001");
    expect(first?.scheduledAt).toBe("2026-12-26T08:00:00.000Z");
    expect(first?.publishMode).toBe("local");
    expect(first?.status).toBe("pending");
    expect(first?.imageUrl).toBe("https://example.com/a.jpg");

    const grid = await sheetsApi.readGrid(SPREADSHEET_ID, TAB);
    expect(grid[1]?.[6]).toBe("pending");

    await app.close();
    sqlite.close();
  });

  it("rejects duplicate post_key values", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemorySpreadsheetApi();
    sheetsApi.seed(
      SPREADSHEET_ID,
      "Test Sheet",
      TAB,
      sampleGrid([
        dataRow({ postKey: "DUP" }),
        dataRow({ postKey: "DUP", content: "Other" }),
      ]),
    );
    const { app, sqlite, db } = await createTestApp({ dataDir, sheetsApi });

    await app.inject({
      method: "POST",
      url: "/api/sheets/connect",
      payload: { spreadsheetUrl: SPREADSHEET_ID, sheetName: TAB },
    });
    const sync = await app.inject({ method: "POST", url: "/api/sheets/sync", payload: {} });
    expect(sync.json().status).toBe("failed");
    expect(sync.json().rowErrors.length).toBeGreaterThanOrEqual(2);
    expect(sync.json().errorMessage).toMatch(/Duplicate post_key 'DUP'/);
    expect(sync.json().errorMessage).toMatch(/Row /);

    const logs = await app.inject({ method: "GET", url: "/api/logs" });
    expect(logs.statusCode).toBe(200);
    expect(logs.json()[0]?.kind).toBe("sync");
    expect(logs.json()[0]?.details.join("\n")).toMatch(/Duplicate post_key 'DUP'/);

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const todayLogs = await app.inject({ method: "GET", url: `/api/logs?date=${today}` });
    expect(todayLogs.statusCode).toBe(200);
    expect(todayLogs.json().length).toBeGreaterThan(0);
    expect(todayLogs.json()[0]?.details.join("\n")).toMatch(/Duplicate post_key 'DUP'/);

    const emptyDay = await app.inject({ method: "GET", url: "/api/logs?date=2000-01-01" });
    expect(emptyDay.statusCode).toBe(200);
    expect(emptyDay.json()).toEqual([]);

    const badDate = await app.inject({ method: "GET", url: "/api/logs?date=31-12-2026" });
    expect(badDate.statusCode).toBe(400);

    const dash = await app.inject({ method: "GET", url: "/api/dashboard" });
    expect(dash.statusCode).toBe(200);
    expect(dash.json().counts.failed).toBe(0);
    expect(dash.json().counts.syncInvalid).toBeGreaterThanOrEqual(2);
    expect(dash.json().lastSync.status).toBe("failed");

    const stored = await db.select().from(posts);
    expect(stored).toHaveLength(0);

    await app.close();
    sqlite.close();
  });

  it("flags needs_review when published content changes in the Sheet", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemorySpreadsheetApi();
    sheetsApi.seed(
      SPREADSHEET_ID,
      "Test Sheet",
      TAB,
      sampleGrid([dataRow({ postKey: "POST001", content: "Original" })]),
    );
    const { app, sqlite, db } = await createTestApp({ dataDir, sheetsApi });

    await app.inject({
      method: "POST",
      url: "/api/sheets/connect",
      payload: { spreadsheetUrl: SPREADSHEET_ID, sheetName: TAB },
    });
    await app.inject({ method: "POST", url: "/api/sheets/sync", payload: {} });

    const [created] = await db.select().from(posts);
    expect(created).toBeDefined();
    await db
      .update(posts)
      .set({ status: "published", facebookPostId: "fb_1", publishedAt: "2026-12-26T08:00:00.000Z" })
      .where(eq(posts.id, created!.id));

    sheetsApi.seed(
      SPREADSHEET_ID,
      "Test Sheet",
      TAB,
      sampleGrid([dataRow({ postKey: "POST001", content: "Changed caption" })]),
    );

    await app.inject({ method: "POST", url: "/api/sheets/sync", payload: {} });
    const [updated] = await db.select().from(posts);
    expect(updated?.status).toBe("needs_review");
    expect(updated?.content).toBe("Original");
    expect(updated?.facebookPostId).toBe("fb_1");

    const grid = await sheetsApi.readGrid(SPREADSHEET_ID, TAB);
    expect(grid[1]?.[6]).toBe("needs_review");

    await app.close();
    sqlite.close();
  });

  it("updates pending posts when the Sheet content changes", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemorySpreadsheetApi();
    sheetsApi.seed(
      SPREADSHEET_ID,
      "Test Sheet",
      TAB,
      sampleGrid([dataRow({ postKey: "POST001", content: "v1" })]),
    );
    const { app, sqlite, db } = await createTestApp({ dataDir, sheetsApi });
    await app.inject({
      method: "POST",
      url: "/api/sheets/connect",
      payload: { spreadsheetUrl: SPREADSHEET_ID, sheetName: TAB },
    });
    await app.inject({ method: "POST", url: "/api/sheets/sync", payload: {} });

    sheetsApi.seed(
      SPREADSHEET_ID,
      "Test Sheet",
      TAB,
      sampleGrid([dataRow({ postKey: "POST001", content: "v2" })]),
    );
    await app.inject({ method: "POST", url: "/api/sheets/sync", payload: {} });

    const [updated] = await db.select().from(posts);
    expect(updated?.content).toBe("v2");
    expect(updated?.status).toBe("pending");

    await app.close();
    sqlite.close();
  });
});