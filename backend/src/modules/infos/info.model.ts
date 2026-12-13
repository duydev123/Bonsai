import mongoose from "mongoose";

// Schema MongoDB lưu từng mẫu đo nhiệt độ và độ ẩm đất (kèm timestamps và index theo createdAt)
const infoSchema = new mongoose.Schema(
  {
    temperature: {
      type: Number,
      required: true,
      validate: { validator: Number.isFinite, message: "Nhiệt độ phải là số hữu hạn" },
    },
    moisture: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: { validator: Number.isFinite, message: "Độ ẩm phải là số hữu hạn" },
    },
  },
  { timestamps: true }
);

infoSchema.index({ createdAt: -1 });

const infoModel = mongoose.model("info", infoSchema);

export default infoModel;
