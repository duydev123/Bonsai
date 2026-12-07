import { Router } from "express";
import { GetLatestInfo, SaveInfo, GetInfo, GetChartHistory } from "./info.controller.js";
import { AuthMiddleWare } from "../../middlewares/auth.middleware.js";

const InfoRoute = Router();

// API biểu đồ yêu cầu JWT trước khi truy vấn dữ liệu.
InfoRoute.get("/chart", AuthMiddleWare, GetChartHistory);
// GET / và GET /history trả danh sách số đo gần nhất dưới tiền tố /api/infos.
InfoRoute.get("/", GetInfo);
InfoRoute.get("/history", GetLatestInfo);
// POST / lưu một bản ghi do HTTP client gửi lên.
InfoRoute.post("/", SaveInfo);

export default InfoRoute;
