import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import Home from "./pages/Home";
import Login from "./pages/Login";
import { useAuthStore } from "./store/auth.store";

// Điều hướng các trang theo trạng thái đăng nhập trong store.
const App = () => {
  const { token, checkAuth } = useAuthStore();

  // Kiểm tra JWT đã lưu khi ứng dụng được mở.
  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <div className="min-h-screen w-full">
      {/* Hiển thị thông báo thao tác đăng nhập, đăng ký và đăng xuất. */}
      <Toaster position="top-right" />
      <Routes>
        {/* Route trang chủ yêu cầu có token. Route đăng nhập chuyển về trang chủ khi có phiên. */}
        <Route
          path="/"
          element={token ? <Home /> : <Navigate to="/login" replace />}
        />
        <Route
          path="/login"
          element={token ? <Navigate to="/" replace /> : <Login />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
};

export default App;
