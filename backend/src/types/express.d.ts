import type { CustomJwtPayload } from "../utils/token.js";

// Mở rộng Request của Express để middleware có thể gắn thông tin JWT vào req.user.
declare global {
  namespace Express {
    interface Request {
      user?: CustomJwtPayload;
    }
  }
}
