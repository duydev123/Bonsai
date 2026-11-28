import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/auth.store";

const Login: React.FC = () => {
  const navigate = useNavigate();
  const { login, register } = useAuthStore();

  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const ok = isRegister
      ? await register({ username, email, password })
      : await login({ email, password });

    if (ok) navigate("/");
  };

  return (
    <div className="min-h-screen card-shadow w-full bg-[#E69079] flex items-center justify-center px-6 py-10">
      <div className="card-shadow-static bg-white rounded-2xl px-8 sm:px-10 py-9 sm:py-11 w-full max-w-110">
        <h1 className="text-2xl sm:text-3xl font-medium text-neutral-700 text-center mb-8">
          {isRegister ? "Đăng ký" : "Đăng nhập"}
        </h1>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {isRegister && (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="auth-username"
                className="text-sm font-medium text-neutral-700"
              >
                Tên người dùng:
              </label>
              <input
                id="auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nhập tên người dùng"
                autoComplete="username"
                className="w-full px-4 py-3 rounded-lg border border-neutral-200 text-sm text-neutral-800 placeholder:text-neutral-400 focus:outline-none focus:border-[#C85F45] focus:ring-2 focus:ring-[#E69079]/30 transition-all"
                required
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="auth-email"
              className="text-sm font-medium text-neutral-700"
            >
              Email:
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Nhập email"
              autoComplete="email"
              className="w-full px-4 py-3 rounded-lg border border-neutral-200 text-sm text-neutral-800 placeholder:text-neutral-400 focus:outline-none focus:border-[#C85F45] focus:ring-2 focus:ring-[#E69079]/30 transition-all"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="auth-password"
              className="text-sm font-medium text-neutral-700"
            >
              Mật khẩu:
            </label>
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                isRegister ? "Nhập mật khẩu (tối thiểu 6 ký tự)" : "Nhập mật khẩu"
              }
              autoComplete={isRegister ? "new-password" : "current-password"}
              minLength={isRegister ? 6 : undefined}
              className="w-full px-4 py-3 rounded-lg border border-neutral-200 text-sm text-neutral-800 placeholder:text-neutral-400 focus:outline-none focus:border-[#C85F45] focus:ring-2 focus:ring-[#E69079]/30 transition-all"
              required
            />
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-neutral-600 cursor-pointer select-none w-fit -mt-1">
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
            className="mt-1 w-full py-3.5 px-4 rounded-lg bg-[#C85F45] hover:bg-[#B45038] text-white text-sm font-semibold tracking-wider uppercase transition-colors cursor-pointer"
          >
            {isRegister ? "Đăng ký" : "Đăng nhập"}
          </button>
        </form>

        <div className="mt-7 text-center text-sm text-neutral-600">
          {isRegister ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
          <button
            type="button"
            onClick={() => setIsRegister((prev) => !prev)}
            className="font-medium text-[#C85F45] hover:text-[#A9462F] hover:underline transition-colors cursor-pointer"
          >
            {isRegister ? "Đăng nhập" : "Đăng ký"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Login;
