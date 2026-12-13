import { Router } from "express";
import { Auth, Login, Register } from "./user.controller.js";
import { AuthMiddleWare } from "../../middlewares/auth.middleware.js";

// Các route xác thực người dùng dưới /api/users
const UserRoute = Router();

UserRoute.post("/register", Register);
UserRoute.post("/login", Login);
UserRoute.get("/auth", AuthMiddleWare, Auth);

export default UserRoute;
