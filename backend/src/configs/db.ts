import mongoose from "mongoose";
import { logger } from "../utils/logger.js";

// Kết nối MongoDB theo biến môi trường MONGO_URL
export const ConnectToMongoDB = async () => {
  const MONGO_URL = process.env.MONGO_URL;
  if (!MONGO_URL) {
    logger.warn("DB", "Chưa cấu hình MONGO_URL trong .env, bỏ qua kết nối MongoDB.");
    return;
  }
  try {
    const res = await mongoose.connect(MONGO_URL);
    logger.info("DB", `Kết nối MongoDB thành công (${res.connection.host})`);
  } catch (error) {
    logger.error("DB", "Kết nối MongoDB thất bại:", error instanceof Error ? error.message : error);
  }
};
