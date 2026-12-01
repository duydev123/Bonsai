import assert from "node:assert/strict";
import test from "node:test";
import { formatDateTime, formatTemperature, formatTime } from "../src/utils/dateTime.ts";
import { mergeTelemetry } from "../src/utils/telemetry.ts";

const firstAt = "2026-12-01T10:15:30.000Z";
const laterAt = "2026-12-01T10:15:35.000Z";
const previous = {
  temperature: 27.46, humidity: 68.25,
  temperatureUpdatedAt: firstAt, humidityUpdatedAt: firstAt,
};

test("temperature always has one decimal digit with Vietnamese decimal comma", () => {
  assert.equal(formatTemperature(27.46), "27,5");
  assert.equal(formatTemperature(27), "27,0");
  assert.equal(formatTemperature(0), "0,0");
  assert.equal(formatTemperature(-1.25), "-1,3");
});

test("sample timestamps use Vietnam time, including a UTC date rollover", () => {
  assert.equal(formatTime(firstAt), "17:15:30");
  const midnight = "2026-12-01T23:59:58.000Z";
  assert.equal(formatTime(midnight), "06:59:58");
  assert.match(formatDateTime(midnight), /02\/12\/2026/);
  assert.match(formatDateTime(midnight), /06:59:58/);
});

test("live sample updates both values and their recorded timestamps, retaining valid zero", () => {
  assert.deepEqual(mergeTelemetry(previous, {
    temperatureC: 0, humidityPercent: 0, updatedAt: laterAt,
  }), { temperature: 0, humidity: 0, temperatureUpdatedAt: laterAt, humidityUpdatedAt: laterAt });
});

test("changing only temperature updates every sample even when humidity stays constant", () => {
  let readings = previous;
  const values = [24, 28.6, 35.2, 19.1];
  const displayed: string[] = [];
  for (const [index, temperatureC] of values.entries()) {
    const updatedAt = new Date(Date.parse(laterAt) + index * 5_000).toISOString();
    readings = mergeTelemetry(readings, { temperatureC, humidityPercent: previous.humidity, updatedAt });
    assert.equal(readings.temperature, temperatureC);
    assert.equal(readings.humidity, previous.humidity);
    assert.equal(readings.temperatureUpdatedAt, updatedAt);
    displayed.push(formatTemperature(readings.temperature!));
  }
  assert.deepEqual(displayed, ["24,0", "28,6", "35,2", "19,1"]);
});

test("late snapshots cannot overwrite newer readings or move sample times backwards", () => {
  const latest = mergeTelemetry(previous, { temperatureC: 28.15, humidityPercent: 70, updatedAt: laterAt });
  assert.deepEqual(mergeTelemetry(latest, {
    temperatureC: 20, humidityPercent: 30, updatedAt: firstAt,
  }), latest);
});

test("missing or malformed timestamps never fabricate a newly updated reading", () => {
  for (const updatedAt of [undefined, "", "invalid"]) {
    assert.deepEqual(mergeTelemetry(previous, { temperatureC: 28, humidityPercent: 70, updatedAt }), previous);
  }
});

test("partial or invalid humidity does not clear the last valid humidity or its time", () => {
  for (const humidityPercent of [undefined, NaN, Infinity, -1, 101]) {
    assert.deepEqual(mergeTelemetry(previous, {
      temperatureC: 28.15, humidityPercent, updatedAt: laterAt,
    }), { ...previous, temperature: 28.15, temperatureUpdatedAt: laterAt });
  }
});

test("nonfinite temperature does not erase valid data while humidity can still update", () => {
  for (const temperatureC of [undefined, NaN, Infinity, -Infinity]) {
    assert.deepEqual(mergeTelemetry(previous, { temperatureC, humidityPercent: 100, updatedAt: laterAt }), {
      ...previous, humidity: 100, humidityUpdatedAt: laterAt,
    });
  }
});
