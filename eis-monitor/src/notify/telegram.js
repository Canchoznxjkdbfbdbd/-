import { config } from "../config.js";

export async function sendTelegram(text) {
  const { botToken, chatId } = config.telegram;
  if (!botToken || !chatId) return { skipped: true, reason: "telegram not configured" };

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: false,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) {
    throw new Error(`Telegram: ${body.description || res.status}`);
  }
  return { ok: true, messageId: body.result?.message_id };
}
