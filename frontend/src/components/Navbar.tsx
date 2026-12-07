import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sprout, LogOut, User } from "lucide-react";
import { useAuthStore } from "../store/auth.store";

// Thanh điều hướng trên trang quản lý, lấy tên tài khoản và thao tác đăng xuất từ store.
const Navbar: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();

  // Xóa phiên qua store rồi điều hướng về trang đăng nhập.
  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <header className="w-full max-w-7xl mx-auto px-6 md:px-12 pt-6">
      <nav className="navbar-shadow rounded-2xl px-5 md:px-6 py-3.5 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex items-center gap-3 text-neutral-800 hover:opacity-85 transition-opacity"
        >
          <div className="w-10 h-10 rounded-xl bg-linear-to-br from-emerald-50 to-emerald-100/80 border border-emerald-200/70 shadow-xs flex items-center justify-center text-emerald-700">
            <Sprout className="w-5 h-5" />
          </div>
          <span className="font-semibold text-lg md:text-xl tracking-tight">
            Smart Garden
          </span>
        </Link>

        {/* Chỉ hiển thị tên và nút đăng xuất khi store có tài khoản. */}
        {user && (
          <div className="flex items-center gap-2.5">
            <div className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-neutral-100/80 border border-neutral-200/60 inset-well text-sm md:text-[15px] font-medium text-neutral-700">
              <User className="w-4 h-4 text-neutral-500" />
              <span>{user.username}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-neutral-200/90 shadow-xs text-sm md:text-[15px] font-medium text-neutral-700 hover:bg-neutral-50 hover:border-neutral-300 active:scale-[0.98] transition-all cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Đăng xuất</span>
            </button>
          </div>
        )}
      </nav>
    </header>
  );
};

export default Navbar;
