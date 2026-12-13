import { Router } from "express";
import { GetChartHistory } from "./info.controller.js";
import { AuthMiddleWare } from "../../middlewares/auth.middleware.js";

// Các route lịch sử cảm biến dưới /api/infos (yêu cầu đăng nhập)
const InfoRoute = Router();

InfoRoute.get("/chart", AuthMiddleWare, GetChartHistory);

export default InfoRoute;
