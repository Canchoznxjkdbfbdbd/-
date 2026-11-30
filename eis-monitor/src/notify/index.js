import { config } from "../config.js";
import { formatPrice } from "../store.js";
import { sendTelegram } from "./telegram.js";
import { sendEmail } from "./email.js";
import { sendWhatsApp } from "./whatsapp.js";

export function formatPurchaseMessage(purchase) {
  const price = formatPrice(purchase.maxPrice, purchase.currency);
  const okpd = (purchase.okpd2 || []).join(", ") || "—";
  return [
    `🛠 Новая закупка (ФЗ-${purchase.law})`,
    purchase.objectInfo || "(без названия)",
    `НМЦК: ${price}`,
    `ОКПД2: ${okpd}`,
    `№ ${purchase.purchaseNumber}`,
    `Опубликовано: ${purchase.publishedAt || "—"}`,
    purchase.url,
  ].join("\n");
}

export async function notifyAll(purchases) {
  const results = [];
  for (const purchase of purchases) {
    const text = formatPurchaseMessage(purchase);
    const subject = `ЕИС КнА: ${String(purchase.objectInfo || purchase.purchaseNumber).slice(0, 80)}`;

    if (config.notifyDryRun) {
      console.log("[dry-run notify]\n" + text + "\n");
      results.push({ id: purchase.id, dryRun: true });
      continue;
    }

    const channelResults = {};
    try {
      channelResults.telegram = await sendTelegram(text);
    } catch (e) {
      channelResults.telegram = { error: e.message };
    }
    try {
      channelResults.email = await sendEmail({ subject, text });
    } catch (e) {
      channelResults.email = { error: e.message };
    }
    try {
      channelResults.whatsapp = await sendWhatsApp(text);
    } catch (e) {
      channelResults.whatsapp = { error: e.message };
    }
    results.push({ id: purchase.id, channels: channelResults });
  }
  return results;
}
