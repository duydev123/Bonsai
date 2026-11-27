import mongoose from "mongoose";

export const ConnectToMongoDB = async () => {
  const MONGO_URL = process.env.MONGO_URL;
  if (!MONGO_URL) {
    console.warn("MONGO_URL chưa được cấu hình trong .env. Bỏ qua kết nối MongoDB.");
    return;
  }
  try {
    const res = await mongoose.connect(MONGO_URL);
    console.log("Connect to MongoDB successfully:", res.connection.host);
  } catch (error) {
    console.error("Error when trying to connect to mongodb:", error);
  }
};
