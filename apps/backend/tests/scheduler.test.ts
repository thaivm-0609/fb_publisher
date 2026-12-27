import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { posts, publishAttempts, sheets } from "../src/database/schema/index.js";
import { calculateContentHash } from "../src/services/google-sheets/content-hash.js";
import { InMemoryGoogleSheetsApi } from "../src/services/google-sheets/client.js";
import { InMemoryMetaGraphClient } from "../src/services/meta/client.js";
import { claimDueLocalPost } from "../src/services/scheduler/claim.js";
import { utcNow } from "../src/utils/time.js";
import { createTestApp, HEADER_ROW, removeDirs, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];

afterEach(() => {
  removeDirs(tempDirs);
});

async function connectPage(
  app: Awaited<ReturnType<typeof createTestApp>>["app"],
  metaGraph: InMemoryMetaGraphClient,
) {
  metaGraph.pages = [
    {
      id: "111",
      name: "Test Page",
      accessToken: "PAGE_TOKEN_SECRET",
      tasks: ["CREATE_CONTENT"],
    },
  ];
  const start = await app.inject({ method: "POST", url: "/api/auth/meta/start" });
  const state = new URL(start.json().authorizationUrl).searchParams.get("state");
  await app.inject({ method: "GET", url: `/api/auth/meta/callback?code=ok&state=${state}` });
  await app.inject({
    method: "POST",
    url: "/api/pages/select",
    payload: { facebookPageId: "111" },
  });
}

async function insertLocalPost(
  db: Awaited<ReturnType<typeof createTestApp>>["db"],
  values: {
    scheduledAt: string;
    content?: string;
    status?: string;
    mode?: string;
    postKey?: string;
  },
) {
  const now = utcNow();
  const [sheet] = await db
    .insert(sheets)
    .values({
      spreadsheetId: `sheet-${Math.random().toString(16).slice(2)}`,
      sheetName: "Content Calendar",
      timezone: "Asia/Ho_Chi_Minh",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: sheets.id });
  const content = values.content ?? "Due post";
  const [post] = await db
    .insert(posts)
    .values({
      sheetId: sheet!.id,
      postKey: values.postKey ?? "POST001",
      title: "Sched",
      content,
      imageUrl: null,
      scheduledAt: values.scheduledAt,
      publishMode: values.mode ?? "local",
      status: values.status ?? "pending",
      contentHash: calculateContentHash({
        title: "Sched",
        content,
        imageUrl: null,
        scheduledAt: values.scheduledAt,
        publishMode: values.mode ?? "local",
      }),
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: posts.id });
  return { postId: post!.id, sheetId: sheet!.id };
}

describe("local scheduler", () => {
  it("publishes a due local post and writes managed Sheet columns", async () => {
    const dataDir = tempDataDir(tempDirs);
    const sheetsApi = new InMemoryGoogleSheetsApi();
    const spreadsheetId = "1AbCdefGhIJkLmnopQRstuVWxyzSCHED01";
    sheetsApi.seed(spreadsheetId, "Cal", "Content Calendar", [
      HEADER_ROW,
      ["POST001", "Sched", "Due post", "", "2026-12-26 15:00", "local", "pending", "", "", ""],
    ]);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db, scheduler } = await createTestApp({
      dataDir,
      metaGraph,
      sheetsApi,
    });
    await connectPage(app, metaGraph);

    const now = utcNow();
    const [sheet] = await db
      .insert(sheets)
      .values({
        spreadsheetId,
        sheetName: "Content Calendar",
        timezone: "Asia/Ho_Chi_Minh",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: sheets.id });
    await db.insert(posts).values({
      sheetId: sheet!.id,
      postKey: "POST001",
      title: "Sched",
      content: "Due post",
      imageUrl: null,
      scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      publishMode: "local",
      status: "pending",
      contentHash: calculateContentHash({
        title: "Sched",
        content: "Due post",
        imageUrl: null,
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
        publishMode: "local",
      }),
      createdAt: now,
      updatedAt: now,
    });

    const tick = await scheduler.tick();
    expect(tick.published).toBe(true);
    expect(metaGraph.published).toHaveLength(1);

    const [stored] = await db.select().from(posts);
    expect(stored?.status).toBe("published");
    expect(stored?.facebookPostId).toBe("111_text_1");

    const grid = await sheetsApi.readGrid(spreadsheetId, "Content Calendar");
    expect(grid[1]?.[6]).toBe("published");
    expect(grid[1]?.[7]).toBe("111_text_1");

    await app.close();
    sqlite.close();
  });

  it("does not publish the same post twice on overlapping ticks", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectPage(app, metaGraph);
    await insertLocalPost(db, { scheduledAt: "2020-01-01T00:00:00.000Z" });

    const first = claimDueLocalPost(sqlite, utcNow());
    const second = claimDueLocalPost(sqlite, utcNow());
    expect(first).not.toBeNull();
    expect(second).toBeNull();

    await app.close();
    sqlite.close();
  });

  it("ignores facebook-mode posts", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db, scheduler } = await createTestApp({ dataDir, metaGraph });
    await connectPage(app, metaGraph);
    await insertLocalPost(db, {
      scheduledAt: "2020-01-01T00:00:00.000Z",
      mode: "facebook",
    });
    const tick = await scheduler.tick();
    expect(tick.claimedPostId).toBeNull();
    expect(metaGraph.published).toHaveLength(0);
    await app.close();
    sqlite.close();
  });

  it("moves posts past the lateness window to needs_review", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db, scheduler, config } = await createTestApp({ dataDir, metaGraph });
    await connectPage(app, metaGraph);
    const tooOld = new Date(
      Date.now() - (config.MAX_LOCAL_LATENESS_MINUTES + 60) * 60_000,
    ).toISOString();
    await insertLocalPost(db, { scheduledAt: tooOld });
    const tick = await scheduler.tick();
    expect(tick.overdueMarked).toBe(1);
    expect(tick.published).toBe(false);
    const [stored] = await db.select().from(posts);
    expect(stored?.status).toBe("needs_review");
    expect(metaGraph.published).toHaveLength(0);
    await app.close();
    sqlite.close();
  });

  it("recovers stale submitting with a started attempt as unknown", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db, scheduler } = await createTestApp({ dataDir, metaGraph });
    const { postId } = await insertLocalPost(db, {
      scheduledAt: "2020-01-01T00:00:00.000Z",
      status: "submitting",
    });
    const staleLock = "2010-01-01T00:00:00.000Z";
    await db
      .update(posts)
      .set({ lockToken: "abc", lockedAt: staleLock, status: "submitting" })
      .where(eq(posts.id, postId));
    await db.insert(publishAttempts).values({
      postId,
      attemptNumber: 1,
      publishMode: "local",
      status: "started",
      requestAt: staleLock,
      createdAt: staleLock,
    });

    await scheduler.recover();
    const [stored] = await db.select().from(posts).where(eq(posts.id, postId));
    expect(stored?.status).toBe("unknown");
    const [attempt] = await db.select().from(publishAttempts);
    expect(attempt?.status).toBe("unknown");
    expect(metaGraph.published).toHaveLength(0);

    await app.close();
    sqlite.close();
  });

  it("resets stale submitting with no attempt back to pending", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite, db, scheduler } = await createTestApp({ dataDir });
    const { postId } = await insertLocalPost(db, {
      scheduledAt: "2020-01-01T00:00:00.000Z",
      status: "submitting",
    });
    await db
      .update(posts)
      .set({ lockedAt: "2010-01-01T00:00:00.000Z", lockToken: "x" })
      .where(eq(posts.id, postId));
    await scheduler.recover();
    const [stored] = await db.select().from(posts).where(eq(posts.id, postId));
    expect(stored?.status).toBe("pending");
    await app.close();
    sqlite.close();
  });
});

describe("GET /api/status", () => {
  it("reports worker and integration flags", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite } = await createTestApp({ dataDir });
    const response = await app.inject({ method: "GET", url: "/api/status" });
    expect(response.statusCode).toBe(200);
    expect(response.json().scheduler.running).toBe(false);
    expect(response.json().maxLocalLatenessMinutes).toBe(1440);
    await app.close();
    sqlite.close();
  });
});