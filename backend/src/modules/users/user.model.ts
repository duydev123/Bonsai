import mongoose from "mongoose";
import type { UserDocument } from "./types.js";

// Schema tài khoản người dùng (username và email duy nhất, password lưu dạng băm bcrypt)
const UserSchema = new mongoose.Schema<UserDocument>(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

export const UserModel = mongoose.model<UserDocument>("user", UserSchema);
