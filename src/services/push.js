const webpush = require("web-push");
const PushSubscription = require("../models/PushSubscription");

function isPushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function configurePush() {
  if (!isPushConfigured()) return false;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@abotorab.example",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  return true;
}

async function sendNewOrderPush(order) {
  if (!configurePush()) return;

  const subscriptions = await PushSubscription.find();
  const payload = JSON.stringify({
    title: "سفارش جدید | خشکبار ابوتراب",
    body: `سفارش ${order.orderNumber} ثبت شد · ${Number(order.total || 0).toLocaleString("fa-IR")} تومان`,
    orderNumber: order.orderNumber,
    url: "/admin",
  });

  await Promise.allSettled(
    subscriptions.map(async (record) => {
      try {
        await webpush.sendNotification(
          { endpoint: record.endpoint, keys: record.keys },
          payload,
          { TTL: 60 * 60 }
        );
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: record._id });
          return;
        }
        console.error("Web Push delivery failed:", error.statusCode || error.message);
      }
    })
  );
}

module.exports = { isPushConfigured, sendNewOrderPush };
