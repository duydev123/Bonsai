import type { UserResponse } from "../modules/users/types.js";
import jwt, { type JwtPayload } from "jsonwebtoken";

export interface CustomJwtPayload extends JwtPayload {
  _id: string;
}

export const CreateToken = (data: UserResponse): string => {
  const secretKey = process.env.JWT_SECRET;

  if (!secretKey) {
    throw new Error("JWT_SECRET is not defined in environment variables!");
  }

  return jwt.sign({ _id: data._id.toString() }, secretKey, {
    expiresIn: "7d",
  });
};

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
