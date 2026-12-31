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

export type VideoPublishResult = {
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
  publishVideoPost(input: {
    pageId: string;
    pageAccessToken: string;
    description: string;
    video: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<VideoPublishResult>;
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
    timeoutMs = this.options.timeoutMs ?? 20_000,
  ): Promise<{ httpStatus: number; body: unknown }> {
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

  async publishVideoPost(input: {
    pageId: string;
    pageAccessToken: string;
    description: string;
    video: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<VideoPublishResult> {
    const videoId =
      input.video.bytes.byteLength > 20 * 1024 * 1024
        ? await this.uploadVideoChunked(input)
        : await this.uploadVideoSource(input);
    const postId = await this.resolveVideoPostId(videoId, input.pageAccessToken);
    return { id: videoId, postId };
  }

  private async uploadVideoSource(input: {
    pageId: string;
    pageAccessToken: string;
    description: string;
    video: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<string> {
    const form = new FormData();
    form.set("description", input.description);
    const blob = new Blob([new Uint8Array(input.video.bytes)], {
      type: input.video.contentType,
    });
    form.set("source", blob, input.video.filename ?? "video.mp4");
    const { httpStatus, body } = await this.requestJson(
      this.graphUrl(`/${input.pageId}/videos`),
      {
        method: "POST",
        headers: { Authorization: `Bearer ${input.pageAccessToken}` },
        body: form,
      },
      3 * 60_000,
    );
    if (httpStatus >= 400) {
      this.throwGraphFailure(httpStatus, body);
    }
    const id = (body as { id?: string }).id;
    if (!id) {
      throw new AmbiguousGraphError("Meta accepted the video but did not return a video id.");
    }
    return id;
  }

  private async uploadVideoChunked(input: {
    pageId: string;
    pageAccessToken: string;
    description: string;
    video: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<string> {
    const startForm = new FormData();
    startForm.set("upload_phase", "start");
    startForm.set("file_size", String(input.video.bytes.byteLength));
    const started = await this.requestJson(
      this.graphUrl(`/${input.pageId}/videos`),
      {
        method: "POST",
        headers: { Authorization: `Bearer ${input.pageAccessToken}` },
        body: startForm,
      },
      30_000,
    );
    if (started.httpStatus >= 400) {
      this.throwGraphFailure(started.httpStatus, started.body);
    }
    const startBody = started.body as {
      upload_session_id?: string;
      video_id?: string;
      start_offset?: string | number;
      end_offset?: string | number;
    };
    const sessionId = startBody.upload_session_id;
    const videoId = startBody.video_id;
    if (!sessionId || !videoId) {
      throw new AmbiguousGraphError("Meta started a video upload but did not return a session id.");
    }

    let startOffset = Number(startBody.start_offset ?? 0);
    let endOffset = Number(startBody.end_offset ?? input.video.bytes.byteLength);
    while (startOffset < input.video.bytes.byteLength) {
      const chunk = input.video.bytes.subarray(startOffset, endOffset);
      const transfer = new FormData();
      transfer.set("upload_phase", "transfer");
      transfer.set("upload_session_id", sessionId);
      transfer.set("start_offset", String(startOffset));
      transfer.set(
        "video_file_chunk",
        new Blob([new Uint8Array(chunk)], { type: "application/octet-stream" }),
        "chunk",
      );
      const transferred = await this.requestJson(
        this.graphUrl(`/${input.pageId}/videos`),
        {
          method: "POST",
          headers: { Authorization: `Bearer ${input.pageAccessToken}` },
          body: transfer,
        },
        60_000,
      );
      if (transferred.httpStatus >= 400) {
        this.throwGraphFailure(transferred.httpStatus, transferred.body);
      }
      const transferBody = transferred.body as {
        start_offset?: string | number;
        end_offset?: string | number;
      };
      const nextStart = Number(transferBody.start_offset ?? endOffset);
      const nextEnd = Number(transferBody.end_offset ?? input.video.bytes.byteLength);
      if (nextStart <= startOffset) {
        throw new AmbiguousGraphError("Meta video upload did not advance to the next chunk.");
      }
      startOffset = nextStart;
      endOffset = nextEnd > nextStart ? nextEnd : input.video.bytes.byteLength;
    }

    const finish = new FormData();
    finish.set("upload_phase", "finish");
    finish.set("upload_session_id", sessionId);
    finish.set("description", input.description);
    const finished = await this.requestJson(
      this.graphUrl(`/${input.pageId}/videos`),
      {
        method: "POST",
        headers: { Authorization: `Bearer ${input.pageAccessToken}` },
        body: finish,
      },
      60_000,
    );
    if (finished.httpStatus >= 400) {
      this.throwGraphFailure(finished.httpStatus, finished.body);
    }
    return videoId;
  }

  private async resolveVideoPostId(videoId: string, pageAccessToken: string): Promise<string> {
    for (let attempt = 0; attempt < 15; attempt++) {
      try {
        const { httpStatus, body } = await this.requestJson(
          this.graphUrl(
            `/${encodeURIComponent(videoId)}?fields=id,post_id,permalink_url,status`,
          ),
          {
            method: "GET",
            headers: { Authorization: `Bearer ${pageAccessToken}` },
          },
          15_000,
        );
        if (httpStatus < 400) {
          const data = body as {
            post_id?: string;
            status?: { video_status?: string };
          };
          const videoStatus = data.status?.video_status?.toLowerCase();
          if (videoStatus === "error") {
            throw new DefinitiveGraphError(400, "6000", "Facebook could not process the uploaded video.");
          }
          if (data.post_id) {
            return data.post_id;
          }
          if (videoStatus === "ready") {
            return videoId;
          }
        }
      } catch (err) {
        if (err instanceof DefinitiveGraphError) {
          throw err;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    return videoId;
  }
}

export class InMemoryMetaGraphClient implements MetaGraphClient {
  userTokens = new Map<string, { userId: string; expiresIn: number | null }>();
  pages: MetaPageSummary[] = [];
  published: Array<{
    type: "feed" | "photos" | "videos";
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

  async publishVideoPost(input: {
    pageId: string;
    pageAccessToken: string;
    description: string;
    video: { bytes: Buffer; contentType: string; filename?: string };
  }): Promise<VideoPublishResult> {
    this.throwIfConfigured();
    this.published.push({
      type: "videos",
      pageId: input.pageId,
      message: input.description,
      uploadedFile: true,
    });
    return { id: "video_1", postId: `${input.pageId}_video_1` };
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