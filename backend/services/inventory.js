const Product = require("../models/Product");
const Order = require("../models/Order");

// مقایسهٔ رنگ/حافظه دقیقاً مثل سبد خرید (views/cart.html) انجام می‌شود؛ «—» یعنی انتخاب نشده.
function normalizeVariantValue(value) {
  const normalized = String(value || "")
    .trim()
    .replace(/[يى]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/\s+/g, " ")
    .toLowerCase();
  return normalized === "—" || normalized === "-" ? "" : normalized;
}

function variantColorName(variant) {
  return variant?.color?.name || variant?.color || "";
}

// تنوعِ انتخاب‌شده (حافظه + رنگ) یا null اگر محصول تنوع ندارد / چیزی انتخاب نشده.
function findVariant(product, selection) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  if (!variants.length) return null;
  const storage = normalizeVariantValue(selection.storage || selection.variant);
  const color = normalizeVariantValue(selection.color);
  if (!storage && !color) return null;
  return variants.find((variant) =>
    (!storage || normalizeVariantValue(variant.storage) === storage) &&
    (!color || normalizeVariantValue(variantColorName(variant)) === color)) || null;
}

// موجودی قابل فروشِ همان انتخاب؛ صفر یعنی ناموجود.
function availableStock(product, selection) {
  if (!product) return 0;
  const productStock = Math.max(0, Math.floor(Number(product.stock) || 0));
  if (String(product.availability || "").toLowerCase() === "out" || productStock < 1) return 0;
  const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const hasSelection = Boolean(normalizeVariantValue(selection.storage || selection.variant) || normalizeVariantValue(selection.color));
  if (hasVariants && hasSelection) {
    const variant = findVariant(product, selection);
    return variant ? Math.max(0, Math.floor(Number(variant.stock) || 0)) : 0;
  }
  return productStock;
}

// به‌روزرسانی Pipeline اتمیک: موجودی کل (برای کالاهای تنوع‌دار جمعِ تنوع‌ها) و وضعیت «ناموجود»
// در یک عملیات روی «آخرین وضعیتِ» سند در سرور محاسبه می‌شود. برخلاف روش قبلی (خواندن با findById و سپس $set)
// هیچ لحظه‌ای خواندن کهنه وجود ندارد، پس دو کسرِ هم‌زمان هرگز موجودیِ تازه‌کسرشده را بازسازی نمی‌کنند
// (باگ «موجودی شبح‌وار» که در تست هم‌زمانی ثابت شده است). رفتار قبلی حفظ شده: فقط «ناموجود» می‌شود،
// هرگز خودکار به «موجود» برنمی‌گردد؛ دوباره‌سازی وضعیت هنگام ذخیرهٔ ادمین انجام می‌شود.
const PRODUCT_AVAILABILITY_PIPELINE = [
  {
    $set: {
      stock: {
        $cond: [
          { $gt: [{ $size: { $ifNull: ["$variants", []] } }, 0] },
          { $sum: { $map: { input: "$variants", as: "v", in: { $max: [0, { $ifNull: ["$$v.stock", 0] }] } } } },
          { $max: [0, { $ifNull: ["$stock", 0] }] },
        ],
      },
    },
  },
  {
    $set: {
      availability: { $cond: [{ $lte: ["$stock", 0] }, "out", "$availability"] },
    },
  },
];

async function syncProductAvailability(productId) {
  await Product.updateOne({ _id: productId }, PRODUCT_AVAILABILITY_PIPELINE, { updatePipeline: true });
}

// کسر اتمیک موجودی یک قلم سفارش. بررسی «موجودی کافی» و کسر در یک عملیات سرور انجام می‌شود،
// پس دو درخواست هم‌زمان هرگز نمی‌توانند یک واحد موجودی را دو بار مصرف کنند و موجودی منفی نمی‌شود.
// خروجی { ok: true } یا { ok: false, reason } است؛ برخلاف نسخهٔ قبلی موجودیِ باقی‌ماندهٔ واقعی
// در صورت کمبود، مخربانه صفر نمی‌شود (قبلاً مثلاً موجودی ۲ با سفارشِ تعداد ۳ صفر می‌شد).
async function decrementItem(item) {
  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));
  const product = await Product.findById(item.product).lean();
  if (!product) return { ok: false, reason: "product_missing" };
  const variant = findVariant(product, item);
  if (variant) {
    const filter = {
      _id: product._id,
      variants: { $elemMatch: { storage: variant.storage || "", "color.name": variantColorName(variant), stock: { $gte: quantity } } },
    };
    const result = await Product.updateOne(filter, { $inc: { "variants.$.stock": -quantity, stock: -quantity } });
    if (!result.modifiedCount) return { ok: false, reason: "insufficient_stock" };
  } else {
    const result = await Product.updateOne({ _id: product._id, stock: { $gte: quantity } }, { $inc: { stock: -quantity } });
    if (!result.modifiedCount) return { ok: false, reason: "insufficient_stock" };
  }
  await syncProductAvailability(product._id);
  return { ok: true };
}

// وقتی بعد از پرداختِ موفق معلوم می‌شود موجودی کافی نیست، سفارش بی‌صدا رها نمی‌شود:
// با پرچم stockShortfall و یادداشت در تاریخچهٔ وضعیت برای ادمین قابل شناسایی می‌شود تا
// بررسی دستی و بازگشت وجه طبق سیاست فروشگاه انجام شود (هیچ پولی خودکار جابه‌جا نمی‌شود).
async function flagStockShortfall(order, shortfalls) {
  const describe = (s) =>
    `«${s.name}» × ${s.quantity}` + (s.reason === "product_missing" ? " (کالا حذف شده)" : s.reason === "error" ? " (خطای سرور)" : " (موجودی کافی نبود)");
  const note = `هشدار کمبود موجودی هنگام کسرِ پس از پرداخت: ${shortfalls.map(describe).join("، ")}؛ موجودی این سفارش کسر نشد و به بررسی دستی و بازگشت وجه نیاز است`;
  // اتمیک و فقط یک‌بار: دو فراخوانی هم‌زمان یادداشت تکراری نمی‌سازند.
  await Order.updateOne(
    { _id: order._id, stockShortfall: { $ne: true } },
    {
      $set: { stockShortfall: true },
      $push: { statusHistory: { status: order.status || "processing", note, changedAt: new Date() } },
    },
  );
}

// بعد از تأیید پرداخت، دقیقاً یک بار موجودی کالاهای سفارش کم می‌شود.
// کسر تکراری با claim اتمیکِ stockApplied مسدود می‌شود؛ خروجی جدید:
//   { applied: false, shortfalls: [] }  → قبلاً اعمال شده (کسر دوباره نه)
//   { applied: true, shortfalls: [] }   → همهٔ اقلام کامل کسر شد
//   { applied: true, shortfalls: [...] }→ برخی اقلام کمبود/حذف‌شده بودند و سفارش پرچم خورد
async function applyOrderStock(order) {
  const claim = await Order.updateOne({ _id: order._id, stockApplied: { $ne: true } }, { $set: { stockApplied: true } });
  if (!claim.modifiedCount) return { applied: false, shortfalls: [] };
  const shortfalls = [];
  for (const item of order.items || []) {
    try {
      const result = await decrementItem(item);
      if (!result.ok) shortfalls.push({ product: String(item.product), name: item.name, quantity: item.quantity, reason: result.reason });
    } catch (error) {
      console.error("Stock decrement error:", item.name, error.message);
      shortfalls.push({ product: String(item.product), name: item.name, quantity: item.quantity, reason: "error" });
    }
  }
  if (shortfalls.length) {
    try {
      await flagStockShortfall(order, shortfalls);
    } catch (error) {
      console.error("Stock shortfall flag error:", order.orderNumber || order._id, error.message);
    }
  }
  return { applied: true, shortfalls };
}

module.exports = { normalizeVariantValue, findVariant, availableStock, applyOrderStock };
