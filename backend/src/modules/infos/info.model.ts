import mongoose from "mongoose";

// Schema MongoDB cho một lần đo nhiệt độ và độ ẩm đất.
const infoSchema = new mongoose.Schema(
  {
    temperature: {
      type: Number,
      required: true,
      validate: { validator: Number.isFinite, message: "Nhiệt độ phải là số hữu hạn" },
    },
    // Trường moisture lưu phần trăm độ ẩm đất từ 0 đến 100.
    moisture: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: { validator: Number.isFinite, message: "Độ ẩm phải là số hữu hạn" },
    },
  },
  // Mongoose quản lý createdAt và updatedAt cho bản ghi.
  { timestamps: true }
);

// Chỉ mục hỗ trợ lấy mẫu gần nhất và lọc lịch sử theo thời gian.
infoSchema.index({ createdAt: -1 });

const infoModel = mongoose.model("info", infoSchema);

export default infoModel;
