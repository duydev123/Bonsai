import nodemailer from "nodemailer";
import { logger } from "../../utils/logger.js";

const SEND_TIMEOUT_MS = 10_000;
const SENDER_NAME = "Smart Garden";

export interface AlertEmail {
  to: string;
  subject: string;
  text: string;
}

// Kết quả gửi phân biệt đã tiếp nhận, lỗi tạm thời và lỗi bị từ chối.
export type DeliveryResult =
  | { status: "accepted" }
  | { status: "retry" | "rejected"; reason: string };

// Giao diện chung cho hai nhà cung cấp gửi email.
export interface EmailSender {
  name: string;
  send: (email: AlertEmail) => Promise<DeliveryResult>;
}

// Tạo kết nối Gmail SMTP từ địa chỉ và mật khẩu ứng dụng.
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
        // Gửi thư từ tài khoản đã xác thực đến đúng một người nhận.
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
        // Phân loại SMTP 4xx là lỗi có thể thử lại và 5xx là lỗi bị từ chối.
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

// Gửi email giao dịch bằng REST API của Brevo, có giới hạn thời gian chờ.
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

    // Giải phóng response body rồi phân loại HTTP 201, 429, 5xx và các mã còn lại.
    void response.body?.cancel().catch(() => {});
    const status = response.status;
    if (status === 201) return { status: "accepted" };
    return { status: status === 429 || status >= 500 ? "retry" : "rejected", reason: `HTTP ${status}` };
  },
});

// Đọc cấu hình email từ biến môi trường, ưu tiên Gmail khi có biến Gmail.
export const GetAlertEmailSender = (env = process.env): EmailSender | null => {
  const gmailUser = env.GMAIL_USER?.trim();
  // Bỏ khoảng trắng trong mật khẩu ứng dụng Gmail.
  const gmailPassword = env.GMAIL_APP_PASSWORD?.replace(/\s+/gu, "");
  if (gmailUser || gmailPassword) {
    if (gmailUser && gmailPassword) return createGmailSender(gmailUser, gmailPassword);
    logger.warn("EMAIL", "Cần cả GMAIL_USER và GMAIL_APP_PASSWORD để gửi qua Gmail SMTP.");
    return null;
  }

  // Chọn Brevo khi có khóa API và địa chỉ gửi đầy đủ.
  const brevoKey = env.BREVO_API_KEY?.trim();
  const brevoSender = env.BREVO_SENDER_EMAIL?.trim();
  if (brevoKey && brevoSender) return createBrevoSender(brevoKey, brevoSender);

  logger.info("EMAIL", "Cần cấu hình Gmail SMTP hoặc Brevo trong .env để bật cảnh báo email.");
  return null;
};
