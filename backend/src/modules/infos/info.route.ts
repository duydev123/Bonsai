import { Router } from "express";
import { GetLatestInfo, SaveInfo, GetInfo, GetChartHistory } from "./info.controller.js";
import { AuthMiddleWare } from "../../middlewares/auth.middleware.js";

const InfoRoute = Router();

InfoRoute.get("/chart", AuthMiddleWare, GetChartHistory);
InfoRoute.get("/", GetInfo);
InfoRoute.get("/history", GetLatestInfo);
InfoRoute.post("/", SaveInfo);

export default InfoRoute;
