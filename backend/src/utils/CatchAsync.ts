import type { NextFunction, Request, Response } from "express"
import type { AppError } from "./ErrorHandler.js";



export const CatchAsync = (fn: Function) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res, next);
    } catch (error) {
      next(error);
    }
  }
}