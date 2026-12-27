import type Database from "better-sqlite3";
import type { AppDatabase } from "../../database/client.js";
import type { FacebookPublisherService } from "../publishing/publisher.js";
import { claimDueLocalPost, markOverdueLocalPosts } from "./claim.js";
import { recoverStaleSubmittingPosts } from "./recovery.js";

export type SchedulerTickResult = {
  recovered: Awaited<ReturnType<typeof recoverStaleSubmittingPosts>>;
  overdueMarked: number;
  claimedPostId: number | null;
  published: boolean;
};

export class SchedulerService {
  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: Database.Database,
    private readonly publisher: FacebookPublisherService,
    private readonly options: {
      maxLatenessMinutes: number;
      staleSubmittingMs: number;
      now?: () => Date;
    },
  ) {}

  nowIso(): string {
    return (this.options.now ?? (() => new Date()))().toISOString();
  }

  async recover(): Promise<Awaited<ReturnType<typeof recoverStaleSubmittingPosts>>> {
    const staleBefore = new Date(
      (this.options.now ?? (() => new Date()))().getTime() - this.options.staleSubmittingMs,
    ).toISOString();
    return recoverStaleSubmittingPosts(this.db, staleBefore);
  }

  markOverdue(): number {
    const now = this.options.now ?? (() => new Date());
    const cutoff = new Date(
      now().getTime() - this.options.maxLatenessMinutes * 60_000,
    ).toISOString();
    return markOverdueLocalPosts(
      this.sqlite,
      cutoff,
      now().toISOString(),
      `Post exceeded the maximum local publishing lateness of ${this.options.maxLatenessMinutes} minutes.`,
    );
  }

  claimDue(): { id: number; lockToken: string } | null {
    return claimDueLocalPost(this.sqlite, this.nowIso());
  }

  async tick(): Promise<SchedulerTickResult> {
    const recovered = await this.recover();
    const overdueMarked = this.markOverdue();
    const claimed = this.claimDue();
    if (!claimed) {
      return { recovered, overdueMarked, claimedPostId: null, published: false };
    }
    const outcome = await this.publisher.publishClaimed(claimed.id);
    return {
      recovered,
      overdueMarked,
      claimedPostId: claimed.id,
      published: outcome.post.status === "published",
    };
  }
}