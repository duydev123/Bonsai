import mongoose from "mongoose";

const infoSchema = new mongoose.Schema(
  {
    deviceId: { type: String, default: "garden-01" },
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

infoSchema.index({ deviceId: 1, createdAt: -1 });

const infoModel = mongoose.model("info", infoSchema);

export default infoModel;
