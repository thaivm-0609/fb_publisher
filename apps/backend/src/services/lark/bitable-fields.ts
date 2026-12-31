import { DateTime } from "luxon";

export type BitableAttachment = {
  fileToken: string;
  name: string;
  type: string;
  fieldId?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function normalizeFieldName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function fieldText(value: unknown): string {
  if (value == null) {
    return "";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => fieldText(item))
      .filter(Boolean)
      .join(" ")
      .trim();
  }
  const obj = asRecord(value);
  if (!obj) {
    return "";
  }
  if (typeof obj.text === "string") {
    return obj.text.trim();
  }
  if (typeof obj.name === "string") {
    return obj.name.trim();
  }
  if (typeof obj.link === "string") {
    return obj.link.trim();
  }
  if ("value" in obj) {
    return fieldText(obj.value);
  }
  return "";
}

export type BitablePerson = {
  id: string;
  name: string;
  email: string;
};

export function fieldPeople(value: unknown): BitablePerson[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const people: BitablePerson[] = [];
  for (const item of value) {
    const obj = asRecord(item);
    if (!obj) {
      continue;
    }
    const id =
      (typeof obj.id === "string" && obj.id) ||
      (typeof obj.open_id === "string" && obj.open_id) ||
      "";
    people.push({
      id,
      name: typeof obj.name === "string" ? obj.name : "",
      email: typeof obj.email === "string" ? obj.email : "",
    });
  }
  return people;
}

export function fieldAttachments(value: unknown): BitableAttachment[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: BitableAttachment[] = [];
  for (const item of value) {
    const obj = asRecord(item);
    if (!obj) {
      continue;
    }
    const fileToken =
      (typeof obj.file_token === "string" && obj.file_token) ||
      (typeof obj.fileToken === "string" && obj.fileToken) ||
      "";
    if (!fileToken) {
      continue;
    }
    out.push({
      fileToken,
      name: typeof obj.name === "string" ? obj.name : "",
      type: typeof obj.type === "string" ? obj.type : "",
    });
  }
  return out;
}

export function pickField(
  fields: Record<string, unknown>,
  aliases: string[],
): unknown {
  const entries = Object.entries(fields);
  for (const alias of aliases) {
    const wanted = normalizeFieldName(alias);
    for (const [name, value] of entries) {
      if (normalizeFieldName(name) === wanted) {
        return value;
      }
    }
  }
  return undefined;
}

function parseClock(raw: string): { hour: number; minute: number } | null {
  const trimmed = raw.trim().toLowerCase().replace(/\s+/g, "");
  const match = trimmed.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
  if (!match) {
    return null;
  }
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const meridiem = match[3];
  if (meridiem === "pm" && hour < 12) {
    hour += 12;
  }
  if (meridiem === "am" && hour === 12) {
    hour = 0;
  }
  if (hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

export function combineSchedule(input: {
  dateValue: unknown;
  timeValue: unknown;
  timezone: string;
}): string {
  const timeRaw = fieldText(input.timeValue);
  const clock = timeRaw ? parseClock(timeRaw) : null;

  const numericDate =
    typeof input.dateValue === "number"
      ? input.dateValue
      : typeof input.dateValue === "string" && /^\d{10,13}$/.test(input.dateValue.trim())
        ? Number(input.dateValue.trim())
        : null;
  if (numericDate !== null && Number.isFinite(numericDate)) {
    const ms = numericDate > 1e12 ? numericDate : numericDate * 1000;
    let dt = DateTime.fromMillis(ms, { zone: "utc" }).setZone(input.timezone);
    if (clock) {
      dt = dt.set({ hour: clock.hour, minute: clock.minute, second: 0, millisecond: 0 });
    }
    return dt.toFormat("yyyy-MM-dd HH:mm");
  }

  const dateRaw = fieldText(input.dateValue);
  if (!dateRaw) {
    return "";
  }

  const iso = DateTime.fromISO(dateRaw, { zone: input.timezone });
  if (iso.isValid) {
    const dt = clock
      ? iso.set({ hour: clock.hour, minute: clock.minute, second: 0, millisecond: 0 })
      : iso;
    return dt.toFormat("yyyy-MM-dd HH:mm");
  }

  const dmy = dateRaw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    let dt = DateTime.fromObject(
      {
        year,
        month,
        day,
        hour: clock?.hour ?? 0,
        minute: clock?.minute ?? 0,
      },
      { zone: input.timezone },
    );
    if (dt.isValid) {
      return dt.toFormat("yyyy-MM-dd HH:mm");
    }
  }

  const ymd = dateRaw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (ymd) {
    const dt = DateTime.fromObject(
      {
        year: Number(ymd[1]),
        month: Number(ymd[2]),
        day: Number(ymd[3]),
        hour: clock?.hour ?? Number(ymd[4] ?? "0"),
        minute: clock?.minute ?? Number(ymd[5] ?? "0"),
      },
      { zone: input.timezone },
    );
    if (dt.isValid) {
      return dt.toFormat("yyyy-MM-dd HH:mm");
    }
  }

  return clock ? `${dateRaw} ${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}` : dateRaw;
}

export function encodeLarkMediaUrl(input: {
  fileToken: string;
  tableId: string;
  recordId: string;
  fieldId?: string;
}): string {
  const params = new URLSearchParams({
    table: input.tableId,
    record: input.recordId,
  });
  if (input.fieldId) {
    params.set("field", input.fieldId);
  }
  return `lark-media:${input.fileToken}?${params.toString()}`;
}

export function parseLarkMediaUrl(raw: string): {
  fileToken: string;
  tableId: string;
  recordId: string;
  fieldId?: string;
} | null {
  if (!raw.startsWith("lark-media:")) {
    return null;
  }
  const rest = raw.slice("lark-media:".length);
  const [fileToken, query = ""] = rest.split("?");
  if (!fileToken) {
    return null;
  }
  const params = new URLSearchParams(query);
  const tableId = params.get("table") ?? "";
  const recordId = params.get("record") ?? "";
  const fieldId = params.get("field") ?? undefined;
  return { fileToken, tableId, recordId, fieldId };
}
