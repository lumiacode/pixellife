// تست هم‌زمانی با MongoDB واقعیِ موقت (mongodb-memory-server) — هرگز به دیتابیس فروشگاه وصل نمی‌شود.
// اجرا: npm i -D mongodb-memory-server && node tests/order-race-condition.mongo.test.js
// اگر mongodb-memory-server نصب نباشد، تست با پیام مناسب رد می‌شود (skip) تا بقیهٔ تست‌ها خراب نشوند.
process.env.MONGO_URI = "mongodb://memory/test";
process.env.JWT_SECRET = "test-secret";
process.env.ZARINPAL_MERCHANT_ID = "00000000-0000-0000-0000-000000000000";
process.env.ZARINPAL_SANDBOX = "true";
process.env.ZARINPAL_CALLBACK_URL = "https://example.test/api/payments/zarinpal/callback";

const assert = require("assert");
const path = require("path");
const Module = require("module");

let MongoMemoryServer;
try {
  ({ MongoMemoryServer } = require("mongodb-memory-server"));
} catch (_) {
  console.log("SKIPPED: tests/order-race-condition.mongo.test.js — برای اجرا: npm i -D mongodb-memory-server");
  process.exit(0);
}

const src = (...p) => path.join(__dirname, "..", "backend", ...p);
const stub = (file, exports) => {
  const resolved = require.resolve(file);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
};

const USER = { _id: "64b000000000000000000001", mobile: "09120000000", firstName: "علی", lastName: "رضایی" };
stub(src("middleware", "authMiddleware.js"), { protect: (req, res, next) => { req.user = USER; next(); } });

let refId = 0;
const axiosStub = {
  post: async (url) => {
    if (url.endsWith("/verify.json")) return { data: { data: { code: 100, ref_id: 700000 + ++refId, card_pan: "6037****1234" } } };
    return { data: { data: { code: 100, authority: "A" + String(++refId).padStart(32, "0") } } };
  },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "axios") return axiosStub;
  return originalLoad.apply(this, arguments);
};

const mongoose = require("mongoose");
const express = require("express");
const Order = require(src("models", "Order.js"));
const Product = require(src("models", "Product.js"));

async function pendingOrder(product, quantity, authority, extras = {}) {
  return Order.create({
    user: new mongoose.Types.ObjectId(String(USER._id)),
    items: [{ product: product._id, name: product.name, price: product.price, quantity, color: extras.color || "", storage: extras.storage || "", warranty: "" }],
    shippingAddress: { receiverName: "علی رضایی", receiverMobile: "09123456789", province: "تهران", city: "تهران", fullAddress: "خیابان تست ۱", postalCode: "1234567890" },
    subtotal: product.price * quantity, deliveryFee: 0, total: product.price * quantity,
    paymentMethod: "online",
    zarinpal: { authority },
  });
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri("pixellife-race-test"));
  assert.strictEqual(mongoose.connection.readyState, 1, "اتصال به MongoDB موقت برقرار است");
  console.log("MongoDB موقت روی", mongod.getUri("pixellife-race-test"));

  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use("/api/payments/zarinpal", require(src("routes", "zarinpalPayments.js")));
  const server = require("http").createServer(expressApp);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const callback = (authority) => fetch(`${base}/api/payments/zarinpal/callback?Authority=${authority}&Status=OK`, { redirect: "manual" });

  /* ── سناریو ۱ (دیتابیس واقعی): فقط یک موجودی و دو پرداخت هم‌زمان ── */
  const lastUnit = await Product.create({ name: "آخرین واحد", slug: "last-unit-" + Date.now(), price: 2000000, stock: 1, availability: "in" });
  const o1 = await pendingOrder(lastUnit, 1, "AUTH-M-1");
  const o2 = await pendingOrder(lastUnit, 1, "AUTH-M-2");
  await Promise.all([callback("AUTH-M-1"), callback("AUTH-M-2")]);
  const after1 = await Product.findById(lastUnit._id).lean();
  assert.strictEqual(after1.stock, 0, "موجودی نهایی دقیقاً صفر");
  assert.ok(after1.stock >= 0, "موجودی منفی نمی‌شود");
  assert.strictEqual(after1.availability, "out", "کالا ناموجود می‌شود");
  const [d1, d2] = await Promise.all([Order.findById(o1._id), Order.findById(o2._id)]);
  assert.strictEqual(d1.paymentStatus, "paid");
  assert.strictEqual(d2.paymentStatus, "paid");
  assert.strictEqual(Number(d1.stockShortfall) + Number(d2.stockShortfall), 1, "دقیقاً یک سفارش پرچم کمبود موجودی می‌خورد");
  const shortfalled = d1.stockShortfall ? d1 : d2;
  assert.ok(shortfalled.statusHistory.some((h) => (h.note || "").includes("کمبود موجودی")), "یادداشت کمبود موجودی در تاریخچه");
  console.log("✓ سناریو ۱: یک واحد فقط یک‌بار مصرف شد؛ سفارش دوم paid ماند اما پرچم stockShortfall خورد");

  /* ── سناریو ۲ (دیتابیس واقعی): ۱۰ موجودی و ۲۰ پرداخت هم‌زمان ── */
  const ten = await Product.create({ name: "ده واحد", slug: "ten-units-" + Date.now(), price: 1000000, stock: 10, availability: "in" });
  const batch = [];
  for (let i = 0; i < 20; i += 1) batch.push(await pendingOrder(ten, 1, `AUTH-M-B${i}`));
  await Promise.all(batch.map((o) => callback(o.zarinpal.authority)));
  const after2 = await Product.findById(ten._id).lean();
  assert.strictEqual(after2.stock, 0, "موجودی نهایی صفر");
  assert.ok(after2.stock >= 0);
  const shortfallOrders = await Order.countDocuments({ _id: { $in: batch.map((o) => o._id) }, stockShortfall: true });
  const fulfilledOrders = await Order.countDocuments({ _id: { $in: batch.map((o) => o._id) }, stockShortfall: false, stockApplied: true });
  assert.strictEqual(shortfallOrders, 10, "دقیقاً ۱۰ سفارش کمبود موجودی");
  assert.strictEqual(fulfilledOrders, 10, "دقیقاً ۱۰ سفارش موجودی کامل");
  console.log("✓ سناریو ۲: از ۲۰ خرید هم‌زمان فقط ۱۰ واحد مصرف شد (۱۰+۱۰)، بدون منفی و بدون فروش اضافه");

  /* ── سناریو ۳ (دیتابیس واقعی): تنوع رنگ + هم‌خوانی موجودی کل با جمع تنوع‌ها ── */
  const colored = await Product.create({
    name: "تنوع رنگ", slug: "colored-" + Date.now(), price: 800000, stock: 4, availability: "in",
    variants: [{ storage: "", color: { name: "مشکی" }, stock: 2 }, { storage: "", color: { name: "سفید" }, stock: 2 }],
  });
  const colorBatch = [];
  for (let i = 0; i < 8; i += 1) colorBatch.push(await pendingOrder(colored, 1, `AUTH-M-C${i}`, { color: i % 2 === 0 ? "مشکی" : "سفید" }));
  await Promise.all(colorBatch.map((o) => callback(o.zarinpal.authority)));
  const after3 = await Product.findById(colored._id).lean();
  assert.strictEqual(after3.variants[0].stock, 0, "تنوع مشکی صفر");
  assert.strictEqual(after3.variants[1].stock, 0, "تنوع سفید صفر");
  assert.strictEqual(after3.stock, 0, "موجودی کل = جمع تنوع‌ها (۰)");
  assert.strictEqual(after3.availability, "out");
  assert.ok(after3.stock >= 0 && after3.variants.every((v) => v.stock >= 0), "هیچ موجودی منفی نشده");
  const colorShortfalls = await Order.countDocuments({ _id: { $in: colorBatch.map((o) => o._id) }, stockShortfall: true });
  assert.strictEqual(colorShortfalls, 4, "از ۸ خرید هم‌زمانِ دو رنگ، ۴ سفارش کمبود می‌خورند (هر رنگ ۲ موجودی)");
  console.log("✓ سناریو ۳: کسر هم‌زمانِ دو تنوع صحیح؛ موجودی کل همیشه با جمع تنوع‌ها هم‌خوان ماند (بدون موجودی شبح‌وار)");

  /* ── سناریو ۴ (دیتابیس واقعی): کسر تکراری مسدود است ── */
  const { applyOrderStock } = require(src("services", "inventory.js"));
  const five = await Product.create({ name: "پنج واحد", slug: "five-units-" + Date.now(), price: 500000, stock: 5, availability: "in" });
  const o5 = await pendingOrder(five, 2, "AUTH-M-D1");
  o5.paymentStatus = "paid";
  o5.status = "processing";
  await o5.save();
  const first = await applyOrderStock(o5);
  assert.strictEqual(first.applied, true);
  assert.deepStrictEqual(first.shortfalls, []);
  const stockAfterFirst = (await Product.findById(five._id).lean()).stock;
  assert.strictEqual(stockAfterFirst, 3, "۵ − ۲");
  const second = await applyOrderStock(o5);
  assert.strictEqual(second.applied, false, "claim اتمیک کسر دوم را مسدود می‌کند");
  assert.strictEqual((await Product.findById(five._id).lean()).stock, 3, "موجودی بعد از تلاش تکراری دست‌نخورده");
  console.log("✓ سناریو ۴: کسر تکراری همان سفارش مسدود شد (فقط یک‌بار مصرف)");

  server.close();
  await mongoose.disconnect();
  await mongod.stop();
  console.log("Order race condition (real MongoDB) test passed.");
})().catch(async (error) => {
  console.error(error);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
