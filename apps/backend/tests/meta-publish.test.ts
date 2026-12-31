import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { pages, posts, publishAttempts, sheets } from "../src/database/schema/index.js";
import { calculateContentHash } from "../src/services/spreadsheet/content-hash.js";
import { InMemoryMetaGraphClient } from "../src/services/meta/client.js";
import { utcNow } from "../src/utils/time.js";
import { createTestApp, removeDirs, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];

afterEach(() => {
  removeDirs(tempDirs);
});

async function connectFacebook(
  app: Awaited<ReturnType<typeof createTestApp>>["app"],
  metaGraph: InMemoryMetaGraphClient,
) {
  metaGraph.pages = [
    {
      id: "111",
      name: "Test Page",
      accessToken: "PAGE_TOKEN_SECRET",
      tasks: ["CREATE_CONTENT", "MANAGE"],
    },
  ];
  const start = await app.inject({ method: "POST", url: "/api/auth/meta/start" });
  expect(start.statusCode).toBe(200);
  const state = new URL(start.json().authorizationUrl).searchParams.get("state");
  const callback = await app.inject({
    method: "GET",
    url: `/api/auth/meta/callback?code=ok-code&state=${state}`,
  });
  expect(callback.statusCode).toBe(200);
  expect(callback.body).not.toContain("PAGE_TOKEN_SECRET");
  expect(callback.body).not.toContain("user-token");

  const select = await app.inject({
    method: "POST",
    url: "/api/pages/select",
    payload: { facebookPageId: "111" },
  });
  expect(select.statusCode).toBe(200);
  expect(JSON.stringify(select.json())).not.toContain("PAGE_TOKEN_SECRET");
}

async function insertPost(
  db: Awaited<ReturnType<typeof createTestApp>>["db"],
  values: { content: string; imageUrl?: string | null; status?: string },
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
  const scheduledAt = "2026-12-26T08:00:00.000Z";
  const imageUrl = values.imageUrl ?? null;
  const [post] = await db
    .insert(posts)
    .values({
      sheetId: sheet!.id,
      postKey: "POST001",
      title: "Test",
      content: values.content,
      imageUrl,
      scheduledAt,
      publishMode: "local",
      status: values.status ?? "pending",
      contentHash: calculateContentHash({
        title: "Test",
        content: values.content,
        imageUrl,
        scheduledAt,
        publishMode: "local",
      }),
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: posts.id });
  return post!.id;
}

describe("Meta OAuth and Pages", () => {
  it("rejects start when Meta app credentials are missing", async () => {
    const dataDir = tempDataDir(tempDirs);
    const { app, sqlite } = await createTestApp({ dataDir, omitMetaApp: true });
    const response = await app.inject({ method: "POST", url: "/api/auth/meta/start" });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("META_OAUTH_NOT_CONFIGURED");
    await app.close();
    sqlite.close();
  });

  it("validates OAuth state and lists Pages without returning tokens", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite } = await createTestApp({ dataDir, metaGraph });

    const bad = await app.inject({
      method: "GET",
      url: "/api/auth/meta/callback?code=abc&state=nope",
    });
    expect(bad.statusCode).toBe(400);

    await connectFacebook(app, metaGraph);

    const pagesRes = await app.inject({ method: "GET", url: "/api/pages" });
    expect(pagesRes.statusCode).toBe(200);
    const body = pagesRes.json();
    expect(body.selected.facebookPageId).toBe("111");
    expect(body.accessible).toEqual([
      { facebookPageId: "111", pageName: "Test Page", tasks: ["CREATE_CONTENT", "MANAGE"] },
    ]);
    expect(JSON.stringify(body)).not.toContain("PAGE_TOKEN_SECRET");
    expect(JSON.stringify(body)).not.toContain("ll-user-token");

    const status = await app.inject({ method: "GET", url: "/api/auth/meta/status" });
    expect(status.json()).toMatchObject({
      connected: true,
      graphApiVersion: "v27.0",
    });
    expect(status.json().scopes).toContain("pages_manage_posts");

    await app.close();
    sqlite.close();
  });
});

describe("Publishing", () => {
  it("publishes a text post and stores the Facebook id and attempt", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectFacebook(app, metaGraph);
    const postId = await insertPost(db, { content: "Hello page" });

    const result = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(result.statusCode).toBe(200);
    expect(result.json().post.status).toBe("published");
    expect(result.json().post.facebookPostId).toBe("111_text_1");
    expect(result.json().attempt.status).toBe("success");
    expect(JSON.stringify(result.json())).not.toContain("PAGE_TOKEN_SECRET");

    expect(metaGraph.published).toEqual([
      { type: "feed", pageId: "111", message: "Hello page" },
    ]);

    const attempts = await db.select().from(publishAttempts);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.facebookObjectId).toBe("111_text_1");

    await app.close();
    sqlite.close();
  });

  it("publishes a single-image post via the photos edge", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectFacebook(app, metaGraph);
    const postId = await insertPost(db, {
      content: "Holiday caption",
      imageUrl: "https://example.com/a.jpg",
    });

    const result = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(result.json().post.status).toBe("published");
    expect(result.json().post.facebookPostId).toBe("111_photo_1");
    expect(metaGraph.published[0]).toMatchObject({
      type: "photos",
      imageUrl: "https://example.com/a.jpg",
      message: "Holiday caption",
    });

    await app.close();
    sqlite.close();
  });

  it("publishes a video post via the videos edge", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectFacebook(app, metaGraph);
    const postId = await insertPost(db, {
      content: "Video caption",
      imageUrl: "https://example.com/clip.mp4",
    });

    const result = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(result.json().post.status).toBe("published");
    expect(result.json().post.facebookPostId).toBe("111_video_1");
    expect(metaGraph.published[0]).toMatchObject({
      type: "videos",
      message: "Video caption",
      uploadedFile: true,
    });

    await app.close();
    sqlite.close();
  });

  it("marks definitive Graph validation errors as failed", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    metaGraph.nextPublishError = "validation";
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectFacebook(app, metaGraph);
    const postId = await insertPost(db, { content: "bad" });

    const result = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(result.json().post.status).toBe("failed");
    expect(result.json().attempt.status).toBe("failed");
    expect(result.json().attempt.errorCode).toBe("100");

    const [stored] = await db.select().from(posts).where(eq(posts.id, postId));
    expect(stored?.facebookPostId).toBeNull();

    await app.close();
    sqlite.close();
  });

  it("marks timeouts after request transmission as unknown and does not auto-retry", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    metaGraph.nextPublishError = "timeout";
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectFacebook(app, metaGraph);
    const postId = await insertPost(db, { content: "maybe sent" });

    const first = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(first.json().post.status).toBe("unknown");
    expect(first.json().attempt.status).toBe("unknown");

    const retry = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(retry.statusCode).toBe(409);
    expect(retry.json().error.code).toBe("PUBLISH_NOT_SAFE");
    expect(metaGraph.published).toHaveLength(0);

    const attempts = await db.select().from(publishAttempts);
    expect(attempts).toHaveLength(1);

    await app.close();
    sqlite.close();
  });

  it("does not publish a post that is already published", async () => {
    const dataDir = tempDataDir(tempDirs);
    const metaGraph = new InMemoryMetaGraphClient();
    const { app, sqlite, db } = await createTestApp({ dataDir, metaGraph });
    await connectFacebook(app, metaGraph);
    const postId = await insertPost(db, { content: "once", status: "published" });

    const result = await app.inject({ method: "POST", url: `/api/posts/${postId}/publish` });
    expect(result.statusCode).toBe(409);
    expect(metaGraph.published).toHaveLength(0);

    await app.close();
    sqlite.close();
  });
});