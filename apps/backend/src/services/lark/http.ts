import { AppError } from "../../utils/api-error.js";

type LarkEnvelope = {
  code?: number;
  msg?: string;
  data?: unknown;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class LarkHttpClient {
  constructor(
    private readonly getAccessToken: () => Promise<string>,
    private readonly openApiBase: string,
    private readonly resourceLabel = "Lark",
  ) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const token = await this.getAccessToken();
        const response = await fetch(`${this.openApiBase}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=utf-8",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const json = (await response.json()) as LarkEnvelope & T;
        if (response.status === 401 || json.code === 99991663 || json.code === 99991668) {
          throw new AppError(
            "LARK_NOT_CONNECTED",
            "Lark authorization is missing or expired. Reconnect the account.",
            401,
          );
        }
        if (response.status === 403 || json.code === 90303 || json.code === 1254302) {
          throw new AppError(
            "LARK_PERMISSION_DENIED",
            `The Lark account cannot access this ${this.resourceLabel}.`,
            403,
          );
        }
        if (
          response.status === 404 ||
          json.code === 1310214 ||
          json.code === 1254040 ||
          json.code === 131005
        ) {
          throw new AppError(
            "SPREADSHEET_NOT_FOUND",
            `The ${this.resourceLabel} was not found.`,
            404,
          );
        }
        if (json.code !== undefined && json.code !== 0) {
          throw new AppError(
            "LARK_SHEETS_ERROR",
            json.msg
              ? `Lark API error: ${json.msg}`
              : `Lark ${this.resourceLabel} request failed.`,
            502,
            { larkCode: json.code },
          );
        }
        const retryable = response.status === 429 || response.status >= 500;
        if (!response.ok && retryable && attempt < 2) {
          await sleep(200 * 2 ** attempt);
          continue;
        }
        if (!response.ok) {
          throw new AppError(
            "LARK_SHEETS_ERROR",
            `Lark ${this.resourceLabel} request failed.`,
            502,
            { httpStatus: response.status },
          );
        }
        return json;
      } catch (err) {
        lastError = err;
        if (err instanceof AppError) {
          throw err;
        }
        if (attempt === 2) {
          break;
        }
        await sleep(200 * 2 ** attempt);
      }
    }
    if (lastError instanceof AppError) {
      throw lastError;
    }
    throw new AppError(
      "LARK_SHEETS_ERROR",
      `Failed to call Lark ${this.resourceLabel} API.`,
      502,
    );
  }
}
