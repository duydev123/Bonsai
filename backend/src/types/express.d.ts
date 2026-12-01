import type { CustomJwtPayload } from "../utils/token.js";

declare global {
  namespace Express {
    interface Request {
      user?: CustomJwtPayload;
    }
  }
}
