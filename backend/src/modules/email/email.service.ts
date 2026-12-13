import nodemailer from "nodemailer";
import { logger } from "../../utils/logger.js";

const SENDER_NAME = "Smart Garden";

// Dữ liệu đầu vào của một email gửi đi
export interface EmailPayload {
  to: string;
  subject: string;
  text: string;
}

// Đọc và chuẩn hóa tài khoản Gmail SMTP từ biến môi trường
const getGmailCredentials = (env = process.env) => {
  const user = env.GMAIL_USER?.trim();
  const pass = env.GMAIL_APP_PASSWORD?.replace(/\s+/gu, "");
  return { user, pass };
};

// Khởi tạo mailer Gmail SMTP; trả về null nếu chưa cấu hình đủ biến môi trường
export const createGmailMailer = (env = process.env) => {
  const { user, pass } = getGmailCredentials(env);

  if (!user || !pass) {
    if (user || pass) {
      logger.warn("EMAIL", "Cần cả GMAIL_USER và GMAIL_APP_PASSWORD để gửi qua Gmail SMTP.");
    } else {
      logger.info("EMAIL", "Chưa cấu hình GMAIL_USER / GMAIL_APP_PASSWORD trong .env để bật cảnh báo email.");
    }
    return null;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });

  // Gửi một email và trả về true nếu SMTP chấp nhận
  const sendEmail = async ({ to, subject, text }: EmailPayload): Promise<boolean> => {
    try {
      const info = await transporter.sendMail({
        from: { name: SENDER_NAME, address: user },
        to,
        subject,
        text,
      });
      return info.accepted.length > 0;
    } catch (error) {
      logger.warn("EMAIL", "Gửi email thất bại:", error instanceof Error ? error.message : error);
      return false;
    }
  };

  return { sendEmail };
};
