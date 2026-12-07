import type { Response } from "express";

// Dữ liệu cho một phản hồi API thành công.
interface ResponseData<T> {
  statusCode?: number;
  msg: string;
  data?: T;
}

// Trả status mặc định 200 và JSON gồm success, msg, data.
export const SendResponse = <T>(res: Response, result: ResponseData<T>) => {
  return res.status(result.statusCode || 200).json({
    success: true,
    msg: result.msg,
    data: result.data ?? null,
  });
};
