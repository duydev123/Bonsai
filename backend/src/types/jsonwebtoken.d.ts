// Khai báo kiểu TypeScript cho phần API jsonwebtoken dự án sử dụng.
declare module "jsonwebtoken" {
  export interface JwtPayload {
    [key: string]: unknown;
    iss?: string;
    sub?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    iat?: number;
    jti?: string;
  }

  // Các tùy chọn ký token cho phép cấu hình thuật toán và ngày hết hạn.
  export interface SignOptions {
    expiresIn?: string | number;
    algorithm?: string;
  }

  // Kiểu tham số của hàm ký JWT và kiểu chuỗi trả về.
  export function sign(
    payload: string | Buffer | object,
    secretOrPrivateKey: string,
    options?: SignOptions,
  ): string;

  // Kiểu kết quả của hàm xác minh JWT.
  export function verify(
    token: string,
    secretOrPublicKey: string,
  ): string | JwtPayload;

  const jwt: {
    sign: typeof sign;
    verify: typeof verify;
  };

  export default jwt;
}
