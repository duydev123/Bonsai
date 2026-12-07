import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import infoModel from "../src/modules/infos/info.model.js";
import { GetLatestTelemetryService, SaveTelemetryService } from "../src/modules/infos/info.service.js";
import { NormalizeTelemetry, ParseTelemetryPayload, TelemetryReceiver, TelemetryToRecord, type TelemetryData } from "../src/modules/infos/telemetry.js";

const now = new Date("2026-12-01T10:15:30.123Z");
const payload = { temperatureC: 27.46, humidityPercent: 68.25 };
const sample = NormalizeTelemetry(payload, now)!;

// Giả lập kết nối MongoDB để kiểm tra riêng service lưu và đọc mẫu.
const MockDatabaseState = (t: TestContext, value: number) => {
  const original = Object.getOwnPropertyDescriptor(infoModel.db, "readyState");
  Object.defineProperty(infoModel.db, "readyState", { configurable: true, get: () => value });
  t.after(() => {
    if (original) Object.defineProperty(infoModel.db, "readyState", original);
    else Reflect.deleteProperty(infoModel.db, "readyState");
  });
};

// Kiểm tra độ chính xác của số và timestamp chung giữa mẫu trực tiếp với bản ghi.
test("telemetry keeps full numeric precision and uses one server receive time", () => {
  assert.deepEqual(NormalizeTelemetry({ ...payload, updatedAt: "1999-01-01T00:00:00Z" }, now), {
    ...payload,
    updatedAt: now.toISOString(),
  });
  assert.deepEqual(NormalizeTelemetry({ temperatureC: " 27.46 ", humidityPercent: "6.825e1" }, now), sample);
  for (const humidityPercent of [0, 100]) {
    assert.equal(NormalizeTelemetry({ ...payload, humidityPercent }, now)?.humidityPercent, humidityPercent);
  }
  const stored = TelemetryToRecord(sample);
  assert.equal(stored.createdAt.toISOString(), sample.updatedAt);
  assert.equal(stored.updatedAt.toISOString(), sample.updatedAt);
  assert.equal(stored.temperature, payload.temperatureC);
  assert.equal(stored.moisture, payload.humidityPercent);
});

// Kiểm tra CSV và JSON chuẩn hóa về cùng số đo đất, kể cả 0%.
test("CSV and JSON telemetry normalize the same soil reading", () => {
  const csv = ParseTelemetryPayload("27.46, 0");
  const json = ParseTelemetryPayload('{"deviceId":"garden-01","temperatureC":27.46,"humidityPercent":80,"soilMoisturePercent":0}');
  const expected = { ...sample, humidityPercent: 0 };
  assert.deepEqual(NormalizeTelemetry(csv, now), expected);
  assert.deepEqual(NormalizeTelemetry(json, now), expected);
  assert.equal(NormalizeTelemetry(ParseTelemetryPayload("27.46,-1"), now), null);
  assert.equal(NormalizeTelemetry({ ...payload, soilMoisturePercent: null }, now), null);
});

// Kiểm tra loại số lỗi, độ ẩm ngoài giới hạn và timestamp không hợp lệ.
test("telemetry rejects malformed numbers and out-of-range humidity", () => {
  for (const invalid of [NaN, Infinity, -Infinity, "Infinity", "NaN", "27.4abc", "", " ", "0x20", null, true, [], {}]) {
    assert.equal(NormalizeTelemetry({ ...payload, temperatureC: invalid }, now), null);
    assert.equal(NormalizeTelemetry({ ...payload, humidityPercent: invalid }, now), null);
  }
  for (const invalid of [null, [], "{}", {}, { ...payload, humidityPercent: -0.1 }, { ...payload, humidityPercent: 100.1 }]) {
    assert.equal(NormalizeTelemetry(invalid, now), null);
  }
  assert.equal(NormalizeTelemetry(payload, new Date("invalid")), null);
});

// Kiểm tra phát telemetry trước khi lưu và history_updated sau khi lưu.
test("live telemetry is emitted before persistence; charts invalidate only after a successful save", async () => {
  let finishSave!: () => void;
  const persisted = new Promise<void>((resolve) => { finishSave = resolve; });
  const events: unknown[] = [];
  const receiver = new TelemetryReceiver({
    now: () => now,
    save: async (reading) => { events.push(["save", reading]); await persisted; },
    onTelemetry: (reading) => events.push(["telemetry", reading]),
    onHistoryUpdated: (event) => events.push(["history_updated", event]),
    onSaveError: (error) => { throw error; },
  });

  const pending = receiver.receive(payload);
  assert.equal(receiver.latest?.updatedAt, now.toISOString());
  assert.deepEqual(events, [["telemetry", sample], ["save", sample]]);
  finishSave();
  assert.equal(await pending, true);
  assert.deepEqual(events.at(-1), ["history_updated", { recordedAt: now.toISOString() }]);
  const count = events.length;
  assert.equal(await receiver.receive({ ...payload, temperatureC: "bad" }), false);
  assert.equal(events.length, count);
  assert.deepEqual(receiver.latest, sample);
});

// Giả lập lỗi lưu để kiểm tra số đo trực tiếp được giữ và sự kiện lịch sử vắng mặt.
test("failed persistence keeps the live value without telling charts that it was saved", async () => {
  const failed = new Error("database offline");
  const errors: unknown[] = [];
  const history: unknown[] = [];
  const receiver = new TelemetryReceiver({
    now: () => now,
    save: async () => { throw failed; },
    onTelemetry: () => {},
    onHistoryUpdated: (event) => history.push(event),
    onSaveError: (error) => errors.push(error),
  });
  assert.equal(await receiver.receive(payload), true);
  assert.deepEqual(receiver.latest, sample);
  assert.deepEqual(errors, [failed]);
  assert.deepEqual(history, []);
});

// Giả lập hai lần lưu hoàn tất lệch thứ tự để kiểm tra mẫu mới nhất trong bộ nhớ.
test("a slow earlier save does not block or roll back a newer live reading", async () => {
  const finish: (() => void)[] = [];
  const samples: TelemetryData[] = [];
  const history: string[] = [];
  let receivedMs = now.getTime();
  const receiver = new TelemetryReceiver({
    now: () => new Date(receivedMs),
    save: () => new Promise<void>((resolve) => { finish.push(resolve); }),
    onTelemetry: (reading) => samples.push(reading),
    onHistoryUpdated: (event) => history.push(event.recordedAt),
    onSaveError: (error) => { throw error; },
  });
  const earlier = receiver.receive(payload);
  receivedMs += 5_000;
  const newer = receiver.receive({ ...payload, temperatureC: 28.15 });
  assert.equal(samples.length, 2);
  assert.equal(receiver.latest?.temperatureC, 28.15);
  finish[1]!();
  await newer;
  finish[0]!();
  await earlier;
  assert.equal(receiver.latest?.temperatureC, 28.15);
  assert.equal(receiver.latest?.updatedAt, new Date(receivedMs).toISOString());
  assert.deepEqual(history, [new Date(receivedMs).toISOString(), now.toISOString()]);
});

// Kiểm tra mẫu phục hồi giữ thời điểm gốc và chỉ thay mẫu trong bộ nhớ khi đủ mới.
test("recovery restores persisted values without replacing newer live readings", async () => {
  const restoredAt = new Date(now.getTime() - 30_000);
  const restored = NormalizeTelemetry({ ...payload, temperatureC: 22 }, restoredAt)!;
  const liveEvents: TelemetryData[] = [];
  const receiver = new TelemetryReceiver({
    now: () => now,
    save: async () => {},
    onTelemetry: (reading) => liveEvents.push(reading),
    onHistoryUpdated: () => {},
    onSaveError: (error) => { throw error; },
  });
  assert.equal(receiver.restore(restored), true);
  assert.deepEqual(receiver.latest, restored);
  await receiver.receive(payload);
  assert.equal(receiver.restore(restored), false);
  assert.deepEqual(receiver.latest, sample);
  assert.equal(liveEvents.length, 2);
});

// Kiểm tra service ghi chính xác mẫu và timestamp đã phát trực tiếp.
test("persistence receives exactly the same timestamp as the live sample", async (t) => {
  MockDatabaseState(t, 1);
  let stored: unknown;
  t.mock.method(infoModel, "create", async (value) => { stored = value; return value; });
  await SaveTelemetryService(sample);
  assert.deepEqual(stored, TelemetryToRecord(sample));
});

// Kiểm tra pipeline lấy một bản ghi gần nhất và giữ nguyên thời điểm đã lưu.
test("recovery reads the latest stored sample and retains its original recorded time", async (t) => {
  MockDatabaseState(t, 1);
  const aggregate = t.mock.method(infoModel, "aggregate", async () => [{
    temperature: payload.temperatureC, moisture: payload.humidityPercent, createdAt: now,
  }]);
  const recovered = await GetLatestTelemetryService();
  assert.deepEqual(recovered, sample);
  const pipeline = aggregate.mock.calls[0]!.arguments[0];
  assert.ok(pipeline[0].$match.createdAt.$lte instanceof Date);
  assert.ok(pipeline.some((stage) => stage.$sort?.createdAt === -1));
  assert.ok(pipeline.some((stage) => stage.$limit === 1));
});

// Kiểm tra hành vi lưu và đọc khi MongoDB chưa kết nối.
test("disconnected storage is not buffered and cannot return a fabricated last reading", async (t) => {
  MockDatabaseState(t, 0);
  const create = t.mock.method(infoModel, "create", () => { throw new Error("must not save"); });
  const aggregate = t.mock.method(infoModel, "aggregate", () => { throw new Error("must not query"); });
  await assert.rejects(SaveTelemetryService(sample), { statusCode: 503 });
  assert.equal(await GetLatestTelemetryService(), null);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(aggregate.mock.callCount(), 0);
});

// Kiểm tra schema cũng chặn dữ liệu lỗi đi qua API ghi trực tiếp.
test("schema validation also rejects nonfinite and out-of-range values from the existing write API", async () => {
  for (const value of [
    { temperature: Infinity, moisture: 50 },
    { temperature: 25, moisture: Infinity },
    { temperature: 25, moisture: -1 },
    { temperature: 25, moisture: 101 },
  ]) {
    await assert.rejects(new infoModel(value).validate());
  }
});
