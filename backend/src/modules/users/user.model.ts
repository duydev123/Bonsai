import mongoose from "mongoose";
import type { UserDocument } from "./types.js";

// Schema tài khoản MongoDB với tên và email duy nhất.
const UserSchema = new mongoose.Schema<UserDocument>(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // Email được cắt khoảng trắng và chuyển về chữ thường.
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    // Trường password lưu bản băm bcrypt do service tạo.
    password: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

// Model dùng chung cho xác thực và truy vấn người nhận cảnh báo.
export const UserModel = mongoose.model<UserDocument>("user", UserSchema);
