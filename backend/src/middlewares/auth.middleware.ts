import type { NextFunction, Request, Response } from "express";
import { VerifyToken } from "../utils/token.js";
import { CatchAsync } from "../utils/CatchAsync.js";
import { AppError } from "../utils/ErrorHandler.js";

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
