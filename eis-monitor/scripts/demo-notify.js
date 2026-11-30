import { notifyAll, formatPurchaseMessage } from "../src/notify/index.js";

const sample = {
  id: "demo:1",
  law: "44",
  purchaseNumber: "0000000000000000001",
  objectInfo: "Демо: текущий ремонт (тест уведомления ЕИС КнА)",
  maxPrice: 1234567.89,
  currency: "RUB",
  okpd2: ["43.39.19.190"],
  publishedAt: new Date().toISOString(),
  url: "https://zakupki.gov.ru/",
};

console.log(formatPurchaseMessage(sample));
const results = await notifyAll([sample]);
console.log(JSON.stringify(results, null, 2));
