// تست‌های اجباریِ سخت‌سازیِ رزرو موجودی — روی MongoDB واقعیِ موقت (mongodb-memory-server)
// هرگز به دیتابیس فروشگاه وصل نمی‌شود. همهٔ سناریوها دو بار اجرا می‌شوند:
//   ۱) mongod استندالون (مسیر بدون تراکنش + دفترچهٔ نگهداشت + جبران خطا)
//   ۲) mongod به‌صورت replica set (مسیر MongoDB Transaction)
// پوششِ کاملِ مأموریتِ سخت‌سازی:
//   A. اعتبارسنجی Variant: سناریوهای ۱-۶ (بدون انتخاب/نامعتبر/مبهم/یکتای ناقص/استقلال Variant/
//      آزادسازی دقیق/استخر مستقل noVariantStock) + سناریو ۱۹ (محصول فاقد Variant از مسیر عادی)
//   B. دفترچهٔ Hold: کلید یکتا و مستقل (۴)، آزادسازیِ تکراری idempotent (۵)، پاک‌سازی اتمیک (۵،۶،۱۹)،
//      رزروِ تکراری بدون کسر دوباره (۱۰)، Holdِ سفارشِ دیگر آزاد نمی‌شود (۵)، حذفِ Variantِ هدف
//      با خطای قابل تشخیص + پرچمِ بررسی دستی (۱۷)
//   C. Crash Recovery: کرش پیش از ثبتِ دفترچه با ردیفِ متروکِ قدیمی (۱۱) و ردیفِ جوان (۱۲)،
//      کرش در میانهٔ آزادسازی (۱۳)، کرش در زمان Commit پس از پرداخت (۱۴)، سفارشِ حذف‌شده با
//      Holdِ باقی‌مانده (۱۵)، Holdِ سفارشِ منقضی (۱۶) — در همه: هیچ موجودی دوبار کم یا دوبار اضافه نمی‌شود
//   D. هم‌زمانی: Variant با موجودی ۱ و دو مشتری هم‌زمان → یک برنده، ردِ ۴۰۹ پیش از درگاه،
//      بدون موجودی منفی، یک Hold Key برای یک رزرو (۱۸)
//   E. گاردهای چهار درگاه پرداخت (زرین‌پال/دیجی‌پی/کیف پول/بله) بر ضد رزروِ منقضی + callback تکراری (۲۰)
//   (تست ایزولهٔ خودِ اسکریپت استقرار در tests/apply-script.test.js جداگانه است و روی سرور اجرا نمی‌شود)
// اجرا: npm i -D mongodb-memory-server && npm run test:inventory-reservation:hardening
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
const Module = require("module");

let MongoMemoryServer, MongoMemoryReplSet;
try {
  const mms = require("mongodb-memory-server");
  MongoMemoryServer = mms.MongoMemoryServer;
  MongoMemoryReplSet = mms.MongoMemoryReplSet;
} catch (_) {
  // تستِ حیاتی هرگز به‌صورت «SKIP موفق» از استقرار عبور نمی‌کند: نبودِ وابستگیِ تست = شکستِ صریح.
  console.error("FAILED: tests/inventory-reservation-hardening.mongo.test.js — وابستگیِ تست mongodb-memory-server نصب نیست؛ نصب: npm i -D mongodb-memory-server");
  process.exit(1);
}

const src = (...p) => path.join(__dirname, "..", "backend", ...p);

/* ─────────────────────────── استاب‌ها ─────────────────────────── */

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

// استاب axios: هر چهار درگاه (زرین‌پال/دیجی‌پی/بله + توکن‌ها) همیشه موفق پاسخ می‌دهند؛ فراخوانی‌های بله ثبت می‌شوند.
let gatewaySeq = 700000;
const baleCalls = [];
const axiosStub = {
  post: async (url, body) => {
    if (url.includes("zarinpal.com") && url.endsWith("/request.json")) return { data: { data: { code: 100, authority: "A" + String(++gatewaySeq).padStart(32, "0") } } };
    if (url.includes("zarinpal.com") && url.endsWith("/verify.json")) return { data: { data: { code: 100, ref_id: ++gatewaySeq, card_pan: "6037****1234" } } };
    if (url.includes("oauth/token")) return { status: 200, data: { access_token: "test-token", refresh_token: "r", expires_in: 3600 } };
    if (url.includes("/tickets/")) return { status: 200, data: { result: { status: 0, title: "SUCCESS" }, redirectUrl: "https://digipay.test/pay" } };
    if (url.includes("/purchases/verify")) return { status: 200, data: { result: { status: 0, title: "SUCCESS" } } };
    if (url.includes("tapi.bale.ai")) {
      baleCalls.push({ path: String(url.split("/").pop() || "").split("?")[0], body });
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
const crypto = require("crypto");
const Order = require(src("models", "Order.js"));
const Product = require(src("models", "Product.js"));
const Address = require(src("models", "Address.js"));
const Wallet = require(src("models", "Wallet.js"));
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

async function createProduct({ name, stock = 0, price = 1000000, variants = null, noVariantStock = undefined }) {
  return Product.create({
    name,
    slug: `${name}-${Date.now()}-${++seq}`,
    price,
    stock,
    availability: "in",
    ...(variants ? { variants } : {}),
    ...(noVariantStock !== undefined ? { noVariantStock } : {}),
  });
}

async function productHoldCount(productId) {
  const doc = await Product.collection.findOne({ _id: new mongoose.Types.ObjectId(String(productId)) }, { projection: { holds: 1 } });
  return (doc?.holds || []).length;
}

async function productHolds(productId) {
  const doc = await Product.collection.findOne({ _id: new mongoose.Types.ObjectId(String(productId)) }, { projection: { holds: 1 } });
  return doc?.holds || [];
}

// پیرکردن سنِ ردیفِ نگهداشت — برای شبیه‌سازی کرش‌های قدیمی (خارج از پنجرهٔ گاردِ سنِ ردیف)
async function ageHold(productId, key, minutes) {
  const past = new Date(Date.now() - minutes * 60 * 1000);
  await Product.updateOne({ _id: productId, "holds.key": key }, { $set: { "holds.$.at": past } });
}

// سفارشِ خام بدون رزرو — شبیه‌سازی سفارش در جریانِ لحظهٔ استقرار یا کرش بین ساخت سفارش و ثبت دفترچه
async function reserveLessOrder(u, product, quantity, extra = {}) {
  return Order.create({
    user: u._id,
    items: [{ product: product._id, name: product.name, brand: product.brand || "", image: "", price: product.price, quantity, color: extra.color || "", storage: extra.storage || "", warranty: "" }],
    shippingAddress: { receiverName: "گیرنده", receiverMobile: u.mobile, province: "تهران", city: "تهران", fullAddress: "خیابان تست ۱", postalCode: "1234567890" },
    subtotal: product.price * quantity, deliveryFee: 0, total: product.price * quantity,
    paymentMethod: "online",
  });
}

async function zarinRequest(u, orderId) {
  return postJSON(u, "/api/payments/zarinpal/request", { orderId: String(orderId) });
}
async function digipayRequest(u, orderId) {
  return postJSON(u, "/api/payments/digipay/request", { orderId: String(orderId) });
}
async function zarinCallback(authority) {
  const res = await fetch(`${base}/api/payments/zarinpal/callback?Authority=${encodeURIComponent(authority)}&Status=OK`, { redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") || "" };
}
function baleWebhookSecret() {
  return crypto.createHash("sha256").update(process.env.BALE_BOT_TOKEN || "").digest("hex");
}

// برگرداندن createdAt به گذشته (فیلد immutable؛ با درایور بومی) برای سناریوهای انقضا
async function backdateOrder(orderId, minutes) {
  const past = new Date(Date.now() - minutes * 60 * 1000);
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(String(orderId)) },
    { $set: { createdAt: past, "reservation.reservedAt": past, "reservation.expiresAt": new Date(past.getTime() + 10 * 60 * 1000) } },
  );
}

// سفارش از مسیر واقعی ثبت سفارش (با رزرو اتمیک) — مستقیم POST /api/orders
async function createReservedOrder(u, product, quantity, extra = {}) {
  const address = await ensureAddress(u);
  const result = await postJSON(u, "/api/orders", {
    items: [{ productId: String(product._id), quantity, ...(extra.color ? { color: extra.color } : {}), ...(extra.storage ? { storage: extra.storage } : {}) }],
    addressId: String(address._id),
    paymentMethod: extra.paymentMethod || "zarinpal",
  });
  assert.strictEqual(result.status, 201, `ثبت سفارش ${u.lastName} باید موفق باشد — پاسخ: ${JSON.stringify(result.body)}`);
  const order = await Order.findById(result.body.order.id);
  assert.strictEqual(order.reservation.state, "reserved", "سفارش ثبت‌شده باید رزرو معتبر داشته باشد");
  return order;
}

let base = null; // آدرس سرور HTTP تست — در هر اجرا set می‌شود
let IS_REPLSET = false; // در هر مجموعه set می‌شود؛ رفتارِ پس از کرش بین دو حالت فرق می‌کند
let passed = 0;
function ok(message) {
  passed += 1;
  console.log(`  ✓ ${message}`);
}

/* ─────────────────────────── سناریوها ─────────────────────────── */

// ۱) محصول Variantدار بدون انتخاب رنگ/حافظه → رد با خطای مشخص؛ هیچ چیزی تغییر نمی‌کند.
async function scenarioVariantWithoutSelectionRejected() {
  console.log("  — اجباری ۱: Variantدار بدون انتخاب رنگ/حافظه → رزرو رد می‌شود");
  const product = await createProduct({
    name: "تنوع-بدون-انتخاب",
    stock: 2,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }, { storage: "256", color: { name: "سفید" }, stock: 1 }],
  });
  const before = await Product.findById(product._id).lean();
  const u = user("h1");
  const address = await ensureAddress(u);
  const result = await postJSON(u, "/api/orders", {
    items: [{ productId: String(product._id), quantity: 1 }], // بدون color/storage
    addressId: String(address._id),
    paymentMethod: "zarinpal",
  });
  assert.strictEqual(result.status, 409, `ثبت سفارش باید ۴۰۹ باشد: ${JSON.stringify(result.body)}`);
  assert.strictEqual(result.body.code, "VARIANT_SELECTION_REQUIRED", `کد خطای انتخابِ Variant: ${JSON.stringify(result.body)}`);
  const after = await Product.findById(product._id).lean();
  assert.strictEqual(after.stock, before.stock, "موجودی تجمیعی محصول دست‌نخورده (هیچ کسرِ شبح‌واری)");
  assert.deepStrictEqual(after.variants.map((v) => v.stock), [1, 1], "موجودی هر دو Variant دست‌نخورده");
  assert.strictEqual(await productHoldCount(product._id), 0, "هیچ ردیفِ نگهداشتی ثبت نشده");
  assert.strictEqual(await Order.countDocuments({ "items.product": product._id }), 0, "سفارشِ ردشده اصلاً باقی نمانده است");
  // همین محصول بدون انتخاب از نگاه checkout هم ناموجود است (رفتارِ سبد/قیمت‌گذاری با انتخابِ معتبرِ قبلی دست‌نخورده)
  const { availableStock } = inventory;
  assert.strictEqual(availableStock(before, { storage: "128", color: "مشکی" }), 1, "با انتخابِ معتبر موجودیِ همان Variant دیده می‌شود");
  assert.strictEqual(availableStock(before, {}), 0, "بدون انتخابِ معتبر صفر — نه موجودی تجمیعی");
  ok("رزروِ Variant بدون انتخابِ معتبر غیرممکن شد؛ نه کسرِ تجمیعی و نه ردیفِ نگهداشت ثبت شد");
}

// ۲) رنگ معتبر + حافظهٔ نامعتبر → رد با VARIANT_NOT_FOUND.
async function scenarioInvalidStorageRejected() {
  console.log("  — اجباری ۲: رنگ معتبر + حافظهٔ نامعتبر → رزرو رد می‌شود");
  const product = await createProduct({
    name: "تنوع-حافظه-نامعتبر",
    stock: 2,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }, { storage: "256", color: { name: "مشکی" }, stock: 1 }],
  });
  const before = await Product.findById(product._id).lean();
  const u = user("h2");
  const address = await ensureAddress(u);
  const result = await postJSON(u, "/api/orders", {
    items: [{ productId: String(product._id), quantity: 1, color: "مشکی", storage: "512GB" }],
    addressId: String(address._id),
    paymentMethod: "zarinpal",
  });
  assert.strictEqual(result.status, 409, `ثبت سفارش باید ۴۰۹ باشد: ${JSON.stringify(result.body)}`);
  assert.strictEqual(result.body.code, "VARIANT_NOT_FOUND", `کد خطای Variant نامعتبر: ${JSON.stringify(result.body)}`);
  const after = await Product.findById(product._id).lean();
  assert.deepStrictEqual(after.variants.map((v) => v.stock), [1, 1], "موجودی Variantها دست‌نخورده");
  assert.strictEqual(after.stock, before.stock, "موجودی تجمیعی دست‌نخورده");
  assert.strictEqual(await productHoldCount(product._id), 0, "ردیفِ نگهداشتی ثبت نشده");
  assert.strictEqual(await Order.countDocuments({ "items.product": product._id }), 0, "سفارشِ ردشده باقی نمانده است");
  ok("ترکیبِ نامعتبرِ رنگ/حافظه با خطای مشخص رد شد و هیچ کسری رخ نداد");
}

// ۳) انتخاب مبهم → رد؛ انتخابِ ناقصِ‌اما‌یکتا → رزرو روی همان Variant.
async function scenarioAmbiguousAndUniquePartial() {
  console.log("  — اجباری ۳: انتخاب مبهم رد می‌شود؛ انتخابِ ناقصِ‌اما‌یکتا روی همان Variant رزرو می‌شود");
  // مبهم: دو Variant با رنگِ «مشکی» و حافظه‌های متفاوت؛ انتخابِ فقطِ رنگ مبهم است.
  const ambiguous = await createProduct({
    name: "تنوع-مبهم",
    stock: 4,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 2 }, { storage: "256", color: { name: "مشکی" }, stock: 2 }],
  });
  const u = user("h3");
  const address = await ensureAddress(u);
  const result = await postJSON(u, "/api/orders", {
    items: [{ productId: String(ambiguous._id), quantity: 1, color: "مشکی" }],
    addressId: String(address._id),
    paymentMethod: "zarinpal",
  });
  assert.strictEqual(result.status, 409, `انتخابِ مبهم باید ۴۰۹ باشد: ${JSON.stringify(result.body)}`);
  assert.strictEqual(result.body.code, "VARIANT_AMBIGUOUS", `کد خطای انتخابِ مبهم: ${JSON.stringify(result.body)}`);
  assert.deepStrictEqual((await Product.findById(ambiguous._id).lean()).variants.map((v) => v.stock), [2, 2], "موجودی Variantها دست‌نخورده");
  assert.strictEqual(await productHoldCount(ambiguous._id), 0, "ردیفِ نگهداشتی برای انتخابِ مبهم ثبت نشده");
  // ناقصِ‌اما‌یکتا: یک Variant با حافظهٔ متفاوت و رنگِ دیگر؛ انتخابِ فقطِ رنگ به‌طور یکتا همان Variant را تعیین می‌کند.
  const unique = await createProduct({
    name: "تنوع-یکتای-ناقص",
    stock: 2,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }, { storage: "256", color: { name: "سفید" }, stock: 1 }],
  });
  const order = await createReservedOrder(u, unique, 1, { color: "سفید" });
  assert.strictEqual(order.items[0].color, "سفید");
  const fresh = await Product.findById(unique._id).lean();
  assert.deepStrictEqual(fresh.variants.map((v) => v.stock), [1, 0], "فقط Variantِ تطبیق‌یافتهٔ یکتا کسر شد");
  assert.strictEqual(fresh.variants[0].stock, 1, "Variantِ دیگر دست‌نخورده");
  ok("انتخابِ مبهم با VARIANT_AMBIGUOUS رد شد؛ انتخابِ ناقصِ‌اما‌یکتا دقیقاً روی همان Variant رزرو شد");
}

// ۴) دو Variant مستقل، دو مشتری → رزرو هر کدام فقط روی همان Variant؛ دفترچهٔ نگهداشتِ جدا برای هر قلم.
async function scenarioTwoIndependentVariants() {
  console.log("  — اجباری ۴: دو Variant مستقل → رزرو هر مشتری فقط روی همان Variant");
  const product = await createProduct({
    name: "تنوع-دوگانه",
    stock: 4,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 2 }, { storage: "256", color: { name: "سفید" }, stock: 2 }],
  });
  const orderBlack = await createReservedOrder(user("h4"), product, 2, { color: "مشکی", storage: "128" });
  const orderWhite = await createReservedOrder(user("h5"), product, 1, { color: "سفید", storage: "256" });
  const fresh = await Product.findById(product._id).lean();
  assert.deepStrictEqual(fresh.variants.map((v) => v.stock), [0, 1], "کسرِ هر Variant مستقل و دقیق");
  assert.strictEqual(fresh.stock, 1, "موجودی تجمیعی = جمعِ Variantها");
  // هر سفارش کلیدِ نگهداشتِ خودش را دارد؛ روی محصول هم دو ردیفِ مستقل با همان کلیدها ثبت شده است.
  const blackKeys = orderBlack.reservation.items.map((item) => item.holdKey).filter(Boolean);
  const whiteKeys = orderWhite.reservation.items.map((item) => item.holdKey).filter(Boolean);
  assert.strictEqual(blackKeys.length, 1, "سفارشِ مشکی یک کلیدِ نگهداشت دارد");
  assert.strictEqual(whiteKeys.length, 1, "سفارشِ سفید یک کلیدِ نگهداشت دارد");
  assert.notStrictEqual(blackKeys[0], whiteKeys[0], "کلیدهای دو رزروِ جدا یکی نیست");
  const holdDoc = await Product.findById(product._id).select("+holds").lean();
  const holdKeys = (holdDoc.holds || []).map((hold) => String(hold.key)).sort();
  assert.deepStrictEqual(holdKeys, [...blackKeys, ...whiteKeys].sort(), "ردیف‌های نگهداشتِ روی محصول دقیقاً کلیدهای دو رزرو است");
  const blackHold = (holdDoc.holds || []).find((hold) => String(hold.key) === blackKeys[0]);
  assert.strictEqual(blackHold.target, "variant", "ردیفِ نگهداشتِ نوع Variant");
  assert.strictEqual(blackHold.storage, "128", "ردیفِ نگهداشت دقیقاً همان Variant (storage)");
  assert.strictEqual(blackHold.color, "مشکی", "ردیفِ نگهداشت دقیقاً همان Variant (color)");
  ok("رزروهای دو Variant مستقل بودند؛ دفترچهٔ نگهداشتِ هر قلم دقیقاً همان Variant را نشانی می‌دهد");
  return { product, orderBlack, orderWhite, blackKeys };
}

// ۵) آزادسازی رزرو Variant → فقط همان Variant برمی‌گردد؛ رزرو Variant دیگر دست‌نخورده.
async function scenarioVariantReleaseExact({ product, orderBlack, orderWhite, blackKeys }) {
  console.log("  — اجباری ۵: آزادسازی رزرو Variant → فقط همان Variant برمی‌گردد");
  const before = await Product.findById(product._id).lean();
  assert.deepStrictEqual(before.variants.map((v) => v.stock), [0, 1], "وضعیت پیش از آزادسازی");
  const result = await inventory.releaseReservation(orderBlack, "user_cancel");
  assert.strictEqual(result.released, true, "آزادسازی انجام شد");
  assert.strictEqual(result.stockRestored, true, "موجودی برگشته است");
  const after = await Product.findById(product._id).lean();
  assert.deepStrictEqual(after.variants.map((v) => v.stock), [2, 1], "فقط Variantِ آزادشده (مشکی/128) دوتا برگشت؛ سفید دست‌نخورده");
  assert.strictEqual(after.stock, 3, "موجودی تجمیعی = جمعِ Variantها");
  const holdDoc = await Product.findById(product._id).select("+holds").lean();
  const remainKeys = (holdDoc.holds || []).map((hold) => String(hold.key));
  assert.deepStrictEqual(remainKeys.sort(), [...(orderWhite.reservation.items.map((item) => item.holdKey))].sort(), "فقط ردیفِ نگهداشتِ سفارشِ آزادشده پاک شد؛ رزروِ سفید باقی است");
  // آزادسازیِ دوباره (idempotent): هیچ افزایشِ دوباری رخ نمی‌دهد.
  const double = await inventory.releaseReservation(orderBlack, "user_cancel");
  assert.strictEqual(double.released, false, "آزادسازیِ دوباره claim نمی‌شود");
  const final = await Product.findById(product._id).lean();
  assert.deepStrictEqual(final.variants.map((v) => v.stock), [2, 1], "آزادسازیِ تکراری موجودی را تغییر نداد");
  ok("آزادسازی دقیقاً روی همان Variant بود و اجرای دوباره هم idempotent ماند");
}

// ۶) استخرِ مستقلِ noVariantStock: رزروِ بدون انتخاب فقط از آن استخر؛ Variantها دست‌نخورده.
async function scenarioNoVariantStockPool() {
  console.log("  — اجباری ۶: استخرِ مستقلِ noVariantStock → رزرو/آزادسازیِ بدون انتخاب فقط از همان استخر");
  const product = await createProduct({
    name: "تنوع-با-موجودی-مستقل",
    stock: 3,
    noVariantStock: 3,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 2 }, { storage: "256", color: { name: "سفید" }, stock: 1 }],
  });
  const order = await createReservedOrder(user("h6"), product, 2); // بدون انتخاب رنگ/حافظه
  const fresh = await Product.findById(product._id).lean();
  assert.strictEqual(fresh.noVariantStock, 1, "فقط استخرِ مستقل کسر شد (۳ → ۱)");
  assert.deepStrictEqual(fresh.variants.map((v) => v.stock), [2, 1], "Variantها کاملاً دست‌نخورده");
  assert.strictEqual(fresh.stock, 3, "موجودی تجمیعی Variantها دست‌نخورده");
  assert.strictEqual(await productHoldCount(product._id), 1, "یک ردیفِ نگهداشت برای رزروِ بدون انتخاب");
  const holdDoc = await Product.findById(product._id).select("+holds").lean();
  assert.strictEqual((holdDoc.holds || [])[0].target, "noVariantStock", "ردیفِ نگهداشت به استخرِ مستقل اشاره می‌کند");
  // آزادسازی: برگشت دقیقاً به همان استخر.
  const released = await inventory.releaseReservation(order, "user_cancel");
  assert.strictEqual(released.stockRestored, true);
  const after = await Product.findById(product._id).lean();
  assert.strictEqual(after.noVariantStock, 3, "استخرِ مستقل کامل برگشت");
  assert.deepStrictEqual(after.variants.map((v) => v.stock), [2, 1], "Variantها همچنان دست‌نخورده");
  assert.strictEqual(await productHoldCount(product._id), 0, "ردیفِ نگهداشت پاک شد");
  const { availableStock } = inventory;
  assert.strictEqual(availableStock(after, {}), 3, "بدون انتخاب: موجودیِ استخرِ مستقل دیده می‌شود (رفتارِ جدیدِ فقط برای حالتِ تعریف‌شده)");
  assert.strictEqual(availableStock(after, { storage: "128", color: "مشکی" }), 2, "با انتخاب: موجودیِ همان Variant");
  ok("رزروِ بدون انتخاب فقط از استخرِ مستقلِ noVariantStock رفت و دقیقاً به همان برگشت");
}

// ۷) شکستِ جبرانِ رزروی چندقلمی: قابل تشخیص + ثبتِ پایدار + بازیابیِ اتمیکِ خودکار + idempotent.
async function scenarioMultiItemCompensationFailure() {
  console.log("  — اجباری ۷: شکستِ جبرانِ چندقلمی → ثبتِ پایدار، قابل تشخیص و بازیابیِ اتمیکِ خودکار");
  const productA = await createProduct({ name: "جبران-قلم-اول", stock: 5 }); // قلمِ اول: کسر می‌شود
  const productB = await createProduct({
    name: "جبران-قلم-دوم",
    stock: 1,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 0 }], // قلمِ دوم: رزرو ناموفق
  });
  const u = user("h7");
  const address = await ensureAddress(u);
  const created = await Order.create({
    user: u._id,
    items: [
      { product: productA._id, name: productA.name, price: productA.price, quantity: 2, color: "", storage: "" },
      { product: productB._id, name: productB.name, price: productB.price, quantity: 1, color: "مشکی", storage: "128" },
    ],
    shippingAddress: { receiverName: "گیرنده", receiverMobile: u.mobile, province: "تهران", city: "تهران", fullAddress: "خیابان تست ۱", postalCode: "1234567890" },
    subtotal: 1000000, deliveryFee: 0, total: 1000000, paymentMethod: "online",
  });
  const beforeA = (await Product.findById(productA._id).lean()).stock;
  // تزریقِ خطا در همان برگرداندنِ قلمِ اول (شبیه‌سازی خطای سرور در میانهٔ جبران روی استقرار بدون تراکنش)
  const originalUpdateOne = Product.updateOne.bind(Product);
  let injected = 0;
  Product.updateOne = async function (filter, update, ...rest) {
    if (update && update.$pull && update.$pull.holds && injected === 0) {
      injected += 1;
      throw new Error("خطای تزریق‌شدهٔ تست در جبران");
    }
    return originalUpdateOne(filter, update, ...rest);
  };
  let result;
  try {
    result = await inventory.reserveForNewOrder(created);
  } finally {
    Product.updateOne = originalUpdateOne;
  }
  assert.strictEqual(result.ok, false, "رزرو ناموفق گزارش شد");
  assert.strictEqual(result.reason, "insufficient_stock", `دلیلِ شکست: ${result.reason}`);
  if (result.compensationPending === true) {
    // مسیر استندالون (بدون تراکنش): جبرانِ قلمِ اول شکست خورده؛ ثبتِ پایدار روی محصول مانده است.
    assert.strictEqual(injected, 1, "خطای تزریق‌شده دقیقاً یک‌بار در جبران خورده است");
    // ثبتِ پایدار: ردیفِ holdِ قلمِ اول روی محصول مانده است — همان چیزی که بازیابیِ خودکار را ممکن می‌کند.
    assert.strictEqual(await productHoldCount(productA._id), 1, "ردیفِ نگهداشتِ قلمِ جبران‌نشده روی محصول پایدار مانده است");
    const stuckStock = (await Product.findById(productA._id).lean()).stock;
    assert.strictEqual(stuckStock, beforeA - 2, "واحدهای قلمِ جبران‌نشده هنوز کسر هستند (وضعیت ناقصِ ثبت‌شده)");
    // بازیابیِ خودکار: سفارشِ ردشده از نگاه بازیابی «مرده» است؛ همان واحدها اتمیک برمی‌گردند.
    await Order.updateOne({ _id: created._id }, { $set: { status: "cancelled" } });
    const recovered = await inventory.recoverOrphanHolds();
    assert.strictEqual(recovered.restored, 1, `بازیابیِ خودکار: ${JSON.stringify(recovered)}`);
    const restoredStock = (await Product.findById(productA._id).lean()).stock;
    assert.strictEqual(restoredStock, beforeA, "موجودیِ قلمِ جبران‌نشده کامل برگشت");
    assert.strictEqual(await productHoldCount(productA._id), 0, "ردیفِ نگهداشت پس از بازیابی پاک شد");
    // idempotent: اجرای دوبارهٔ بازیابی هیچ افزایشِ دوباری نمی‌سازد.
    const again = await inventory.recoverOrphanHolds();
    assert.strictEqual(again.restored, 0, "اجرای دوبارهٔ بازیابی چیزی دوباره برنمی‌گرداند");
    assert.strictEqual((await Product.findById(productA._id).lean()).stock, beforeA, "موجودی پس از بازیابیِ دوباره دست‌نخورده");
    ok("استندالون — شکستِ جبران: گزارش شد (compensationPending)، ثبتِ پایدار ماند و بازیابیِ خودکار اتمیک و idempotent بود");
  } else {
    // مسیر تراکنش (replica set): شکستِ قلمِ دوم کل تراکنش را abort کرده؛ نه جبرانی لازم است و نه اثری مانده.
    assert.strictEqual(injected, 0, "در حالت تراکنش جبران اجرا نمی‌شود (abort همه‌چیز را rollback می‌کند)");
    assert.strictEqual(await productHoldCount(productA._id), 0, "در حالت تراکنش هیچ ردیفِ نگهداشتی باقی نمانده");
    const rolledBack = await Product.findById(productA._id).lean();
    assert.strictEqual(rolledBack.stock, beforeA, "در حالت تراکنش کسرِ قلمِ اول هم rollback شده است");
    ok("تراکنش — شکستِ قلمِ دوم: همه‌چیز اتمیک rollback شد؛ نه جبرانِ دستی و نه هیچ اثری باقی ماند");
  }
}

// ۸) سازگاریِ مسیرِ قدیمی: رزروِ بدون holdKey در آزادسازی مثل قبل برگردانده می‌شود.
async function scenarioLegacyReleaseFallback() {
  console.log("  — اجباری ۸: رزروِ قدیمیِ بدون دفترچهٔ نگهداشت در آزادسازی مثل قبل برمی‌گردد");
  const product = await createProduct({
    name: "سازگاری-قدیمی",
    stock: 1,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }],
  });
  const order = await createReservedOrder(user("h8"), product, 1, { color: "مشکی", storage: "128" });
  // شبیه‌سازی رزروِ پیش از استقرارِ دفترچهٔ نگهداشت: کلیدها خالی و ردیف‌های hold حذف.
  // اسنپ‌شات با .lean() خوانده می‌شود تا فیلدهای سندِ mongoose در spread از دست نروند.
  const freshOrder = await Order.findById(order._id).lean();
  const strippedItems = freshOrder.reservation.items.map((item) => ({ ...item, holdKey: "" }));
  assert.ok(strippedItems[0].product && strippedItems[0].quantity >= 1, "اسنپ‌شاتِ خنثی‌شده از holdKey همچنان اقلام را دارد");
  await Product.updateOne({ _id: product._id }, { $set: { holds: [] } });
  await Order.updateOne({ _id: order._id }, { $set: { "reservation.items": strippedItems } });
  const released = await inventory.releaseReservation(order, "user_cancel");
  assert.strictEqual(released.released, true);
  assert.strictEqual(released.stockRestored, true, "مسیرِ قدیمی موجودی را برگرداند");
  const after = await Product.findById(product._id).lean();
  assert.strictEqual(after.variants[0].stock, 1, "برگرداندنِ همان Variant در مسیرِ قدیمی");
  assert.strictEqual(after.stock, 1, "موجودی تجمیعی برگشت");
  ok("رزروهای پیش از استقرار (بدون holdKey) در آزادسازی همچنان درست کار می‌کنند");
}

// ۹) رزروِ چندقلمی همه‌یا-هیچ: شکستِ قلمِ دوم، قلمِ اول را کامل جبران می‌کند (مسیر سالم).
async function scenarioMultiItemAllOrNothing() {
  console.log("  — اجباری ۹: رزروِ چندقلمی همه‌یا-هیچ در مسیرِ سالمِ جبران");
  const productA = await createProduct({
    name: "همه‌یا-هیچ-اول",
    stock: 2,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 2 }],
  });
  const productB = await createProduct({ name: "همه‌یا-هیچ-دوم", stock: 0 });
  const u = user("h9");
  const created = await Order.create({
    user: u._id,
    items: [
      { product: productA._id, name: productA.name, price: productA.price, quantity: 1, color: "مشکی", storage: "128" },
      { product: productB._id, name: productB.name, price: productB.price, quantity: 1, color: "", storage: "" },
    ],
    shippingAddress: { receiverName: "گیرنده", receiverMobile: u.mobile, province: "تهران", city: "تهران", fullAddress: "خیابان تست ۲", postalCode: "1234567890" },
    subtotal: 1000000, deliveryFee: 0, total: 1000000, paymentMethod: "online",
  });
  const result = await inventory.reserveForNewOrder(created);
  assert.strictEqual(result.ok, false, "رزرو به‌خاطر قلمِ دوم ناموفق");
  assert.ok(!result.compensationPending, "هیچ جبرانِ ناقصی گزارش نشد");
  const afterA = await Product.findById(productA._id).lean();
  assert.strictEqual(afterA.variants[0].stock, 2, "Variantِ قلمِ اول کامل برگشت (جبرانِ دقیقِ همان Variant / rollbackِ تراکنش)");
  assert.strictEqual(afterA.stock, 2, "موجودی تجمیعی قلمِ اول = جمعِ Variantها");
  assert.strictEqual(await productHoldCount(productA._id), 0, "ردیفِ نگهداشتِ قلمِ اول پاک شد");
  assert.strictEqual((await Product.findById(productB._id).lean()).stock, 0, "قلمِ دوم هیچ اثری ندارد");
  ok("شکستِ قلمِ دوم، قلمِ اول را دقیقاً و کامل جبران کرد (همه‌یا-هیچ)");
}

// ۱۰) رزروِ تکراریِ همان سفارش: هیچ کسرِ دوباری رخ نمی‌دهد (گاردِ دفترچهٔ رزرو + جبرانِ تلاشِ دوم).
async function scenarioDoubleReserveNoDoubleDecrement() {
  console.log("  — اجباری ۱۰: رزروِ تکراریِ همان سفارش → هیچ کسرِ دوباری");
  const product = await createProduct({ name: "رزرو-دوباره", stock: 2 });
  const order = await createReservedOrder(user("h10"), product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1);
  assert.strictEqual(await productHoldCount(product._id), 1);
  const again = await inventory.reserveForNewOrder(order);
  assert.strictEqual(again.ok, false, `رزروِ دوم باید رد شود: ${JSON.stringify(again)}`);
  const after = await Product.findById(product._id).lean();
  assert.strictEqual(after.stock, 1, "کسرِ تلاشِ دوم با جبرانِ اتمیک خنثی شد؛ موجودی همان ۱ است");
  assert.strictEqual(await productHoldCount(product._id), 1, "فقط ردیفِ رزروِ اصلی باقی است");
  ok("رزروِ تکراریِ همان سفارش نه موجودی را دوباره کم کرد و نه ردیفِ تکراری گذاشت");
}

// شبیه‌سازی دقیق کرشِ میانهٔ رزرو: کسر + ردیفِ نگهداشت انجام شده اما ثبتِ دفترچه روی سفارش شکسته است.
async function crashMidReservation(order) {
  const originalFindOneAndUpdate = Order.findOneAndUpdate.bind(Order);
  let fired = 0;
  Order.findOneAndUpdate = async function (filter, update, ...rest) {
    if (filter && filter["reservation.state"] === "none" && fired === 0) {
      fired += 1;
      throw new Error("کرشِ تزریق‌شدهٔ تست پیش از ثبتِ دفترچهٔ رزرو");
    }
    return originalFindOneAndUpdate(filter, update, ...rest);
  };
  let threw = false;
  try {
    await inventory.reserveForNewOrder(order);
  } catch (_) {
    threw = true; // کرشِ تزریقی از مسیر رزرو بیرون می‌آید (مثل کرش واقعی پروسه)
  } finally {
    Order.findOneAndUpdate = originalFindOneAndUpdate;
  }
  assert.strictEqual(fired, 1, "کرش دقیقاً در نقطهٔ ثبتِ دفترچه تزریق شد");
  assert.strictEqual(threw, true, "خطای تزریق‌شده باید از رزرو بیرون بپرد (شبیه‌سازی کرش پروسه)");
  const crashed = await Order.findById(order._id).lean();
  assert.strictEqual(crashed.reservation.state, "none", "دفترچهٔ رزرو ثبت نشده (وضعیت پس از کرش)");
}

// ۱۱) کرش پس از کسر و ثبت Hold، قبل از ثبت وضعیت رزرو — با ردیفِ متروکِ قدیمی: بازیابیِ خودکار پیش از رزروِ دوباره؛ دقیقاً یک کسر.
async function scenarioCrashBeforeStampAgedHold() {
  console.log("  — اجباری ۱۱: کرشِ میانهٔ رزرو (پیش از ثبتِ دفترچه) → بازیابیِ ردیفِ متروک، هیچ کسرِ دوباری");
  const product = await createProduct({ name: "کرش-پیش-از-دفترچه", stock: 1 });
  const order = await reserveLessOrder(user("h11"), product, 1);
  await crashMidReservation(order);
  if (IS_REPLSET) {
    // تراکنش: کرشِ تزریقی کل رزرو (کسر + ردیفِ نگهداشت) را rollback کرده؛ هیچ اثری باقی نمانده.
    assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "تراکنش کسرِ کرش‌خورده را rollback کرد");
    assert.strictEqual(await productHoldCount(product._id), 0, "در تراکنش هیچ ردیفِ نگهداشتی باقی نمانده");
    const ensured = await inventory.ensureReservation(await Order.findById(order._id).lean());
    assert.strictEqual(ensured.ok, true, `رزروِ سالمِ دوباره: ${JSON.stringify(ensured)}`);
    assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "رزروِ تازه دقیقاً یک واحد کسر کرد");
    assert.strictEqual(await productHoldCount(product._id), 1);
    assert.strictEqual((await Order.findById(order._id).lean()).reservation.state, "reserved");
    ok("تراکنش — کرشِ پیش از ثبتِ دفترچه: rollbackِ کامل؛ رزروِ دوباره دقیقاً یک واحد کسر کرد");
    return;
  }
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "کسرِ کرش‌خورده روی محصول ثبت شده است");
  assert.strictEqual(await productHoldCount(product._id), 1, "ردیفِ نگهداشتِ تلاشِ کرش‌خورده پایدار مانده است");
  const crashedKey = String((await productHolds(product._id))[0].key);
  await ageHold(product._id, crashedKey, 5);
  const ensured = await inventory.ensureReservation(await Order.findById(order._id).lean());
  assert.strictEqual(ensured.ok, true, `شروع پرداخت باید با بازیابیِ ردیفِ متروک موفق شود: ${JSON.stringify(ensured)}`);
  const fresh = await Product.findById(product._id).lean();
  assert.strictEqual(fresh.stock, 0, "دقیقاً یک واحد کسر شده؛ ردیفِ متروک اول برگشته و کسرِ تازه جایگزین شده است");
  assert.strictEqual(await productHoldCount(product._id), 1, "فقط ردیفِ رزروِ جدید باقی است");
  const freshKey = String((await productHolds(product._id))[0].key);
  assert.notStrictEqual(freshKey, crashedKey, "کلیدِ جدید متعلق به رزروِ ثبت‌شده است");
  const stamped = await Order.findById(order._id).lean();
  assert.strictEqual(stamped.reservation.state, "reserved");
  assert.strictEqual(stamped.reservation.items[0].holdKey, freshKey, "دفترچهٔ رزرو کلیدِ ردیفِ واقعی را نشانی می‌دهد");
  ok("کرشِ پیش از ثبتِ دفترچه: ردیفِ متروک اول اتمیک برگشت، بعد رزروِ تازه؛ کسرِ نهایی دقیقاً یک‌بار");
}

// ۱۲) کرشِ تازه (ردیفِ هنوز جوان): گاردِ سنِ ردیف رزروِ دوباره را رد می‌کند؛ پس از گذرِ زمان، بازیابیِ دوره‌ای واحد را برمی‌گرداند و شروع پرداخت موفق می‌شود — هیچ فروشِ اضافه و هیچ موجودیِ گم‌شده.
async function scenarioCrashFreshHoldEventuallyConsistent() {
  console.log("  — اجباری ۱۲: کرشِ تازه → ردِ محافظه‌کارانه، سپس بازیابیِ دوره‌ای و شروعِ موفق پرداخت");
  const product = await createProduct({ name: "کرش-تازه", stock: 1 });
  const order = await reserveLessOrder(user("h12"), product, 1);
  await crashMidReservation(order);
  if (IS_REPLSET) {
    // تراکنش: rollbackِ کامل یعنی هیچ ردیفِ متروکی وجود ندارد؛ رزروِ دوباره مستقیم و سالم است.
    const ensured = await inventory.ensureReservation(await Order.findById(order._id).lean());
    assert.strictEqual(ensured.ok, true, `پس از rollback، رزروِ دوباره مستقیم موفق است: ${JSON.stringify(ensured)}`);
    assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "دقیقاً یک واحد کسر شد");
    assert.strictEqual(await productHoldCount(product._id), 1);
    assert.strictEqual((await Order.findById(order._id).lean()).reservation.state, "reserved");
    ok("تراکنش — کرشِ تازه: rollbackِ کامل و رزروِ سالمِ دوباره؛ نه فروشِ اضافه نه موجودیِ گم‌شده");
    return;
  }
  const ensured = await inventory.ensureReservation(await Order.findById(order._id).lean());
  assert.strictEqual(ensured.ok, false, `با ردیفِ جوانِ بی‌دفترچه، رزروِ دوباره رد می‌شود (محافظه‌کارانه): ${JSON.stringify(ensured)}`);
  assert.strictEqual(ensured.reason, "insufficient_stock");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "موجودی منفی نشده و دوباره کسر نشده");
  const crashedKey = String((await productHolds(product._id))[0].key);
  // معیارِ بازیابیِ دوره‌ای برای سفارشِ در انتظارِ پرداخت، سنِ «سفارش» است؛ سفارش را ۱۶ دقیقه پیر می‌کنیم.
  await backdateOrder(order._id, 16);
  const recovered = await inventory.recoverOrphanHolds();
  assert.ok(recovered.restored >= 1, `بازیابیِ دوره‌ای ردیفِ متروک: ${JSON.stringify(recovered)}`);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "واحدِ کرش‌خورده کامل برگشت");
  assert.strictEqual(await productHoldCount(product._id), 0);
  const ensured2 = await inventory.ensureReservation(await Order.findById(order._id).lean());
  assert.strictEqual(ensured2.ok, true, "پس از بازیابی، شروع پرداخت موفق است");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "رزروِ تازه دقیقاً یک واحد کسر کرد");
  ok("کرشِ تازه: ردِ امن → بازیابیِ دوره‌ای دقیقاً یک‌بار → شروعِ موفقِ پرداخت؛ نه فروشِ اضافه نه موجودیِ گم‌شده");
}

// ۱۳) کرش در میانهٔ آزادسازی: قلمِ دوم برنمی‌گردد؛ بازیابیِ دوره‌ای دقیقاً همان قلم را یک‌بار برمی‌گرداند.
async function scenarioCrashDuringRelease() {
  console.log("  — اجباری ۱۳: کرش در میانهٔ آزادسازی → بازیابیِ دقیقِ همان قلمِ باقی‌مانده");
  const productA = await createProduct({ name: "کرش-آزادسازی-الف", stock: 2 });
  const productB = await createProduct({ name: "کرش-آزادسازی-ب", stock: 1 });
  const u = user("h13");
  const created = await Order.create({
    user: u._id,
    items: [
      { product: productA._id, name: productA.name, price: productA.price, quantity: 2, color: "", storage: "" },
      { product: productB._id, name: productB.name, price: productB.price, quantity: 1, color: "", storage: "" },
    ],
    shippingAddress: { receiverName: "گیرنده", receiverMobile: u.mobile, province: "تهران", city: "تهران", fullAddress: "خیابان تست ۱", postalCode: "1234567890" },
    subtotal: 2000000, deliveryFee: 0, total: 2000000, paymentMethod: "online",
  });
  const reserved = await inventory.reserveForNewOrder(created);
  assert.strictEqual(reserved.ok, true, `رزرو دو قلمی: ${JSON.stringify(reserved)}`);
  assert.strictEqual((await Product.findById(productA._id).lean()).stock, 0);
  assert.strictEqual((await Product.findById(productB._id).lean()).stock, 0);
  const order = await Order.findById(created._id).lean();
  const keyB = order.reservation.items.find((item) => String(item.product) === String(productB._id)).holdKey;
  // تزریقِ خطا فقط در برگرداندنِ قلمِ دوم (شبیه‌سازی کرش در میانهٔ آزادسازی)
  const originalUpdateOne = Product.updateOne.bind(Product);
  let injected = 0;
  Product.updateOne = async function (filter, update, ...rest) {
    if (update && update.$pull && update.$pull.holds && String(filter?._id) === String(productB._id) && injected === 0) {
      injected += 1;
      throw new Error("کرشِ تزریق‌شده در میانهٔ آزادسازی");
    }
    return originalUpdateOne(filter, update, ...rest);
  };
  let threw = false;
  try {
    await inventory.releaseReservation(order, "user_cancel");
  } catch (_) {
    threw = true;
  } finally {
    Product.updateOne = originalUpdateOne;
  }
  if (IS_REPLSET) {
    // تراکنش: کرشِ تزریقی با abort، کل آزادسازی (گذارِ وضعیت + برگرداندن‌ها) را rollback کرده است.
    assert.strictEqual(threw, true, "خطای تزریق‌شده با abort تراکنش بیرون پرتاب می‌شود");
    const mid = await Order.findById(order._id).lean();
    assert.strictEqual(mid.reservation.state, "reserved", "تراکنش همه‌چیز را rollback کرد");
    assert.strictEqual((await Product.findById(productA._id).lean()).stock, 0, "rollback: قلمِ اول همچنان رزرو است");
    assert.strictEqual((await Product.findById(productB._id).lean()).stock, 0);
    const retry = await inventory.releaseReservation(order, "user_cancel");
    assert.strictEqual(retry.released, true);
    assert.strictEqual(retry.stockRestored, true);
    assert.strictEqual((await Product.findById(productA._id).lean()).stock, 2);
    assert.strictEqual((await Product.findById(productB._id).lean()).stock, 1);
    ok("تراکنش — کرشِ میانهٔ آزادسازی: rollbackِ کامل؛ آزادسازیِ دوباره سالم و دقیق");
  } else {
    // استندالون: گذارِ وضعیت انجام شده ولی قلمِ دوم برنگشته — ثبتِ ناقصِ پایدار
    assert.strictEqual(threw, true, "خطای تزریق‌شده در استندالون باید بیرون پرتاب شود");
    const mid = await Order.findById(order._id).lean();
    assert.strictEqual(mid.reservation.state, "released");
    assert.strictEqual((await Product.findById(productA._id).lean()).stock, 2, "قلمِ اول کامل برگشت");
    assert.strictEqual((await Product.findById(productB._id).lean()).stock, 0, "قلمِ دوم هنوز کسر است (کرش)");
    assert.strictEqual(await productHoldCount(productB._id), 1, "ردیفِ نگهداشتِ قلمِ دوم پایدار مانده است");
    await Order.collection.updateOne({ _id: mid._id }, { $set: { "reservation.releasedAt": new Date(Date.now() - 3 * 60 * 1000) } });
    const summary = await inventory.reconcileReservations();
    assert.ok(summary.holdsAutoRestored >= 1, `بازیابیِ دوره‌ای قلمِ باقی‌مانده: ${JSON.stringify(summary)}`);
    const healed = await Order.findById(order._id).lean();
    assert.strictEqual(healed.reservation.stockRestored, true, "پرچمِ بازگشتِ موجودی ثبت شد");
    assert.strictEqual((await Product.findById(productA._id).lean()).stock, 2, "قلمِ اول دوباره برنگشته (idempotent)");
    assert.strictEqual((await Product.findById(productB._id).lean()).stock, 1, "قلمِ دوم دقیقاً یک‌بار برگشت");
    assert.strictEqual(await productHoldCount(productB._id), 0);
    ok("استندالون — کرشِ میانهٔ آزادسازی: بازیابیِ دوره‌ای دقیقاً قلمِ باقی‌مانده را یک‌بار برگرداند");
  }
}

// ۱۴) کرش در زمان Commit رزرو پس از پرداخت موفق: سفارشِ پرداخت‌شده با رزروِ باز → بازیابی بدون کسرِ دوباره.
async function scenarioCrashDuringCommit() {
  console.log("  — اجباری ۱۴: کرش بین ثبتِ پرداخت و تبدیل رزرو → بازیابی بدون کسرِ دوباره");
  const product = await createProduct({ name: "کرش-کامیت", stock: 1 });
  const order = await createReservedOrder(user("h14"), product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  await Order.updateOne({ _id: order._id }, { $set: { paymentStatus: "paid", status: "processing" } }); // کرش پیش از commit
  const summary = await inventory.reconcileReservations();
  assert.ok(summary.committedRecovered >= 1, `بازیابیِ کامیت: ${JSON.stringify(summary)}`);
  const healed = await Order.findById(order._id).lean();
  assert.strictEqual(healed.reservation.state, "committed");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0, "بازیابی، موجودی را دوباره کسر نکرد");
  assert.strictEqual(await productHoldCount(product._id), 0, "ردیف‌های نگهداشتِ رزرویِ قطعی‌شده پاک شدند");
  ok("کرشِ میانهٔ کامیت: رزروِ بازِ سفارشِ پرداخت‌شده تبدیل شد؛ هیچ کسرِ دوباری");
}

// ۱۵) حذف سفارش در حالی که Hold باقی مانده: بازیابیِ خودکارِ ردیفِ بی‌صاحب، دقیقاً یک‌بار.
async function scenarioDeletedOrderHoldRecovered() {
  console.log("  — اجباری ۱۵: سفارشِ حذف‌شده با Holdِ باقی‌مانده → بازیابی اتمیک");
  const product = await createProduct({ name: "سفارش-حذف", stock: 1 });
  const order = await createReservedOrder(user("h15"), product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  await Order.deleteOne({ _id: order._id });
  const recovered = await inventory.recoverOrphanHolds();
  assert.ok(recovered.restored >= 1, `بازیابی ردیفِ بی‌صاحب: ${JSON.stringify(recovered)}`);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "واحد کامل برگشت");
  assert.strictEqual(await productHoldCount(product._id), 0);
  const again = await inventory.recoverOrphanHolds();
  assert.strictEqual(again.restored, 0, "اجرای دوباره هیچ چیز دوباره برنمی‌گرداند (idempotent)");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "موجودی پس از بازیابیِ دوباره دست‌نخورده");
  ok("سفارشِ حذف‌شده: Holdِ بی‌صاحب دقیقاً یک‌بار بازیابی شد؛ اجرای دوباره idempotent");
}

// ۱۶) باقی ماندن Hold سفارش منقضی‌شده: جاروی انقضا رزرو را آزاد و موجودی را دقیقاً برمی‌گرداند.
async function scenarioExpiredOrderHoldReleased() {
  console.log("  — اجباری ۱۶: Holdِ سفارشِ منقضی → جاروی انقضا آزاد می‌کند و برمی‌گرداند");
  const product = await createProduct({ name: "انقضا-نگهداشت", stock: 1 });
  const order = await createReservedOrder(user("h16"), product, 1);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 0);
  await backdateOrder(order._id, 11);
  const expiredCount = await orderExpiry.expireOverdue({}, Date.now());
  assert.ok(expiredCount >= 1, `جاروی انقضا: ${expiredCount}`);
  const expired = await Order.findById(order._id).lean();
  assert.strictEqual(expired.status, "cancelled");
  assert.strictEqual(expired.reservation.state, "released");
  assert.strictEqual(expired.reservation.stockRestored, true);
  assert.strictEqual((await Product.findById(product._id).lean()).stock, 1, "واحد دقیقاً یک‌بار برگشت");
  assert.strictEqual(await productHoldCount(product._id), 0);
  ok("سفارشِ منقضی: رزرو آزاد و موجودی دقیقاً یک‌بار برگشت؛ Hold پاک شد");
}

// ۱۷) حذف Variantِ هدف رزرو: خطای قابل تشخیص، هیچ افزایشِ شبح‌واری، پرچمِ بررسی دستی.
async function scenarioDeletedVariantDetectable() {
  console.log("  — اجباری ۱۷: حذف Variantِ هدف → خطای قابل تشخیص + پرچمِ بررسی دستی، بدون افزایشِ شبح‌وار");
  const product = await createProduct({
    name: "حذف-تنوع-هدف",
    stock: 2,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }, { storage: "256", color: { name: "سفید" }, stock: 1 }],
  });
  const order = await createReservedOrder(user("h17"), product, 1, { color: "مشکی", storage: "128" });
  assert.deepStrictEqual((await Product.findById(product._id).lean()).variants.map((v) => v.stock), [0, 1]);
  await Product.updateOne({ _id: product._id }, { $pull: { variants: { storage: "128", "color.name": "مشکی" } } });
  const released = await inventory.releaseReservation(order, "user_cancel");
  assert.strictEqual(released.released, true, "گذارِ وضعیت انجام می‌شود");
  assert.strictEqual(released.stockRestored, false, "برگرداندنِ موجودی شکست خورد و صادقانه گزارش شد");
  const after = await Product.findById(product._id).lean();
  assert.deepStrictEqual(after.variants.map((v) => v.stock), [1], "Variantِ سالم دست‌نخورده؛ هیچ افزایشِ شبح‌واری");
  assert.strictEqual(await productHoldCount(product._id), 1, "ردیفِ hold برای ممیزی باقی مانده است");
  await Order.collection.updateOne({ _id: order._id }, { $set: { "reservation.releasedAt": new Date(Date.now() - 3 * 60 * 1000) } });
  const summary = await inventory.reconcileReservations();
  assert.ok(summary.flaggedManual >= 1, `پرچمِ بررسی دستی: ${JSON.stringify(summary)}`);
  const flagged = await Order.findById(order._id).lean();
  assert.strictEqual(flagged.reservation.reconcileFlagged, true);
  assert.ok(flagged.statusHistory.some((h) => (h.note || "").includes("بررسی دستی")), "یادداشتِ بررسی دستی در تاریخچه");
  assert.deepStrictEqual((await Product.findById(product._id).lean()).variants.map((v) => v.stock), [1], "بازیاب حدس نمی‌زند؛ موجودی دست‌نخورده برای رسیدگی دستی");
  ok("حذف Variantِ هدف: خطا صادقانه گزارش شد، پرچمِ بررسی دستی خورد و هیچ واحدی شبح‌وار برنگشت");
}

// ۱۸) هم‌زمانی روی Variant: موجودی ۱، دو مشتری هم‌زمان؛ فقط یک رزرو؛ ردِ پیش از درگاه؛ بدون موجودیِ منفی.
async function scenarioVariantConcurrencySingleWinner() {
  console.log("  — اجباری ۱۸: هم‌زمانیِ Variant — فقط یک رزرو، ردِ پیش از درگاه، بدون موجودیِ منفی");
  const product = await createProduct({
    name: "هم‌زمانی-تنوع",
    stock: 1,
    variants: [{ storage: "128", color: { name: "مشکی" }, stock: 1 }],
  });
  const u1 = user("h18");
  const u2 = user("h19");
  const body = async (u) => ({ items: [{ productId: String(product._id), quantity: 1, color: "مشکی", storage: "128" }], addressId: String((await ensureAddress(u))._id), paymentMethod: "zarinpal" });
  const [r1, r2] = await Promise.all([postJSON(u1, "/api/orders", await body(u1)), postJSON(u2, "/api/orders", await body(u2))]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepStrictEqual(statuses, [201, 409], `دقیقاً یک موفق و یک رد: ${JSON.stringify([r1.body, r2.body])}`);
  const loser = r1.status === 409 ? r1 : r2;
  // ردِ مشتریِ دوم قبل از درگاه رخ می‌دهد: یا در گاردِ رزرو (کد INSUFFICIENT_STOCK) یا در بررسیِ
  // موجودیِ quote با پیامِ «موجود نیست» — هر دو یعنی هیچ سفارش و هیچ درگاهی برای او باز نشده است.
  assert.ok(
    loser.body.code === "INSUFFICIENT_STOCK" || /موجود نیست/.test(String(loser.body.message || "")),
    `ردِ پیش از درگاه با کمبود موجودی: ${JSON.stringify(loser.body)}`,
  );
  const fresh = await Product.findById(product._id).lean();
  assert.strictEqual(fresh.variants[0].stock, 0, "موجودیِ Variant صفر؛ منفی نشده");
  assert.strictEqual(fresh.stock, 0, "موجودی تجمیعی منفی نشده");
  const holds = await productHolds(product._id);
  assert.strictEqual(holds.length, 1, "دقیقاً یک ردیفِ نگهداشت");
  assert.strictEqual(holds[0].target, "variant");
  assert.strictEqual(holds[0].storage, "128");
  assert.strictEqual(holds[0].color, "مشکی");
  const winner = await Order.findOne({ "items.product": product._id }).lean();
  assert.strictEqual(winner.reservation.state, "reserved");
  assert.strictEqual(winner.reservation.items[0].holdKey, String(holds[0].key), "دو سفارش نمی‌توانند یک Hold Key را مصرف کنند؛ فقط رزروِ برنده روی محصول است");
  ok("هم‌زمانیِ Variant: یک برنده، یک ردِ پیش از درگاه، یک ردیفِ نگهداشت، بدون موجودیِ منفی");
}

// ۱۹) محصول فاقد Variant: از مسیر موجودی عادی استفاده می‌شود؛ رزرو/آزادسازی دقیقاً روی همان استخر.
async function scenarioPlainProductPath() {
  console.log("  — اجباری ۱۹: محصول فاقد Variant → مسیرِ موجودیِ عادی");
  const product = await createProduct({ name: "بدون-تنوع", stock: 2 });
  const order = await createReservedOrder(user("h20"), product, 2);
  let fresh = await Product.findById(product._id).lean();
  assert.strictEqual(fresh.stock, 0, "استخرِ عادی کسر شد");
  let holds = await productHolds(product._id);
  assert.strictEqual(holds.length, 1);
  assert.strictEqual(holds[0].target, "product", "ردیفِ نگهداشت نوعِ product (نه Variant)");
  const released = await inventory.releaseReservation(order, "user_cancel");
  assert.strictEqual(released.stockRestored, true);
  fresh = await Product.findById(product._id).lean();
  assert.strictEqual(fresh.stock, 2, "برگرداندن دقیقاً به همان استخرِ عادی");
  assert.strictEqual(await productHoldCount(product._id), 0);
  ok("محصول فاقد Variant از مسیر عادی رفت و آزادسازی دقیقاً به همان استخر برگشت");
}

// ۲۰) گاردهای چهار درگاه: رزروِ منقضی/آزادشده نمی‌تواند از هیچ مسیر پرداختی عبور کند؛ callback تکراری زرین‌پال بی‌اثر است.
async function scenarioPaymentGatewaysGuard() {
  console.log("  — اجباری ۲۰: گاردِ چهار درگاه بر ضد رزروِ منقضی + callback تکراری زرین‌پال");
  // رزرو را منقضی می‌کنیم اما مهلتِ خودِ سفارش و وضعیتش را دست‌نخورده نگه می‌داریم تا دقیقاً
  // گاردِ expiresAt در «نقطهٔ ورود پرداخت» (نه جاروی ۶۰ ثانیه‌ای) آزموده شود.
  const mkExpiredRes = async (name, label, method) => {
    const product = await createProduct({ name, stock: 2 });
    const order = await createReservedOrder(user(label), product, 1, { paymentMethod: method });
    await Order.updateOne({ _id: order._id }, { $set: { "reservation.expiresAt": new Date(Date.now() - 60 * 1000) } });
    return { product, order };
  };
  // زرین‌پال
  const z = await mkExpiredRes("گارد-زرین‌پال", "h21", "zarinpal");
  const zRes = await zarinRequest(user("h21"), z.order._id);
  assert.strictEqual(zRes.status, 409, `ورود به درگاه زرین‌پال رد شد: ${JSON.stringify(zRes.body)}`);
  assert.strictEqual(zRes.body.code, "RESERVATION_EXPIRED");
  assert.strictEqual((await Product.findById(z.product._id).lean()).stock, 1, "گارد نه کسر کرد نه آزاد؛ واحدِ منقضی در انتظارِ جارو همچنان رزرویِ همان سفارش است");
  // دیجی‌پی
  const d = await mkExpiredRes("گارد-دیجی‌پی", "h22", "digipay");
  const dRes = await digipayRequest(user("h22"), d.order._id);
  assert.strictEqual(dRes.status, 409, `ورود به درگاه دیجی‌پی رد شد: ${JSON.stringify(dRes.body)}`);
  assert.strictEqual(dRes.body.code, "RESERVATION_EXPIRED");
  assert.strictEqual((await Product.findById(d.product._id).lean()).stock, 1, "هیچ کسر یا آزادسازی از گارد دیجی‌پی");
  // کیف پول
  const w = await mkExpiredRes("گارد-کیف-پول", "h23", "wallet");
  await Wallet.create({ user: user("h23")._id, balance: 50000000 });
  const wRes = await postJSON(user("h23"), "/api/wallet/pay", { orderId: String(w.order._id) });
  assert.strictEqual(wRes.status, 409, `پرداخت کیف پول با رزروِ منقضی رد شد: ${JSON.stringify(wRes.body)}`);
  assert.strictEqual(wRes.body.code, "RESERVATION_EXPIRED");
  assert.strictEqual((await Product.findById(w.product._id).lean()).stock, 1, "هیچ کسر یا آزادسازی از گارد کیف پول");
  // بله — پیش‌شرط pre_checkout_query (سفارش از مسیر واقعی checkout بله ساخته می‌شود)
  const bUser = user("h24");
  const bProduct = await createProduct({ name: "گارد-بله", stock: 2 });
  const checkoutRes = await postJSON(bUser, "/api/payments/bale/checkout", { items: [{ productId: String(bProduct._id), quantity: 1 }], addressId: String((await ensureAddress(bUser))._id) });
  assert.strictEqual(checkoutRes.status, 201, `ثبت سفارش بله: ${JSON.stringify(checkoutRes.body)}`);
  const bOrder = await Order.findById(checkoutRes.body.order.id).lean();
  assert.strictEqual(bOrder.reservation.state, "reserved");
  await backdateOrder(bOrder._id, 11);
  await orderExpiry.expireOverdue({ _id: bOrder._id }, Date.now());
  assert.strictEqual((await Order.findById(bOrder._id).lean()).reservation.state, "released");
  const secret = baleWebhookSecret();
  const preRes = await fetch(`${base}/api/payments/bale/webhook/${secret}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pre_checkout_query: { id: "PQ-GUARD", invoice_payload: bOrder.balePayment.payload, from: { id: Number(bUser.baleChatId) } } }),
  });
  const preJson = await preRes.json();
  assert.ok(preJson.ok !== false, "وب‌هوک خودش را ACK می‌کند؛ پاسخِ واقعی از مسیر answerPreCheckoutQuery به بله می‌رود");
  // پاسخِ واقعیِ pre_checkout: فراخوانیِ answerPreCheckoutQuery با ok:false
  const preAnswer = [...baleCalls].reverse().find((call) => call.path === "answerPreCheckoutQuery");
  assert.ok(preAnswer, `پاسخِ pre_checkout به بله ارسال شده است: ${JSON.stringify(baleCalls.map((call) => call.path))}`);
  assert.strictEqual(preAnswer.body.ok, false, `فاکتورِ رزروِ آزادشده باید ok:false بگیرد: ${JSON.stringify(preAnswer.body)}`);
  assert.strictEqual((await Product.findById(bProduct._id).lean()).stock, 2, "هیچ کسری از گارد بله");
  // callback تکراری زرین‌پال: هیچ کسر یا آزادسازیِ دوباره
  const product = await createProduct({ name: "کال‌بک-تکراری", stock: 1 });
  const order = await createReservedOrder(user("h25"), product, 1);
  await zarinRequest(user("h25"), order._id);
  const paid = await Order.findById(order._id).lean();
  const cb1 = await zarinCallback(String(paid.zarinpal.authority));
  assert.ok(cb1.location.includes("success"), "callback اول موفق");
  const stockAfterFirst = (await Product.findById(product._id).lean()).stock;
  await zarinCallback(String(paid.zarinpal.authority));
  const dup = await Order.findById(order._id).lean();
  assert.strictEqual(dup.reservation.state, "committed");
  assert.strictEqual((await Product.findById(product._id).lean()).stock, stockAfterFirst, "callback تکراری موجودی را تغییر نداد");
  ok("هر چهار درگاه از رزروِ منقضی عبور نکردند؛ callback تکراری زرین‌پال بی‌اثر بود");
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
  console.log(`\n━━━ سخت‌سازیِ رزرو روی ${label} ━━━`);
  IS_REPLSET = Boolean(replSet);
  let mongod;
  if (replSet) {
    mongod = await MongoMemoryReplSet.create({ replSet: { count: 1, name: "rs0" } });
  } else {
    mongod = await MongoMemoryServer.create();
  }
  const uri = mongod.getUri("pixellife-hardening-test");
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

  for (let i = 1; i <= 25; i += 1) mkUser(`h${i}`);

  await scenarioVariantWithoutSelectionRejected();
  await scenarioInvalidStorageRejected();
  await scenarioAmbiguousAndUniquePartial();
  const variantData = await scenarioTwoIndependentVariants();
  await scenarioVariantReleaseExact(variantData);
  await scenarioNoVariantStockPool();
  await scenarioMultiItemCompensationFailure();
  await scenarioLegacyReleaseFallback();
  await scenarioMultiItemAllOrNothing();
  await scenarioDoubleReserveNoDoubleDecrement();
  await scenarioCrashBeforeStampAgedHold();
  await scenarioCrashFreshHoldEventuallyConsistent();
  await scenarioCrashDuringRelease();
  await scenarioCrashDuringCommit();
  await scenarioDeletedOrderHoldRecovered();
  await scenarioExpiredOrderHoldReleased();
  await scenarioDeletedVariantDetectable();
  await scenarioVariantConcurrencySingleWinner();
  await scenarioPlainProductPath();
  await scenarioPaymentGatewaysGuard();

  server.close();
  await mongoose.disconnect();
  await mongod.stop();
  console.log(`━━━ ${label}: همهٔ سناریوهای سخت‌سازی گذشت (${passed} بررسی تجمعی) ━━━`);
}

(async () => {
  await runSuite("mongod استندالون (دفترچهٔ نگهداشت + جبران خطا)", { replSet: false });
  await runSuite("mongod replica set (مسیر MongoDB Transaction)", { replSet: true });
  console.log(`\nInventory reservation HARDENING test passed — ${passed} بررسی در دو حالت اجرا.`);
  console.log("MANDATORY-HARDENING-TESTS: PASSED");
  process.exit(0);
})().catch(async (error) => {
  console.error(error);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
