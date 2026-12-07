import React, { useState } from "react";
import toast from "react-hot-toast";
import { useAuthStore } from "../store/auth.store";

// Kiểm tra định dạng email tại trình duyệt trước khi gọi API.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Dùng chung một biểu mẫu cho đăng nhập và đăng ký.
const Login: React.FC = () => {
  const { login, register } = useAuthStore();

  // Lưu chế độ biểu mẫu, nội dung nhập và trạng thái hiện mật khẩu.
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Xử lý submit bằng React để kiểm tra dữ liệu và chuyển cho store.
  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();

    // Cắt khoảng trắng ngoài tên và email, giữ nguyên mật khẩu.
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

    // Khi đăng ký, kiểm tra độ dài tên người dùng.
    if (isRegister) {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 30) {
        toast.error("Tên người dùng phải từ 3 đến 30 ký tự");
        return;
      }
    }

    // Kiểm tra định dạng và giới hạn độ dài email.
    if (!trimmedEmail || trimmedEmail.length > 100 || !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Email không đúng định dạng");
      return;
    }

    // Kiểm tra độ dài mật khẩu trước khi gửi.
    if (password.length < 6 || password.length > 50) {
      toast.error("Mật khẩu phải từ 6 đến 50 ký tự");
      return;
    }

    // Đăng ký gửi thêm tên người dùng. Đăng nhập chỉ gửi email và mật khẩu.
    if (isRegister) {
      await register({ username: trimmedUsername, email: trimmedEmail, password });
    } else {
      await login({ email: trimmedEmail, password });
    }
  };

  return (
    <div className="min-h-screen w-full canvas-bg flex items-center justify-center px-6 py-10">
      <div className="card-shadow-static relative overflow-hidden rounded-3xl px-8 sm:px-10 py-9 sm:py-11 w-full max-w-110">
        <div className="pointer-events-none absolute -top-14 -right-14 w-36 h-36 rounded-full bg-[#E69079]/18 blur-2xl" />

        <div className="relative text-center mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-neutral-950 tracking-tight">
            {isRegister ? "Đăng ký" : "Đăng nhập"}
          </h1>
          <div className="h-[2.5px] w-14 mx-auto mt-3 rounded-full bg-linear-to-r from-[#C85F45] to-[#E69079]" />
        </div>

        {/* Biểu mẫu dùng kiểm tra của handleSubmit và chỉ mở trường tên khi đăng ký. */}
        <form onSubmit={handleSubmit} noValidate className="relative flex flex-col gap-5">
          {isRegister && (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="auth-username"
                className="text-sm font-semibold text-neutral-800"
              >
                Tên người dùng:
              </label>
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập tên người dùng (3–30 ký tự)"
                autoComplete="username"
                minLength={3}
                maxLength={30}
                className="w-full px-4 py-3 rounded-xl bg-[#FAF7F5] border border-neutral-300/80 inset-well text-[15px] text-neutral-900 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:border-[#C85F45] focus:ring-2 focus:ring-[#E69079]/30 transition-all"
                required
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="auth-email"
              className="text-sm font-semibold text-neutral-800"
            >
              Email:
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Nhập email (vd: ten@gmail.com)"
              autoComplete="email"
              maxLength={100}
              className="w-full px-4 py-3 rounded-xl bg-[#FAF7F5] border border-neutral-300/80 inset-well text-[15px] text-neutral-900 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:border-[#C85F45] focus:ring-2 focus:ring-[#E69079]/30 transition-all"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="auth-password"
              className="text-sm font-semibold text-neutral-800"
            >
              Mật khẩu:
            </label>
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu (6–50 ký tự)"
              autoComplete={isRegister ? "new-password" : "current-password"}
              minLength={6}
              maxLength={50}
              className="w-full px-4 py-3 rounded-xl bg-[#FAF7F5] border border-neutral-300/80 inset-well text-[15px] text-neutral-900 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:border-[#C85F45] focus:ring-2 focus:ring-[#E69079]/30 transition-all"
              required
            />
          </div>

          {/* Checkbox đổi kiểu hiển thị mật khẩu, giữ nguyên giá trị đã nhập. */}
          <label className="inline-flex items-center gap-2 text-sm font-medium text-neutral-700 cursor-pointer select-none w-fit -mt-1">
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(e) => setShowPassword(e.target.checked)}
              className="w-4 h-4 rounded border-neutral-300 accent-[#C85F45] cursor-pointer"
            />
            <span>Hiện mật khẩu</span>
          </label>

          <button
            type="submit"
            className="mt-1 w-full py-3.5 px-4 rounded-xl bg-[#C85F45] hover:bg-[#B45038] text-white text-[15px] font-semibold tracking-wider uppercase shadow-[0_8px_18px_-4px_rgba(180,80,56,0.45),inset_0_1px_0_rgba(255,255,255,0.25)] active:scale-[0.98] transition-all cursor-pointer"
          >
            {isRegister ? "Đăng ký" : "Đăng nhập"}
          </button>
        </form>

        {/* Nút đổi giữa biểu mẫu đăng ký và đăng nhập. */}
        <div className="relative mt-7 pt-5 border-t border-neutral-200/80 text-center text-sm text-neutral-600">
          {isRegister ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
          <button
            type="button"
            onClick={() => setIsRegister((prev) => !prev)}
            className="font-semibold text-[#C85F45] hover:text-[#A9462F] hover:underline transition-colors cursor-pointer"
          >
            {isRegister ? "Đăng nhập" : "Đăng ký"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Login;
