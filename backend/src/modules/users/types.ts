import type { HydratedDocument } from "mongoose";
import type { BaseDocument } from "../../types/global.types.js";

export interface UserLogin {
  email: string;
  password: string;
}

export interface UserRegister extends UserLogin {
  username: string;
}

export interface User {
  username: string;
  email: string;
  password: string;
}

export type UserDocument = HydratedDocument<User>;

export type UserResponse = Omit<User, "password"> & BaseDocument;

export interface AuthResponse {
  user: UserResponse;
  token: string;
}
