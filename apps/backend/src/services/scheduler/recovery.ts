import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../../database/client.js";
import { posts, publishAttempts } from "../../database/schema/index.js";
import { utcNow } from "../../utils/time.js";

export type RecoveryResult = {
  resetToPending: number;
  markedUnknown: number;
  markedFailed: number;
  markedPublished: number;
};

export async function recoverStaleSubmittingPosts(
  db: AppDatabase,
  staleBeforeIso: string,
): Promise<RecoveryResult> {
  const now = utcNow();
  const stale = await db
    .select()
    .from(posts)
    .where(eq(posts.status, "submitting"));

  const result: RecoveryResult = {
    resetToPending: 0,
    markedUnknown: 0,
    markedFailed: 0,
    markedPublished: 0,
  };

  for (const post of stale) {
    if (post.lockedAt && post.lockedAt > staleBeforeIso) {
      continue;
    }

    const attempts = await db
      .select()
      .from(publishAttempts)
      .where(eq(publishAttempts.postId, post.id))
      .orderBy(desc(publishAttempts.attemptNumber));
    const latest = attempts[0];

    if (!latest) {
      await db
        .update(posts)
        .set({
          status: "pending",
          lockToken: null,
          lockedAt: null,
          lastError: "Recovered a stale submitting post with no external attempt.",
          updatedAt: now,
        })
        .where(and(eq(posts.id, post.id), eq(posts.status, "submitting")));
      result.resetToPending += 1;
      continue;
    }

    if (latest.status === "success" && latest.facebookObjectId) {
      await db
        .update(posts)
        .set({
          status: "published",
          facebookPostId: latest.facebookObjectId,
          publishedAt: latest.responseAt ?? now,
          lockToken: null,
          lockedAt: null,
          lastError: null,
          updatedAt: now,
        })
        .where(eq(posts.id, post.id));
      result.markedPublished += 1;
      continue;
    }

    if (latest.status === "failed") {
      await db
        .update(posts)
        .set({
          status: "failed",
          lastError: latest.errorMessage,
          lockToken: null,
          lockedAt: null,
          updatedAt: now,
        })
        .where(eq(posts.id, post.id));
      result.markedFailed += 1;
      continue;
    }

    await db
      .update(posts)
      .set({
        status: "unknown",
        lastError:
          "Stale submitting job recovered after an external request may have been sent. Manual reconciliation required.",
        lockToken: null,
        lockedAt: null,
        updatedAt: now,
      })
      .where(eq(posts.id, post.id));
    if (latest.status === "started") {
      await db
        .update(publishAttempts)
        .set({
          status: "unknown",
          responseAt: now,
          errorMessage: "Process restarted while the Graph request outcome was unknown.",
        })
        .where(eq(publishAttempts.id, latest.id));
    }
    result.markedUnknown += 1;
  }

  return result;
}