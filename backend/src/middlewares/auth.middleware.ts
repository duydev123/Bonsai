import type { NextFunction, Request, Response } from "express";
import { VerifyToken, type CustomJwtPayload } from "../utils/token.js";
import { CatchAsync } from "../utils/CatchAsync.js";
import { AppError } from "../utils/ErrorHandler.js";

export const AuthMiddleWare = CatchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new Error("Invalid token, sign in again");
    }
    const token = authHeader.split(" ")[1];
    if (!token) {
      throw new AppError("Token is empty", 401);
    }
    const decoded = VerifyToken(token);
    if (!decoded) {
      throw new AppError("Token is not valid", 401);
    }
    req.user = decoded;
    next();
  },
);

export const OptionalAuthMiddleWare = CatchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        const token = authHeader.split(" ")[1];
        if (token) {
          const decoded = VerifyToken(token);
          req.user = decoded as CustomJwtPayload;
        }
      }
    } catch (error) {
      req.user = {user_id: ""};
    }
    next();
  },
);
