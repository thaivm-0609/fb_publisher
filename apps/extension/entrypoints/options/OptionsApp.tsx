import { useCallback, useEffect, useState } from "react";
import type {
  DashboardResponse,
  LogEntry,
  PageRecord,
  PostRecord,
  Settings,
} from "../../types/api";
import {
  api,
  BackendClientError,
  getExtensionConfig,
  probeHealth,
  saveExtensionConfig,
  type ConnectionState,
} from "../../services/backend-api";

type Tab = "dashboard" | "sheet" | "facebook" | "posts" | "settings" | "logs";

function formatUserTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

function logDetailLines(details: string[]): string[] {
  return details
    .flatMap((detail) => detail.split(/\r?\n/))
    .flatMap((line) => line.split(/(?=\sRow \d+ \(page\):)/))
    .map((line) => line.trim())
    .filter(Boolean);
}

function todayLocalDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatPostSchedule(value: string): { time: string; date: string } {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { time: value, date: "" };
  }
  return {
    time: new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date),
    date: new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(date),
  };
}

const POST_FILTERS = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "scheduled_on_facebook", label: "Scheduled" },
  { id: "published", label: "Published" },
  { id: "failed", label: "Fail" },
  { id: "review", label: "Review" },
] as const;

function larkStatusLabel(status: string): string {
  if (status === "published") {
    return "Published";
  }
  if (status === "pending") {
    return "Pending";
  }
  if (status === "scheduled_on_facebook" || status === "submitting") {
    return "Scheduled";
  }
  if (status === "failed") {
    return "Fail";
  }
  if (status === "needs_review" || status === "unknown") {
    return "Review";
  }
  return status;
}

type SyncFailRow = {
  key: string;
  postKey: string;
  title: string | null;
  lastError: string;
};

function parseSyncFailRows(errorMessage: string | null | undefined): SyncFailRow[] {
  if (!errorMessage) {
    return [];
  }
  const lines = errorMessage
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const details =
    lines[0] && /^\d+ row\(s\) failed validation\.?$/.test(lines[0]) ? lines.slice(1) : lines;
  return details.map((line, index) => {
    const match = line.match(/^Row (\d+)(?: \([^)]+\))?: (.*)$/);
    const pageMatch = line.match(/Page '([^']+)'/);
    return {
      key: `sync-fail-${match?.[1] ?? index}`,
      postKey: match ? `Row ${match[1]}` : "—",
      title: pageMatch?.[1] ?? null,
      lastError: match?.[2] ?? line,
    };
  });
}

function larkStatusClass(status: string): string {
  const label = larkStatusLabel(status);
  if (label === "Published") {
    return "status-tag status-published";
  }
  if (label === "Pending") {
    return "status-tag status-pending";
  }
  if (label === "Done content") {
    return "status-tag status-done";
  }
  if (label === "Scheduled") {
    return "status-tag status-scheduled";
  }
  if (label === "Fail") {
    return "status-tag status-fail";
  }
  return "status-tag";
}

export function OptionsApp() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [state, setState] = useState<ConnectionState>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backendUrl, setBackendUrl] = useState("http://127.0.0.1:3789");
  const [pairingSecret, setPairingSecret] = useState("");
  const [dash, setDash] = useState<DashboardResponse | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    const cfg = await getExtensionConfig();
    setBackendUrl(cfg.backendUrl);
    setPairingSecret(cfg.pairingSecret);
    const s = await probeHealth();
    setState(s);
    if (s === "connected") {
      setDash(await api<DashboardResponse>("/api/dashboard"));
    } else {
      setDash(null);
    }
  }, []);

  useEffect(() => {
    void refresh().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Lỗi");
    });
  }, [refresh]);

  async function savePairing() {
    await saveExtensionConfig({ backendUrl, pairingSecret });
    await refresh();
  }

  return (
    <div className="wrap">
      <h1>Facebook Publisher</h1>
      <p className="muted">
        Extension chỉ là bảng điều khiển. Token Lark/Facebook không lưu ở đây.
      </p>
      {state === "disconnected" && (
        <div className="error-banner">Backend chưa chạy. Hãy chạy start-backend.bat.</div>
      )}
      {state === "needs-pairing" && (
        <div className="error-banner">
          Dán mã ghép cặp từ file pairing.txt (thư mục %LOCALAPPDATA%\FacebookPublisher\).
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}

      <div className="card">
        <h2>Ghép cặp backend</h2>
        <label>Địa chỉ backend</label>
        <input value={backendUrl} onChange={(e) => setBackendUrl(e.target.value)} />
        <label>Mã pairing</label>
        <input
          value={pairingSecret}
          onChange={(e) => setPairingSecret(e.target.value)}
          placeholder="dán nội dung pairing.txt"
        />
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" onClick={() => void savePairing()}>
            Lưu và kết nối
          </button>
          <button className="secondary" type="button" onClick={() => void refresh()}>
            Làm mới
          </button>
          <span className={`badge ${state === "connected" ? "ok" : "warn"}`}>{state}</span>
        </div>
      </div>

      <div className="tabs">
        {(
          [
            ["dashboard", "Tổng quan"],
            ["sheet", "Lark Base"],
            ["facebook", "Facebook"],
            ["posts", "Bài viết"],
            ["settings", "Cài đặt"],
            ["logs", "Nhật ký"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            type="button"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {state !== "connected" ? (
        <div className="card muted">Kết nối backend trước để dùng các màn hình còn lại.</div>
      ) : (
        <>
          {tab === "dashboard" && dash && <DashboardPanel dash={dash} />}
          {tab === "sheet" && (
            <SheetPanel
              onError={setError}
              busy={busy}
              setBusy={setBusy}
              onDone={() => void refresh()}
            />
          )}
          {tab === "facebook" && (
            <FacebookPanel
              onError={setError}
              setBusy={setBusy}
              busy={busy}
              onDone={() => void refresh()}
            />
          )}
          {tab === "posts" && <PostsPanel onError={setError} />}
          {tab === "settings" && <SettingsPanel onError={setError} />}
          {tab === "logs" && <LogsPanel />}
        </>
      )}
    </div>
  );
}

function DashboardPanel({ dash }: { dash: DashboardResponse }) {
  return (
    <div className="card">
      <h2>Tổng quan</h2>
      <div className="grid">
        <div className="stat">
          Lark
          <b>{dash.larkConnected ? "Đã nối" : "Chưa"}</b>
        </div>
        <div className="stat">
          Facebook
          <b>{dash.pageName ?? (dash.metaConnected ? "Chưa chọn Page" : "Chưa")}</b>
        </div>
        <div className="stat">
          Pending <b>{dash.counts.pending}</b>
        </div>
        <div className="stat">
          Đã đăng <b>{dash.counts.published}</b>
        </div>
        <div className="stat">
          Lỗi <b>{dash.counts.failed + dash.counts.syncInvalid}</b>
        </div>
        <div className="stat">
          Unknown / review <b>{dash.counts.unknown + dash.counts.needsReview}</b>
        </div>
      </div>
      <p className="muted">
        Sync gần nhất: {formatUserTime(dash.lastSyncedAt)}
        {dash.lastSync
          ? ` · ${dash.lastSync.status} · xử lý ${dash.lastSync.processedRows ?? 0}/${dash.lastSync.totalRows ?? 0} hàng · ${dash.lastSync.invalidRows} lỗi`
          : ""}
        {" · "}
        Publish gần nhất: {formatUserTime(dash.lastPublishedAt)}
      </p>
      <h2>5 bài sắp tới</h2>
      {dash.upcoming.length === 0 ? (
        <p className="muted">Chưa có bài pending.</p>
      ) : (
        <ul>
          {dash.upcoming.map((p) => (
            <li key={p.id}>
              {p.scheduledAt} · {p.title ?? p.postKey} · {p.publishMode}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SheetPanel({
  onError,
  onDone,
  busy,
  setBusy,
}: {
  onError: (s: string | null) => void;
  onDone: () => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
}) {
  const [url, setUrl] = useState("");
  const [sheetName, setSheetName] = useState("FB Page");
  const [viewName, setViewName] = useState("Content Master");
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh");
  const [result, setResult] = useState<string>("");
  const isBaseUrl = /\/(wiki|base)\//i.test(url);

  async function connect() {
    onError(null);
    setBusy(true);
    try {
      await api("/api/sheets/connect", {
        method: "POST",
        body: JSON.stringify({
          spreadsheetUrl: url,
          sheetName,
          viewName: isBaseUrl ? viewName : undefined,
          timezone,
        }),
      });
      setResult(isBaseUrl ? "Đã kết nối Lark Base." : "Đã kết nối spreadsheet.");
      onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setBusy(false);
    }
  }

  async function startLark() {
    setBusy(true);
    onError(null);
    try {
      const res = await api<{ authorizationUrl: string }>("/api/auth/lark/start", {
        method: "POST",
        body: "{}",
      });
      await chrome.tabs.create({ url: res.authorizationUrl });
      setResult("Đã mở Lark. Sau khi cấp quyền, bấm Đồng bộ.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setBusy(true);
    onError(null);
    try {
      const res = await api<{
        status: string;
        processedRows: number;
        invalidRows: number;
        errorMessage: string | null;
        rowErrors: Array<{ row: number; field?: string; message: string }>;
      }>("/api/sheets/sync", { method: "POST", body: "{}" });
      const details =
        res.rowErrors.length > 0
          ? `\n${res.rowErrors
              .map((err) => `Hàng ${err.row}${err.field ? ` (${err.field})` : ""}: ${err.message}`)
              .join("\n")}`
          : res.errorMessage
            ? `\n${res.errorMessage}`
            : "";
      setResult(
        `Sync ${res.status}. Xử lý ${res.processedRows} hàng, lỗi ${res.invalidRows}.${details}`,
      );
      onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Lark Base / Sheet</h2>
      <p className="muted">
        Dán URL Wiki Base, chọn bảng FB Page và view Content Master. Vẫn hỗ trợ URL /sheets/.
      </p>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void startLark()}>
          Kết nối Lark
        </button>
      </div>
      <label>URL Lark Wiki / Base / Sheet</label>
      <input
        value={url}
        onChange={(e) => {
          const next = e.target.value;
          setUrl(next);
          if (/\/(wiki|base)\//i.test(next)) {
            setSheetName((current) =>
              current === "Content Calendar" || current === "" ? "FB Page" : current,
            );
            setViewName((current) => (current === "" ? "Content Master" : current));
          } else if (/\/sheets\//i.test(next)) {
            setSheetName((current) =>
              current === "FB Page" || current === "" ? "Content Calendar" : current,
            );
          }
        }}
        placeholder="https://….larksuite.com/wiki/…?table=tbl…&view=vew…"
      />
      <label>{isBaseUrl || url === "" ? "Tên bảng" : "Tên tab"}</label>
      <input value={sheetName} onChange={(e) => setSheetName(e.target.value)} />
      {(isBaseUrl || url === "") && (
        <>
          <label>Tên view</label>
          <input value={viewName} onChange={(e) => setViewName(e.target.value)} />
        </>
      )}
      <label>Timezone</label>
      <input value={timezone} onChange={(e) => setTimezone(e.target.value)} />
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" disabled={busy} onClick={() => void connect()}>
          Kết nối / kiểm tra
        </button>
        <button className="secondary" type="button" disabled={busy} onClick={() => void syncNow()}>
          Đồng bộ ngay
        </button>
      </div>
      {result && <p className="muted preview">{result}</p>}
    </div>
  );
}

function FacebookPanel({
  onError,
  onDone,
  busy,
  setBusy,
}: {
  onError: (s: string | null) => void;
  onDone: () => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
}) {
  const [status, setStatus] = useState<{
    connected: boolean;
    accountId: string | null;
    scopes: string[];
    expiresAt: string | null;
    graphApiVersion: string;
  } | null>(null);
  const [pages, setPages] = useState<{
    selected: PageRecord | null;
    accessible: Array<{ facebookPageId: string; pageName: string; tasks: string[] }>;
  } | null>(null);

  const load = useCallback(async () => {
    setStatus(await api("/api/auth/meta/status"));
    setPages(await api("/api/pages"));
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => onError(err instanceof Error ? err.message : "Lỗi"));
  }, [load, onError]);

  async function connectFb() {
    setBusy(true);
    try {
      const res = await api<{ authorizationUrl: string }>("/api/auth/meta/start", {
        method: "POST",
        body: "{}",
      });
      await chrome.tabs.create({ url: res.authorizationUrl });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Facebook Page</h2>
      <p className="muted">
        Tài khoản: {status?.connected ? status.accountId : "chưa nối"} · Graph{" "}
        {status?.graphApiVersion ?? "—"}
      </p>
      <p className="muted">Quyền: {status?.scopes.join(", ") || "—"} (không hiện token)</p>
      <p className="muted">
        Token hết hạn (metadata): {status?.expiresAt ?? "không công bố giá trị token"}
      </p>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void connectFb()}>
          Kết nối / cấp lại quyền Facebook
        </button>
        <button
          className="danger"
          type="button"
          disabled={busy}
          onClick={() => {
            void api("/api/auth/meta/disconnect", { method: "POST", body: "{}" }).then(onDone);
          }}
        >
          Ngắt kết nối
        </button>
        <button className="secondary" type="button" onClick={() => void load()}>
          Tải lại danh sách Page
        </button>
      </div>
      <p>
        Page đang chọn: <b>{pages?.selected?.pageName ?? "chưa chọn"}</b>
      </p>
      {(pages?.accessible.length ?? 0) === 0 ? (
        <p className="muted">Chưa có Page. Nối Facebook rồi bấm tải lại.</p>
      ) : (
        <ul>
          {pages!.accessible.map((p) => (
            <li key={p.facebookPageId}>
              {p.pageName}{" "}
              <button
                type="button"
                onClick={() => {
                  void api("/api/pages/select", {
                    method: "POST",
                    body: JSON.stringify({ facebookPageId: p.facebookPageId }),
                  }).then(() => {
                    onDone();
                    return load();
                  });
                }}
              >
                Chọn
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PostsPanel({ onError }: { onError: (s: string | null) => void }) {
  const [filter, setFilter] = useState("all");
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [syncFails, setSyncFails] = useState<SyncFailRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    onError(null);
    try {
      const q = filter === "all" ? "" : `?status=${encodeURIComponent(filter)}`;
      const includeSyncFails = filter === "all" || filter === "failed";
      const [list, dash] = await Promise.all([
        api<PostRecord[]>(`/api/posts${q}`),
        includeSyncFails ? api<DashboardResponse>("/api/dashboard") : Promise.resolve(null),
      ]);
      setPosts(list);
      setSyncFails(includeSyncFails ? parseSyncFailRows(dash?.lastSync?.errorMessage) : []);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setLoading(false);
    }
  }, [filter, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: number, action: "publish" | "cancel") {
    try {
      await api(`/api/posts/${id}/${action}`, { method: "POST", body: "{}" });
      await load();
    } catch (err) {
      onError(err instanceof BackendClientError ? err.message : "Lỗi");
    }
  }

  const showErrorColumn =
    filter === "failed" ||
    syncFails.length > 0 ||
    posts.some((p) => Boolean(p.lastError) || p.status === "failed");
  const tableColSpan = showErrorColumn ? 9 : 8;
  const isEmpty = posts.length === 0 && syncFails.length === 0;

  return (
    <div className="card">
      <h2>Bài viết</h2>
      <div className="row">
        {POST_FILTERS.map((item) => (
          <button
            key={item.id}
            className={filter === item.id ? "" : "secondary"}
            type="button"
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {loading && <p className="muted">Đang tải…</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Content ID</th>
              <th>Text</th>
              <th>Page Name</th>
              <th>Media File</th>
              <th>Publish At</th>
              <th>Status</th>
              <th>Mode</th>
              {showErrorColumn && <th>Errors</th>}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {!loading && isEmpty && (
              <tr>
                <td className="muted" colSpan={tableColSpan}>
                  Không có bài.
                </td>
              </tr>
            )}
            {syncFails.map((row) => (
              <tr key={row.key}>
                <td className="post-id">{row.postKey}</td>
                <td className="preview">—</td>
                <td>{row.title ?? "—"}</td>
                <td>—</td>
                <td className="post-time">
                  <b>—</b>
                </td>
                <td>
                  <span className={larkStatusClass("failed")}>{larkStatusLabel("failed")}</span>
                </td>
                <td>—</td>
                {showErrorColumn && <td className="preview post-error">{row.lastError}</td>}
                <td></td>
              </tr>
            ))}
            {posts.map((p) => {
              const schedule = formatPostSchedule(p.scheduledAt);
              return (
                <tr key={p.id}>
                  <td className="post-id">{p.postKey}</td>
                  <td className="preview">{p.content.slice(0, 120)}</td>
                  <td>{p.title ?? "—"}</td>
                  <td>
                    {p.imageUrl?.startsWith("lark-media:") ? (
                      "Lark"
                    ) : p.imageUrl && /\.(mp4|mov|avi|mkv|webm|m4v)(\?|$)/i.test(p.imageUrl) ? (
                      "Video"
                    ) : p.imageUrl ? (
                      <img className="thumb" src={p.imageUrl} alt="" />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="post-time">
                    <b>{schedule.time}</b>
                    {schedule.date && <span>{schedule.date}</span>}
                  </td>
                  <td>
                    <span className={larkStatusClass(p.status)}>{larkStatusLabel(p.status)}</span>
                  </td>
                  <td>{p.publishMode}</td>
                  {showErrorColumn && <td className="preview post-error">{p.lastError ?? ""}</td>}
                  <td>
                    {(p.status === "pending" || p.status === "failed") && (
                      <button type="button" onClick={() => void act(p.id, "publish")}>
                        Đăng ngay
                      </button>
                    )}
                    {p.status === "pending" && (
                      <button className="secondary" type="button" onClick={() => void act(p.id, "cancel")}>
                        Hủy
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SettingsPanel({ onError }: { onError: (s: string | null) => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    void api<Settings>("/api/settings")
      .then(setSettings)
      .catch((err: unknown) => onError(err instanceof Error ? err.message : "Lỗi"));
  }, [onError]);

  if (!settings) {
    return <div className="card muted">Đang tải cài đặt…</div>;
  }

  return (
    <div className="card">
      <h2>Cài đặt</h2>
      <label>Chu kỳ sync Lark (ms)</label>
      <input
        type="number"
        value={settings.sheetSyncIntervalMs}
        onChange={(e) =>
          setSettings({ ...settings, sheetSyncIntervalMs: Number(e.target.value) })
        }
      />
      <label>Chu kỳ scheduler (ms)</label>
      <input
        type="number"
        value={settings.schedulerIntervalMs}
        onChange={(e) =>
          setSettings({ ...settings, schedulerIntervalMs: Number(e.target.value) })
        }
      />
      <label>Timezone mặc định</label>
      <input
        value={settings.defaultTimezone}
        onChange={(e) => setSettings({ ...settings, defaultTimezone: e.target.value })}
      />
      <label>Chế độ đăng mặc định</label>
      <select
        value={settings.defaultPublishMode}
        onChange={(e) =>
          setSettings({
            ...settings,
            defaultPublishMode: e.target.value as "local" | "facebook",
          })
        }
      >
        <option value="local">local (máy này đăng)</option>
        <option value="facebook">facebook (chưa hỗ trợ lịch Meta)</option>
      </select>
      <label>Trễ tối đa (phút)</label>
      <input
        type="number"
        value={settings.maxLocalLatenessMinutes}
        onChange={(e) =>
          setSettings({ ...settings, maxLocalLatenessMinutes: Number(e.target.value) })
        }
      />
      <p className="muted">
        Chạy backend khi đăng nhập Windows: dùng Task Scheduler (Milestone 7). Hiện chạy
        start-backend.bat.
      </p>
      <button
        type="button"
        onClick={() => {
          void api("/api/settings", {
            method: "PATCH",
            body: JSON.stringify(settings),
          })
            .then(() => setMsg("Đã lưu. Khởi động lại backend nếu đổi chu kỳ worker."))
            .catch((err: unknown) => onError(err instanceof Error ? err.message : "Lỗi"));
        }}
      >
        Lưu
      </button>
      {msg && <p className="muted">{msg}</p>}
    </div>
  );
}

function LogsPanel() {
  const [date, setDate] = useState(todayLocalDate);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api<LogEntry[]>(`/api/logs?date=${encodeURIComponent(date)}`)
      .then((rows) => {
        if (!cancelled) {
          setLogs(rows);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLogs([]);
          setError(err instanceof Error ? err.message : "Không tải được nhật ký.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [date]);

  return (
    <div className="card">
      <h2>Nhật ký</h2>
      <div className="log-filter">
        <label htmlFor="log-date">Ngày</label>
        <input
          id="log-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value || todayLocalDate())}
        />
      </div>
      {error && <div className="error-banner">{error}</div>}
      {loading && <p className="muted">Đang tải…</p>}
      {!loading && logs.length === 0 && <p className="muted">Không có nhật ký ngày này.</p>}
      {!loading && logs.length > 0 && (
        <div className="log-list">
          {logs.map((entry) => {
            const lines = logDetailLines(entry.details);
            return (
              <details key={entry.id} className="log-item">
                <summary>
                  <span className="muted">{formatUserTime(entry.at)}</span>{" "}
                  <span
                    className={`badge ${
                      entry.status === "success" ? "ok" : entry.status === "partial" ? "warn" : "err"
                    }`}
                  >
                    {entry.status}
                  </span>{" "}
                  {entry.message}
                </summary>
                {lines.length === 0 ? (
                  <p className="muted">Không có chi tiết thêm.</p>
                ) : (
                  <ul className="log-details">
                    {lines.map((line, i) => (
                      <li key={`${entry.id}-${i}`}>{line}</li>
                    ))}
                  </ul>
                )}
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}