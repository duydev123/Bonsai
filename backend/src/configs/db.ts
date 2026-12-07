import mongoose from "mongoose";
import { logger } from "../utils/logger.js";

// Đọc MONGO_URL và chỉ kết nối khi có cấu hình MongoDB.
export const ConnectToMongoDB = async () => {
  const MONGO_URL = process.env.MONGO_URL;
  if (!MONGO_URL) {
    logger.warn("DB", "Chưa cấu hình MONGO_URL trong .env, bỏ qua kết nối MongoDB.");
    return;
  }
  try {
    // Mongoose mở kết nối. Nhánh catch ghi lỗi kết nối vào log.
    const res = await mongoose.connect(MONGO_URL);
    logger.info("DB", `Kết nối MongoDB thành công (${res.connection.host})`);
  } catch (error) {
    logger.error("DB", "Kết nối MongoDB thất bại:", error instanceof Error ? error.message : error);
  }
};
