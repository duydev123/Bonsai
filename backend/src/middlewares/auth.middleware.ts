import type { NextFunction, Request, Response } from "express";
import { AppError, CatchAsync, VerifyToken } from "../utils/index.js";

// Middleware xác thực JWT từ header Authorization (Bearer) và gắn req.user
export const AuthMiddleWare = CatchAsync(
  async (req: Request, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AppError("Thiếu token xác thực, vui lòng đăng nhập lại", 401);
    }

    const token = authHeader.split(" ")[1];
    if (!token) {
      throw new AppError("Token không hợp lệ", 401);
    }

    const decoded = VerifyToken(token);
    if (!decoded) {
      throw new AppError("Token hết hạn hoặc không hợp lệ", 401);
    }

    req.user = decoded;
    next();
  },
);
