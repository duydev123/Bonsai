import assert from "node:assert/strict";
import { once } from "node:events";
import test, { type TestContext } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import InfoRoute from "../src/modules/infos/info.route.js";
import infoModel from "../src/modules/infos/info.model.js";
import { CHART_RANGES, ParseChartQuery } from "../src/modules/infos/info.chart.js";
import { GetChartHistoryService } from "../src/modules/infos/info.service.js";
import { GlobalErrorHandler } from "../src/utils/ErrorHandler.js";

// Giả lập trạng thái kết nối MongoDB và trả thuộc tính về như cũ khi kiểm thử kết thúc.
const MockDatabaseState = (t: TestContext, value: number) => {
  const state = { value };
  const original = Object.getOwnPropertyDescriptor(infoModel.db, "readyState");
  Object.defineProperty(infoModel.db, "readyState", {
    configurable: true,
    get: () => state.value,
  });
  t.after(() => {
    if (original) Object.defineProperty(infoModel.db, "readyState", original);
    else Reflect.deleteProperty(infoModel.db, "readyState");
  });
  return state;
};

// Kiểm tra bộ khoảng thời gian và độ rộng nhóm theo kỳ vọng của bộ test này.
test("chart ranges keep value labels readable while each persisted sample can refresh the open bucket", () => {
  assert.deepEqual(CHART_RANGES, {
    "1h": { durationMs: 3_600_000, bucketMs: 300_000 },
    "24h": { durationMs: 86_400_000, bucketMs: 3_600_000 },
    "7d": { durationMs: 604_800_000, bucketMs: 21_600_000 },
  });
});

// Kiểm tra phân tích query. Kỳ vọng 24h/deviceId thuộc giao ước API trước đây.
test("chart query uses defaults and rejects malformed or repeated parameters", () => {
  assert.deepEqual(ParseChartQuery({}, "garden-test"), { range: "24h", deviceId: "garden-test" });
  assert.deepEqual(ParseChartQuery({ range: "1h", deviceId: " garden-02 " }), {
    range: "1h", deviceId: "garden-02",
  });

  for (const query of [
    { range: "30d" }, { range: ["1h", "7d"] }, { range: { value: "1h" } }, { range: null },
    { deviceId: "" }, { deviceId: "   " }, { deviceId: "a".repeat(129) },
    { deviceId: ["garden-01", "garden-02"] }, { deviceId: { $ne: "" } },
    { deviceId: "garden\n01" }, { deviceId: null },
  ]) {
    assert.throws(() => ParseChartQuery(query), { statusCode: 400 });
  }
});

// Giả lập kết quả aggregate để kiểm tra cửa sổ, điểm và tổng số mẫu.
test("chart service returns bounded windows, persisted points and sample counts", async (t) => {
  MockDatabaseState(t, 1);
  const firstAt = new Date("2026-12-01T11:01:15.000Z");
  const lastAt = new Date("2026-12-01T11:59:05.000Z");
  const aggregate = t.mock.method(infoModel, "aggregate", async () => {
    return [
      { timestamp: firstAt, temperature: 25, moisture: 40, sampleCount: 2 },
      { timestamp: lastAt, temperature: 26.5, moisture: 42, sampleCount: 3 },
    ];
  });
  const now = new Date("2026-12-01T12:00:00.000Z");

  for (const range of ["1h", "24h", "7d"] as const) {
    const result = await GetChartHistoryService({ range, deviceId: "garden-02" }, now);
    assert.equal(result.from, new Date(now.getTime() - CHART_RANGES[range].durationMs).toISOString());
    assert.equal(result.to, now.toISOString());
    assert.equal(result.bucketMs, CHART_RANGES[range].bucketMs);
    assert.equal(result.deviceId, "garden-02");
    assert.equal(result.range, range);
    const sentPipeline = aggregate.mock.calls.at(-1)!.arguments[0];
    assert.deepEqual(sentPipeline[0].$match, {
      deviceId: "garden-02",
      createdAt: { $gte: new Date(result.from), $lte: now },
    });
    assert.deepEqual(aggregate.mock.calls.at(-1)!.arguments[1], { maxTimeMS: 10_000 });
    assert.equal(result.sampleCount, 5);
    assert.equal(result.lastRecordedAt, lastAt.toISOString());
    assert.deepEqual(result.points, [
      { timestamp: firstAt.toISOString(), temperature: 25, moisture: 40, sampleCount: 2 },
      { timestamp: lastAt.toISOString(), temperature: 26.5, moisture: 42, sampleCount: 3 },
    ]);
  }
  assert.equal(aggregate.mock.callCount(), 3);
});

// Kiểm tra phản hồi hợp lệ khi lịch sử không có bản ghi.
test("chart service returns an empty history when MongoDB has no matching samples", async (t) => {
  MockDatabaseState(t, 1);
  t.mock.method(infoModel, "aggregate", async () => []);
  const result = await GetChartHistoryService({ range: "24h", deviceId: "garden-empty" });
  assert.deepEqual(result.points, []);
  assert.equal(result.sampleCount, 0);
  assert.equal(result.lastRecordedAt, null);
});

// Kiểm tra service trả 503 trước khi aggregate nếu chưa kết nối MongoDB.
test("disconnected database fails immediately without buffering an aggregation", async (t) => {
  MockDatabaseState(t, 0);
  const aggregate = t.mock.method(infoModel, "aggregate", () => {
    throw new Error("Aggregation must not run while disconnected");
  });
  await assert.rejects(GetChartHistoryService({ range: "24h", deviceId: "garden-01" }), {
    statusCode: 503,
  });
  assert.equal(aggregate.mock.callCount(), 0);
});

// Tạo server nội bộ để kiểm tra Bearer token, query và phản hồi khi MongoDB chưa kết nối.
test("HTTP chart endpoint enforces auth, query validation and database availability", async (t) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "chart-test-secret-only";
  t.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });
  const token = jwt.sign({ _id: "chart-test-user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const app = express();
  app.use("/api/infos", InfoRoute);
  app.use(GlobalErrorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/infos/chart`;
  const headers = { Authorization: `Bearer ${token}` };

  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: "Bearer invalid" } })).status, 401);
  assert.equal((await fetch(`${url}?range=invalid`, { headers })).status, 400);
  assert.equal((await fetch(`${url}?range=1h&range=7d`, { headers })).status, 400);
  assert.equal((await fetch(`${url}?deviceId=`, { headers })).status, 400);

  const dbState = MockDatabaseState(t, 0);
  const unavailable = await fetch(url, { headers });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).success, false);

  dbState.value = 1;
  t.mock.method(infoModel, "aggregate", async () => []);
  const response = await fetch(`${url}?range=7d&deviceId=garden-02`, { headers });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.data.deviceId, "garden-02");
  assert.equal(body.data.range, "7d");
  assert.deepEqual(body.data.points, []);
});
