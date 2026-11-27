import { Router } from "express";
import { GetLatestInfo, SaveInfo, GetInfo } from "./info.controller.js";

const InfoRoute = Router();

InfoRoute.get("/", GetInfo);
InfoRoute.get("/history", GetLatestInfo);
InfoRoute.post("/", SaveInfo);

export default InfoRoute;
