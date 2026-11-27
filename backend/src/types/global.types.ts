import type { Types } from "mongoose";

export interface BaseDocument {
  _id: Types.ObjectId; 
  createdAt?: string | Date;
  updatedAt?: string | Date;
}