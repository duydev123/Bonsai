import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { GardenAlertMonitor } from "../src/modules/alerts/garden-alert.js";
import { SendAlertToUsers, SendBrevoAlert } from "../src/modules/alerts/email-alert.service.js";
import { NormalizeTelemetry, ParseTelemetryPayload, TelemetryReceiver } from "../src/modules/infos/telemetry.js";
import { UserModel } from "../src/modules/users/user.model.js";

const deviceId = "garden-01";
const start = Date.parse("2026-12-04T01:00:00Z");
const config = { apiKey: "test-key", senderEmail: "garden@example.test" };
const sample = (elapsedSeconds: number) => NormalizeTelemetry({
  temperatureC: 27.5, humidityPercent: 20,
}, new Date(start + elapsedSeconds * 1_000))!;

test("CN06 uses live CSV soil readings and requires five continuous dry minutes", async () => {
  const monitor = new GardenAlertMonitor(deviceId, start);
  let receivedAt = start;
  const receiver = new TelemetryReceiver({
    now: () => new Date(receivedAt),
    save: async () => {},
    onTelemetry: () => {},
    onHistoryUpdated: () => {},
    onSaveError: (error) => { throw error; },
  });
  const dry = ParseTelemetryPayload("27.5,20");
  for (let second = 0; second < 300; second += 5) {
    receivedAt = start + second * 1_000;
    assert.equal(await receiver.receive(dry, monitor.recordSample), true);
  }

  receivedAt = start + 300_000;
  assert.equal(monitor.getAlert(receivedAt), null);
  await receiver.receive(dry, monitor.recordSample);
  assert.equal(monitor.getAlert(receivedAt)?.kind, "dry-soil");
  assert.deepEqual(monitor.getAlert(receivedAt)?.sample, sample(300));

  receivedAt += 5_000;
  await receiver.receive(ParseTelemetryPayload("27.5,35"), monitor.recordSample);
  assert.equal(monitor.getAlert(receivedAt), null);
});

test("sensor gaps and device reconnects interrupt a dry period", () => {
  const monitor = new GardenAlertMonitor(deviceId, start);
  for (let second = 0; second <= 295; second += 5) monitor.recordSample(sample(second));
  monitor.recordSample(sample(315));
  assert.equal(monitor.getAlert(start + 315_000), null);

  for (let second = 320; second < 615; second += 5) monitor.recordSample(sample(second));
  monitor.interruptMeasurements();
  monitor.recordSample(sample(615));
  assert.equal(monitor.getAlert(start + 615_000), null);
});

test("signal loss requires more than 60 seconds and clears on a new signal", () => {
  const monitor = new GardenAlertMonitor(deviceId, start);
  assert.equal(monitor.getAlert(start + 60_000), null);
  assert.equal(monitor.getAlert(start + 60_001)?.kind, "signal-lost");

  monitor.recordOnline(start + 61_000);
  assert.equal(monitor.getAlert(start + 61_000), null);
  monitor.recordSample(sample(65));
  const alert = monitor.getAlert(start + 125_001);
  assert.equal(alert?.kind, "signal-lost");
  assert.deepEqual(alert?.sample, sample(65));
});

test("Brevo receives a private email with the actual reading and Vietnam time", async (t) => {
  const monitor = new GardenAlertMonitor(deviceId, start);
  for (let second = 0; second <= 300; second += 5) monitor.recordSample(sample(second));

  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }));
  assert.equal(await SendBrevoAlert(config, "user@example.test", monitor.getAlert(start + 300_000)!), 201);
  const [url, request] = fetch.mock.calls[0]!.arguments;
  assert.equal(url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(request.method, "POST");
  assert.equal(new Headers(request.headers).get("api-key"), config.apiKey);
  const body = JSON.parse(request.body as string);
  assert.deepEqual(body.to, [{ email: "user@example.test" }]);
  assert.equal(body.sender.email, config.senderEmail);
  assert.match(body.subject, /đất khô/);
  assert.match(body.textContent, /20,0%/);
  assert.match(body.textContent, /27,5 °C/);
  assert.match(body.textContent, /08:05:00|8:05:00/);
});

test("a failed recipient can retry while a recipient Brevo accepted stays on cooldown", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: start });
  const alert = new GardenAlertMonitor(deviceId, start - 61_000).getAlert()!;
  const emails = ["first@example.test", "second@example.test"];
  const cursor = async function* () {
    for (const email of emails) yield { email };
  };
  const query = { select: () => query, lean: () => query, maxTimeMS: () => query, cursor };
  t.mock.method(UserModel, "find", () => query);

  const reserved = new Map<string, number>();
  t.mock.method(mongoose.model("email_alert_delivery"), "updateOne", async (filter, update, options) => {
    const previous = reserved.get(filter._id);
    if (options?.upsert && previous !== undefined && previous > filter.nextAttemptAt.$lte.getTime()) {
      throw new mongoose.mongo.MongoServerError({ code: 11000, message: "duplicate" });
    }
    reserved.set(filter._id, update.$set.nextAttemptAt.getTime());
  });
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    const email = JSON.parse(request.body as string).to[0].email;
    const failed = email === emails[1] && !sent.includes(email);
    sent.push(email);
    return new Response(null, { status: failed ? 503 : 201 });
  });

  await SendAlertToUsers(config, alert);
  await SendAlertToUsers(config, alert);
  assert.deepEqual(sent, emails);
  t.mock.timers.tick(60_000);
  await SendAlertToUsers(config, alert);
  assert.deepEqual(sent, [...emails, emails[1]]);
});
