import { desc, eq } from "drizzle-orm";
import type Database from "better-sqlite3";
import { PUBLISH_SAFE_RETRY_STATUSES } from "@facebook-publisher/shared";
import type { AppDatabase } from "../../database/client.js";
import { posts, publishAttempts } from "../../database/schema/index.js";
import { AppError } from "../../utils/api-error.js";
import { utcNow } from "../../utils/time.js";
import type { SyncService } from "../spreadsheet/sync-service.js";
import type { MediaDownloader } from "../media/downloader.js";
import type { MetaGraphClient } from "../meta/client.js";
import { classifyPublishError } from "../meta/errors.js";
import type { MetaAuthService } from "../meta/oauth.js";
import { claimPostForManualPublish } from "../scheduler/claim.js";

const SAFE = new Set<string>(PUBLISH_SAFE_RETRY_STATUSES);

export type PublishOutcome = {
  post: typeof posts.$inferSelect;
  attempt: typeof publishAttempts.$inferSelect;
};

export class FacebookPublisherService {
  constructor(
    private readonly db: AppDatabase,
    private readonly graph: MetaGraphClient,
    private readonly metaAuth: MetaAuthService,
    private readonly sqlite: Database.Database,
    private readonly media: MediaDownloader,
    private readonly syncService?: SyncService,
  ) {}

  async getPost(id: number) {
    const rows = await this.db.select().from(posts).where(eq(posts.id, id));
    const post = rows[0];
    if (!post) {
      throw new AppError("POST_NOT_FOUND", "The post was not found.", 404);
    }
    return post;
  }

  async listPosts(filter?: { status?: string; limit?: number }) {
    const limit = filter?.limit ?? 100;
    const rows = await this.db
      .select()
      .from(posts)
      .orderBy(desc(posts.scheduledAt))
      .limit(limit);
    if (!filter?.status || filter.status === "all") {
      return rows;
    }
    if (filter.status === "review") {
      return rows.filter((p) => p.status === "unknown" || p.status === "needs_review");
    }
    return rows.filter((p) => p.status === filter.status);
  }

  async cancelPending(postId: number) {
    const post = await this.getPost(postId);
    if (post.status !== "pending") {
      throw new AppError(
        "CANCEL_NOT_SAFE",
        "Only pending posts can be cancelled before submission.",
        409,
      );
    }
    const now = utcNow();
    await this.db
      .update(posts)
      .set({
        status: "cancelled",
        lastError: null,
        lockToken: null,
        lockedAt: null,
        updatedAt: now,
      })
      .where(eq(posts.id, postId));
    await this.writeSheetQuietly(postId);
    return this.getPost(postId);
  }

  async publishNow(postId: number): Promise<PublishOutcome> {
    const post = await this.getPost(postId);
    if (!SAFE.has(post.status)) {
      throw new AppError(
        "PUBLISH_NOT_SAFE",
        `Post status '${post.status}' is not safe to publish. Only pending or confirmed failed posts can be published.`,
        409,
      );
    }
    const claimed = claimPostForManualPublish(this.sqlite, postId, utcNow());
    if (!claimed) {
      throw new AppError(
        "PUBLISH_NOT_SAFE",
        "The post could not be claimed for publishing (another worker may have claimed it).",
        409,
      );
    }
    return this.publishClaimed(claimed.id);
  }

  async publishClaimed(postId: number): Promise<PublishOutcome> {
    const post = await this.getPost(postId);
    let page:
      | {
          id: number;
          facebookPageId: string;
          pageName: string;
          tokenRef: string;
        }
      | null;
    try {
      page = post.targetPageName
        ? await this.metaAuth.pageForPublish(post.targetPageName)
        : await this.metaAuth.getSelectedPage();
    } catch (err) {
      const message = err instanceof Error ? err.message : "The Facebook Page is not accessible.";
      await this.failBeforeRequest(post.id, "PAGE_NOT_ACCESSIBLE", message);
      throw err;
    }
    if (!page) {
      await this.failBeforeRequest(
        post.id,
        "PAGE_NOT_SELECTED",
        "Select a Facebook Page before publishing.",
      );
      throw new AppError("PAGE_NOT_SELECTED", "Select a Facebook Page before publishing.", 400);
    }

    const pageToken = await this.metaAuth.getPageAccessToken(page.tokenRef);
    const previousAttempts = await this.db
      .select()
      .from(publishAttempts)
      .where(eq(publishAttempts.postId, post.id));
    const attemptNumber = previousAttempts.length + 1;
    const requestAt = utcNow();

    let media:
      | {
          kind: "image" | "video";
          bytes: Buffer;
          contentType: string;
          filename: string;
        }
      | undefined;
    if (post.imageUrl) {
      try {
        const downloaded = await this.media.downloadMedia(post.imageUrl);
        media = {
          kind: downloaded.kind,
          bytes: downloaded.bytes,
          contentType: downloaded.contentType,
          filename: downloaded.filename,
        };
      } catch (err) {
        const attempt = await this.recordAttempt({
          postId: post.id,
          attemptNumber,
          publishMode: post.publishMode,
          requestAt,
          pageId: page.facebookPageId,
          type: "media",
        });
        await this.finishAttempt(attempt, post.id, page.id, err, false);
        const outcome = await this.loadOutcome(post.id, attempt);
        return outcome;
      }
    }

    const attemptId = await this.recordAttempt({
      postId: post.id,
      attemptNumber,
      publishMode: post.publishMode,
      requestAt,
      pageId: page.facebookPageId,
      type: media?.kind === "video" ? "videos" : media ? "photos" : "feed",
    });

    try {
      let facebookPostId: string;
      if (media?.kind === "video") {
        const video = await this.graph.publishVideoPost({
          pageId: page.facebookPageId,
          pageAccessToken: pageToken,
          description: post.content,
          video: {
            bytes: media.bytes,
            contentType: media.contentType,
            filename: media.filename,
          },
        });
        facebookPostId = video.postId;
      } else if (media) {
        const photo = await this.graph.publishPhotoPost({
          pageId: page.facebookPageId,
          pageAccessToken: pageToken,
          caption: post.content,
          imageUrl: post.imageUrl ?? undefined,
          image: {
            bytes: media.bytes,
            contentType: media.contentType,
            filename: media.filename,
          },
        });
        facebookPostId = photo.postId;
      } else {
        const feed = await this.graph.publishTextPost({
          pageId: page.facebookPageId,
          pageAccessToken: pageToken,
          message: post.content,
        });
        facebookPostId = feed.id;
      }

      const responseAt = utcNow();
      await this.db
        .update(publishAttempts)
        .set({
          status: "success",
          responseAt,
          facebookObjectId: facebookPostId,
          httpStatus: 200,
        })
        .where(eq(publishAttempts.id, attemptId));

      await this.db
        .update(posts)
        .set({
          status: "published",
          facebookPostId,
          publishedAt: responseAt,
          lastError: null,
          pageId: page.id,
          lockToken: null,
          lockedAt: null,
          updatedAt: responseAt,
        })
        .where(eq(posts.id, post.id));
    } catch (err) {
      await this.finishAttempt(attemptId, post.id, page.id, err, true);
    }

    await this.writeSheetQuietly(post.id);
    return this.loadOutcome(post.id, attemptId);
  }

  private async recordAttempt(input: {
    postId: number;
    attemptNumber: number;
    publishMode: string;
    requestAt: string;
    pageId: string;
    type: string;
  }): Promise<number> {
    const inserted = await this.db
      .insert(publishAttempts)
      .values({
        postId: input.postId,
        attemptNumber: input.attemptNumber,
        publishMode: input.publishMode,
        status: "started",
        requestAt: input.requestAt,
        requestMetadata: JSON.stringify({
          type: input.type,
          pageId: input.pageId,
        }),
        createdAt: input.requestAt,
      })
      .returning({ id: publishAttempts.id });
    const attemptId = inserted[0]?.id;
    if (attemptId === undefined) {
      throw new AppError("INTERNAL_ERROR", "Failed to record the publish attempt.", 500);
    }
    return attemptId;
  }

  private async failBeforeRequest(
    postId: number,
    _code: string,
    message: string,
  ): Promise<void> {
    const now = utcNow();
    await this.db
      .update(posts)
      .set({
        status: "failed",
        lastError: message,
        lockToken: null,
        lockedAt: null,
        updatedAt: now,
      })
      .where(eq(posts.id, postId));
  }

  private async finishAttempt(
    attemptId: number,
    postId: number,
    pageId: number,
    err: unknown,
    requestMayHaveBeenSent: boolean,
  ): Promise<void> {
    const outcome = requestMayHaveBeenSent ? classifyPublishError(err) : "failed";
    const responseAt = utcNow();
    const errorMessage = err instanceof Error ? err.message : "Publish failed.";
    const errorCode =
      err && typeof err === "object" && "errorCode" in err
        ? String((err as { errorCode: unknown }).errorCode)
        : err instanceof AppError
          ? err.code
          : null;
    const rawStatus =
      err && typeof err === "object" && "httpStatus" in err
        ? (err as { httpStatus: unknown }).httpStatus
        : null;
    const httpStatus = typeof rawStatus === "number" && rawStatus > 0 ? rawStatus : null;

    await this.db
      .update(publishAttempts)
      .set({
        status: outcome,
        responseAt,
        errorCode,
        errorMessage,
        httpStatus,
      })
      .where(eq(publishAttempts.id, attemptId));

    await this.db
      .update(posts)
      .set({
        status: outcome,
        lastError: errorMessage,
        pageId,
        lockToken: null,
        lockedAt: null,
        updatedAt: responseAt,
      })
      .where(eq(posts.id, postId));
  }

  private async writeSheetQuietly(postId: number): Promise<void> {
    if (!this.syncService) {
      return;
    }
    try {
      await this.syncService.writeManagedFieldsForPost(postId);
    } catch {
      /* SQLite remains the source of truth */
    }
  }

  private async loadOutcome(postId: number, attemptId: number): Promise<PublishOutcome> {
    const [updatedPost] = await this.db.select().from(posts).where(eq(posts.id, postId));
    const [updatedAttempt] = await this.db
      .select()
      .from(publishAttempts)
      .where(eq(publishAttempts.id, attemptId));
    if (!updatedPost || !updatedAttempt) {
      throw new AppError("INTERNAL_ERROR", "Publish completed but records were missing.", 500);
    }
    return { post: updatedPost, attempt: updatedAttempt };
  }
}