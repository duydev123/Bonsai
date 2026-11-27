
import { AppError } from "../../utils/ErrorHandler.js";
import { CreateToken } from "../../utils/token.js";
import type { UserLogin, UserRegister, UserResponse } from "./types.js";
import {  UserModel } from "./user.model.js";
import bcrypt from "bcrypt";



export const RegisterService = async (
  data: UserRegister,
): Promise<UserResponse> => {
  const isExist = await UserModel.findOne({ email: data.email });
  if (isExist) {
    throw new AppError("Email was used", 400);
  }
  const hashedPassword = await bcrypt.hash(data.password, 10);
  const newUser = await UserModel.create({
    username: data.username,
    password: hashedPassword,
    email: data.email,
  });
  const userObj = newUser.toObject();
  const token = CreateToken(userObj);
  const { password, ...UserWithoutPassword } = userObj;
  return UserWithoutPassword as UserResponse;
};

export const LoginService = async (data: UserLogin): Promise<UserResponse> => {
  const isExist = await UserModel.findOne({ email: data.email }).select(
    "-password",
  );
  if (!isExist) {
    throw new AppError("Invalid Input", 400);
  }
  const user = isExist.toObject();

  const token = CreateToken(user);
  return user;
};

export const AuthService = async (data: string): Promise<UserResponse> => {

  const isExist = await UserModel.findById(data).select("-password");
  if (!isExist) {
    throw new AppError("Invalid authencation", 401);
  }
  const user = isExist.toObject();

  return user;
};




