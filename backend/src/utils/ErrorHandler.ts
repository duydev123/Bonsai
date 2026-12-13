import type { NextFunction, Request, Response } from "express";
import { logger } from "./logger.js";

// Lớp lỗi nghiệp vụ có kèm mã HTTP statusCode
export class AppError extends Error {
  public statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;

    Error.captureStackTrace(this, this.constructor);
  }
}

// Middleware xử lý lỗi toàn cục, chuẩn hóa phản hồi JSON cho mọi API
export const GlobalErrorHandler = (
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  logger.error("WEB", `Lỗi API: ${err?.message || err}`);

  if (err?.code === 11000) {
    return res.status(400).json({
      success: false,
      msg: "Email hoặc tên người dùng đã tồn tại",
    });
  }

  return res.status(err?.statusCode || 500).json({
    success: false,
    msg: err?.message || "Lỗi máy chủ nội bộ",
  });
};
