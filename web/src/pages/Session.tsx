import { useState } from "react";

export interface SessionInfo {
  ownerId: string;
  tenantId: string;
  csrfToken: string;
}

interface SessionPageProps {
  session: SessionInfo;
  onRevoked: (message?: string) => void;
}

export function SessionPage({ session, onRevoked }: SessionPageProps) {
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleConfirmRevoke() {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/session/revoke-all", {
        method: "POST",
        credentials: "include",
        headers: {
          "X-CSRF-Token": session.csrfToken,
        },
      });
      if (res.status === 204) {
        onRevoked();
        return;
      }
      if (res.status === 401) {
        onRevoked();
        return;
      }
      if (res.status === 503) {
        const { code } = await res.json();
        if (code === "journal_pending") {
          onRevoked(
            "Phiên đã bị khóa. Vui lòng đăng nhập lại sau khi hệ thống đối soát xong.",
          );
          return;
        }
      }
      setErrorMsg("Không thể thu hồi phiên. Vui lòng thử lại.");
    } catch {
      setErrorMsg("Lỗi kết nối khi thu hồi phiên.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="session-heading">
      <h2 id="session-heading">Phiên owner hiện hành</h2>
      <div>
        <strong>Tenant:</strong>{" "}
        <span className="mono" data-testid="tenant-id">
          {session.tenantId}
        </span>
      </div>
      <div>
        <strong>Owner:</strong>{" "}
        <span className="mono" data-testid="owner-id">
          {session.ownerId}
        </span>
      </div>

      {errorMsg ? (
        <div className="notice warn" role="alert">
          {errorMsg}
        </div>
      ) : null}

      {!confirming ? (
        <div className="row">
          <button
            type="button"
            className="danger"
            onClick={() => setConfirming(true)}
          >
            Đăng xuất tất cả
          </button>
        </div>
      ) : (
        <div
          className="notice warn stack"
          role="region"
          aria-label="Xác nhận thu hồi"
        >
          <p style={{ margin: 0 }}>
            Thao tác này thu hồi ngay toàn bộ phiên web hiện hành trên mọi trình
            duyệt.
          </p>
          <div className="row">
            <button
              type="button"
              className="danger"
              disabled={submitting}
              onClick={() => void handleConfirmRevoke()}
            >
              {submitting ? "Đang thu hồi..." : "Xác nhận thu hồi"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={submitting}
              onClick={() => setConfirming(false)}
            >
              Hủy
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
