import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Sprout, LayoutDashboard, LogIn } from "lucide-react";

const Navbar: React.FC = () => {
  const location = useLocation();
  const isHome = location.pathname === "/";
  const isLogin = location.pathname === "/login";

  return (
    <header className="w-full px-6 md:px-12 pt-6">
      <nav className="navbar-shadow bg-white rounded-2xl px-5 md:px-7 py-3.5 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex items-center gap-3 text-neutral-800 hover:opacity-85 transition-opacity"
        >
          <div className="w-9 h-9 rounded-xl bg-neutral-100 flex items-center justify-center text-emerald-700">
            <Sprout className="w-5 h-5" />
          </div>
          <span className="font-semibold text-base md:text-lg tracking-tight">
            Smart Garden
          </span>
        </Link>

      </nav>
    </header>
  );
};

export default Navbar;
