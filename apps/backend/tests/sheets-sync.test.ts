import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { posts } from "../src/database/schema/index.js";
import { InMemoryGoogleSheetsApi } from "../src/services/google-sheets/client.js";
import { createTestApp, removeDirs, sampleGrid, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];
const SPREADSHEET_ID = "1AbCdefGhIJkLmnopQRstuVWxyz0123456789";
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

describe("Google Sheets connect and sync", () => {
  it("connects, imports posts, and writes managed status columns", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemoryGoogleSheetsApi();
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
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit`,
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
    const sheetsApi = new InMemoryGoogleSheetsApi();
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

    const stored = await db.select().from(posts);
    expect(stored).toHaveLength(0);

    await app.close();
    sqlite.close();
  });

  it("flags needs_review when published content changes in the Sheet", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemoryGoogleSheetsApi();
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
    const sheetsApi = new InMemoryGoogleSheetsApi();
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