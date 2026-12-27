import { randomBytes } from "node:crypto";
import type Database from "better-sqlite3";

export function newLockToken(): string {
  return randomBytes(16).toString("hex");
}

export function claimDueLocalPost(
  sqlite: Database.Database,
  nowIso: string,
): { id: number; lockToken: string } | null {
  const lockToken = newLockToken();
  const row = sqlite
    .prepare(
      `SELECT id FROM posts
       WHERE status = 'pending'
         AND publish_mode = 'local'
         AND scheduled_at <= ?
       ORDER BY scheduled_at ASC
       LIMIT 1`,
    )
    .get(nowIso) as { id: number } | undefined;
  if (!row) {
    return null;
  }
  const result = sqlite
    .prepare(
      `UPDATE posts
       SET status = 'submitting', lock_token = ?, locked_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`,
    )
    .run(lockToken, nowIso, nowIso, row.id);
  if (result.changes !== 1) {
    return null;
  }
  return { id: row.id, lockToken };
}

export function claimPostForManualPublish(
  sqlite: Database.Database,
  postId: number,
  nowIso: string,
): { id: number; lockToken: string } | null {
  const lockToken = newLockToken();
  const result = sqlite
    .prepare(
      `UPDATE posts
       SET status = 'submitting', lock_token = ?, locked_at = ?, updated_at = ?
       WHERE id = ? AND status IN ('pending', 'failed')`,
    )
    .run(lockToken, nowIso, nowIso, postId);
  if (result.changes !== 1) {
    return null;
  }
  return { id: postId, lockToken };
}

export function markOverdueLocalPosts(
  sqlite: Database.Database,
  cutoffIso: string,
  nowIso: string,
  message: string,
): number {
  const result = sqlite
    .prepare(
      `UPDATE posts
       SET status = 'needs_review', last_error = ?, updated_at = ?
       WHERE status = 'pending'
         AND publish_mode = 'local'
         AND scheduled_at < ?`,
    )
    .run(message, nowIso, cutoffIso);
  return result.changes;
}