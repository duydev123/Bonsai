import infoModel from "./info.model.js";
import type { Info } from "./info.types.js";

export const SaveInfoService = async (data: Info) => {
  return await infoModel.create({
    deviceId: data.deviceId || "garden-01",
    temperature: data.temperature,
    moisture: data.moisture,
  });
};

export const GetLatestInfoService = async (limit: number = 20) => {
  return await infoModel.find().sort({ createdAt: -1 }).limit(limit);
};
