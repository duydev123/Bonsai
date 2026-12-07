import { Router } from "express";

import { Auth ,Login, Register } from "./user.controller.js";
import { AuthMiddleWare } from "../../middlewares/auth.middleware.js";

const UserRoute = Router();

// Đăng ký và đăng nhập nhận dữ liệu qua POST dưới /api/users.
UserRoute.post("/register", Register);
UserRoute.post("/login", Login);
// Kiểm tra phiên qua GET, yêu cầu JWT hợp lệ trước khi chạy Auth.
UserRoute.get("/auth", AuthMiddleWare, Auth);



export default UserRoute;
