import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { patchSettingsSchema, settingsSchema } from "@facebook-publisher/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDatabase } from "../database/client.js";
import { appSettings } from "../database/schema/index.js";
import { utcNow } from "../utils/time.js";

async function readSetting(db: AppDatabase, key: string): Promise<string | undefined> {
  const rows = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return rows[0]?.value;
}

async function writeSetting(db: AppDatabase, key: string, value: string): Promise<void> {
  const now = utcNow();
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value, updatedAt: now },
    });
}

export async function registerSettingsRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig },
): Promise<void> {
  app.get("/api/settings", async (_request, reply) => {
    const scheduler =
      Number(await readSetting(deps.db, "schedulerIntervalMs")) ||
      deps.config.SCHEDULER_INTERVAL_MS;
    const sheetSync =
      Number(await readSetting(deps.db, "sheetSyncIntervalMs")) ||
      deps.config.SHEET_SYNC_INTERVAL_MS;
    const lateness =
      Number(await readSetting(deps.db, "maxLocalLatenessMinutes")) ||
      deps.config.MAX_LOCAL_LATENESS_MINUTES;
    const timezone =
      (await readSetting(deps.db, "defaultTimezone")) || deps.config.DEFAULT_TIMEZONE;
    const mode =
      ((await readSetting(deps.db, "defaultPublishMode")) as "local" | "facebook" | undefined) ||
      "local";
    return reply.send(
      settingsSchema.parse({
        schedulerIntervalMs: scheduler,
        sheetSyncIntervalMs: sheetSync,
        maxLocalLatenessMinutes: lateness,
        defaultTimezone: timezone,
        defaultPublishMode: mode,
        restartRequiredHint: true,
      }),
    );
  });

  app.patch("/api/settings", async (request, reply) => {
    const body = patchSettingsSchema.parse(request.body ?? {});
    if (body.schedulerIntervalMs !== undefined) {
      await writeSetting(deps.db, "schedulerIntervalMs", String(body.schedulerIntervalMs));
    }
    if (body.sheetSyncIntervalMs !== undefined) {
      await writeSetting(deps.db, "sheetSyncIntervalMs", String(body.sheetSyncIntervalMs));
    }
    if (body.maxLocalLatenessMinutes !== undefined) {
      await writeSetting(
        deps.db,
        "maxLocalLatenessMinutes",
        String(body.maxLocalLatenessMinutes),
      );
    }
    if (body.defaultTimezone !== undefined) {
      await writeSetting(deps.db, "defaultTimezone", body.defaultTimezone);
    }
    if (body.defaultPublishMode !== undefined) {
      await writeSetting(deps.db, "defaultPublishMode", body.defaultPublishMode);
    }
    return reply.send({ saved: true, restartRequiredHint: true });
  });
}