import type { UserResponse } from "../modules/users/types.js";
import jwt, { type JwtPayload } from "jsonwebtoken";

export interface CustomJwtPayload extends JwtPayload {
  _id: string;
}

export const CreateToken = (data: UserResponse) => {
  const secretKey = process.env.JWT_SECRET as string;

  if (!secretKey) {
    throw new Error("JWT_SECRET is not defined in environment variables!");
  }
  const token = jwt.sign({ _id: data._id.toString() }, secretKey, {
    expiresIn: "1h",
  });
  return token;
};

export const VerifyToken = (token: string): CustomJwtPayload | null => {
  try {
    const secretKey = process.env.JWT_SECRET as string;

    if (!secretKey) {
      throw new Error("JWT_SECRET is not defined in environment variables!");
    }
    const decoded = jwt.verify(token, secretKey) as CustomJwtPayload;
    return decoded;
  } catch (error) {
    return null;
  }
};
