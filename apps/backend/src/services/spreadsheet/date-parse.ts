import { DateTime, IANAZone } from "luxon";
import { AppError } from "../../utils/api-error.js";

const FORMATS = [
  "yyyy-MM-dd HH:mm",
  "yyyy-MM-dd HH:mm:ss",
  "yyyy-MM-dd'T'HH:mm",
  "yyyy-MM-dd'T'HH:mm:ss",
  "yyyy-MM-dd'T'HH:mm:ss.SSS",
];

export function assertValidTimezone(timezone: string): void {
  if (!IANAZone.isValidZone(timezone)) {
    throw new AppError(
      "INVALID_TIMEZONE",
      `Timezone '${timezone}' is not a valid IANA timezone.`,
      400,
      { timezone },
    );
  }
}

export function parseScheduledAt(value: string, timezone: string, row?: number): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "The scheduled_at value is invalid.",
      400,
      { row, field: "scheduled_at" },
    );
  }

  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(trimmed)) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "The scheduled_at value is invalid. Use YYYY-MM-DD HH:mm (not locale dates).",
      400,
      { row, field: "scheduled_at" },
    );
  }

  for (const format of FORMATS) {
    const dt = DateTime.fromFormat(trimmed, format, { zone: timezone });
    if (dt.isValid) {
      return dt.toUTC().toISO({ suppressMilliseconds: false }) ?? dt.toUTC().toISO()!;
    }
  }

  const iso = DateTime.fromISO(trimmed, { zone: timezone, setZone: true });
  if (iso.isValid) {
    return iso.toUTC().toISO({ suppressMilliseconds: false }) ?? iso.toUTC().toISO()!;
  }

  throw new AppError(
    "SHEET_VALIDATION_ERROR",
    "The scheduled_at value is invalid. Use YYYY-MM-DD HH:mm.",
    400,
    { row, field: "scheduled_at" },
  );
}
