import type { Types } from "mongoose";

// Các trường định danh và thời gian dùng chung cho tài liệu MongoDB.
export interface BaseDocument {
  _id: Types.ObjectId; 
  createdAt?: string | Date;
  updatedAt?: string | Date;
}