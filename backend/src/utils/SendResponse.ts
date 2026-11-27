import { response, type Response } from "express";


interface ResponseData<T> {
  statusCode?: number,
  msg: string,
  data?: T,
}


export const SendResponse = <T>(res: Response, result: ResponseData<T>) => {
  return res.status(result.statusCode || 200).json({
    success: true,
    msg: result.msg,
    data: result.data || null,
  });
}