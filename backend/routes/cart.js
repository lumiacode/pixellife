// هم‌گام‌سازی سبد خرید کاربر بین دستگاه‌ها: وضعیت کامل سبد مرورگر روی سرور ذخیره می‌شود.
// ادغام دو سبد (دستگاه تازه + حساب کاربری) یکتا بر اساس کالا و تنوع آن است و تعداد هر کالا = بیشترین مقدار.
// سیاست ادغام و سقف تعداد فقط همین‌جا پیاده شده تا تست‌پذیر و یکسان در همهٔ دستگاه‌ها باشد.
const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/authMiddleware");
const Cart = require("../models/Cart");
const ApiError = require("../utils/ApiError");

const MAX_ITEMS = Cart.MAX_ITEMS;

// سیاست ادغام سبد: خالص و بدون وابستگی به req/res تا مستقیم در تست واحد چک شود.
function mergeCarts(localItems, serverItems) {
  const keyOf = (item) =>
    [
      String(item && item.id != null ? item.id : ""),
      (item && item.color) || "",
      (item && item.storage) || "",
      (item && item.warranty) || "",
      (item && item.brand) || "",
    ].join("|");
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
  return Array.from(map.values()).slice(0, MAX_ITEMS);
}

// ورودی مرورگر را به سبد امن تبدیل می‌کند؛ خروجی null یعنی ساختار ورودی نامعتبر است.
function sanitizeItems(items) {
  if (!Array.isArray(items)) return null;
  return items.filter((item) => item && item.id != null).slice(0, MAX_ITEMS);
}

// GET /api/cart — سبد ذخیره‌شدهٔ این حساب روی سرور (برای دستگاه تازه/خالی)
router.get("/", protect, async (req, res, next) => {
  try {
    const cart = await Cart.findOne({ user: req.user._id }).lean();
    res.json({
      success: true,
      items: (cart && cart.items) || [],
      updatedAt: (cart && cart.updatedAt) || null,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/cart/sync — ذخیرهٔ وضعیت کامل سبد این دستگاه روی سرور.
// حالت پیش‌فرض replace: این دستگاه تازه ویرایش کرده و منبع حقیقت است.
// mode=merge: ادغام سبد این دستگاه با سبد حساب (موقع ورود از دستگاه دیگر) و پذیرش نتیجه.
router.post("/sync", protect, async (req, res, next) => {
  try {
    const incoming = sanitizeItems(req.body.items);
    if (incoming == null) throw new ApiError(400, "سبد ارسالی معتبر نیست");
    const shouldMerge = req.body.mode === "merge";
    const existing = shouldMerge ? await Cart.findOne({ user: req.user._id }).lean() : null;
    const items = shouldMerge ? mergeCarts(incoming, (existing && existing.items) || []) : incoming;
    const doc = await Cart.findOneAndUpdate(
      { user: req.user._id },
      { $set: { items, updatedAt: new Date() } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    ).lean();
    res.json({ success: true, items: doc.items, updatedAt: doc.updatedAt });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
module.exports.mergeCarts = mergeCarts;
module.exports.sanitizeItems = sanitizeItems;
