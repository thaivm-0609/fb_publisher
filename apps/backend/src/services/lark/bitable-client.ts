import { AppError } from "../../utils/api-error.js";
import type { ManagedSheetFields, SpreadsheetMeta } from "../spreadsheet/api.js";
import {
  mapContentMasterRecords,
  type BitableRecord,
  type LarkAccountIdentity,
} from "./bitable-map.js";
import { fieldText, normalizeFieldName, pickField } from "./bitable-fields.js";
import { LarkHttpClient } from "./http.js";
import {
  encodeBasePlannerId,
  parsePlannerUrl,
  parseStoredPlannerId,
} from "./url.js";

type TableItem = { table_id?: string; name?: string };
type ViewItem = { view_id?: string; view_name?: string };
type FieldItem = { field_id?: string; field_name?: string; type?: number; ui_type?: string };
type RecordItem = { record_id?: string; fields?: Record<string, unknown> };

const STATUS_ALIASES = ["Status", "status"];
const POST_LINK_ALIASES = ["Post link", "Post Link", "post_link"];
const PUBLISHER_ALIASES = ["Publisher", "publisher"];
const POST_KEY_ALIASES = ["Content ID", "content_id", "post_key", "Post Key"];

function looksLikeTableId(value: string): boolean {
  return /^tbl[a-zA-Z0-9]+$/.test(value);
}

function looksLikeViewId(value: string): boolean {
  return /^vew[a-zA-Z0-9]+$/.test(value);
}

export class LiveLarkBitableApi {
  private readonly http: LarkHttpClient;
  private readonly postRecords = new Map<string, Map<string, string>>();
  private readonly fieldCache = new Map<string, FieldItem[]>();

  constructor(
    getAccessToken: () => Promise<string>,
    openApiBase: string,
  ) {
    this.http = new LarkHttpClient(getAccessToken, openApiBase, "Base");
  }

  async resolveConnection(input: {
    spreadsheetUrl: string;
    sheetName: string;
    viewName?: string;
  }): Promise<{ spreadsheetId: string; sheetName: string; title: string }> {
    const parsed = parsePlannerUrl(input.spreadsheetUrl);
    if (parsed.kind === "sheet") {
      throw new AppError("SHEET_URL_INVALID", "Expected a Wiki or Base URL.", 400);
    }

    let appToken: string;
    let title: string;
    if (parsed.kind === "wiki") {
      const node = await this.getWikiNode(parsed.nodeToken);
      if (node.objType.toLowerCase() !== "bitable") {
        throw new AppError(
          "SHEET_URL_INVALID",
          `Wiki node is a ${node.objType} document, not a Base table.`,
          400,
        );
      }
      appToken = node.objToken;
      title = node.title;
    } else {
      appToken = parsed.appToken;
      title = (await this.getAppTitle(appToken)) ?? appToken;
    }

    const tables = await this.listTables(appToken);
    const tableHint = parsed.tableId || input.sheetName;
    const table = this.pickTable(tables, tableHint);
    const views = await this.listViews(appToken, table.tableId);
    const viewHint = parsed.viewId || input.viewName || input.sheetName;
    const view = this.pickView(views, viewHint);

    return {
      spreadsheetId: encodeBasePlannerId({
        appToken,
        table: table.tableId,
        view: view.viewId,
      }),
      sheetName: table.name,
      title,
    };
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    const stored = parseStoredPlannerId(spreadsheetId);
    if (stored.kind === "sheet") {
      throw new AppError("SHEET_URL_INVALID", "Expected a stored Base connection.", 400);
    }
    const appToken =
      stored.kind === "base"
        ? stored.appToken
        : (await this.getWikiNode(stored.nodeToken)).objToken;
    const title = (await this.getAppTitle(appToken)) ?? appToken;
    return { spreadsheetId, title };
  }

  async readGrid(
    spreadsheetId: string,
    _sheetName: string,
    options: {
      timezone: string;
      larkAccount?: LarkAccountIdentity | null;
      accessiblePageNames?: string[];
    },
  ): Promise<string[][]> {
    const resolved = await this.resolveStored(spreadsheetId);
    const fields = await this.listFields(resolved.appToken, resolved.tableId);
    const fieldIds: Record<string, string> = {};
    for (const field of fields) {
      if (field.field_name && field.field_id) {
        fieldIds[field.field_name] = field.field_id;
      }
    }
    const records = await this.listRecords(
      resolved.appToken,
      resolved.tableId,
      resolved.viewId,
    );
    const keyToRecord = new Map<string, string>();
    for (const record of records) {
      const postKey =
        fieldText(pickField(record.fields, POST_KEY_ALIASES)) || record.recordId;
      keyToRecord.set(postKey, record.recordId);
    }
    this.postRecords.set(spreadsheetId, keyToRecord);
    return mapContentMasterRecords({
      records,
      tableId: resolved.tableId,
      timezone: options.timezone,
      fieldIds,
      larkAccount: options.larkAccount,
      accessiblePageNames: options.accessiblePageNames,
    });
  }

  async updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void> {
    const grid = await this.readGrid(spreadsheetId, sheetName, {
      timezone: "Asia/Ho_Chi_Minh",
    });
    const postKey = (grid[rowNumber - 1]?.[0] ?? "").trim();
    if (!postKey) {
      return;
    }
    await this.updateManagedByPostKey(spreadsheetId, postKey, fields);
  }

  async updateManagedByPostKey(
    spreadsheetId: string,
    postKey: string,
    fields: ManagedSheetFields,
  ): Promise<void> {
    const resolved = await this.resolveStored(spreadsheetId);
    let recordId = this.postRecords.get(spreadsheetId)?.get(postKey);
    if (!recordId) {
      await this.readGrid(spreadsheetId, "", { timezone: "Asia/Ho_Chi_Minh" });
      recordId = this.postRecords.get(spreadsheetId)?.get(postKey);
    }
    if (!recordId) {
      return;
    }
    const tableFields = await this.listFields(resolved.appToken, resolved.tableId);
    const payload: Record<string, unknown> = {};
    const statusName = this.findFieldName(tableFields, STATUS_ALIASES);
    const postLinkName = this.findFieldName(tableFields, POST_LINK_ALIASES);
    const publisherField = this.findField(tableFields, PUBLISHER_ALIASES);
    const baseStatus = toBaseStatus(fields.status);
    if (statusName && baseStatus) {
      payload[statusName] = baseStatus;
    }
    if (postLinkName && fields.postLink) {
      payload[postLinkName] = fields.postLink;
    }
    if (publisherField?.field_name && fields.status === "published") {
      if (publisherField.ui_type === "User" || publisherField.type === 11) {
        if (fields.publisherOpenId) {
          payload[publisherField.field_name] = [{ id: fields.publisherOpenId }];
        }
      } else if (fields.publisherName || fields.publisherOpenId) {
        payload[publisherField.field_name] = fields.publisherName ?? fields.publisherOpenId;
      }
    }
    if (Object.keys(payload).length === 0) {
      return;
    }
    await this.http.request(
      "PUT",
      `/open-apis/bitable/v1/apps/${encodeURIComponent(resolved.appToken)}/tables/${encodeURIComponent(resolved.tableId)}/records/${encodeURIComponent(recordId)}`,
      { fields: payload },
    );
  }

  private async resolveStored(spreadsheetId: string): Promise<{
    appToken: string;
    tableId: string;
    viewId: string;
  }> {
    const stored = parseStoredPlannerId(spreadsheetId);
    if (stored.kind === "sheet") {
      throw new AppError("SHEET_URL_INVALID", "Expected a stored Base connection.", 400);
    }
    if (stored.kind === "base") {
      return {
        appToken: stored.appToken,
        tableId: stored.table,
        viewId: stored.view,
      };
    }
    const node = await this.getWikiNode(stored.nodeToken);
    return {
      appToken: node.objToken,
      tableId: stored.table,
      viewId: stored.view,
    };
  }

  private async getWikiNode(nodeToken: string): Promise<{
    objToken: string;
    objType: string;
    title: string;
  }> {
    const res = await this.http.request<{
      data?: {
        node?: { obj_token?: string; obj_type?: string; title?: string };
      };
    }>("GET", `/open-apis/wiki/v2/spaces/get_node?token=${encodeURIComponent(nodeToken)}`);
    const node = res.data?.node;
    if (!node?.obj_token || !node.obj_type) {
      throw new AppError("SPREADSHEET_NOT_FOUND", "The Wiki node was not found.", 404);
    }
    return {
      objToken: node.obj_token,
      objType: node.obj_type,
      title: node.title ?? nodeToken,
    };
  }

  private async getAppTitle(appToken: string): Promise<string | null> {
    const res = await this.http.request<{
      data?: { app?: { name?: string } };
    }>("GET", `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}`);
    return res.data?.app?.name ?? null;
  }

  private async listTables(appToken: string): Promise<Array<{ tableId: string; name: string }>> {
    const items: Array<{ tableId: string; name: string }> = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ page_size: "100" });
      if (pageToken) {
        query.set("page_token", pageToken);
      }
      const res = await this.http.request<{
        data?: { items?: TableItem[]; has_more?: boolean; page_token?: string };
      }>(
        "GET",
        `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables?${query.toString()}`,
      );
      for (const item of res.data?.items ?? []) {
        if (item.table_id) {
          items.push({ tableId: item.table_id, name: item.name ?? item.table_id });
        }
      }
      pageToken = res.data?.has_more ? res.data.page_token : undefined;
    } while (pageToken);
    return items;
  }

  private async listViews(
    appToken: string,
    tableId: string,
  ): Promise<Array<{ viewId: string; name: string }>> {
    const items: Array<{ viewId: string; name: string }> = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ page_size: "100" });
      if (pageToken) {
        query.set("page_token", pageToken);
      }
      const res = await this.http.request<{
        data?: { items?: ViewItem[]; has_more?: boolean; page_token?: string };
      }>(
        "GET",
        `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(tableId)}/views?${query.toString()}`,
      );
      for (const item of res.data?.items ?? []) {
        if (item.view_id) {
          items.push({ viewId: item.view_id, name: item.view_name ?? item.view_id });
        }
      }
      pageToken = res.data?.has_more ? res.data.page_token : undefined;
    } while (pageToken);
    return items;
  }

  private async listFields(appToken: string, tableId: string): Promise<FieldItem[]> {
    const cacheKey = `${appToken}:${tableId}`;
    const cached = this.fieldCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const items: FieldItem[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ page_size: "100" });
      if (pageToken) {
        query.set("page_token", pageToken);
      }
      const res = await this.http.request<{
        data?: { items?: FieldItem[]; has_more?: boolean; page_token?: string };
      }>(
        "GET",
        `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(tableId)}/fields?${query.toString()}`,
      );
      items.push(...(res.data?.items ?? []));
      pageToken = res.data?.has_more ? res.data.page_token : undefined;
    } while (pageToken);
    this.fieldCache.set(cacheKey, items);
    return items;
  }

  private async listRecords(
    appToken: string,
    tableId: string,
    viewId: string,
  ): Promise<BitableRecord[]> {
    const records: BitableRecord[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({
        page_size: "500",
        view_id: viewId,
        text_field_as_array: "true",
        display_formula_ref: "true",
      });
      if (pageToken) {
        query.set("page_token", pageToken);
      }
      const res = await this.http.request<{
        data?: {
          items?: RecordItem[];
          has_more?: boolean;
          page_token?: string;
        };
      }>(
        "GET",
        `/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(tableId)}/records?${query.toString()}`,
      );
      for (const item of res.data?.items ?? []) {
        if (item.record_id) {
          records.push({
            recordId: item.record_id,
            fields: item.fields ?? {},
          });
        }
      }
      pageToken = res.data?.has_more ? res.data.page_token : undefined;
    } while (pageToken);
    return records;
  }

  private pickTable(
    tables: Array<{ tableId: string; name: string }>,
    hint: string,
  ): { tableId: string; name: string } {
    const trimmed = hint.trim();
    const byId = tables.find((table) => table.tableId === trimmed);
    if (byId) {
      return byId;
    }
    const byName = tables.find(
      (table) => normalizeFieldName(table.name) === normalizeFieldName(trimmed),
    );
    if (byName) {
      return byName;
    }
    if (looksLikeTableId(trimmed)) {
      throw new AppError("SHEET_TAB_NOT_FOUND", `Base table '${trimmed}' was not found.`, 404);
    }
    throw new AppError(
      "SHEET_TAB_NOT_FOUND",
      `Base table '${trimmed}' was not found.`,
      404,
    );
  }

  private pickView(
    views: Array<{ viewId: string; name: string }>,
    hint: string,
  ): { viewId: string; name: string } {
    const trimmed = hint.trim();
    const byId = views.find((view) => view.viewId === trimmed);
    if (byId) {
      return byId;
    }
    const byName = views.find(
      (view) => normalizeFieldName(view.name) === normalizeFieldName(trimmed),
    );
    if (byName) {
      return byName;
    }
    if (looksLikeViewId(trimmed) || trimmed) {
      throw new AppError("SHEET_TAB_NOT_FOUND", `Base view '${trimmed}' was not found.`, 404);
    }
    throw new AppError("SHEET_TAB_NOT_FOUND", "Base view was not found.", 404);
  }

  private findFieldName(fields: FieldItem[], aliases: string[]): string | null {
    return this.findField(fields, aliases)?.field_name ?? null;
  }

  private findField(fields: FieldItem[], aliases: string[]): FieldItem | null {
    const wanted = new Set(aliases.map(normalizeFieldName));
    for (const field of fields) {
      if (field.field_name && wanted.has(normalizeFieldName(field.field_name))) {
        return field;
      }
    }
    return null;
  }
}

function toBaseStatus(status: string): string | null {
  if (status === "published") {
    return "Published";
  }
  if (status === "pending" || status === "submitting" || status === "scheduled_on_facebook") {
    return "Scheduled";
  }
  if (status === "failed") {
    return "Done content";
  }
  return null;
}
