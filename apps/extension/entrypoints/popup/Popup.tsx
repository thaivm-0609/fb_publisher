import { useEffect, useState } from "react";
import { api, probeHealth, type ConnectionState } from "../../services/backend-api";

type Dash = {
  larkConnected: boolean;
  metaConnected: boolean;
  pageName: string | null;
  counts: {
    pending: number;
    published: number;
    failed: number;
    unknown: number;
    syncInvalid?: number;
  };
};

export function Popup() {
  const [state, setState] = useState<ConnectionState>("disconnected");
  const [dash, setDash] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const s = await probeHealth();
      setState(s);
      if (s === "connected") {
        try {
          setDash(await api<Dash>("/api/dashboard"));
        } catch (err) {
          setError(err instanceof Error ? err.message : "Lỗi dashboard");
        }
      }
    })();
  }, []);

  return (
    <div className="popup">
      <h1>Facebook Publisher</h1>
      {state === "disconnected" && (
        <p className="badge err">Backend chưa chạy. Mở start-backend.bat.</p>
      )}
      {state === "needs-pairing" && (
        <p className="badge warn">Cần mã ghép cặp. Mở Dashboard để dán pairing.txt.</p>
      )}
      {state === "connected" && <p className="badge ok">Backend đã kết nối</p>}
      {error && <p className="error-banner">{error}</p>}
      {dash && (
        <p className="muted">
          Lark: {dash.larkConnected ? "OK" : "chưa đăng nhập"} · Facebook:{" "}
          {dash.metaConnected ? dash.pageName ?? "OK" : "chưa đăng nhập"}
          <br />
          Pending {dash.counts.pending} · Đã đăng {dash.counts.published} · Lỗi{" "}
          {dash.counts.failed + (dash.counts.syncInvalid ?? 0)}
          {!dash.larkConnected || !dash.metaConnected ? (
            <>
              <br />
              <span>
                File .env chỉ khai báo App ID/Secret. Bấm Mở dashboard → đăng nhập Lark/Facebook.
              </span>
            </>
          ) : null}
        </p>
      )}
      <div className="row">
        <button
          type="button"
          onClick={() => {
            void chrome.runtime.openOptionsPage();
          }}
        >
          Mở dashboard
        </button>
      </div>
    </div>
  );
}