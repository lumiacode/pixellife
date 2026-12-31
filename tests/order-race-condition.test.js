// تست هم‌زمانی ثبت سفارش و کسر موجودی — بدون دیتابیس واقعی (همهٔ مدل‌ها stub هستند).
// سناریوهای مأموریت: ۱) یک موجودی و دو خرید هم‌زمان ۲) ۱۰ موجودی و ۲۰ خرید هم‌زمان
// ۳) خطای میانهٔ عملیات و کسر تکراری ۴) فروش هم‌زمانِ یک تنوع رنگ ۵) دو ثبت سفارش هم‌زمان
// و آزادشدن دوبارهٔ ظرفیت کد تخفیف (supersede).
// برای آشکارسازی هر الگوی «خواندن سپس نوشتن» غیراتمیک، همهٔ عملیات stub پیش از اعمال تغییر،
// یک نقطهٔ تعویض زمینه (setImmediate) دارند تا درخواست‌های هم‌زمان واقعاً در هم تنیده شوند.
process.env.MONGO_URI = "mongodb://stub/none";
process.env.JWT_SECRET = "test-secret";
process.env.ZARINPAL_MERCHANT_ID = "00000000-0000-0000-0000-000000000000";
process.env.ZARINPAL_SANDBOX = "true";
process.env.ZARINPAL_CALLBACK_URL = "https://example.test/api/payments/zarinpal/callback";

const assert = require("assert");
const http = require("http");
const path = require("path");
const Module = require("module");

const src = (...p) => path.join(__dirname, "..", "backend", ...p);
const stub = (file, exports) => {
  const resolved = require.resolve(file);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
};

const tick = () => new Promise((resolve) => setImmediate(resolve));

/* ───────── داده‌های ساختگی ───────── */
const USER = { _id: "64b000000000000000000001", mobile: "09120000000", firstName: "علی", lastName: "رضایی" };
const products = [
  { _id: "64a0000000000000000000a1", name: "آخرین واحد", price: 2000000, discount: 0, stock: 1, availability: "in" },
  { _id: "64a0000000000000000000b1", name: "ده واحد", price: 1000000, discount: 0, stock: 10, availability: "in" },
  { _id: "64a0000000000000000000c1", name: "پنج واحد", price: 500000, discount: 0, stock: 5, availability: "in" },
  { _id: "64a0000000000000000000d1", name: "تنوع رنگ", price: 800000, discount: 0, stock: 4, availability: "in", variants: [{ storage: "", color: { name: "مشکی" }, stock: 1 }, { storage: "", color: { name: "سفید" }, stock: 3 }] },
  { _id: "64a0000000000000000000e1", name: "صد واحد", price: 100000, discount: 0, stock: 100, availability: "in" },
];
const missingProductId = "64a0000000000000000000fff"; // محصولی که وجود ندارد
const address = { _id: "64c000000000000000000001", user: USER._id, receiverName: "علی رضایی", receiverMobile: "09123456789", province: "تهران", city: "تهران", fullAddress: "خیابان شاهد پلاک ۳۴۴", postalCode: "1234567890" };
const discountDocs = [{ _id: "d-cap", code: "CAP1", type: "percent", value: 10, maxDiscount: 0, minOrderAmount: 0, usageLimit: 1, usedCount: 1, isActive: true, expiresAt: null }];
const orders = [];
const lean = (value) => ({ lean: async () => value });
const clone = (value) => (value ? JSON.parse(JSON.stringify(value)) : value);

/* ───────── ابزارهای شبیه‌سازی اتمیک ───────── */
const get = (obj, key) => key.split(".").reduce((x, k) => (x == null ? x : x[k]), obj);
const setPath = (obj, key, value) => {
  const parts = key.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== "object") cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
};
// سنجش شرط‌های سادهٔ فیلتر (برابری + $ne + $gt/$gte) دقیقاً هم‌زمان با اعمال تغییر = اتمیک مثل MongoDB
// فقط آبجکت‌های سادهٔ عملگردار ($ne/$gt/$gte) به‌عنوان شرط تفسیر می‌شوند؛ ObjectId و سایر نوع‌ها برابری رشته‌ای‌اند.
function isOperatorObject(value) {
  return Boolean(value) && typeof value === "object" && (value.$ne !== undefined || value.$gt !== undefined || value.$gte !== undefined);
}
function matchesFilter(doc, cond = {}) {
  return Object.entries(cond).every(([key, expected]) => {
    const actual = get(doc, key);
    if (isOperatorObject(expected)) {
      if (expected.$ne !== undefined) return actual !== expected.$ne;
      if (expected.$gt !== undefined) return Number(actual) > expected.$gt;
      if (expected.$gte !== undefined) return Number(actual) >= expected.$gte;
      return false;
    }
    return String(actual) === String(expected);
  });
}
function applyUpdate(doc, update = {}) {
  for (const [key, delta] of Object.entries(update.$inc || {})) {
    if (key.includes("$")) continue; // مسیر positional جداگانه در updateOne محصول هندل می‌شود
    setPath(doc, key, (Number(get(doc, key)) || 0) + delta);
  }
  for (const [key, value] of Object.entries(update.$set || {})) setPath(doc, key, value);
  for (const [key, value] of Object.entries(update.$push || {})) {
    const list = get(doc, key) || [];
    const items = value && value.$each ? value.$each : [value];
    items.forEach((item) => list.push(item));
    setPath(doc, key, list);
  }
  for (const [key] of Object.entries(update.$unset || {})) setPath(doc, key, undefined);
}
// به‌روزرسانی Pipeline اتمیک موجودی (همان منطق PRODUCT_AVAILABILITY_PIPELINE در inventory.js)
function applyProductPipeline(doc) {
  doc.stock = Array.isArray(doc.variants) && doc.variants.length
    ? doc.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
    : Math.max(0, Number(doc.stock) || 0);
  if (doc.stock <= 0) doc.availability = "out";
}

/* ───────── جایگزین‌ها ───────── */
stub(src("middleware", "authMiddleware.js"), { protect: (req, res, next) => { req.user = USER; next(); } });
stub(src("services", "behaviorAnalytics.js"), { recordBehaviorEvent: async () => {} });
stub(src("models", "Product.js"), {
  findById: (id) => ({ lean: async () => { await tick(); return clone(products.find((p) => String(p._id) === String(id)) || null); } }),
  findOne: (q) => ({ lean: async () => {
    await tick();
    return clone(products.find((p) => (q.$or || []).some((c) => Object.entries(c).every(([k, v]) => p[k] === v))) || null);
  } }),
  // updateOne اتمیک: بعد از tick، بررسی شرط و اعمال تغییر در یک گام هم‌زمان انجام می‌شود.
  updateOne: async (filter, update, options = {}) => {
    await tick();
    const doc = products.find((p) => String(p._id) === String(filter._id));
    if (!doc) return { modifiedCount: 0 };
    if (Array.isArray(update)) {
      applyProductPipeline(doc);
      return { modifiedCount: 1 };
    }
    if (filter.stock && filter.stock.$gte !== undefined && !(Number(doc.stock) >= filter.stock.$gte)) return { modifiedCount: 0 };
    let index = -1;
    if (filter.variants && filter.variants.$elemMatch) {
      const em = filter.variants.$elemMatch;
      index = (doc.variants || []).findIndex((v) => (v.storage || "") === em.storage && (v.color && v.color.name) === em["color.name"] && (em.stock === undefined || Number(v.stock) >= em.stock.$gte));
      if (index < 0) return { modifiedCount: 0 };
    }
    for (const [key, delta] of Object.entries(update.$inc || {})) {
      if (key === "variants.$.stock") doc.variants[index].stock += delta;
      else setPath(doc, key, (Number(get(doc, key)) || 0) + delta);
    }
    for (const [key, value] of Object.entries(update.$set || {})) setPath(doc, key, value);
    return { modifiedCount: 1 };
  },
});
stub(src("models", "Address.js"), { findOne: (q) => ({ lean: async () => { await tick(); return String(q._id) === String(address._id) && String(q.user) === String(USER._id) ? address : null; } }) });
stub(src("models", "DiscountCode.js"), {
  findOne: async (q) => { await tick(); return discountDocs.find((d) => d.code === q.code) || null; },
  findOneAndUpdate: async (cond) => {
    await tick();
    const doc = discountDocs.find((d) => String(d._id) === String(cond._id));
    if (!doc || (doc.usageLimit > 0 && doc.usedCount >= doc.usageLimit)) return null;
    doc.usedCount += 1;
    return clone(doc);
  },
  updateOne: async (cond, update) => {
    await tick();
    const doc = discountDocs.find((d) => d.code === cond.code);
    if (!doc || !(Number(doc.usedCount) > cond.usedCount.$gt)) return { modifiedCount: 0 };
    doc.usedCount += update.$inc.usedCount;
    return { modifiedCount: 1 };
  },
});

// Order: schema واقعی برای اعتبارسنجی + ذخیره‌سازی در حافظه با عملیات اتمیک شبیه‌سازی‌شده
const realOrderPath = require.resolve(src("models", "Order.js"));
const RealOrder = require(realOrderPath);
const createOrderDoc = async (data) => {
  const doc = new RealOrder(data);
  doc.save = async () => { await doc.validate(); };
  await doc.validate();
  orders.push(doc);
  return doc;
};
stub(src("models", "Order.js"), {
  create: createOrderDoc,
  find: (q) => {
    const matches = orders.filter((o) => matchesFilter(o, q));
    const result = Promise.resolve(matches);
    result.sort = () => ({ lean: async () => matches.map((o) => o.toObject()) });
    return result;
  },
  // claim اتمیک (stockApplied / stockShortfall / لغو)
  updateOne: async (cond, update) => {
    await tick();
    const doc = orders.find((o) => matchesFilter(o, cond));
    if (!doc) return { modifiedCount: 0 };
    applyUpdate(doc, update);
    return { modifiedCount: 1 };
  },
  // گذار اتمیک «پرداخت‌شده» و لغو اتمیک (supersede)
  findOneAndUpdate: async (cond, update) => {
    await tick();
    const doc = orders.find((o) => matchesFilter(o, cond));
    if (!doc) return null;
    applyUpdate(doc, update);
    return doc;
  },
  findOne: async (q) => { await tick(); return orders.find((o) => matchesFilter(o, q)) || null; },
});

const verifyCalls = [];
let refId = 0;
const axiosStub = {
  post: async (url) => {
    verifyCalls.push(url);
    if (url.endsWith("/request.json")) return { data: { data: { code: 100, authority: "A" + String(++refId).padStart(32, "0") } } };
    if (url.endsWith("/verify.json")) return { data: { data: { code: 100, ref_id: 987000 + refId, card_pan: "6037****1234" } } };
    throw new Error("unexpected url " + url);
  },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "axios") return axiosStub;
  return originalLoad.apply(this, arguments);
};

const express = require("express");
const app = express();
app.use(express.json());
app.use("/api/orders", require(src("routes", "orders.js")));
app.use("/api/payments/zarinpal", require(src("routes", "zarinpalPayments.js")));
app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));

async function call(base, method, url, body) {
  const res = await fetch(base + url, { method, redirect: "manual", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, location: res.headers.get("location") };
}

// ساخت سفارش پرداخت‌نشده با authority آماده برای کال‌بک هم‌زمان
async function pendingOrder(productId, quantity, extras = {}) {
  return createOrderDoc({
    user: extras.user || USER._id,
    items: [{ product: productId, name: extras.name || "کالا", price: 1000000, quantity, color: extras.color || "", storage: extras.storage || "", warranty: "" }],
    shippingAddress: { receiverName: "علی رضایی", receiverMobile: "09123456789", province: "تهران", city: "تهران", fullAddress: "خیابان ۱", postalCode: "1234567890" },
    subtotal: 1000000 * quantity, deliveryFee: 0, total: 1000000 * quantity,
    paymentMethod: "online",
    zarinpal: { authority: extras.authority },
    discountCode: extras.discountCode || "",
  });
}

(async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const P = (i) => products[i];
  const callback = (authority) => call(base, "GET", `/api/payments/zarinpal/callback?Authority=${authority}&Status=OK`);

  /* ── سناریو ۱: فقط یک موجودی و دو پرداخت هم‌زمان ── */
  const o1 = await pendingOrder(P(0)._id, 1, { authority: "AUTH-S1-A", name: "آخرین واحد" });
  const o2 = await pendingOrder(P(0)._id, 1, { authority: "AUTH-S1-B", name: "آخرین واحد" });
  const [r1, r2] = await Promise.all([callback("AUTH-S1-A"), callback("AUTH-S1-B")]);
  assert.strictEqual(r1.status, 302, "کال‌بک اول redirect می‌دهد");
  assert.strictEqual(r2.status, 302, "کال‌بک دوم redirect می‌دهد");
  assert.strictEqual(P(0).stock, 0, "موجودی نهایی دقیقاً صفر");
  assert.ok(P(0).stock >= 0, "موجودی منفی نمی‌شود");
  assert.strictEqual(o1.paymentStatus, "paid");
  assert.strictEqual(o2.paymentStatus, "paid", "پرداخت درگاه پذیرفته شده (پول واقعاً کسر شده)");
  assert.strictEqual(o1.stockApplied, true);
  assert.strictEqual(o2.stockApplied, true);
  assert.strictEqual(Number(o1.stockShortfall) + Number(o2.stockShortfall), 1, "دقیقاً یک سفارش پرچم کمبود موجودی می‌خورد");
  const shortfalled = o1.stockShortfall ? o1 : o2;
  const fulfilled = o1.stockShortfall ? o2 : o1;
  assert.ok(shortfalled.statusHistory.some((h) => (h.note || "").includes("کمبود موجودی")), "یادداشت کمبود موجودی در تاریخچهٔ وضعیت");
  assert.strictEqual(fulfilled.stockShortfall, false);
  console.log("✓ سناریو ۱ (یک موجودی، دو پرداخت هم‌زمان): یک واحد فقط یک‌بار مصرف شد، سفارش دوم پرچم خورد");

  /* ── سناریو ۲: ۱۰ موجودی و ۲۰ پرداخت هم‌زمان ── */
  const batch = [];
  for (let i = 0; i < 20; i += 1) batch.push(await pendingOrder(P(1)._id, 1, { authority: `AUTH-S2-${i}`, name: "ده واحد" }));
  await Promise.all(batch.map((o) => callback(o.zarinpal.authority)));
  assert.strictEqual(P(1).stock, 0, "موجودی نهایی صفر");
  assert.ok(P(1).stock >= 0);
  const shortfallCount = batch.filter((o) => o.stockShortfall === true).length;
  const okCount = batch.filter((o) => o.stockShortfall === false).length;
  assert.strictEqual(shortfallCount, 10, "دقیقاً ۱۰ سفارش کمبود موجودی می‌خورند");
  assert.strictEqual(okCount, 10, "دقیقاً ۱۰ سفارش موجودی کامل می‌گیرند");
  assert.strictEqual(batch.filter((o) => o.paymentStatus === "paid").length, 20);
  assert.strictEqual(batch.filter((o) => o.stockApplied === true).length, 20);
  console.log("✓ سناریو ۲ (۱۰ موجودی، ۲۰ خرید هم‌زمان): ۱۰ مصرف موفق + ۱۰ پرچم کمبود، موجودی نهایی صفر و بدون منفی");

  /* ── سناریو ۳: خطای میانهٔ عملیات + کسر تکراری ── */
  const o3 = await pendingOrder(P(2)._id, 2, { authority: "AUTH-S3-A", name: "پنج واحد" });
  o3.items.push({ product: missingProductId, name: "کالای حذف‌شده", price: 100000, quantity: 1, color: "", storage: "", warranty: "" });
  await callback("AUTH-S3-A");
  assert.strictEqual(o3.paymentStatus, "paid");
  assert.strictEqual(P(2).stock, 3, "۵ − ۲ فقط یک‌بار کسر شد");
  assert.strictEqual(o3.stockShortfall, true, "سفارش به‌خاطر کالای حذف‌شده پرچم می‌خورد");
  assert.ok(o3.statusHistory.some((h) => (h.note || "").includes("کالا حذف شده")));
  const { applyOrderStock } = require(src("services", "inventory.js"));
  const reapplied = await applyOrderStock(o3);
  assert.strictEqual(reapplied.applied, false, "کسر دوبارهٔ موجودی مسدود می‌شود");
  assert.strictEqual(P(2).stock, 3, "موجودی بعد از تلاش تکراری دست‌نخورده");
  // مسیر پرداخت ناموفق: هیچ موجودی کسر نمی‌شود
  const stockBefore = P(2).stock;
  const o4 = await pendingOrder(P(2)._id, 1, { authority: "AUTH-S3-B", name: "پنج واحد" });
  const failRes = await call(base, "GET", "/api/payments/zarinpal/callback?Authority=AUTH-S3-B&Status=NOK");
  assert.strictEqual(failRes.status, 302);
  assert.strictEqual(o4.paymentStatus, "failed");
  assert.strictEqual(o4.status, "awaiting_payment", "سفارش پرداخت‌نشده می‌ماند");
  assert.strictEqual(o4.stockApplied, false);
  assert.strictEqual(P(2).stock, stockBefore, "پرداخت ناموفق موجودی را نمی‌کشد");
  console.log("✓ سناریو ۳ (خطای میانهٔ عملیات): کسر تکراری مسدود، کالای حذف‌شده پرچم می‌خورد، پرداخت ناموفق موجودی نمی‌کشد");

  /* ── سناریو ۴: فروش هم‌زمان یک تنوع رنگ ── */
  const v1 = await pendingOrder(P(3)._id, 1, { authority: "AUTH-S4-A", name: "تنوع رنگ", color: "مشکی" });
  const v2 = await pendingOrder(P(3)._id, 1, { authority: "AUTH-S4-B", name: "تنوع رنگ", color: "مشکی" });
  await Promise.all([callback("AUTH-S4-A"), callback("AUTH-S4-B")]);
  assert.strictEqual(P(3).variants[0].stock, 0, "تنوع مشکی صفر");
  assert.strictEqual(P(3).variants[1].stock, 3, "تنوع سفید دست‌نخورده");
  assert.strictEqual(P(3).stock, 3, "موجودی کل = جمع تنوع‌ها (بدون موجودی شبح‌وار)");
  assert.strictEqual(P(3).availability, "in");
  assert.strictEqual(Number(v1.stockShortfall) + Number(v2.stockShortfall), 1, "دقیقاً یک خریدارِ رنگ مشکی پرچم می‌خورد");
  console.log("✓ سناریو ۴ (تنوع رنگ): یک واحدِ تنوع فقط یک‌بار مصرف شد، موجودی کل با جمع تنوع‌ها هم‌خوان است");

  /* ── سناریو ۵: دو ثبت سفارش هم‌زمان و ظرفیت کد تخفیف (supersede اتمیک) ── */
  const oldOrder = await createOrderDoc({
    user: USER._id,
    items: [{ product: P(4)._id, name: "صد واحد", price: 100000, quantity: 1, color: "", storage: "", warranty: "" }],
    shippingAddress: { receiverName: "علی رضایی", receiverMobile: "09123456789", province: "تهران", city: "تهران", fullAddress: "خیابان ۱", postalCode: "1234567890" },
    subtotal: 100000, deliveryFee: 0, total: 100000,
    paymentMethod: "online",
    discountCode: "CAP1",
  });
  const orderBody = { addressId: address._id, items: [{ productId: P(4)._id, quantity: 1 }], shippingMethod: "post", paymentMethod: "zarinpal" };
  const before = orders.length;
  const [c1, c2] = await Promise.all([call(base, "POST", "/api/orders", orderBody), call(base, "POST", "/api/orders", orderBody)]);
  assert.strictEqual(c1.status, 201, JSON.stringify(c1.json));
  assert.strictEqual(c2.status, 201, JSON.stringify(c2.json));
  const supersedeNotes = oldOrder.statusHistory.filter((h) => (h.note || "").includes("با ثبت سفارش جدید")).length;
  assert.strictEqual(supersedeNotes, 1, "سفارش قدیمی فقط یک‌بار لغو می‌شود (کد غیراتمیک قبلی دو بار لغو می‌کرد)");
  assert.strictEqual(oldOrder.superseded, true);
  assert.strictEqual(discountDocs[0].usedCount, 0, "ظرفیت کد فقط یک‌بار آزاد می‌شود (نه دوبار، نه منفی)");
  const newOrders = orders.slice(before);
  assert.strictEqual(newOrders.length, 2, "هر دو ثبت هم‌زمان سفارش ساخته‌اند");
  const activeNew = newOrders.filter((o) => o.status === "awaiting_payment" && o.superseded !== true).length;
  assert.ok(activeNew >= 1, "حداقل یکی از سفارش‌های جدید فعال می‌ماند");
  // با رزرو پیش از پرداخت، هر سفارشِ فعال دقیقاً یک واحد از استخر موجودی رزرو می‌کند
  // (کسر اتمیک در لحظهٔ ثبت) و سفارش لغوشده/جایگزین‌شده واحدش را آزاد می‌کند.
  const activeReservations = newOrders.filter((o) => o.status === "awaiting_payment" && o.superseded !== true && o.reservation.state === "reserved").length;
  assert.strictEqual(P(4).stock, 100 - activeReservations, "هر سفارش فعال دقیقاً یک واحد رزرو کرده است");
  // ثبت ترتیبیِ سفارش سوم: سفارش‌های فعال قبلی جایگزین و رزروشان آزاد می‌شود → فقط رزرو سفارش سوم باقی می‌ماند.
  const [c3] = await Promise.all([call(base, "POST", "/api/orders", orderBody)]);
  assert.strictEqual(c3.status, 201, JSON.stringify(c3.json));
  const activeAfterThird = orders.filter((o) => o.status === "awaiting_payment" && o.superseded !== true && String(o.user) === String(USER._id) && o.items.some((i) => String(i.product) === String(P(4)._id))).length;
  assert.strictEqual(activeAfterThird, 1, "فقط سفارش سوم فعال است");
  assert.strictEqual(P(4).stock, 99, "رزروهای سفارش‌های جایگزین‌شده آزاد شد؛ فقط یک واحد رزرو باز مانده");
  console.log("✓ سناریو ۵ (دو ثبت سفارش هم‌زمان): لغو قدیمی اتمیک، ظرفیت کد تخفیف فقط یک‌بار آزاد شد، رزروها با جایگزینی آزاد شدند");

  server.close();
  console.log("Order race condition test passed.");
})().catch((error) => { console.error(error); process.exit(1); });
