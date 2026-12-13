// هم‌گام‌سازی سبد خرید کاربر بین دستگاه‌ها: وضعیت کامل سبد مرورگر روی سرور ذخیره می‌شود.
// ادغام دو سبد (دستگاه تازه + حساب کاربری) یکتا بر اساس کالا و تنوع آن است و تعداد هر کالا = بیشترین مقدار.
// حذف کالا با «نشانگر حذف» (tombstone) همگام می‌شود: کالایی که در دستگاهی حذف شده در ادغام
// و واکشی‌های بعدی زنده نمی‌شود. کلاینت حذف‌های خود را با فیلدهای deleted/restored می‌فرستد؛
// سرور هیچ حذفی را از جایگزینی سبد «استنتاج» نمی‌کند تا یک دستگاه تازه/خالی سبد حساب را پاک نکند.
// سیاست ادغام/حذف و سقف‌ها فقط همین‌جا پیاده شده تا تست‌پذیر و یکسان در همهٔ دستگاه‌ها باشد.
const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/authMiddleware");
const Cart = require("../models/Cart");
const ApiError = require("../utils/ApiError");

const MAX_ITEMS = Cart.MAX_ITEMS;
const TOMBSTONE_MAX = 120; // حداکثر تعداد نشانگر حذف ذخیره‌شده برای هر کاربر
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // نشانگرهای حذف بعد از ۳۰ روز پاک می‌شوند

// شناسهٔ یکتای کالا + تنوع آن (رنگ/حافظه/گارانتی/برند) — همان کلید در public/js/cart-sync.js
function keyOf(item) {
  return [
    String(item && item.id != null ? item.id : ""),
    (item && item.color) || "",
    (item && item.storage) || "",
    (item && item.warranty) || "",
    (item && item.brand) || "",
  ].join("|");
}

// سیاست ادغام سبد: خالص و بدون وابستگی به req/res تا مستقیم در تست واحد چک شود.
// tombMap (اختیاری): Map کلیدهای حذف‌شده — آیتم‌های نشان‌دار قبل از خروجی حذف می‌شوند.
function mergeCarts(localItems, serverItems, tombMap) {
  // آیتم‌های مرورگر گاهی quantity دارند و گاهی qty؛ هر دو پشتیبانی می‌شود.
  const qtyOf = (item) => {
    const raw = Number(item && item.quantity != null ? item.quantity : item && item.qty);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1;
  };
  const map = new Map();
  (Array.isArray(serverItems) ? serverItems : []).forEach((item) => {
    if (!item || item.id == null) return;
    const q = qtyOf(item);
    map.set(keyOf(item), { ...item, quantity: q, qty: q });
  });
  (Array.isArray(localItems) ? localItems : []).forEach((item) => {
    if (!item || item.id == null) return;
    const key = keyOf(item);
    const q = qtyOf(item);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...item, quantity: q, qty: q });
      return;
    }
    const mergedQty = Math.max(qtyOf(prev), q);
    map.set(key, { ...prev, ...item, quantity: mergedQty, qty: mergedQty });
  });
  let values = Array.from(map.values());
  if (tombMap && tombMap.size) values = values.filter((item) => !tombMap.has(keyOf(item)));
  return values.slice(0, MAX_ITEMS);
}

// ورودی مرورگر را به سبد امن تبدیل می‌کند؛ خروجی null یعنی ساختار ورودی نامعتبر است.
function sanitizeItems(items) {
  if (!Array.isArray(items)) return null;
  return items.filter((item) => item && item.id != null).slice(0, MAX_ITEMS);
}

// ورودی نشانگرهای حذف مرورگر را پاک‌سازی می‌کند: [{key, at|deletedAt}] یا رشتهٔ ساده
function sanitizeTombstones(entries) {
  if (!Array.isArray(entries)) return [];
  const out = [];
  entries.slice(0, 200).forEach((entry) => {
    if (!entry) return;
    const key = typeof entry === "string" ? entry : entry.key;
    if (typeof key !== "string" || !key.trim() || key.length > 512) return;
    const rawAt = entry && typeof entry === "object" ? entry.deletedAt || entry.at : null;
    const at = rawAt ? new Date(rawAt) : new Date();
    out.push({ key: key.trim(), deletedAt: Number.isNaN(at.getTime()) ? new Date() : at });
  });
  return out;
}

// ادغام نشانگرهای حذف سرور و مرورگر؛ کلیدهای restored (افزوده‌شدهٔ دوباره توسط کاربر) کنار گذاشته می‌شوند
function mergeTombstones(existingTombstones, incomingDeleted, restoredKeys) {
  const restored = restoredKeys instanceof Set ? restoredKeys : new Set(Array.isArray(restoredKeys) ? restoredKeys : []);
  const map = new Map();
  (Array.isArray(existingTombstones) ? existingTombstones : []).forEach((t) => {
    if (!t || typeof t.key !== "string" || !t.key || restored.has(t.key)) return;
    const at = new Date(t.deletedAt || Date.now());
    map.set(t.key, Number.isNaN(at.getTime()) ? new Date() : at);
  });
  (Array.isArray(incomingDeleted) ? incomingDeleted : []).forEach((t) => {
    if (!t || typeof t.key !== "string" || !t.key || restored.has(t.key)) return;
    const prev = map.get(t.key);
    if (!prev || t.deletedAt > prev) map.set(t.key, t.deletedAt);
  });
  return map;
}

// نشانگرها را مرتب و محدود می‌کند: جدیدترین اول، حداکثر TOMBSTONE_MAX، قدیمی‌تر از TTL حذف می‌شوند
function compactTombstones(tombMap, now) {
  const cutoff = (now || Date.now()) - TOMBSTONE_TTL_MS;
  return Array.from(tombMap instanceof Map ? tombMap.entries() : [])
    .filter((entry) => entry[1].getTime() > cutoff)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOMBSTONE_MAX)
    .map((entry) => ({ key: entry[0], deletedAt: entry[1] }));
}

// آیتم‌های نشان‌حذف‌شده را از فهرست حذف می‌کند
function applyTombstones(items, tombMap) {
  const base = Array.isArray(items) ? items : [];
  if (!tombMap || !tombMap.size) return base.filter((item) => item && item.id != null);
  return base.filter((item) => item && item.id != null && !tombMap.has(keyOf(item)));
}

// GET /api/cart — سبد ذخیره‌شدهٔ این حساب روی سرور + نشانگرهای حذف (برای دستگاه تازه/خالی)
router.get("/", protect, async (req, res, next) => {
  try {
    const cart = await Cart.findOne({ user: req.user._id }).lean();
    res.json({
      success: true,
      items: (cart && cart.items) || [],
      tombstones: (cart && cart.tombstones) || [],
      updatedAt: (cart && cart.updatedAt) || null,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/cart/sync — ذخیرهٔ وضعیت کامل سبد این دستگاه روی سرور.
// حالت پیش‌فرض replace: این دستگاه تازه ویرایش کرده و منبع حقیقت است.
// mode=merge: ادغام سبد این دستگاه با سبد حساب (موقع ورود از دستگاه دیگر) و پذیرش نتیجه.
// deleted: نشانگرهای حذف این دستگاه؛ restored: کالاهایی که کاربر بعد از حذف دوباره افزوده است.
router.post("/sync", protect, async (req, res, next) => {
  try {
    const incoming = sanitizeItems(req.body.items);
    if (incoming == null) throw new ApiError(400, "سبد ارسالی معتبر نیست");
    const shouldMerge = req.body.mode === "merge";
    const deleted = sanitizeTombstones(req.body.deleted);
    const restoredKeys = new Set(
      (Array.isArray(req.body.restored) ? req.body.restored : [])
        .filter((key) => typeof key === "string" && key.trim() && key.length <= 512)
        .map((key) => key.trim()),
    );
    const existing = await Cart.findOne({ user: req.user._id }).lean();
    const tombMap = mergeTombstones((existing && existing.tombstones) || [], deleted, restoredKeys);
    const items = applyTombstones(
      shouldMerge ? mergeCarts(incoming, (existing && existing.items) || [], tombMap) : incoming,
      tombMap,
    );
    const tombstones = compactTombstones(tombMap);
    const doc = await Cart.findOneAndUpdate(
      { user: req.user._id },
      { $set: { items, tombstones, updatedAt: new Date() } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    ).lean();
    res.json({ success: true, items: doc.items, tombstones: doc.tombstones || [], updatedAt: doc.updatedAt });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
module.exports.mergeCarts = mergeCarts;
module.exports.sanitizeItems = sanitizeItems;
module.exports.keyOf = keyOf;
module.exports.sanitizeTombstones = sanitizeTombstones;
module.exports.mergeTombstones = mergeTombstones;
module.exports.compactTombstones = compactTombstones;
module.exports.applyTombstones = applyTombstones;
