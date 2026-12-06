import nodemailer from "nodemailer";
import { logger } from "../../utils/logger.js";

const SEND_TIMEOUT_MS = 10_000;
const SENDER_NAME = "Smart Garden";

export interface AlertEmail {
  to: string;
  subject: string;
  text: string;
}

export type DeliveryResult =
  | { status: "accepted" }
  | { status: "retry" | "rejected"; reason: string };

export interface EmailSender {
  name: string;
  send: (email: AlertEmail) => Promise<DeliveryResult>;
}

const createGmailSender = (user: string, pass: string): EmailSender => {
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
    connectionTimeout: SEND_TIMEOUT_MS,
    greetingTimeout: SEND_TIMEOUT_MS,
    socketTimeout: SEND_TIMEOUT_MS,
  });

  return {
    name: "Gmail SMTP",
    send: async ({ to, subject, text }) => {
      try {
        const { accepted } = await transport.sendMail({
          from: { name: SENDER_NAME, address: user },
          to: { name: "", address: to },
          subject,
          text,
        });
        return accepted.length > 0
          ? { status: "accepted" }
          : { status: "rejected", reason: "Không có người nhận được chấp nhận" };
      } catch (error) {
        if (error instanceof Error && "responseCode" in error && typeof error.responseCode === "number") {
          const code = error.responseCode;
          if (code >= 400 && code < 600) {
            return { status: code < 500 ? "retry" : "rejected", reason: `SMTP ${code}` };
          }
        }
        throw error;
      }
    },
  };
};

const createBrevoSender = (apiKey: string, senderEmail: string): EmailSender => ({
  name: "Brevo",
  send: async ({ to, subject, text }) => {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: SENDER_NAME, email: senderEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });

    void response.body?.cancel().catch(() => {});
    const status = response.status;
    if (status === 201) return { status: "accepted" };
    return { status: status === 429 || status >= 500 ? "retry" : "rejected", reason: `HTTP ${status}` };
  },
});

export const GetAlertEmailSender = (env = process.env): EmailSender | null => {
  const gmailUser = env.GMAIL_USER?.trim();
  const gmailPassword = env.GMAIL_APP_PASSWORD?.replace(/\s+/gu, "");
  if (gmailUser || gmailPassword) {
    if (gmailUser && gmailPassword) return createGmailSender(gmailUser, gmailPassword);
    logger.warn("EMAIL", "Cần cả GMAIL_USER và GMAIL_APP_PASSWORD để gửi qua Gmail SMTP.");
    return null;
  }

  const brevoKey = env.BREVO_API_KEY?.trim();
  const brevoSender = env.BREVO_SENDER_EMAIL?.trim();
  if (brevoKey && brevoSender) return createBrevoSender(brevoKey, brevoSender);

  logger.info("EMAIL", "Cần cấu hình Gmail SMTP hoặc Brevo trong .env để bật cảnh báo email.");
  return null;
};
