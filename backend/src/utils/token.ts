import type { UserResponse } from "../modules/users/types.js";
import jwt, { type JwtPayload } from "jsonwebtoken";

// Payload JWT chứa _id của tài khoản đã xác thực
export interface CustomJwtPayload extends JwtPayload {
  _id: string;
}

// Ký JWT bằng JWT_SECRET với thời hạn 7 ngày
export const CreateToken = (data: UserResponse): string => {
  const secretKey = process.env.JWT_SECRET;

  if (!secretKey) {
    throw new Error("JWT_SECRET is not defined in environment variables!");
  }

  return jwt.sign({ _id: data._id.toString() }, secretKey, {
    expiresIn: "7d",
  });
};

// Giải mã và xác thực JWT, trả về payload có _id hoặc null nếu không hợp lệ
export const VerifyToken = (token: string): CustomJwtPayload | null => {
  try {
    const secretKey = process.env.JWT_SECRET;

    if (!secretKey) {
      throw new Error("JWT_SECRET is not defined in environment variables!");
    }

    const decoded = jwt.verify(token, secretKey);
    if (typeof decoded === "string" || !decoded._id) {
      return null;
    }

    return decoded as CustomJwtPayload;
  } catch {
    return null;
  }
};
