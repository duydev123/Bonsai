import type { NextFunction, Request, Response } from "express";
import { logger } from "./logger.js";

// Gắn mã HTTP cho lỗi nghiệp vụ để middleware dùng khi trả về.
export class AppError extends Error {
  public statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;

    Error.captureStackTrace(this, this.constructor);
  }
}

// Ghi log lỗi API và đưa lỗi về cấu trúc JSON chung.
export const GlobalErrorHandler = (
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  logger.error("WEB", `Lỗi API: ${err?.message || err}`);

  // Mã 11000 của MongoDB được chuyển thành lỗi thông tin tài khoản trùng.
  if (err?.code === 11000) {
    return res.status(400).json({
      success: false,
      msg: "Email hoặc tên người dùng đã tồn tại",
    });
  }

  // Dùng mã lỗi đã khai báo, mặc định trả HTTP 500.
  return res.status(err?.statusCode || 500).json({
    success: false,
    msg: err?.message || "Lỗi máy chủ nội bộ",
  });
};
