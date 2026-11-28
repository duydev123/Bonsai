export interface AuthUser {
  _id: string;
  username: string;
  email: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload extends LoginPayload {
  username: string;
}

export interface AuthData {
  user: AuthUser;
  token: string;
}

export interface ApiResponse<T> {
  success: boolean;
  msg: string;
  data: T | null;
}
