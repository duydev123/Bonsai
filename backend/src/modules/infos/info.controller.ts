import type { Request, Response } from "express";
import { CatchAsync } from "../../utils/CatchAsync.js";
import { SendResponse } from "../../utils/SendResponse.js";
import { SaveInfoService, GetLatestInfoService, GetChartHistoryService } from "./info.service.js";
import { ParseChartQuery } from "./info.chart.js";
import type { Info } from "./info.types.js";

// Nhận yêu cầu REST tạo mẫu, gọi service lưu và trả HTTP 201.
export const SaveInfo = CatchAsync(async (req: Request, res: Response) => {
  const data = req.body as Info;
  const saved = await SaveInfoService(data);
  return SendResponse(res, {
    statusCode: 201,
    msg: "Saved telemetry data successfully!",
    data: saved,
  });
});

// Đọc tham số limit, mặc định lấy 20 bản ghi mới nhất.
export const GetLatestInfo = CatchAsync(async (req: Request, res: Response) => {
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
  const data = await GetLatestInfoService(limit);
  return SendResponse(res, {
    statusCode: 200,
    msg: "Fetched telemetry history successfully!",
    data,
  });
});

// Kiểm tra khoảng thời gian, lấy dữ liệu tổng hợp và trả cho biểu đồ.
export const GetChartHistory = CatchAsync(async (req: Request, res: Response) => {
  const data = await GetChartHistoryService(ParseChartQuery(req.query));
  return SendResponse(res, {
    statusCode: 200,
    msg: "Fetched chart history successfully!",
    data,
  });
});

// Tương thích ngược nếu có chỗ gọi GetInfo
export const GetInfo = GetLatestInfo;
