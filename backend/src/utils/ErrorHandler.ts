import type { NextFunction, Request, Response } from "express";


export class AppError extends Error {
  public statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message); 
    this.statusCode = statusCode;
    
    Error.captureStackTrace(this, this.constructor);
  }
}

export const GlobalErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  console.error('Error Handled:', err.message);

  return res.status(err.statusCode || 400).json({
    success: false,
    msg: err.message || 'Internal Server Error',
  });
};