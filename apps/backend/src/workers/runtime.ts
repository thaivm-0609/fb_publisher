import { AppError } from "../utils/api-error.js";
import type { SchedulerService } from "../services/scheduler/scheduler-service.js";
import type { SyncService } from "../services/google-sheets/sync-service.js";
import { PollingWorker, type WorkerStatus } from "./polling-worker.js";

export type WorkerRuntime = {
  start(): void;
  stop(): void;
  status(): { scheduler: WorkerStatus; sheetSync: WorkerStatus };
};

export function createWorkerRuntime(input: {
  scheduler: SchedulerService;
  syncService: SyncService;
  schedulerIntervalMs: number;
  sheetSyncIntervalMs: number;
}): WorkerRuntime {
  const schedulerWorker = new PollingWorker("scheduler", input.schedulerIntervalMs, async () => {
    await input.scheduler.tick();
  });

  const sheetSyncWorker = new PollingWorker("sheet-sync", input.sheetSyncIntervalMs, async () => {
    try {
      await input.syncService.sync();
    } catch (err) {
      if (err instanceof AppError) {
        if (
          err.code === "SHEET_NOT_CONFIGURED" ||
          err.code === "GOOGLE_NOT_CONNECTED" ||
          err.code === "GOOGLE_OAUTH_NOT_CONFIGURED"
        ) {
          return;
        }
      }
      throw err;
    }
  });

  return {
    start() {
      schedulerWorker.start();
      sheetSyncWorker.start();
    },
    stop() {
      schedulerWorker.stop();
      sheetSyncWorker.stop();
    },
    status() {
      return {
        scheduler: schedulerWorker.status(),
        sheetSync: sheetSyncWorker.status(),
      };
    },
  };
}