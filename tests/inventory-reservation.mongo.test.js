// تست جامع رزرو اتمیک موجودی پیش از پرداخت — روی MongoDB واقعیِ موقت (mongodb-memory-server)
// هرگز به دیتابیس فروشگاه وصل نمی‌شود. مجموعهٔ کامل سناریوها دو بار اجرا می‌شود:
//   ۱) mongod استندالون (مسیر بدون تراکنش + جبران خطا)
//   ۲) mongod به‌صورت replica set (مسیر MongoDB Transaction)
// هم‌زمانی واقعی با Promise.all روی HTTP واقعی شبیه‌سازی می‌شود، نه دو فراخوانی ترتیبی.
// اجرا: npm i -D mongodb-memory-server && npm run test:inventory-reservation
process.env.MONGO_URI = "mongodb://memory/test";
process.env.JWT_SECRET = "test-secret";
process.env.ZARINPAL_MERCHANT_ID = "00000000-0000-0000-0000-000000000000";
process.env.ZARINPAL_SANDBOX = "true";
process.env.ZARINPAL_CALLBACK_URL = "https://example.test/api/payments/zarinpal/callback";
process.env.BALE_BOT_TOKEN = "test-bale-bot-token";
process.env.BALE_PAYMENT_TOKEN = "test-bale-pay-token";
process.env.BALE_WEBHOOK_AUTO_SETUP = "false";
process.env.DIGIPAY_USERNAME = "test-user";
process.env.DIGIPAY_PASSWORD = "test-pass";
process.env.DIGIPAY_CLIENT_ID = "test-client";
process.env.DIGIPAY_CLIENT_SECRET = "test-secret";

const assert = require("assert");
const path = require("path");
const crypto = require("crypto");
const Module = require("module");

let MongoMemoryServer, MongoMemoryReplSet;
try {
  const mms = require("mongodb-memory-server");
  MongoMemoryServer = mms.MongoMemoryServer;
  MongoMemoryReplSet = mms.MongoMemoryReplSet;
} catch (_) {
  // تستِ حیاتیِ رزرو هرگز به‌صورت «SKIP موفق» از استقرار عبور نمی‌کند:
  // نبودِ وابستگیِ تست یعنی شکستِ صریح (خروجی غیرصفر)، نه skip بی‌صدا.
  console.error("FAILED: tests/inventory-reservation.mongo.test.js — وابستگیِ تست mongodb-memory-server نصب نیست؛ نصب: npm i -D mongodb-memory-server");
  process.exit(1);
}

const src = (...p) => path.join(__dirname, "..", "backend", ...p);

/* ─────────────────────────── استاب‌ها ─────────────────────────── */

// مشتری‌های متفاوت: هر درخواست با هدر x-test-user کاربر خودش را می‌گیرد تا هم‌زمانیِ چند مشتری
// واقعی شبیه‌سازی شود (فراخوانی‌ها به یک سرور Express واقعی می‌روند و در MongoDB موقت ثبت می‌شوند).
const USERS = new Map(); // _id → user (برای استاب protect)
const LABELS = new Map(); // برچسب → user
function stub(file, exports) {
  const resolved = require.resolve(file);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
}
stub(src("middleware", "authMiddleware.js"), {
  protect: (req, res, next) => {
    req.user = USERS.get(String(req.headers["x-test-user"] || ""));
    next();
  },
});
stub(src("services", "behaviorAnalytics.js"), { recordBehaviorEvent: async () => ({}) });

// استاب axios: درگاه‌های زرین‌پال/دیجی‌پی/بله همگی موفق پاسخ می‌دهند؛ فراخوانی‌های بله لاگ می‌شوند.
const baleCalls = [];
let gatewaySeq = 700000;
const axiosStub = {
  post: async (url) => {
    if (url.includes("zarinpal.com") && url.endsWith("/request.json")) return { data: { data: { code: 100, authority: "A" + String(++gatewaySeq).padStart(32, "0") } } };
    if (url.includes("zarinpal.com") && url.endsWith("/verify.json")) return { data: { data: { code: 100, ref_id: ++gatewaySeq, card_pan: "6037****1234" } } };
    if (url.includes("oauth/token")) return { status: 200, data: { access_token: "test-token", refresh_token: "r", expires_in: 3600 } };
    if (url.includes("/tickets/")) return { status: 200, data: { result: { status: 0, title: "SUCCESS" }, redirectUrl: "https://digipay.test/pay" } };
    if (url.includes("/purchases/verify")) return { status: 200, data: { result: { status: 0, title: "SUCCESS" } } };
    if (url.includes("tapi.bale.ai")) {
      baleCalls.push(String(url.split("/bot")[1] || "").split("?")[0]);
      return { data: { ok: true, result: {} } };
    }
    throw new Error("آدرس ناشناخته در استاب axios: " + url);
  },
  get: async () => ({ data: {} }),
};
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === "axios") return axiosStub;
  return originalLoad.apply(this, arguments);
};

const mongoose = require("mongoose");
const express = require("express");
const Order = require(src("models", "Order.js"));
const Product = require(src("models", "Product.js"));
const Address = require(src("models", "Address.js"));
const Wallet = require(src("models", "Wallet.js"));
const WalletTransaction = require(src("models", "WalletTransaction.js"));
const DiscountCode = require(src("models", "DiscountCode.js"));
const orderExpiry = require(src("services", "orderExpiry.js"));
const inventory = require(src("services", "inventory.js"));

/* ─────────────────────────── ابزارهای تست ─────────────────────────── */

let seq = 0;
function mkUser(label) {
  const n = ++seq;
  const user = {
    _id: new mongoose.Types.ObjectId().toString(),
    mobile: `0912${String(n).padStart(7, "0")}`,
    firstName: "مشتری",
    lastName: label,
    baleChatId: String(5000 + n),
  };
  USERS.set(user._id, user);
  LABELS.set(label, user);
  return user;
}
const user = (label) => LABELS.get(label);

async function ensureAddress(u) {
  const existing = await Address.findOne({ user: u._id }).lean();
  if (existing) return existing;
  return Address.create({
    user: u._id,
    province: "تهران",
    city: "تهران",
    fullAddress: "خیابان تست، پلاک ۱",
    postalCode: "1234567890",
    receiverName: `${u.firstName} ${u.lastName}`,
    receiverMobile: u.mobile,
  });
}

async function postJSON(u, url, body) {
  const res = await fetch(base + url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-test-user": u._id },
    body: JSON.stringify(body || {}),
    redirect: "manual",
  });
  let json = null;
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, body: json };
}

async function createProduct({ name, stock, price = 1000000, variants = null }) {
  return Product.create({
    name,
    slug: `${name}-${Date.now()}-${++seq}`,
    price,
    stock,
    availability: "in",
    ...(variants ? { variants } : {}),
  });
}

// سفارش از مسیر واقعی ثبت سفارش (با رزرو اتمیک) — مستقیم POST /api/orders
async function createReservedOrder(u, product, quantity, extra = {}) {
  const address = await ensureAddress(u);
  const result = await postJSON(u, "/api/orders", {
    items: [{ productId: String(product._id), quantity, ...(extra.color ? { color: extra.color } : {}), ...(extra.storage ? { storage: extra.storage } : {}) }],
    addressId: String(address._id),
    paymentMethod: extra.paymentMethod || "zarinpal",
    ...(extra.discountCode ? { discountCode: extra.discountCode } : {}),
  });
  assert.strictEqual(result.status, 201, `ثبت سفارش ${u.lastName} باید موفق باشد — پاسخ: ${JSON.stringify(result.body)}`);
  const order = await Order.findById(result.body.order.id);
  assert.strictEqual(order.reservation.state, "reserved", "سفارش ثبت‌شده باید رزرو معتبر داشته باشد");
  return order;
}

async function backdateOrder(orderId, minutes) {
  const past = new Date(Date.now() - minutes * 60 * 1000);
  // createdAt توسط mongoose immutable است؛ با درایور بومی به گذشته برمی‌گردانیم.
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(String(orderId)) },
    { $set: { createdAt: past, "reservation.reservedAt": past, "reservation.expiresAt": new Date(past.getTime() + 10 * 60 * 1000) } },
  );
}

// سفارشِ بدون رزرو — شبیه‌سازی سفارش در جریانِ لحظهٔ استقرار یا کرش بین ساخت سفارش و ثبت دفترچه
async function reserveLessOrder(u, product, quantity) {
  return Order.create({
    user: u._id,
    items: [{ product: product._id, name: product.name, brand: product.brand || "", image: "", price: product.price, quantity, color: "", storage: "", warranty: "" }],
    shippingAddress: { receiverName: "گیرنده", receiverMobile: u.mobile, province: "تهران", city: "تهران", fullAddress: "خیابان تست ۱", postalCode: "1234567890" },
    subtotal: product.price * quantity, deliveryFee: 0, total: product.price * quantity,
    paymentMethod: "online",
    zarinpal: { authority: "AUTH-NO-RES-" + (++seq) },
  });
}

async function zarinRequest(u, orderId) {
  return postJSON(u, "/api/payments/zarinpal/request", { orderId: String(orderId) });
}
async function zarinCallback(authority) {
  const res = await fetch(`${base}/api/payments/zarinpal/callback?Authority=${authority}&Status=OK`, { redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") || "" };
}
function baleWebhookSecret() {
  return crypto.createHash("sha256").update(process.env.BALE_BOT_TOKEN || "").digest("hex");
}

let base = null; // آدرس سرور HTTP تست — در هر اجرا set می‌شود
let passed = 0;
function ok(message) {
  passed += 1;
  console.log(`  ✓ ${message}`);
}

/* ─────────────────────────── سناریوها ─────────────────────────── */

async function scenarioLastUnitSingleWinner() {
  console.log("  — سناریو ۱: موجودی یک عدد و دو مشتری هم‌زمان (معیار پذیرش)");
  const product = await createProduct({ name: "آخرین-واحد", stock: 1 });
  const [addr1, addr2] = [await ensureAddress(user("u1")), await ensureAddress(user("u2"))];
  const body = (productRef, addressRef) => ({ items: [{ productId: String(productRef._id), quantity: 1 }], addressId: String(addressRef._id), paymentMethod: "zarinpal" });
  const [r1, r2] = await Promise.all([
    postJSON(user("u1"), "/api/orders", body(product, addr1)),
    postJSON(user("u2"), "/api/orders", body(product, addr2)),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepStrictEqual(statuses, [201, 409], `دقیقاً یک سفارش موفق و یک رد شدِ کمبود موجودی: ${JSON.stringify([r1.body, r2.body])}`);
  const loser = r1.status === 409 ? r1 : r2;
  assert.strictEqual(loser.body.code, "INSUFFICIENT_STOCK", "کد خطای کمبود موجودی");
  assert.ok(/موجود نیست/.test(loser.body.message), "پیام مناسب کمبود موجودی پیش از ورود به درگاه");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "موجودی قابل فروش صفر");
  assert.strictEqual(await Order.countDocuments({ "items.product": product._id }), 1, "سفارش ردشده اصلاً باقی نمانده است");
  const winner = await Order.findOne({ "items.product": product._id }).lean();
  assert.strictEqual(winner.reservation.state, "reserved", "برنده رزرو باز دارد");
  const winnerUser = USERS.get(String(winner.user));
  const req1 = await zarinRequest(winnerUser, winner._id);
  assert.strictEqual(req1.status, 200, `مشتریِ دارای رزرو وارد درگاه می‌شود: ${JSON.stringify(req1.body)}`);
  assert.ok(req1.body.authority, "authority از درگاه گرفته شد");
  assert.strictEqual((await Order.findById(winner._id).lean()).reservation.state, "reserved", "رزرو پس از شروع پرداخت دست‌نخورده");
  ok("فقط یک مشتری رزرو کرد؛ دومی قبل از درگاه با پیام کمبود موجودی رد شد؛ برنده وارد درگاه شد");
}

async function scenarioFiveStockTenCustomers() {
  console.log("  — سناریو ۲: موجودی پنج عدد و ده مشتری هم‌زمان");
  const product = await createProduct({ name: "پنج-واحد", stock: 5 });
  const addresses = [];
  for (let i = 1; i <= 10; i += 1) addresses.push(await ensureAddress(user(`u${i}`)));
  const attempts = [];
  for (let i = 1; i <= 10; i += 1) {
    const u = user(`u${i}`);
    attempts.push(postJSON(u, "/api/orders", { items: [{ productId: String(product._id), quantity: 1 }], addressId: String(addresses[i - 1]._id), paymentMethod: "zarinpal" }));
  }
  const results = await Promise.all(attempts);
  const success = results.filter((r) => r.status === 201).length;
  const failed = results.filter((r) => r.status === 409).length;
  assert.strictEqual(success, 5, `فقط ۵ رزرو موفق: ${JSON.stringify(results.map((r) => r.status))}`);
  assert.strictEqual(failed, 5, "۵ درخواست با کمبود موجودی رد شد");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "موجودی صفر و هرگز منفی نشد");
  assert.strictEqual(await Order.countDocuments({ "items.product": product._id, "reservation.state": "reserved" }), 5, "۵ رزرو باز در دیتابیس");
  ok("از ۱۰ مشتری هم‌زمان فقط ۵ واحد رزرو شد؛ بدون موجودی منفی");
}

async function scenarioVariantConcurrency() {
  console.log("  — سناریو ۳: دو مشتری، یک Variant با موجودی یک عدد");
  const product = await createProduct({
    name: "تنوع-تکی",
    stock: 2,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }, { storage: "256", color: { name: "سفید" }, stock: 1 }],
  });
  for (const label of ["u3", "u4", "u5"]) await ensureAddress(user(label));
  const addressOf = async (label) => String((await ensureAddress(user(label)))._id);
  const attempt = async (label, color, storage) => postJSON(user(label), "/api/orders", { items: [{ productId: String(product._id), quantity: 1, color, storage }], addressId: await addressOf(label), paymentMethod: "zarinpal" });
  const [black1, black2] = await Promise.all([attempt("u3", "مشکی", "128"), attempt("u4", "مشکی", "128")]);
  assert.deepStrictEqual([black1.status, black2.status].sort(), [201, 409], "روی تنوع «مشکی» فقط یک مشتری موفق شد");
  const white = await attempt("u5", "سفید", "256");
  assert.strictEqual(white.status, 201, "رزرو تنوع دیگر مستقل و موفق");
  const fresh = await Product.findById(product._id).lean();
  assert.strictEqual(fresh.variants[0].stock, 0, "تنوع مشکی صفر شد");
  assert.strictEqual(fresh.variants[1].stock, 0, "تنوع سفید صفر شد (مستقل رزرو شد)");
  assert.strictEqual(fresh.stock, 0, "موجودی کل = جمع تنوع‌ها");
  ok("رزرو روی همان Variant انتخاب‌شده انجام شد و روی Variant دیگر اثری نگذاشت");
}

async function scenarioExpiryThenSecondCustomer() {
  console.log("  — سناریو ۴: انقضای رزرو سفارش اول و رزرو مشتری دوم");
  const product = await createProduct({ name: "انقضا-رزرو", stock: 1 });
  const order = await createReservedOrder(user("u6"), product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  await backdateOrder(order._id, 11);
  assert.strictEqual(await orderExpiry.expireOverdue({}, Date.now()), 1, "سفارش سررسیدشده لغو شد");
  const cancelled = await Order.findById(order._id).lean();
  assert.strictEqual(cancelled.status, "cancelled");
  assert.strictEqual(cancelled.reservation.state, "released", "رزرو پس از انقضا آزاد شد");
  assert.strictEqual(cancelled.reservation.stockRestored, true, "موجودی به استخر برگشت");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "واحد رزروشده دوباره قابل فروش شد");
  const second = await createReservedOrder(user("u7"), product, 1);
  assert.strictEqual(second.reservation.state, "reserved");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  ok("پس از انقضای رزرو اول، مشتری دوم همان موجودی را رزرو کرد");
  return { product, secondOrder: second };
}

async function scenarioCommitOnSuccess({ product, secondOrder }) {
  console.log("  — سناریو ۵: پرداخت موفق؛ رزرو به فروش قطعی تبدیل می‌شود و دوباره کسر نمی‌شود");
  await Order.updateOne({ _id: secondOrder._id }, { $set: { "zarinpal.authority": "AUTH-COMMIT-1" } });
  const cb = await zarinCallback("AUTH-COMMIT-1");
  assert.ok(cb.location.includes("success"), `کال‌بک موفق: ${cb.location}`);
  const paid = await Order.findById(secondOrder._id).lean();
  assert.strictEqual(paid.paymentStatus, "paid");
  assert.strictEqual(paid.status, "processing", "سفارش وارد روند عادی شد");
  assert.strictEqual(paid.reservation.state, "committed", "رزرو به فروش قطعی تبدیل شد");
  assert.ok(paid.reservation.committedAt, "زمان تبدیل ثبت شد");
  assert.strictEqual(paid.stockApplied, false, "مسیر کسرِ پس از پرداخت دیگر درگیر نشده است");
  const stockAfterCommit = (await Product.findById(product._id).lean()).stock;
  assert.strictEqual(stockAfterCommit, 0, "موجودی در تبدیل رزرو دوباره کسر نشد");
  await zarinCallback("AUTH-COMMIT-1"); // callback تکراری
  const dup = await Order.findById(secondOrder._id).lean();
  assert.strictEqual(dup.paymentStatus, "paid");
  assert.strictEqual(dup.reservation.state, "committed");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, stockAfterCommit, "callback تکراری موجودی را تغییر نداد");
  assert.strictEqual(dup.statusHistory.filter((h) => (h.note || "").includes("فروش قطعی")).length, 1, "تبدیل رزرو فقط یک‌بار ثبت شده است");
  ok("پرداخت موفق: تبدیل رزرو به فروش قطعی دقیقاً یک‌بار؛ callback تکراری بی‌اثر");
}

async function scenarioCancelReleasesOnce() {
  console.log("  — سناریو ۶ و ۱۰: پرداخت ناموفق/لغو و دو لغوی هم‌زمان — آزادسازی فقط یک‌بار");
  const product = await createProduct({ name: "لغو-رزرو", stock: 1 });
  const u = user("u8");
  const order = await createReservedOrder(u, product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  const cancelInit = { method: "POST", headers: { "x-test-user": u._id }, body: JSON.stringify({}) };
  const [c1, c2] = await Promise.all([
    fetch(`${base}/api/orders/${order.orderNumber}/cancel`, cancelInit).then((r) => r.status),
    fetch(`${base}/api/orders/${order.orderNumber}/cancel`, { ...cancelInit }).then((r) => r.status),
  ]);
  assert.ok([200, 409].includes(c1) && [200, 409].includes(c2), `پاسخ‌های لغو منطقی: ${c1}, ${c2}`);
  const cancelled = await Order.findById(order._id).lean();
  assert.strictEqual(cancelled.status, "cancelled");
  assert.strictEqual(cancelled.reservation.state, "released", "رزرو آزاد شد");
  assert.strictEqual(cancelled.reservation.stockRestored, true);
  const stockAfter = (await Product.findById(product._id).lean()).stock;
  assert.strictEqual(stockAfter, 1, "دو لغوی هم‌زمان فقط یک‌بار موجودی را برگرداندند");
  assert.strictEqual(cancelled.statusHistory.filter((h) => (h.note || "").includes("رزرو موجودی پس از لغو")).length, 1, "یادداشت آزادسازی فقط یک‌بار");
  await fetch(`${base}/api/orders/${order.orderNumber}/cancel`, cancelInit).then((r) => r.status); // لغوی سوم (ترتیبی)
  assert.strictEqual((await Product.findById(product._id).lean()).stock, stockAfter, "لغوی تکراری موجودی را تغییر نداد");
  ok("آزادسازی اتمیک و idempotent: دو لغوی هم‌زمان فقط یک‌بار موجودی را برگرداندند");
}

async function scenarioDiscountCapacityRace() {
  console.log("  — سناریو ۱۱: دو سفارش هم‌زمان با یک کد تخفیف محدود");
  const code = await DiscountCode.create({ code: "RESERV-TEST-" + (++seq), type: "percent", value: 10, usageLimit: 1, isActive: true });
  const p1 = await createProduct({ name: "تخفیف-یک", stock: 3 });
  const p2 = await createProduct({ name: "تخفیف-دو", stock: 3 });
  const u9 = user("u9");
  const u10 = user("u10");
  const [addr9, addr10] = [await ensureAddress(u9), await ensureAddress(u10)];
  const attempt = (u, product, addressRef) => postJSON(u, "/api/orders", { items: [{ productId: String(product._id), quantity: 1 }], addressId: String(addressRef._id), paymentMethod: "zarinpal", discountCode: code.code });
  const [r1, r2] = await Promise.all([attempt(u9, p1, addr9), attempt(u10, p2, addr10)]);
  assert.deepStrictEqual([r1.status, r2.status].sort(), [201, 400], "دقیقاً یک سفارش کد را گرفت و دومی با «ظرفیت تمام» رد شد");
  assert.strictEqual((await DiscountCode.findById(code._id).lean()).usedCount, 1, "ظرفیت مصرف‌شده دقیقاً ۱");
  const winner = r1.status === 201 ? r1 : r2;
  const winnerUser = r1.status === 201 ? u9 : u10;
  await fetch(`${base}/api/orders/${winner.body.order.id}/cancel`, { method: "POST", headers: { "x-test-user": winnerUser._id }, body: "{}" }).then((r) => r.status);
  assert.strictEqual((await DiscountCode.findById(code._id).lean()).usedCount, 0, "ظرفیت پس از لغو آزاد شد؛ هرگز منفی نشد");
  const loser = r1.status === 400 ? r1 : r2;
  assert.ok(/ظرفیت/.test(loser.body.message), "پیام ظرفیت کد تخفیف");
  ok("ظرفیت کد تخفیف هم‌زمان امن ماند؛ آزادسازی تنها و بدون منفی‌شدن");
}

async function scenarioWalletPath() {
  console.log("  — سناریو ۱۲-الف: پرداخت با کیف پول + بازیابی پس از کرش");
  const product = await createProduct({ name: "کیف-پول", stock: 2 });
  const u = user("u11");
  const order = await createReservedOrder(u, product, 1, { paymentMethod: "wallet" });
  await Wallet.create({ user: u._id, balance: 5000000 });
  const payRes = await postJSON(u, "/api/wallet/pay", { orderId: String(order._id) });
  assert.strictEqual(payRes.status, 200, `پرداخت کیف پول موفق: ${JSON.stringify(payRes.body)}`);
  const paid = await Order.findById(order._id).lean();
  assert.strictEqual(paid.paymentStatus, "paid");
  assert.strictEqual(paid.reservation.state, "committed", "رزرو به فروش قطعی تبدیل شد");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "موجودی فقط در رزرو کسر شده؛ تبدیل، کسر دوباره نکرده");
  assert.strictEqual(await WalletTransaction.countDocuments({ user: u._id, type: "purchase", order: order._id }), 1, "دقیقاً یک ردیف پرداخت در دفتر کیف پول");
  // کمبود موجودی کیف پول: وضعیت سفارش برمی‌گردد؛ رزرو باقی می‌ماند تا پس از شارژ دوباره پرداخت شود
  const u2 = user("u12");
  const order2 = await createReservedOrder(u2, product, 1, { paymentMethod: "wallet" });
  const failRes = await postJSON(u2, "/api/wallet/pay", { orderId: String(order2._id) });
  assert.strictEqual(failRes.status, 402, "پرداخت با کیف پولِ کم‌موجود رد شد");
  const rolledBack = await Order.findById(order2._id).lean();
  assert.strictEqual(rolledBack.paymentStatus, "unpaid");
  assert.strictEqual(rolledBack.status, "awaiting_payment", "وضعیت سفارش به حالت قبل برگشت");
  assert.strictEqual(rolledBack.reservation.state, "reserved", "رزرو برای تلاش بعدی باقی ماند");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "واحد همچنان برای همین سفارش رزرو است");
  // بازیابی پس از کرش: سفارش پرداخت‌شده با رزرو باز → reconcile تبدیل می‌کند
  await Order.updateOne({ _id: order._id }, { $set: { paymentStatus: "paid", status: "processing", "reservation.state": "reserved", "reservation.committedAt": null } });
  const summary = await inventory.reconcileReservations();
  assert.ok(summary.committedRecovered >= 1, `بازیابی رزرو بازِ سفارش پرداخت‌شده: ${JSON.stringify(summary)}`);
  const recovered = await Order.findById(order._id).lean();
  assert.strictEqual(recovered.reservation.state, "committed");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "بازیابی، موجودی را کسر نکرد");
  ok("کیف پول: کسر اتمیک + تبدیل رزرو؛ کمبود موجودی با Rollback وضعیت و حفظ رزرو؛ کرش قابل بازیابی");
}

async function scenarioBalePath() {
  console.log("  — سناریو ۱۲-ب: درگاه بله (فاکتور + وب‌هوک + تکرار وب‌هوک)");
  const product = await createProduct({ name: "بله-درگاه", stock: 2 });
  const u = user("u13");
  const address = await ensureAddress(u);
  const checkoutRes = await postJSON(u, "/api/payments/bale/checkout", { items: [{ productId: String(product._id), quantity: 1 }], addressId: String(address._id) });
  assert.strictEqual(checkoutRes.status, 201, `ثبت سفارش بله موفق: ${JSON.stringify(checkoutRes.body)}`);
  const order = await Order.findById(checkoutRes.body.order.id).lean();
  assert.strictEqual(order.reservation.state, "reserved", "سفارش بله هم با رزرو ثبت می‌شود");
  assert.strictEqual(order.balePayment.status, "sent", "فاکتور بله ارسال شد");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1);
  const secret = baleWebhookSecret();
  const webhookBody = {
    message: {
      chat: { id: Number(u.baleChatId) },
      from: { id: Number(u.baleChatId) },
      successful_payment: {
        invoice_payload: order.balePayment.payload,
        currency: "IRR",
        total_amount: order.balePayment.amountRial,
        telegram_payment_charge_id: "CHARGE-" + (++seq),
      },
    },
  };
  const post = () => fetch(`${base}/api/payments/bale/webhook/${secret}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(webhookBody) });
  const wh1 = await post();
  assert.strictEqual(wh1.status, 200);
  const paid = await Order.findById(order._id).lean();
  assert.strictEqual(paid.paymentStatus, "paid");
  assert.strictEqual(paid.reservation.state, "committed", "پرداخت بله: رزرو به فروش قطعی تبدیل شد");
  const stockAfter = (await Product.findById(product._id).lean()).stock;
  assert.strictEqual(stockAfter, 1, "موجودی در تبدیل رزرو دوباره کسر نشد");
  await post(); // وب‌هوک تکراری
  const dup = await Order.findById(order._id).lean();
  assert.strictEqual(dup.reservation.state, "committed");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, stockAfter, "وب‌هوک تکراری موجودی و وضعیت را تغییر نداد");
  // ثبت سفارش بله برای کالای ناموجود: سفارشی ساخته نمی‌شود و چیزی باقی نمی‌ماند
  const outUser = user("u14");
  const outRes = await postJSON(outUser, "/api/payments/bale/checkout", { items: [{ productId: String(product._id), quantity: 5 }], addressId: String((await ensureAddress(outUser))._id) });
  assert.ok(outRes.status >= 400, "سفارش بله برای کالای ناموجود رد شد");
  assert.strictEqual(await Order.countDocuments({ "items.product": product._id }), 1, "سفارش ناموفق بله پاک‌سازی شد");
  ok("بله: فاکتور فقط با رزرو صادر می‌شود؛ وب‌هوک تکراری بی‌اثر؛ ناموجود پاک‌سازی می‌شود");
}

async function scenarioDigipayPath() {
  console.log("  — سناریو ۱۲-ج: درگاه دیجی‌پی");
  const product = await createProduct({ name: "دیجی-پی", stock: 2 });
  const u = user("u15");
  const order = await createReservedOrder(u, product, 1, { paymentMethod: "digipay" });
  const requestRes = await postJSON(u, "/api/payments/digipay/request", { orderId: String(order._id) });
  assert.strictEqual(requestRes.status, 200, `صدور تیکت دیجی‌پی: ${JSON.stringify(requestRes.body)}`);
  const callbackRes = await fetch(`${base}/api/payments/digipay/callback?providerId=${encodeURIComponent(requestRes.body.providerId)}&trackingCode=TRK${++seq}&result=SUCCESS&type=11`, { redirect: "manual" });
  assert.ok(callbackRes.status === 302 || callbackRes.status === 200, "بازگشت از درگاه پردازش شد");
  const paid = await Order.findById(order._id).lean();
  assert.strictEqual(paid.paymentStatus, "paid");
  assert.strictEqual(paid.status, "processing");
  assert.strictEqual(paid.reservation.state, "committed", "پرداخت دیجی‌پی: رزرو به فروش قطعی تبدیل شد");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "بدون کسر دوباره");
  ok("دیجی‌پی: رزرو → تیکت → callback → تبدیل رزرو، بدون کسر دوباره");
}

async function scenarioLateCallback() {
  console.log("  — سناریو ۷: callback دیرهنگام پس از انقضای رزرو");
  // حالت الف: موجودی نیست (واحد توسط مشتری دیگری رزرو شده) → سفارش وارد روند عادی نمی‌شود
  const product = await createProduct({ name: "دیرهنگام-بی-موجودی", stock: 1 });
  const order = await createReservedOrder(user("u16"), product, 1);
  await Order.updateOne({ _id: order._id }, { $set: { "zarinpal.authority": "AUTH-LATE-1" } });
  await backdateOrder(order._id, 11);
  await orderExpiry.expireOverdue({}, Date.now());
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "پس از انقضا واحد آزاد شد");
  await createReservedOrder(user("u17"), product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  const cb = await zarinCallback("AUTH-LATE-1");
  assert.ok(cb.location.includes("success"), "پرداخت ثبت شد (پول از دست نرفته)");
  const late = await Order.findById(order._id).lean();
  assert.strictEqual(late.paymentStatus, "paid", "پرداخت دیرهنگام ثبت می‌شود");
  assert.strictEqual(late.status, "cancelled", "سفارش بدون موجودی وارد روند عادی نمی‌شود");
  assert.strictEqual(late.stockShortfall, true, "پرچم رسیدگی دستی/بازگشت وجه");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "موجودی منفی یا دوباره‌کسر نشد");
  // حالت ب: موجودی هست → دوباره رزرو و روند عادی
  const product2 = await createProduct({ name: "دیرهنگام-با-موجودی", stock: 1 });
  const order2 = await createReservedOrder(user("u18"), product2, 1);
  await Order.updateOne({ _id: order2._id }, { $set: { "zarinpal.authority": "AUTH-LATE-2" } });
  await backdateOrder(order2._id, 11);
  await orderExpiry.expireOverdue({}, Date.now());
  assert.strictEqual((await Product.findById(product2._id).lean()).stock, 1);
  await zarinCallback("AUTH-LATE-2");
  const late2 = await Order.findById(order2._id).lean();
  assert.strictEqual(late2.paymentStatus, "paid");
  assert.strictEqual(late2.status, "processing", "با موجودی موجود، سفارش دوباره وارد روند عادی شد");
  assert.strictEqual(late2.reservation.state, "committed");
  assert.strictEqual((await Product.findById(product2._id).lean()).stock, 0, "واحد دوباره اتمیک رزرو و مصرف شد");
  ok("callback دیرهنگام: بدون موجودی → paid اما cancelled + پرچم بازگشت وجه؛ با موجودی → رزرو دوباره و روند عادی");
}

async function scenarioRecovery() {
  console.log("  — سناریو ۹: کرش بین مراحل رزرو/پرداخت/ثبت نهایی — Recovery");
  // الف: لغوشده با رزرو باز (کرش بین لغو و آزادسازی)
  const product = await createProduct({ name: "بازیابی-لغو", stock: 1 });
  const u = user("u19");
  const order = await createReservedOrder(u, product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  await Order.updateOne({ _id: order._id }, { $set: { status: "cancelled" } }); // لغو بدون آزادسازی (کرش)
  const summary = await inventory.reconcileReservations();
  assert.ok(summary.releasedRecovered >= 1, `رزرو بازِ سفارش لغوشده آزاد شد: ${JSON.stringify(summary)}`);
  const released = await Order.findById(order._id).lean();
  assert.strictEqual(released.reservation.state, "released");
  assert.strictEqual(released.reservation.stockRestored, true);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "موجودی بازیابی شد");
  // ب: awaiting_payment بدون دفترچهٔ رزرو (کرش بین ساخت سفارش و ثبت دفترچه) → رزرو تنبل در شروع پرداخت
  const product2 = await createProduct({ name: "بازیابی-بدون-دفترچه", stock: 2 });
  const ghost = await reserveLessOrder(u, product2, 1);
  assert.strictEqual(ghost.reservation.state, "none");
  const reqRes = await zarinRequest(u, ghost._id);
  assert.strictEqual(reqRes.status, 200, "سفارش بدون دفترچه در شروع پرداخت، اتمیک رزرو می‌گیرد");
  assert.strictEqual((await Order.findById(ghost._id).lean()).reservation.state, "reserved", "رزرو تنبل ثبت شد");
  // ج: سفارشِ بدون رزرو وقتی موجودی نیست، رد می‌شود (هیچ مسیر پرداختی بدون رزرو جلو نمی‌رود)
  const product3 = await createProduct({ name: "بازیابی-بدون-موجودی", stock: 1 });
  const holder = await createReservedOrder(user("u20"), product3, 1);
  const ghost2 = await reserveLessOrder(u, product3, 1);
  const blocked = await zarinRequest(u, ghost2._id);
  assert.strictEqual(blocked.status, 409, "ورود به درگاه برای سفارشِ فاقد رزروِ بدون موجودی رد شد");
  assert.strictEqual(blocked.body.code, "INSUFFICIENT_STOCK");
  assert.strictEqual((await Order.findById(holder._id).lean()).reservation.state, "reserved");
  ok("بازیابی: رزرو بازِ لغوشده آزاد شد؛ سفارش بدون دفترچه در شروع پرداخت رزرو/رد اتمیک شد");
}

async function scenarioFlaggedManualReview() {
  console.log("  — سناریو ۹-د: کرش در میانهٔ آزادسازی — با دفترچهٔ نگهداشت بازیابی خودکار اتمیک؛ بدون دفترچه پرچم بررسی دستی");
  // الف: با دفترچهٔ نگهداشت (رزروهای عادیِ پس از استقرار) → بازیاب خودکار با گاردِ اتمیک همان واحدها را برمی‌گرداند.
  const product = await createProduct({ name: "پرچم-دستی-الف", stock: 1 });
  const order = await createReservedOrder(user("u21"), product, 1);
  // شبیه‌سازی کرش در میانهٔ آزادسازی: وضعیت آزاد شده ولی موجودی برنگشته (ردیف‌های hold روی محصول مانده‌اند)
  await Order.updateOne({ _id: order._id }, {
    $set: { status: "cancelled", "reservation.state": "released", "reservation.releasedAt": new Date(Date.now() - 3 * 60 * 1000), "reservation.releaseReason": "expired", "reservation.stockRestored": false },
  });
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "موجودی هنوز برنگشته (وضعیت کرش)");
  const summary = await inventory.reconcileReservations();
  assert.ok(summary.holdsAutoRestored >= 1, `بازیابی خودکار با دفترچهٔ نگهداشت: ${JSON.stringify(summary)}`);
  const recovered = await Order.findById(order._id).lean();
  assert.strictEqual(recovered.reservation.stockRestored, true, "بازیابی خودکار پرچم stockRestored را کامل می‌کند");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "واحد رزروشده با گاردِ اتمیک برگشته است");
  const beforeDouble = (await Product.findById(product._id).lean()).stock;
  await inventory.reconcileReservations();
  assert.strictEqual((await Product.findById(product._id).lean()).stock, beforeDouble, "اجرای دوبارهٔ بازیابی موجودی را دوبرابر نمی‌کند (idempotent)");
  // ب: رزرو قدیمیِ فاقد دفترچهٔ نگهداشت (شبیه سفارش‌های لحظهٔ استقرار) → بازیاب حدس نمی‌زند؛ پرچم بررسی دستی.
  const product2 = await createProduct({ name: "پرچم-دستی-ب", stock: 1 });
  const order2 = await createReservedOrder(user("u21"), product2, 1);
  const snapshotBeforeStrip = (await Order.findById(order2._id).lean()).reservation.items.map((item) => ({ ...item, holdKey: "" }));
  await Order.updateOne({ _id: order2._id }, {
    $set: {
      status: "cancelled",
      "reservation.state": "released",
      "reservation.releasedAt": new Date(Date.now() - 3 * 60 * 1000),
      "reservation.releaseReason": "expired",
      "reservation.stockRestored": false,
      "reservation.items": snapshotBeforeStrip,
    },
  });
  await inventory.reconcileReservations();
  const flagged = await Order.findById(order2._id).lean();
  assert.strictEqual(flagged.reservation.reconcileFlagged, true, "برای بررسی دستی ادمین پرچم خورد");
  assert.ok(flagged.statusHistory.some((h) => (h.note || "").includes("بررسی خودکار")), "یادداشت بررسی دستی در تاریخچه");
  assert.strictEqual((await Product.findById(product2._id).lean()).stock, 0, "بازیاب خودکار حدس نمی‌زند؛ موجودی دست‌نخورده برای بررسی دستی");
  ok("کرشِ میانهٔ آزادسازی: با دفترچهٔ نگهداشت بازیابی اتمیکِ خودکار؛ بدون دفترچه پرچم بررسی دستی");
}

async function scenarioSameUserDoubleClick() {
  console.log("  — سناریو ۱۴: دابل‌کلیک همان کاربر");
  const product = await createProduct({ name: "دابل-کلیک", stock: 1 });
  const u = user("u22");
  const address = await ensureAddress(u);
  const body = { items: [{ productId: String(product._id), quantity: 1 }], addressId: String(address._id), paymentMethod: "zarinpal" };
  const [r1, r2] = await Promise.all([postJSON(u, "/api/orders", body), postJSON(u, "/api/orders", body)]);
  assert.strictEqual([r1, r2].filter((r) => r.status === 201).length, 1, "فقط یک درخواست سفارش موفق می‌شود");
  assert.strictEqual(await Order.countDocuments({ user: u._id, "items.product": product._id, superseded: { $ne: true } }), 1, "فقط یک سفارش معتبر باقی می‌ماند");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "فقط یک واحد رزرو شد");
  assert.strictEqual(await Order.countDocuments({ user: u._id, "items.product": product._id, "reservation.state": "reserved" }), 1, "فقط یک رزرو باز");
  ok("دابل‌کلیک همان کاربر: دقیقاً یک سفارش و یک رزرو");
}

/* ─────────────────────────── اجرای مجموعه ─────────────────────────── */

async function waitTopology(expectedType, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const type = mongoose.connection?.client?.topology?.description?.type;
    if (!expectedType || type === expectedType) return type || "unknown";
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`topology به ${expectedType} نرسید`);
}

async function runSuite(label, { replSet }) {
  console.log(`\n━━━ مجموعهٔ سناریوها روی ${label} ━━━`);
  let mongod;
  if (replSet) {
    mongod = await MongoMemoryReplSet.create({ replSet: { count: 1, name: "rs0" } });
  } else {
    mongod = await MongoMemoryServer.create();
  }
  const uri = mongod.getUri("pixellife-reservation-test");
  await mongoose.connect(uri);
  const topo = await waitTopology(replSet ? "ReplicaSetWithPrimary" : null);
  console.log(`MongoDB موقت: ${uri.replace(/\/\/.*@/, "//")} (topology: ${topo})`);

  const expressApp = express();
  expressApp.use(express.json());
  expressApp.use("/api/orders", require(src("routes", "orders.js")));
  expressApp.use("/api/payments/zarinpal", require(src("routes", "zarinpalPayments.js")));
  expressApp.use("/api/payments/digipay", require(src("routes", "digipayPayments.js")));
  expressApp.use("/api/payments", require(src("routes", "balePayments.js")).router); // مثل app.js
  expressApp.use("/api/wallet", require(src("routes", "wallet.js")));
  expressApp.use(require(src("middleware", "errorHandler"))); // مثل app.js: خطاهای ApiError با همان شکلِ JSON پاسخ می‌شوند
  const server = require("http").createServer(expressApp);
  await new Promise((resolve) => server.listen(0, resolve));
  base = "http://127.0.0.1:" + server.address().port;

  for (let i = 1; i <= 22; i += 1) mkUser(`u${i}`);

  await scenarioLastUnitSingleWinner();
  await scenarioFiveStockTenCustomers();
  await scenarioVariantConcurrency();
  const expiryData = await scenarioExpiryThenSecondCustomer();
  await scenarioCommitOnSuccess({ product: expiryData.product, secondOrder: expiryData.secondOrder });
  await scenarioCancelReleasesOnce();
  await scenarioDiscountCapacityRace();
  await scenarioWalletPath();
  await scenarioBalePath();
  await scenarioDigipayPath();
  await scenarioLateCallback();
  await scenarioRecovery();
  await scenarioFlaggedManualReview();
  await scenarioSameUserDoubleClick();

  server.close();
  await mongoose.disconnect();
  await mongod.stop();
  console.log(`━━━ ${label}: همهٔ سناریوها گذشت (${passed} بررسی تجمعی) ━━━`);
}

(async () => {
  await runSuite("mongod استندالون (مسیر بدون تراکنش + جبران خطا)", { replSet: false });
  await runSuite("mongod replica set (مسیر MongoDB Transaction)", { replSet: true });
  console.log(`\nInventory reservation (real temp MongoDB) test passed — ${passed} بررسی در دو حالت اجرا.`);
  process.exit(0);
})().catch(async (error) => {
  console.error(error);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
