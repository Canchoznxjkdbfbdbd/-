import { config } from "../config.js";

/** Green-API: https://green-api.com */
export async function sendWhatsApp(text) {
  const { idInstance, apiToken, chatId } = config.whatsapp;
  if (!idInstance || !apiToken || !chatId) {
    return { skipped: true, reason: "whatsapp not configured" };
  }

  const url = `https://api.green-api.com/waInstance${idInstance}/sendMessage/${apiToken}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, message: text }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`WhatsApp Green-API: ${body.message || res.status}`);
  }
  return { ok: true, idMessage: body.idMessage };
}
