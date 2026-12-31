import { SHEET_HEADERS } from "@facebook-publisher/shared";
import {
  combineSchedule,
  encodeLarkMediaUrl,
  fieldAttachments,
  fieldPeople,
  fieldText,
  normalizeFieldName,
  pickField,
} from "./bitable-fields.js";

export type BitableRecord = {
  recordId: string;
  fields: Record<string, unknown>;
};

export type LarkAccountIdentity = {
  openId?: string | null;
  name?: string | null;
  email?: string | null;
};

const POST_KEY_ALIASES = ["Content ID", "content_id", "post_key", "Post Key"];
const TEXT_ALIASES = ["Text", "AI Text", "All Text", "Caption", "Content"];
const PAGE_NAME_ALIASES = ["Page Name", "Page name", "page_name"];
const DATE_ALIASES = ["Publish Date", "Publish date", "scheduled_at", "Date"];
const TIME_ALIASES = ["Publish Time", "Publish time", "Time"];
const STATUS_ALIASES = ["Status", "status"];
const MEDIA_FILE_ALIASES = ["Media File", "Media file", "Attachment", "Image"];
const MEDIA_LINK_ALIASES = ["Media Link", "Media link", "image_url"];
const PAGE_OWNER_ALIASES = ["Page Owner", "Page owner"];

const DONE_CONTENT = "donecontent";

export function normalizeStatus(value: string): string {
  return normalizeFieldName(value);
}

export function isDoneContent(value: string): boolean {
  return normalizeStatus(value) === DONE_CONTENT;
}

export function pageOwnerMatches(
  value: unknown,
  account: LarkAccountIdentity | null | undefined,
): boolean {
  if (!account) {
    return false;
  }
  const people = fieldPeople(value);
  const openId = account.openId?.trim().toLowerCase() ?? "";
  const name = account.name?.trim().toLowerCase() ?? "";
  const email = account.email?.trim().toLowerCase() ?? "";
  if (people.length > 0) {
    return people.some((person) => {
      if (openId && person.id.toLowerCase() === openId) {
        return true;
      }
      if (name && person.name.trim().toLowerCase() === name) {
        return true;
      }
      if (email && person.email.trim().toLowerCase() === email) {
        return true;
      }
      return false;
    });
  }
  const text = fieldText(value).trim().toLowerCase();
  if (!text) {
    return false;
  }
  return text === name || text === email || text === openId;
}

function pageOwnerRejectMessage(
  value: unknown,
  account: LarkAccountIdentity | null | undefined,
): string {
  if (!account) {
    return "Linked Lark account could not be loaded, so Page Owner could not be checked.";
  }
  const accountLabel =
    account.name?.trim() || account.email?.trim() || account.openId?.trim() || "unknown";
  const owners = fieldPeople(value)
    .map((person) => person.name.trim() || person.email.trim() || person.id.trim())
    .filter(Boolean);
  const ownerText = owners.join(", ") || fieldText(value).trim();
  if (!ownerText) {
    return `Page Owner is missing or could not be read for the linked Lark account '${accountLabel}'.`;
  }
  return `Page Owner '${ownerText}' does not match the linked Lark account '${accountLabel}'.`;
}

export function normalizeMediaLink(raw: string): string {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  const host = url.hostname.toLowerCase();
  if (host === "drive.google.com" || host.endsWith(".drive.google.com")) {
    const fileId = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? url.searchParams.get("id");
    if (fileId) {
      return `https://drive.google.com/uc?export=download&id=${fileId}`;
    }
  }
  return url.toString();
}

function attachmentUrl(input: {
  fields: Record<string, unknown>;
  tableId: string;
  recordId: string;
  fieldIds?: Record<string, string>;
}): string {
  const mediaFile = pickField(input.fields, MEDIA_FILE_ALIASES);
  const attachments = fieldAttachments(mediaFile);
  const file = attachments[0];
  if (!file) {
    return "";
  }
  const fieldName = Object.entries(input.fields).find(([, value]) => value === mediaFile)?.[0];
  return encodeLarkMediaUrl({
    fileToken: file.fileToken,
    tableId: input.tableId,
    recordId: input.recordId,
    fieldId: fieldName ? input.fieldIds?.[fieldName] : undefined,
  });
}

export function mapContentMasterRecords(input: {
  records: BitableRecord[];
  tableId: string;
  timezone: string;
  fieldIds?: Record<string, string>;
  larkAccount?: LarkAccountIdentity | null;
  accessiblePageNames?: string[];
}): string[][] {
  const rows: string[][] = [[...SHEET_HEADERS]];
  const allowedPages = input.accessiblePageNames
    ? new Set(input.accessiblePageNames.map((name) => normalizeFieldName(name)))
    : null;

  for (const record of input.records) {
    const fields = record.fields;
    const sourceStatus = fieldText(pickField(fields, STATUS_ALIASES));
    if (!isDoneContent(sourceStatus)) {
      continue;
    }

    const postKey = fieldText(pickField(fields, POST_KEY_ALIASES)) || record.recordId;
    const text = fieldText(pickField(fields, TEXT_ALIASES));
    const pageName = fieldText(pickField(fields, PAGE_NAME_ALIASES));
    const scheduled = combineSchedule({
      dateValue: pickField(fields, DATE_ALIASES),
      timeValue: pickField(fields, TIME_ALIASES),
      timezone: input.timezone,
    });
    const ownerValue = pickField(fields, PAGE_OWNER_ALIASES);

    let reject = "";
    if (input.larkAccount !== undefined && !pageOwnerMatches(ownerValue, input.larkAccount)) {
      reject = pageOwnerRejectMessage(ownerValue, input.larkAccount);
    } else if (!pageName) {
      reject = "Page Name is required.";
    } else if (allowedPages && allowedPages.size === 0) {
      reject = `Facebook returned no accessible Pages, so Page '${pageName}' cannot be imported. Reconnect Facebook and grant Page access.`;
    } else if (allowedPages && !allowedPages.has(normalizeFieldName(pageName))) {
      reject = `Page '${pageName}' is not in the connected Facebook account's accessible Pages.`;
    }

    let imageUrl = "";
    if (!reject) {
      imageUrl = attachmentUrl({
        fields,
        tableId: input.tableId,
        recordId: record.recordId,
        fieldIds: input.fieldIds,
      });
      if (!imageUrl) {
        const link = fieldText(pickField(fields, MEDIA_LINK_ALIASES));
        imageUrl = link ? normalizeMediaLink(link) : "";
      }
    }

    rows.push([
      postKey,
      pageName,
      text,
      imageUrl,
      scheduled,
      "local",
      "pending",
      "",
      "",
      "",
      pageName,
      reject,
    ]);
  }

  return rows;
}
