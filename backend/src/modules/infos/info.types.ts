import type { HydratedDocument } from "mongoose";

export interface Info {
    deviceId?: string | undefined;
    temperature: number;
    moisture: number;
}

export type InfoDocument = HydratedDocument<Info>;
