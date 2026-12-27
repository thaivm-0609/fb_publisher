import { AppError } from "../../utils/api-error.js";
import {
  AmbiguousGraphError,
  DefinitiveGraphError,
  sanitizeGraphMessage,
} from "./errors.js";

export type MetaPageSummary = {
  id: string;
  name: string;
  accessToken: string;
  tasks: string[];
};

export type TokenExchangeResult = {
  accessToken: string;
  expiresIn: number | null;
};

export type FeedPublishResult = {
  id: string;
};

export type PhotoPublishResult = {
  id: string;
  postId: string;
};

export type MetaGraphClient = {
  exchangeCode(code: string, redirectUri: string): Promise<TokenExchangeResult>;
  exchangeLongLivedUserToken(shortLivedToken: string): Promise<TokenExchangeResult>;
  getUserId(userAccessToken: string): Promise<string>;
  listPages(userAccessToken: string): Promise<MetaPageSummary[]>;
  publishTextPost(input: {
    pageId: string;
    pageAccessToken: string;
    message: string;
  }): Promise<FeedPublishResult>;
  publishPhotoPost(input: {
    pageId: string;
    pageAccessToken: string;
    caption: string;
    imageUrl?: string;
    image?: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<PhotoPublishResult>;
};

type GraphErrorBody = {
  error?: {
    message?: string;
    type?: string;
    code?: number | string;
    error_subcode?: number;
  };
};

export class LiveMetaGraphClient implements MetaGraphClient {
  constructor(
    private readonly options: {
      appId: string;
      appSecret: string;
      graphVersion: string;
      timeoutMs?: number;
    },
  ) {}

  private graphUrl(path: string): string {
    const version = this.options.graphVersion.replace(/^\//, "");
    const clean = path.startsWith("/") ? path : `/${path}`;
    return `https://graph.facebook.com/${version}${clean}`;
  }

  private async requestJson(
    url: string,
    init: RequestInit,
  ): Promise<{ httpStatus: number; body: unknown }> {
    const timeoutMs = this.options.timeoutMs ?? 20_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let sent = false;
    try {
      sent = true;
      const response = await fetch(url, { ...init, signal: controller.signal });
      const text = await response.text();
      let body: unknown = {};
      if (text) {
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          body = { raw: text.slice(0, 200) };
        }
      }
      return { httpStatus: response.status, body };
    } catch (err) {
      if (sent) {
        const aborted = err instanceof Error && err.name === "AbortError";
        throw new AmbiguousGraphError(
          aborted
            ? "The Meta Graph API request timed out after it may have been sent."
            : "A network error occurred after the Meta request may have been sent.",
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private throwGraphFailure(httpStatus: number, body: unknown): never {
    const graph = body as GraphErrorBody;
    const message = sanitizeGraphMessage(
      graph.error?.message ?? "Meta Graph API request failed.",
    );
    const code = String(graph.error?.code ?? httpStatus);
    if (httpStatus >= 500 || httpStatus === 0) {
      throw new AmbiguousGraphError(message, httpStatus);
    }
    throw new DefinitiveGraphError(httpStatus, code, message);
  }

  async exchangeCode(code: string, redirectUri: string): Promise<TokenExchangeResult> {
    const url = new URL(this.graphUrl("/oauth/access_token"));
    url.searchParams.set("client_id", this.options.appId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("client_secret", this.options.appSecret);
    url.searchParams.set("code", code);
    const { httpStatus, body } = await this.requestJson(url.toString(), { method: "GET" });
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const data = body as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      throw new AppError("META_OAUTH_FAILED", "Meta did not return an access token.", 502);
    }
    return { accessToken: data.access_token, expiresIn: data.expires_in ?? null };
  }

  async exchangeLongLivedUserToken(shortLivedToken: string): Promise<TokenExchangeResult> {
    const url = new URL(this.graphUrl("/oauth/access_token"));
    url.searchParams.set("grant_type", "fb_exchange_token");
    url.searchParams.set("client_id", this.options.appId);
    url.searchParams.set("client_secret", this.options.appSecret);
    url.searchParams.set("fb_exchange_token", shortLivedToken);
    const { httpStatus, body } = await this.requestJson(url.toString(), { method: "GET" });
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const data = body as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      return { accessToken: shortLivedToken, expiresIn: null };
    }
    return { accessToken: data.access_token, expiresIn: data.expires_in ?? null };
  }

  async getUserId(userAccessToken: string): Promise<string> {
    const { httpStatus, body } = await this.requestJson(this.graphUrl("/me?fields=id"), {
      method: "GET",
      headers: { Authorization: `Bearer ${userAccessToken}` },
    });
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const id = (body as { id?: string }).id;
    if (!id) {
      throw new AppError("META_OAUTH_FAILED", "Meta did not return a user id.", 502);
    }
    return id;
  }

  async listPages(userAccessToken: string): Promise<MetaPageSummary[]> {
    const { httpStatus, body } = await this.requestJson(
      this.graphUrl("/me/accounts?fields=id,name,access_token,tasks"),
      {
        method: "GET",
        headers: { Authorization: `Bearer ${userAccessToken}` },
      },
    );
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const data = (body as { data?: Array<Record<string, unknown>> }).data ?? [];
    return data
      .map((row) => ({
        id: String(row.id ?? ""),
        name: String(row.name ?? ""),
        accessToken: String(row.access_token ?? ""),
        tasks: Array.isArray(row.tasks) ? row.tasks.map(String) : [],
      }))
      .filter((p) => p.id && p.accessToken);
  }

  async publishTextPost(input: {
    pageId: string;
    pageAccessToken: string;
    message: string;
  }): Promise<FeedPublishResult> {
    const { httpStatus, body } = await this.requestJson(this.graphUrl(`/${input.pageId}/feed`), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.pageAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: input.message }),
    });
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const id = (body as { id?: string }).id;
    if (!id) {
      throw new AmbiguousGraphError("Meta accepted the request but did not return a post id.");
    }
    return { id };
  }

  async publishPhotoPost(input: {
    pageId: string;
    pageAccessToken: string;
    caption: string;
    imageUrl?: string;
    image?: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<PhotoPublishResult> {
    const url = this.graphUrl(`/${input.pageId}/photos`);
    let init: RequestInit;
    if (input.image) {
      const form = new FormData();
      form.set("caption", input.caption);
      const blob = new Blob([new Uint8Array(input.image.bytes)], {
        type: input.image.contentType,
      });
      form.set("source", blob, input.image.filename ?? "image.jpg");
      init = {
        method: "POST",
        headers: { Authorization: `Bearer ${input.pageAccessToken}` },
        body: form,
      };
    } else {
      init = {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.pageAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url: input.imageUrl, caption: input.caption }),
      };
    }
    const { httpStatus, body } = await this.requestJson(url, init);
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const data = body as { id?: string; post_id?: string };
    const postId = data.post_id ?? data.id;
    if (!postId) {
      throw new AmbiguousGraphError("Meta accepted the photo but did not return a post id.");
    }
    return { id: data.id ?? postId, postId };
  }
}

export class InMemoryMetaGraphClient implements MetaGraphClient {
  userTokens = new Map<string, { userId: string; expiresIn: number | null }>();
  pages: MetaPageSummary[] = [];
  published: Array<{
    type: "feed" | "photos";
    pageId: string;
    message: string;
    imageUrl?: string;
    uploadedFile?: boolean;
  }> = [];
  nextPublishError: "validation" | "timeout" | null = null;
  exchangeShouldFail = false;

  async exchangeCode(code: string): Promise<TokenExchangeResult> {
    if (this.exchangeShouldFail || code === "bad") {
      throw new DefinitiveGraphError(400, "100", "Invalid verification code");
    }
    this.userTokens.set("user-token", { userId: "meta-user-1", expiresIn: 60 * 24 * 3600 });
    return { accessToken: "user-token", expiresIn: 3600 };
  }

  async exchangeLongLivedUserToken(shortLivedToken: string): Promise<TokenExchangeResult> {
    return { accessToken: `ll-${shortLivedToken}`, expiresIn: 60 * 24 * 3600 };
  }

  async getUserId(userAccessToken: string): Promise<string> {
    if (userAccessToken.startsWith("ll-")) {
      return "meta-user-1";
    }
    return this.userTokens.get(userAccessToken)?.userId ?? "meta-user-1";
  }

  async listPages(userAccessToken: string): Promise<MetaPageSummary[]> {
    if (!userAccessToken) {
      throw new DefinitiveGraphError(401, "190", "Invalid OAuth access token");
    }
    return this.pages.map((p) => ({ ...p }));
  }

  async publishTextPost(input: {
    pageId: string;
    pageAccessToken: string;
    message: string;
  }): Promise<FeedPublishResult> {
    this.throwIfConfigured();
    this.published.push({ type: "feed", pageId: input.pageId, message: input.message });
    return { id: `${input.pageId}_text_1` };
  }

  async publishPhotoPost(input: {
    pageId: string;
    pageAccessToken: string;
    caption: string;
    imageUrl?: string;
    image?: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<PhotoPublishResult> {
    this.throwIfConfigured();
    this.published.push({
      type: "photos",
      pageId: input.pageId,
      message: input.caption,
      imageUrl: input.imageUrl,
      uploadedFile: Boolean(input.image),
    });
    return { id: "photo_1", postId: `${input.pageId}_photo_1` };
  }

  private throwIfConfigured(): void {
    const mode = this.nextPublishError;
    this.nextPublishError = null;
    if (mode === "validation") {
      throw new DefinitiveGraphError(400, "100", "Invalid parameter");
    }
    if (mode === "timeout") {
      throw new AmbiguousGraphError("The Meta Graph API request timed out after it may have been sent.");
    }
  }
}