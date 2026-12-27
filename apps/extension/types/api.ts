export type PostRecord = {
  id: number;
  sheetId: number;
  pageId: number | null;
  postKey: string;
  title: string | null;
  content: string;
  imageUrl: string | null;
  scheduledAt: string;
  publishMode: "local" | "facebook";
  status: string;
  facebookPostId: string | null;
  facebookScheduledId: string | null;
  publishedAt: string | null;
  lastError: string | null;
};

export type PageRecord = {
  id: number;
  facebookPageId: string;
  pageName: string;
  isActive: boolean;
  tokenExpiresAt: string | null;
};

export type DashboardResponse = {
  googleConnected: boolean;
  metaConnected: boolean;
  pageName: string | null;
  lastSyncedAt: string | null;
  lastPublishedAt: string | null;
  counts: {
    pending: number;
    scheduledOnFacebook: number;
    published: number;
    failed: number;
    unknown: number;
    needsReview: number;
  };
  upcoming: PostRecord[];
};

export type LogEntry = {
  at: string;
  kind: "sync" | "publish";
  message: string;
  status: string;
};

export type Settings = {
  schedulerIntervalMs: number;
  sheetSyncIntervalMs: number;
  maxLocalLatenessMinutes: number;
  defaultTimezone: string;
  defaultPublishMode: "local" | "facebook";
  restartRequiredHint: boolean;
};