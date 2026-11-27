import mongoose from "mongoose";

const infoSchema = new mongoose.Schema(
  {
    deviceId: { type: String, default: "garden-01" },
    temperature: { type: Number, required: true },
    moisture: { type: Number, required: true },
  },
  { timestamps: true }
);

const infoModel = mongoose.model("info", infoSchema);

export default infoModel;
