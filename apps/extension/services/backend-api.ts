export type ConnectionState = "disconnected" | "needs-pairing" | "connected";

const DEFAULT_URL = "http://127.0.0.1:3789";

export async function getExtensionConfig(): Promise<{
  backendUrl: string;
  pairingSecret: string;
}> {
  const stored = await chrome.storage.local.get(["backendUrl", "pairingSecret"]);
  return {
    backendUrl: String(stored.backendUrl ?? DEFAULT_URL).replace(/\/$/, ""),
    pairingSecret: String(stored.pairingSecret ?? ""),
  };
}

export async function saveExtensionConfig(input: {
  backendUrl: string;
  pairingSecret: string;
}): Promise<void> {
  await chrome.storage.local.set({
    backendUrl: input.backendUrl.replace(/\/$/, ""),
    pairingSecret: input.pairingSecret.trim(),
  });
}

export class BackendClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BackendClientError";
  }
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const { backendUrl, pairingSecret } = await getExtensionConfig();
  const headers = new Headers(init.headers);
  if (pairingSecret) {
    headers.set("X-Pairing-Secret", pairingSecret);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(`${backendUrl}${path}`, { ...init, headers });
  } catch {
    throw new BackendClientError(0, "DISCONNECTED", "Không kết nối được backend. Hãy chạy start-backend.bat.");
  }
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new BackendClientError(response.status, "BAD_JSON", "Backend trả về dữ liệu không hợp lệ.");
    }
  }
  if (!response.ok) {
    const err = json as { error?: { code?: string; message?: string } } | null;
    throw new BackendClientError(
      response.status,
      err?.error?.code ?? "HTTP_ERROR",
      err?.error?.message ?? `HTTP ${response.status}`,
    );
  }
  return json as T;
}

export async function probeHealth(): Promise<ConnectionState> {
  const { backendUrl, pairingSecret } = await getExtensionConfig();
  try {
    const health = await fetch(`${backendUrl}/api/health`);
    if (!health.ok) {
      return "disconnected";
    }
  } catch {
    return "disconnected";
  }
  if (!pairingSecret) {
    return "needs-pairing";
  }
  try {
    await api("/api/status");
    return "connected";
  } catch (err) {
    if (err instanceof BackendClientError && err.status === 401) {
      return "needs-pairing";
    }
    return "disconnected";
  }
}