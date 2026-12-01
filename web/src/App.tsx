import { useEffect, useState } from "react";
import { LoginPage } from "./pages/Login";
import { RecoveryConfirmPage, RecoveryRequestForm } from "./pages/Recovery";
import { SessionInfo, SessionPage } from "./pages/Session";

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isRecoveryRoute = window.location.pathname === "/recovery";
  const recoveryProof =
    new URLSearchParams(window.location.search).get("proof") ?? "";

  async function refreshSession() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/session", { credentials: "include" });
      if (res.status === 200) {
        const data = (await res.json()) as SessionInfo;
        setSession(data);
      } else if (res.status === 401) {
        setSession(null);
      } else {
        setSession(null);
        setError("Dịch vụ tạm chưa sẵn sàng. Vui lòng thử lại.");
      }
    } catch {
      setSession(null);
      setError("Không kết nối được tới máy chủ Rouca.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isRecoveryRoute) {
      setLoading(false);
      return;
    }
    void refreshSession();
  }, [isRecoveryRoute]);

  return (
    <main className="shell">
      <header className="topbar">
        <h1>Rouca</h1>
        <span className="badge">Pilot BYOK</span>
      </header>

      {error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : null}

      {isRecoveryRoute ? (
        <RecoveryConfirmPage
          proof={recoveryProof}
          onRecovered={() => void refreshSession()}
        />
      ) : loading ? (
        <section className="card">
          <p>Đang kiểm tra phiên đăng nhập...</p>
        </section>
      ) : session ? (
        <SessionPage
          session={session}
          onRevoked={(message) => {
            setSession(null);
            setError(message ?? null);
          }}
        />
      ) : (
        <>
          <LoginPage />
          <RecoveryRequestForm />
        </>
      )}
    </main>
  );
}
