import { useState, type FormEvent } from "react";

export function RecoveryRequestForm() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/auth/recovery/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.status === 202) {
        setStatusMessage(
          "Nếu địa chỉ khớp với email đã xác minh lúc đăng ký và còn hạn mức, liên kết khôi phục sẽ được gửi tới hộp thư đó.",
        );
        return;
      }
      if (res.status === 429) {
        setErrorMessage("Vượt giới hạn yêu cầu từ địa chỉ mạng. Vui lòng thử lại sau.");
        return;
      }
      setErrorMessage("Yêu cầu không hợp lệ hoặc dịch vụ tạm bận.");
    } catch {
      setErrorMessage("Không kết nối được tới máy chủ.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="recovery-request-heading">
      <h2 id="recovery-request-heading">Khôi phục quyền owner</h2>
      <p>
        Nhập email đã xác minh lúc đăng ký. Mọi phiên web cũ sẽ bị thu hồi khi bạn xác nhận liên kết.
      </p>
      <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
        <label>
          Email khôi phục
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@example.com"
          />
        </label>
        <div className="row">
          <button type="submit" className="secondary" disabled={submitting}>
            {submitting ? "Đang gửi..." : "Gửi liên kết khôi phục"}
          </button>
        </div>
      </form>
      {statusMessage ? (
        <div className="notice" role="status">
          {statusMessage}
        </div>
      ) : null}
      {errorMessage ? (
        <div className="notice error" role="alert">
          {errorMessage}
        </div>
      ) : null}
    </section>
  );
}

interface RecoveryConfirmPageProps {
  proof: string;
  onRecovered: () => void;
}

export function RecoveryConfirmPage({
  proof,
  onRecovered,
}: RecoveryConfirmPageProps) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleConfirm() {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/auth/recovery/confirm", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proof }),
      });
      if (res.status === 200) {
        window.history.replaceState({}, "", "/");
        onRecovered();
        return;
      }
      if (res.status === 503) {
        setErrorMessage(
          "Bằng chứng đã tiêu thụ và phiên cũ đã bị khóa, đang chờ xác nhận journal. Sau khi hệ thống đối soát xong, vui lòng xin liên kết mới.",
        );
        return;
      }
      setErrorMessage(
        "Liên kết khôi phục không hợp lệ, đã dùng hoặc đã hết hạn. Vui lòng xin liên kết mới.",
      );
    } catch {
      setErrorMessage("Không kết nối được tới máy chủ.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="recovery-confirm-heading">
      <h2 id="recovery-confirm-heading">Xác nhận khôi phục phiên</h2>
      <p>
        Nhấn nút bên dưới để thu hồi toàn bộ phiên cũ và cấp phiên quản trị mới cho tenant của bạn.
      </p>
      {errorMessage ? (
        <div className="notice error" role="alert">
          {errorMessage}
        </div>
      ) : null}
      <div className="row">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleConfirm()}
        >
          {submitting ? "Đang xác nhận..." : "Xác nhận khôi phục"}
        </button>
        <a className="btn secondary" href="/">
          Về trang chủ
        </a>
      </div>
    </section>
  );
}
