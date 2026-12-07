import type { UserResponse } from "../modules/users/types.js";
import jwt, { type JwtPayload } from "jsonwebtoken";

// Payload đã xác thực phải có _id của tài khoản.
export interface CustomJwtPayload extends JwtPayload {
  _id: string;
}

// Ký JWT bằng khóa môi trường và đặt hạn dùng 7 ngày.
export const CreateToken = (data: UserResponse): string => {
  const secretKey = process.env.JWT_SECRET;

  if (!secretKey) {
    throw new Error("JWT_SECRET is not defined in environment variables!");
  }

  return jwt.sign({ _id: data._id.toString() }, secretKey, {
    expiresIn: "7d",
  });
};

// Xác thực chữ ký và hạn dùng, trả payload có _id hoặc null.
export const VerifyToken = (token: string): CustomJwtPayload | null => {
  try {
    const secretKey = process.env.JWT_SECRET;

    if (!secretKey) {
      throw new Error("JWT_SECRET is not defined in environment variables!");
    }

    // Kiểm tra kết quả giải mã có thông tin định danh tài khoản.
    const decoded = jwt.verify(token, secretKey);
    if (typeof decoded === "string" || !decoded._id) {
      return null;
    }

    return decoded as CustomJwtPayload;
  } catch {
    return null;
  }
};
