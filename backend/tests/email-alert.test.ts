import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import nodemailer, { type SendMailOptions } from "nodemailer";
import { GardenAlertMonitor } from "../src/modules/alerts/garden-alert.js";
import { BuildAlertEmail, SendAlertToUsers, StartGardenEmailAlerts } from "../src/modules/alerts/email-alert.service.js";
import { GetAlertEmailSender } from "../src/modules/alerts/email-transport.js";
import { NormalizeTelemetry, ParseTelemetryPayload, TelemetryReceiver } from "../src/modules/infos/telemetry.js";
import { UserModel } from "../src/modules/users/user.model.js";

// Dùng mốc giờ cố định, địa chỉ thử và số đo giả để kiểm tra cảnh báo.
const deviceId = "garden-01";
const start = Date.parse("2026-12-04T01:00:00Z");
const brevoEnv = { BREVO_API_KEY: "test-key", BREVO_SENDER_EMAIL: "garden@example.test" };
const gmailEnv = { GMAIL_USER: "garden@gmail.test", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" };
const sample = (elapsedSeconds: number) => NormalizeTelemetry({
  temperatureC: 27.5, humidityPercent: 20,
}, new Date(start + elapsedSeconds * 1_000))!;

// Đưa mẫu CSV qua bộ tiếp nhận để kiểm tra mốc 5 phút đất khô liên tục.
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

// Kiểm tra chuỗi khô bị đặt lại khi có khoảng trống mẫu hoặc ngắt theo dõi.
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

// Kiểm tra mốc mất tín hiệu và cách xóa cảnh báo khi có tín hiệu mới.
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

test("email demo uses a 10-second threshold in both alerts and email messages", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: start });
  const monitor = StartGardenEmailAlerts(deviceId, { ...brevoEnv, EMAIL_ALERT_DEMO: "1" });
  assert.ok(monitor);

  monitor.recordSample(sample(0));
  monitor.recordSample(sample(5));
  assert.equal(monitor.getAlert(start + 9_999), null);
  monitor.recordSample(sample(10));
  const dryAlert = monitor.getAlert(start + 10_000);
  assert.ok(dryAlert);
  assert.equal(dryAlert.kind, "dry-soil");
  assert.match(BuildAlertEmail(dryAlert).text, /ít nhất 10 giây/);

  monitor.recordOnline(start + 10_000);
  assert.equal(monitor.getAlert(start + 20_000), null);
  const signalAlert = monitor.getAlert(start + 20_001);
  assert.ok(signalAlert);
  assert.equal(signalAlert.kind, "signal-lost");
  assert.match(BuildAlertEmail(signalAlert).text, /hơn 10 giây/);
});

test("a demo outage resends and retries after 10 seconds while the normal cooldown is active", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: start });
  const connection = UserModel.db;
  const readyState = Object.getOwnPropertyDescriptor(connection, "readyState");
  Object.defineProperty(connection, "readyState", { configurable: true, get: () => 1 });
  t.after(() => {
    if (readyState) Object.defineProperty(connection, "readyState", readyState);
    else Reflect.deleteProperty(connection, "readyState");
  });
  const email = "user@example.test";
  const cursor = async function* () { yield { email }; };
  const query = { select: () => query, lean: () => query, maxTimeMS: () => query, cursor };
  t.mock.method(UserModel, "find", () => query);

  const key = [deviceId, "signal-lost", email];
  const previousCooldown = start + 30 * 60_000;
  const reserved = new Map([
    [JSON.stringify(key), previousCooldown],
    [JSON.stringify([...key, start]), previousCooldown],
  ]);
  t.mock.method(mongoose.model("email_alert_delivery"), "updateOne", async (filter, update, options) => {
    const previous = reserved.get(filter._id);
    if (options?.upsert && previous !== undefined && previous > filter.nextAttemptAt.$lte.getTime()) {
      throw new mongoose.mongo.MongoServerError({ code: 11000, message: "duplicate" });
    }
    if (!options?.upsert && previous !== filter.nextAttemptAt.getTime()) return;
    reserved.set(filter._id, update.$set.nextAttemptAt.getTime());
  });
  let attempt = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    attempt += 1;
    return new Response(null, { status: attempt === 2 ? 503 : 201 });
  });
  const monitor = StartGardenEmailAlerts(deviceId, { ...brevoEnv, EMAIL_ALERT_DEMO: "1" });
  assert.ok(monitor);
  const advance = async (milliseconds: number) => {
    t.mock.timers.tick(milliseconds);
    await new Promise<void>((resolve) => setImmediate(resolve));
  };

  await advance(11_000);
  assert.equal(fetch.mock.callCount(), 1);

  await advance(9_000);
  assert.equal(fetch.mock.callCount(), 1);
  await advance(1_000);
  assert.equal(fetch.mock.callCount(), 2);

  await advance(9_000);
  assert.equal(fetch.mock.callCount(), 2);
  await advance(1_000);
  assert.equal(fetch.mock.callCount(), 3);
});

// Giả lập HTTP Brevo để kiểm tra người nhận, nội dung và giờ Việt Nam.
test("Brevo receives a private email with the actual reading and Vietnam time", async (t) => {
  const monitor = new GardenAlertMonitor(deviceId, start);
  for (let second = 0; second <= 300; second += 5) monitor.recordSample(sample(second));

  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }));
  const sender = GetAlertEmailSender(brevoEnv)!;
  const message = BuildAlertEmail(monitor.getAlert(start + 300_000)!);
  assert.deepEqual(await sender.send({ to: "user@example.test", ...message }), { status: "accepted" });
  const [url, request] = fetch.mock.calls[0]!.arguments;
  assert.equal(url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(request.method, "POST");
  assert.equal(new Headers(request.headers).get("api-key"), brevoEnv.BREVO_API_KEY);
  const body = JSON.parse(request.body as string);
  assert.deepEqual(body.to, [{ email: "user@example.test" }]);
  assert.equal(body.sender.email, brevoEnv.BREVO_SENDER_EMAIL);
  assert.match(body.subject, /đất khô/);
  assert.match(body.textContent, /20,0%/);
  assert.match(body.textContent, /27,5 °C/);
  assert.match(body.textContent, /08:05:00|8:05:00/);
});

// Giả lập Gmail SMTP để kiểm tra địa chỉ gửi và thứ tự ưu tiên nhà cung cấp.
test("Gmail uses the authenticated address and takes priority over configured Brevo", async (t) => {
  const emails: SendMailOptions[] = [];
  const createTransport = t.mock.method(nodemailer, "createTransport", (_options: unknown) => ({
    sendMail: async (mail: SendMailOptions) => {
      emails.push(mail);
      return { accepted: ["user@example.test"] };
    },
  }));

  const sender = GetAlertEmailSender({ ...brevoEnv, ...gmailEnv })!;
  assert.equal(sender.name, "Gmail SMTP");
  const alert = new GardenAlertMonitor(deviceId, start - 61_000).getAlert(start)!;
  const message = BuildAlertEmail(alert);
  assert.deepEqual(await sender.send({ to: "user@example.test", ...message }), { status: "accepted" });
  const options = createTransport.mock.calls[0]!.arguments[0];
  assert.equal(options.service, "gmail");
  assert.deepEqual(options.auth, { user: gmailEnv.GMAIL_USER, pass: "abcdefghijklmnop" });
  assert.deepEqual(emails, [{
    from: { name: "Smart Garden", address: gmailEnv.GMAIL_USER },
    to: { name: "", address: "user@example.test" },
    ...message,
  }]);
});

// Giả lập đồng hồ, MongoDB và Gmail để kiểm tra thử lại riêng từng người nhận.
test("a temporary Gmail rejection retries while an accepted recipient stays on cooldown", async (t) => {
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
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async (mail: { to: { address: string } }) => {
      const email = mail.to.address;
      const failed = email === emails[1] && !sent.includes(email);
      sent.push(email);
      if (failed) throw Object.assign(new Error("Temporary rejection"), { responseCode: 451 });
      return { accepted: [email] };
    },
  }));
  const sender = GetAlertEmailSender(gmailEnv)!;

  await SendAlertToUsers(sender, alert);
  await SendAlertToUsers(sender, alert);
  assert.deepEqual(sent, emails);
  t.mock.timers.tick(60_000);
  await SendAlertToUsers(sender, alert);
  assert.deepEqual(sent, [...emails, emails[1]]);
});
