import type { NextFunction, Request, Response } from "express";

// Kiểu hàm xử lý bất đồng bộ cho Express.
type AsyncHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<unknown>;

// Bọc handler để chuyển lỗi bất đồng bộ sang middleware lỗi qua next(error).
export const CatchAsync = (fn: AsyncHandler) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res, next);
    } catch (error) {
      next(error);
    }
  };
};
