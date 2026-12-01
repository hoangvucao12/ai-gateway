export function LoginPage() {
  return (
    <section className="card stack" aria-labelledby="login-heading">
      <h2 id="login-heading">Đăng nhập chủ sở hữu Pilot</h2>
      <p>
        Đăng ký hoặc đăng nhập bằng tài khoản GitHub (&gt;30 ngày, email chính đã xác minh).
        Phiên web có hạn 24 giờ từ lúc cấp.
      </p>
      <div className="row">
        <a className="btn" href="/api/auth/github/start">
          Đăng nhập với GitHub
        </a>
      </div>
    </section>
  );
}
