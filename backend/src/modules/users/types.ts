import type { Document, HydratedDocument, Types } from "mongoose";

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

export interface UserFollow {
  follower_id: Types.ObjectId;
  following_id: Types.ObjectId;
}

export type UserDocument = HydratedDocument<User>;
export type UserFollowDocument = HydratedDocument<UserFollow>;

export type UserResponse = Omit<User, "password"> & { _id: Types.ObjectId };


