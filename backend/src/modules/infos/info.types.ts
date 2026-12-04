import type { HydratedDocument } from "mongoose";

export interface Info {
    deviceId?: string | undefined;
    temperature: number;
    moisture: number;
}

export type InfoDocument = HydratedDocument<Info>;

export type ChartRange = "30m" | "1h" | "24h" | "7d";

export interface ChartQuery {
    deviceId: string;
    range: ChartRange;
}

export interface ChartPoint {
    timestamp: string;
    temperature: number;
    moisture: number;
    sampleCount: number;
}

export interface ChartHistory extends ChartQuery {
    from: string;
    to: string;
    bucketMs: number;
    points: ChartPoint[];
    sampleCount: number;
    lastRecordedAt: string | null;
}
