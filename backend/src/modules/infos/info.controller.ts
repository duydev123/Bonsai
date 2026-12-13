import type { Request, Response } from "express";
import { CatchAsync, SendResponse } from "../../utils/index.js";
import { GetChartHistoryService } from "./info.service.js";

// Trả về dữ liệu lịch sử biểu đồ 30 phút gần nhất cho frontend
export const GetChartHistory = CatchAsync(async (_req: Request, res: Response) => {
  const data = await GetChartHistoryService();
  return SendResponse(res, {
    statusCode: 200,
    msg: "Lấy lịch sử biểu đồ thành công!",
    data,
  });
});
