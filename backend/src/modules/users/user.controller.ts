import type { Request, Response } from "express";
import { AuthService, LoginService, RegisterService, } from "./user.service.js";
import { CatchAsync } from "../../utils/CatchAsync.js";
import { SendResponse } from "../../utils/SendResponse.js";
import type { CustomJwtPayload } from "../../utils/token.js";
import type { UserLogin, UserRegister } from "./types.js";


export const Register = CatchAsync(async (req: Request, res: Response) => {
  const data = req.body as UserRegister;
  const newUser = await RegisterService(data);
  return SendResponse(res, {
    statusCode: 201,
    msg: "Register successfully !",
    data: newUser,
  });
});



export const Login = CatchAsync(async (req: Request, res: Response) => {
  const data = req.body as UserLogin;
  const User = await LoginService(data);
  return SendResponse(res, {
    statusCode: 200,
    msg: "Login successfully !",
    data: User,
  });
});



export const Auth = CatchAsync(async (req: Request, res: Response) => {
  const { _id } = req.user as CustomJwtPayload;
  const auth = await AuthService(_id);
  return SendResponse(res, {
    statusCode: 200,
    msg: "Authencation successfully",
    data: auth,
  });
});






