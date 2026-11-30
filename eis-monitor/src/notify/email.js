import nodemailer from "nodemailer";
import { config } from "../config.js";

export async function sendEmail({ subject, text }) {
  const { host, port, user, pass, from, to } = config.email;
  if (!host || !user || !pass || !to) {
    return { skipped: true, reason: "email not configured" };
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  const info = await transporter.sendMail({
    from: from || user,
    to,
    subject,
    text,
  });
  return { ok: true, messageId: info.messageId };
}
