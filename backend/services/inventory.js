const mongoose = require("mongoose");
const crypto = require("crypto");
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

// تنوعِ انتخاب‌شده (حافظه + رنگ) با تطابقِ سست (اولین تطابق) — فقط برای سازگاریِ خروجی قدیمی
// نگه داشته شده است؛ منطقِ سخت‌گیرانهٔ رزرو/آزادسازی در resolveVariantTarget است.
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

// موجودیِ مستقلِ «فروش بدون انتخاب تنوع»: فقط اگر ادمین برای محصولِ Variantدار فیلد noVariantStock
// را تعریف کرده باشد؛ null یعنی چنین حالتی برای این محصول مجاز نیست.
function independentNoVariantStock(product) {
  if (product?.noVariantStock === undefined || product?.noVariantStock === null) return null;
  const value = Math.max(0, Math.floor(Number(product.noVariantStock) || 0));
  return Number.isFinite(value) ? value : null;
}

// تحلیل دقیقِ هدفِ رزرو/آزادسازی برای یک قلم سفارش — تنها مرجعِ تصمیم‌گیریِ همهٔ مسیرها:
//   { mode: "product" }           → محصول بدون Variant؛ استخرِ موجودیِ خودِ محصول
//   { mode: "variant", variant }  → دقیقاً همین Variant (تطابقِ یکتا؛ انتخابِ ناقصِ‌اما‌یکتا پذیرفته است)
//   { mode: "noVariantStock" }    → محصول Variantدار با موجودیِ مستقلِ «حالت بدون تنوع»
//   { mode: "unselected", reason} → انتخاب ناقص/نامعتبر/مبهم؛ رزرو مطلقاً رد می‌شود و هیچ
//                                    مسیرِ جایگزینی اجازه ندارد موجودیِ تجمیعی محصول را مصرف کند.
function resolveVariantTarget(product, selection) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  if (!variants.length) return { mode: "product" };
  const storage = normalizeVariantValue(selection?.storage || selection?.variant);
  const color = normalizeVariantValue(selection?.color);
  if (!storage && !color) {
    if (independentNoVariantStock(product) !== null) return { mode: "noVariantStock" };
    // فقط اگر همهٔ ردیف‌های تنوع «بدون هویت» باشند و دقیقاً یکی، همان ردیف استخرِ واقعی محصول است.
    const anonymous = variants.filter((variant) => !normalizeVariantValue(variant.storage) && !normalizeVariantValue(variantColorName(variant)));
    if (variants.length === 1 && anonymous.length === 1) return { mode: "variant", variant: anonymous[0] };
    return { mode: "unselected", reason: "variant_selection_required" };
  }
  const matches = variants.filter((variant) =>
    (!storage || normalizeVariantValue(variant.storage) === storage) &&
    (!color || normalizeVariantValue(variantColorName(variant)) === color));
  if (matches.length === 1) return { mode: "variant", variant: matches[0] };
  if (matches.length > 1) return { mode: "unselected", reason: "variant_ambiguous" };
  return { mode: "unselected", reason: "variant_not_found" };
}

// خطای انتخابِ Variant؛ کد و متنِ مشخص برای پاسخِ ۴۰۹ به مشتری (در همهٔ مسیرهای سفارش/پرداخت).
const VARIANT_SELECTION_ERRORS = {
  variant_selection_required: { code: "VARIANT_SELECTION_REQUIRED", message: "برای این کالا انتخاب رنگ/حافظه لازم است؛ لطفاً از صفحهٔ محصول یکی از گزینه‌های موجود را انتخاب کنید" },
  variant_not_found: { code: "VARIANT_NOT_FOUND", message: "ترکیب انتخاب‌شدهٔ رنگ/حافظه برای این کالا معتبر نیست؛ لطفاً دوباره از صفحهٔ محصول انتخاب کنید" },
  variant_ambiguous: { code: "VARIANT_AMBIGUOUS", message: "انتخاب رنگ/حافظهٔ این کالا مبهم است؛ لطفاً رنگ و حافظه را کامل انتخاب کنید" },
};

function variantSelectionError(reason) {
  return VARIANT_SELECTION_ERRORS[reason] || null;
}

// اگر انتخابِ این قلم مشکلِ Variant داشته باشد reason را می‌دهد؛ در غیر این صورت null.
function variantSelectionIssue(product, selection) {
  const target = resolveVariantTarget(product, selection);
  return target.mode === "unselected" ? target.reason : null;
}

// موجودی قابل فروشِ همان انتخاب؛ صفر یعنی ناموجود.
// برای محصولات Variantدار بدون انتخابِ معتبر: اگر noVariantStock تعریف شده باشد همان است،
// وگرنه صفر (قبلاً موجودیِ تجمیعی برمی‌گشت و همین باگِ «رزروِ شبح‌وار» را می‌ساخت).
// برای انتخابِ ناقص/نامعتبر/مبهم هم صفر برمی‌گردد تا هیچ مسیر خریدی جلوتر نرود.
function availableStock(product, selection) {
  if (!product) return 0;
  const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const independent = independentNoVariantStock(product);
  const aggregate = Math.max(0, Math.floor(Number(product.stock) || 0));
  const sellable = hasVariants && independent !== null ? aggregate + independent : aggregate;
  if (String(product.availability || "").toLowerCase() === "out" || sellable < 1) return 0;
  const target = resolveVariantTarget(product, selection);
  if (target.mode === "variant") return Math.max(0, Math.floor(Number(target.variant.stock) || 0));
  if (target.mode === "noVariantStock") return independent;
  if (target.mode === "unselected") return 0;
  return sellable;
}

// به‌روزرسانی Pipeline اتمیک: موجودی کل (برای کالاهای تنوع‌دار جمعِ تنوع‌ها) و وضعیت «ناموجود»
// در یک عملیات روی «آخرین وضعیتِ» سند در سرور محاسبه می‌شود. برخلاف روش قبلی (خواندن با findById و سپس $set)
// هیچ لحظه‌ای خواندن کهنه وجود ندارد، پس دو کسرِ هم‌زمان هرگز موجودیِ تازه‌کسرشده را بازسازی نمی‌کنند
// (باگ «موجودی شبح‌وار» که در تست هم‌زمانی ثابت شده است).
//
// وضعیت «ناموجود» با نشانگر autoOutOfStock تفکیک شده است:
//   • وقتی موجودی به صفر می‌رسد «out» می‌شود و نشانگر می‌خورد (ناموجودِ خودکار سیستم).
//   • وقتی با آزادسازی رزرو یا برگشت موجودی، stock دوباره مثبت می‌شود، فقط «ناموجودِ خودکار»
//     به «in» برمی‌گردد؛ «ناموجودِ دستیِ ادمین» (بدون نشانگر) دست‌نخورده می‌ماند.
//   • ادمین در ذخیرهٔ محصول وضعیت را صریح ست می‌کند و نشانگرها را مدیریت می‌کند.
// تصمیمِ «موجود/ناموجود» روی «فروش‌پذیرِ کل» گرفته می‌شود: موجودی تجمیعی + noVariantStock (اگر
// تعریف شده باشد). بدون تعریفِ noVariantStock رفتار دقیقاً مثل قبل است.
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
      _sellable: {
        $add: [
          "$stock",
          { $cond: [{ $gt: [{ $ifNull: ["$noVariantStock", -1] }, -1] }, { $max: [0, { $ifNull: ["$noVariantStock", 0] }] }, 0] },
        ],
      },
      _autoOutOfStockPrev: { $ifNull: ["$autoOutOfStock", false] },
    },
  },
  {
    $set: {
      autoOutOfStock: {
        $cond: [
          { $and: [{ $lte: ["$_sellable", 0] }, { $ne: ["$availability", "out"] }] },
          true,
          { $cond: [{ $gt: ["$_sellable", 0] }, false, { $ifNull: ["$autoOutOfStock", false] }] },
        ],
      },
    },
  },
  {
    $set: {
      availability: {
        $cond: [
          { $lte: ["$_sellable", 0] },
          "out",
          { $cond: [{ $eq: ["$_autoOutOfStockPrev", true] }, "in", "$availability"] },
        ],
      },
    },
  },
  { $unset: ["_autoOutOfStockPrev", "_sellable"] },
];

async function syncProductAvailability(productId, session = null) {
  await Product.updateOne({ _id: productId }, PRODUCT_AVAILABILITY_PIPELINE, session ? { updatePipeline: true, session } : { updatePipeline: true });
}

// کسر اتمیک موجودی یک قلم سفارش. بررسی «موجودی کافی» و کسر در یک عملیات سرور انجام می‌شود،
// پس دو درخواست هم‌زمان هرگز نمی‌توانند یک واحد موجودی را دو بار مصرف کنند و موجودی منفی نمی‌شود.
// خروجی { ok: true } یا { ok: false, reason } است؛ برخلاف نسخهٔ قبلی موجودیِ باقی‌ماندهٔ واقعی
// در صورت کمبود، مخربانه صفر نمی‌شود (قبلاً مثلاً موجودی ۲ با سفارشِ تعداد ۳ صفر می‌شد).
// پارامتر session اختیاری است و فقط برای اجرای چندسندی داخل MongoDB Transaction استفاده می‌شود.
//
// برای محصولات Variantدار فقط سه حالت مجاز است: تطابقِ یکتا با یک Variant، یا (اگر تعریف شده باشد)
// استخرِ مستقلِ noVariantStock، یا محصولِ واقعاً بدون تنوع. انتخابِ ناقص/نامعتبر/مبهم با خطای
// مشخص رد می‌شود و هیچ مسیری موجودیِ تجمیعی را به‌جای Variant مصرف نمی‌کند.
//
// holdEntry (اختیاری): وقتی داده شود، در «همان» به‌روزرسانیِ اتمیکِ کسر، یک ردیف در دفترچهٔ
// نگهداشت محصول (holds) هم ثبت می‌شود؛ این ردیف مبنای جبرانِ خطا، آزادسازیِ idempotent و
// بازیابیِ پس از کرش است (کسرِ موجودی و ردِ پایدارِ آن همیشه با هم اتفاق می‌افتند).
async function decrementItem(item, session = null, holdEntry = null) {
  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));
  const product = session ? await Product.findById(item.product).session(session).lean() : await Product.findById(item.product).lean();
  if (!product) return { ok: false, reason: "product_missing" };
  const target = resolveVariantTarget(product, item);
  if (target.mode === "unselected") return { ok: false, reason: target.reason };
  const hold = holdEntry
    ? {
        key: String(holdEntry.key),
        orderId: holdEntry.orderId,
        quantity,
        target: target.mode,
        storage: target.mode === "variant" ? (target.variant.storage || "") : "",
        color: target.mode === "variant" ? variantColorName(target.variant) : "",
        at: new Date(),
      }
    : null;
  let result;
  if (target.mode === "variant") {
    const filter = {
      _id: product._id,
      variants: { $elemMatch: { storage: target.variant.storage || "", "color.name": variantColorName(target.variant), stock: { $gte: quantity } } },
    };
    const update = { $inc: { "variants.$.stock": -quantity, stock: -quantity } };
    if (hold) update.$push = { holds: hold };
    result = await Product.updateOne(filter, update, session ? { session } : undefined);
    if (!result.modifiedCount) return { ok: false, reason: "insufficient_stock" };
  } else if (target.mode === "noVariantStock") {
    const filter = { _id: product._id, noVariantStock: { $type: "number", $gte: quantity } };
    const update = { $inc: { noVariantStock: -quantity } };
    if (hold) update.$push = { holds: hold };
    result = await Product.updateOne(filter, update, session ? { session } : undefined);
    if (!result.modifiedCount) return { ok: false, reason: "insufficient_stock" };
  } else {
    const filter = { _id: product._id, stock: { $gte: quantity } };
    const update = { $inc: { stock: -quantity } };
    if (hold) update.$push = { holds: hold };
    result = await Product.updateOne(filter, update, session ? { session } : undefined);
    if (!result.modifiedCount) return { ok: false, reason: "insufficient_stock" };
  }
  await syncProductAvailability(product._id, session);
  return { ok: true };
}

// وقتی بعد از پرداختِ موفق معلوم می‌شود موجودی کافی نیست، سفارش بی‌صدا رها نمی‌شود:
// با پرچم stockShortfall و یادداشت در تاریخچهٔ وضعیت برای ادمین قابل شناسایی می‌شود تا
// بررسی دستی و بازگشت وجه طبق سیاست فروشگاه انجام شود (هیچ پولی خودکار جابه‌جا نمی‌شود).
async function flagStockShortfall(order, shortfalls) {
  const describe = (s) =>
    `«${s.name}» × ${s.quantity}` + (s.reason === "product_missing" ? " (کالا حذف شده)" : s.reason === "error" ? " (خطای سرور)" : s.reason === "variant_selection_required" ? " (انتخاب Variant ناقص)" : s.reason === "variant_not_found" ? " (ترکیب Variant نامعتبر)" : s.reason === "variant_ambiguous" ? " (انتخاب Variant مبهم)" : " (موجودی کافی نبود)");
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
  // سفارشِ با رزروِ مصرف‌شده هرگز دوباره از این مسیر کسر نمی‌شود (محصولش در رزرو کسر شده است).
  if (order?.reservation?.state === "committed") return { applied: false, shortfalls: [] };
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

// ─────────────────────────────────────────────────────────────────────────────
// رزرو پیش از پرداخت (Inventory Reservation)
//
// مدل انتخاب‌شده: «رزرو = خروج اتمیک واحد از استخر قابل فروش + دفترچهٔ رزرو روی سفارش».
//   availableStock ≡ stock  (واحدهای رزروشده در همان لحظهٔ رزرو از stock خارج می‌شوند)
//   reservedStock  = جمع تعداد اقلام سفارش‌هایی که reservation.state === "reserved"
//   موجودی فیزیکی  = stock + reservedStock
// این انتخاب (به‌جای افزودن فیلد reservedStock روی Product) همهٔ مسیرهای خواندن موجودی
// (صفحهٔ محصول، لیست‌ها، سبد، پنل ادمین) را بدون هیچ تغییری سازگار نگه می‌دارد و رزرو
// واقعاً در دیتابیس ثبت می‌شود: هم با کسر اتمیک Product و هم با دفترچهٔ reservation روی Order.
//
// چرخهٔ عمر رزرو:  none → reserved → committed (پرداخت موفق)  یا  reserved → released (لغو/انقضا)
// هر گذار با claim اتمیک انجام می‌شود؛ هیچ گذاری دو بار انجام نمی‌شود (Idempotent).
//
// دفترچهٔ نگهداشت (holds روی Product): هر کسرِ رزرو، در «همان» به‌روزرسانیِ اتمیک، یک ردیف
// با کلیدِ یکتا (سفارش:تلاش:شمارهٔ قلم) روی خودِ محصول ثبت می‌کند. برگرداندنِ واحدها فقط با
// گاردِ «وجود همان ردیف» در شرطِ همان به‌روزرسانیِ اتمیک انجام می‌شود؛ پس جبران خطا، آزادسازی و
// بازیابیِ پس از کرش همگی idempotent هستند و هیچ مسیری نمی‌تواند یک واحد را دو بار برگرداند یا
// گم کند. روی استقرار استندالون این دفترچه «ثبتِ پایدار» است و بازیابیِ دوره‌ای (recoverOrphanHolds)
// ردیف‌های بی‌صاحب را برمی‌گرداند؛ روی replica set همهٔ عملیات چندسندی داخل Transaction است.
// ─────────────────────────────────────────────────────────────────────────────

// اجرای چندسندی: روی replica set از MongoDB Transaction استفاده می‌کند تا عملیات چندسندی
// (رزرو اقلام + ثبت دفترچه، آزادسازی + برگرداندن موجودی) همه‌یا-هیچ‌کدام باشد.
// روی استقرار استندالون، همان منطق به‌صورت ترتیبی با دفترچهٔ نگهداشت و جبران خطا اجرا می‌شود.
function topologySupportsTransactions() {
  try {
    const type = mongoose.connection?.client?.topology?.description?.type;
    return type === "ReplicaSetWithPrimary" || type === "Sharded" || type === "LoadBalanced";
  } catch (_) {
    return false;
  }
}

async function runInTransaction(fn) {
  if (!topologySupportsTransactions()) return fn(null);
  const session = await mongoose.connection.client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    session.endSession().catch(() => {});
  }
}

// خطای داخلیِ «رزرو ناموفق» در حالت تراکنش؛ پرتابش کل تراکنش را abort می‌کند (همه‌یا-هیچ؛
// نیازی به جبرانِ دستی نیست چون همهٔ نوشته‌ها rollback می‌شوند) و در مرزِ reserveForNewOrder
// به پاسخِ عادی { ok: false, ... } ترجمه می‌شود.
function reservationAbort(payload) {
  const error = new Error(payload?.reason || "reservation_aborted");
  error.reservationAbort = payload || {};
  return error;
}

// اسنپ‌شات اقلام رزرو — مبنای آزادسازی دقیقاً به‌اندازهٔ همین سفارش؛ کلیدِ ردیفِ دفترچهٔ
// نگهداشتِ هر قلم هم در همان ردیف ثبت می‌شود تا آزادسازی «همان واحدهای همین کسر» را هدف بگیرد.
function reservationItemsSnapshot(order, holdKeys = null) {
  return (order.items || []).map((item, index) => ({
    product: item.product,
    name: item.name || "",
    quantity: Math.max(1, Math.floor(Number(item.quantity) || 0)),
    color: item.color || "",
    storage: item.storage || "",
    holdKey: (Array.isArray(holdKeys) && holdKeys[index]) || "",
  }));
}

// برگرداندن اتمیک یک قلم رزرو به استخر موجودی (قرینهٔ decrementItem؛ بدون شرط سقف چون افزودن است).
//
// با holdKey: گاردِ «وجود ردیفِ دفترچهٔ نگهداشت با همین کلید» داخل خودِ به‌روزرسانیِ اتمیک است
// (در شرطِ همان filter) و اجرای به‌روزرسانی همزمان $pull آن ردیف و $inc همان استخر را در یک
// عملیات انجام می‌دهد؛ پس اجرای دوباره (بعد از کرش یا هم‌زمانی) هیچ‌وقت دو بار موجودی
// برنمی‌گرداند. اگر به‌روزرسانی اثری نگذاشت، فقط در همان نقطه با یک خواندنِ سبک تشخیص داده
// می‌شود که «ردیفِ hold هست ولی Variant/فیلد هدف نیست» (شکستِ واقعی) یا «ردیفِ hold نیست»
// یعنی قبلاً با همان گارد اتمیک برگشته (hold_not_found؛ در زمینهٔ آزادسازی/بازیابی idempotent است).
// هدفِ برگرداندن با همان resolveVariantTarget و همان انتخابِ ثبت‌شده در اسنپ‌شات تعیین می‌شود —
// یعنی دقیقاً همان Variant/استخری که در لحظهٔ کسر هدف گرفته بود.
// بدون holdKey (رزروهای قدیمیِ پیش از دفترچه): مثل قبل افزایشِ مستقیم انجام می‌شود.
async function restoreItemStock(item, session = null, holdKey = null) {
  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));
  const product = session ? await Product.findById(item.product).session(session).lean() : await Product.findById(item.product).lean();
  if (!product) return { ok: false, reason: "product_missing" };
  const target = resolveVariantTarget(product, item);
  if (target.mode === "unselected") return { ok: false, reason: target.reason };
  // تشخیصِ فقط-در-شکست: hold هنوز هست (پس Variant/فیلد هدف تغییر کرده؛ شکستِ واقعی) یا نیست (قبلاً برگشته).
  const diagnoseFailure = async () => {
    const holdStillThere = await Product.countDocuments({ _id: product._id, "holds.key": holdKey }, session ? { session } : undefined);
    return holdStillThere ? "variant_missing" : "hold_not_found";
  };
  let result;
  if (target.mode === "variant") {
    const identity = { storage: target.variant.storage || "", "color.name": variantColorName(target.variant) };
    if (holdKey) {
      result = await Product.updateOne(
        { _id: product._id, "holds.key": holdKey, variants: { $elemMatch: identity } },
        { $pull: { holds: { key: holdKey } }, $inc: { "variants.$.stock": quantity, stock: quantity } },
        session ? { session } : undefined,
      );
      if (!result.modifiedCount) return { ok: false, reason: await diagnoseFailure() };
    } else {
      result = await Product.updateOne(
        { _id: product._id, variants: { $elemMatch: identity } },
        { $inc: { "variants.$.stock": quantity, stock: quantity } },
        session ? { session } : undefined,
      );
      if (!result.modifiedCount) return { ok: false, reason: "variant_missing" };
    }
  } else if (target.mode === "noVariantStock") {
    if (holdKey) {
      result = await Product.updateOne(
        { _id: product._id, "holds.key": holdKey, noVariantStock: { $exists: true, $ne: null } },
        { $pull: { holds: { key: holdKey } }, $inc: { noVariantStock: quantity } },
        session ? { session } : undefined,
      );
      if (!result.modifiedCount) {
        return { ok: false, reason: (await Product.countDocuments({ _id: product._id, "holds.key": holdKey }, session ? { session } : undefined)) ? "no_variant_stock_missing" : "hold_not_found" };
      }
    } else {
      result = await Product.updateOne(
        { _id: product._id, noVariantStock: { $exists: true, $ne: null } },
        { $inc: { noVariantStock: quantity } },
        session ? { session } : undefined,
      );
      if (!result.modifiedCount) return { ok: false, reason: "no_variant_stock_missing" };
    }
  } else {
    if (holdKey) {
      result = await Product.updateOne(
        { _id: product._id, "holds.key": holdKey },
        { $pull: { holds: { key: holdKey } }, $inc: { stock: quantity } },
        session ? { session } : undefined,
      );
      if (!result.modifiedCount) return { ok: false, reason: "hold_not_found" };
    } else {
      result = await Product.updateOne({ _id: product._id }, { $inc: { stock: quantity } }, session ? { session } : undefined);
      if (!result.modifiedCount) return { ok: false, reason: "product_missing" };
    }
  }
  await syncProductAvailability(product._id, session);
  return { ok: true };
}

// خطای گذرای تراکنش (تضاد نوشتن هم‌زمان) باید به withTransaction برگردد تا کل عملیات دوباره تلاش شود؛
// تبدیل آن به «شکست رزرو» یک پاسخ ۴۰۹ کاذب به مشتری می‌دهد.
function isTransientTransactionError(error) {
  if (error?.hasErrorLabel?.("TransientTransactionError")) return true;
  return /Write conflict|WriteConflict|TransactionTooOldForCommit|TransientTransactionError|would have caused conflicts/i.test(String(error?.message || ""));
}

// رزرو اتمیک موجودی همهٔ اقلام سفارش (همه‌یا-هیچ‌کدام). شرط کفایت موجودی داخل همان عملیات
// اتمیک اعمال می‌شود و در شکست هر قلم، اقلامی که کسر شده‌اند جبران می‌شوند.
// هر کسر یک ردیف در دفترچهٔ نگهداشت با کلیدِ یکتای «سفارش:تلاش:شمارهٔ قلم» می‌سازد؛ کلیدها به
// فراخوان برگردانده می‌شوند تا در دفترچهٔ رزروی سفارش ثبت شوند (مبنای آزادسازیِ هدفمند).
// کلیدها به‌ازای هر تلاش یکتا هستند تا دو تلاشِ هم‌زمان روی یک سفارش هرگز ردیفِ هم را
// پاک‌سازی یا جبران نکنند.
async function reserveOrderStock(order, session = null) {
  const attemptTag = `${Date.now().toString(36)}${crypto.randomBytes(5).toString("hex")}`;
  const done = [];
  const holdKeys = [];
  const items = Array.isArray(order?.items) ? order.items : [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const holdKey = `${order._id}:${attemptTag}:${index}`;
    const itemInfo = { name: item.name, quantity: item.quantity, color: item.color || "", storage: item.storage || "" };
    let result;
    try {
      result = await decrementItem(item, session, { key: holdKey, orderId: order._id });
    } catch (error) {
      if (isTransientTransactionError(error)) throw error;
      console.error("reserveOrderStock decrement error:", item.name, error.message);
      return { ok: false, reason: "error", item: itemInfo, done, holdKeys };
    }
    if (!result.ok) {
      return { ok: false, reason: result.reason, item: itemInfo, done, holdKeys };
    }
    holdKeys.push(holdKey);
    done.push({ item, holdKey });
  }
  return { ok: true, done, holdKeys };
}

// جبرانِ رزروِ ناقص روی استقرار استندالون: هر قلم با گاردِ دفترچهٔ نگهداشت اتمیک و idempotent
// برگردانده می‌شود و هیچ شکستی بی‌صدا نادیده گرفته نمی‌شود — فهرستِ اقلامِ ناموفق به فراخوان
// برمی‌گردد و ردیفِ hold اقلامِ ناموفق روی محصول می‌ماند تا بازیابیِ دوره‌ای (recoverOrphanHolds)
// بعداً همان واحدها را برگرداند. اگر ردیفِ hold از قبل نباشد (hold_not_found) یعنی همان قلم در
// تلاشِ قبلی با همان گارد اتمیک برگشته و این «شکست» نیست.
async function compensateReserve(reserved, session = null) {
  const failures = [];
  for (const entry of reserved || []) {
    try {
      const result = await restoreItemStock(entry.item, session, entry.holdKey || null);
      if (!result.ok && result.reason !== "hold_not_found") {
        console.error("reserve compensation failed:", entry.item?.name, result.reason);
        failures.push({ name: entry.item?.name || "", reason: result.reason });
      }
    } catch (error) {
      console.error("reserve compensation error:", entry.item?.name, error.message);
      failures.push({ name: entry.item?.name || "", reason: "error", message: error.message });
    }
  }
  return { failures };
}

// ثبت دفترچهٔ رزرو روی سفارش تازه — فقط اگر سفارش هنوز «در انتظار پرداخت» و بدون رزرو باشد.
// اگر در همین فاصله سفارش لغو/جایگزین شده باشد، null برمی‌گردد تا کسرها جبران شوند.
async function stampReservation(order, session = null, holdKeys = null) {
  const PAYMENT_WINDOW_MS = 10 * 60 * 1000;
  const createdAtMs = order.createdAt ? new Date(order.createdAt).getTime() : Date.now();
  const expiresAt = Number.isFinite(createdAtMs) ? new Date(createdAtMs + PAYMENT_WINDOW_MS) : new Date(Date.now() + PAYMENT_WINDOW_MS);
  return Order.findOneAndUpdate(
    {
      _id: order._id,
      status: "awaiting_payment",
      paymentStatus: "unpaid",
      superseded: { $ne: true },
      "reservation.state": "none",
    },
    {
      $set: {
        "reservation.state": "reserved",
        "reservation.reservedAt": new Date(),
        "reservation.expiresAt": expiresAt,
        "reservation.items": reservationItemsSnapshot(order, holdKeys),
      },
    },
    session ? { session, returnDocument: "after" } : { returnDocument: "after" },
  );
}

// رزرو کامل یک سفارش تازه‌ساخته‌شده: کسر اتمیک همهٔ اقلام + ثبت دفترچه؛ در هر شکستی هیچ اثری نمی‌ماند.
//   • Replica set: همه‌چیز داخل یک Transaction؛ هر شکستی کل تراکنش را abort می‌کند.
//   • استندالون: جبرانِ اقلامِ کسرشده با دفترچهٔ نگهداشت انجام می‌شود؛ شکستِ جبران بی‌صدا نیست و
//     ردیف‌های باقی‌مانده برای بازیابیِ دوره‌ای روی محصولات ثبت می‌مانند.
async function reserveForNewOrder(order) {
  // کرشِ میانهٔ رزرو (کسر + ردیفِ نگهداشت، بدون دفترچه) را پیش از هر کسرِ دوباره جبران می‌کند؛
  // شکستش بی‌صدا نیست (لاگ می‌شود) و جلوی رزرو را هم نمی‌بندد — شبکهٔ امنِ بازیابیِ دوره‌ای پابرجاست.
  try {
    await restoreOrphanOwnHolds(order);
  } catch (error) {
    console.error("[reserve-own-holds] بازیابی ردیف‌های متروکِ همین سفارش ناموفق بود:", order?.orderNumber || order?._id, error.message);
  }
  try {
    return await runInTransaction(async (session) => {
      const reserve = await reserveOrderStock(order, session);
      if (!reserve.ok) {
        if (session) throw reservationAbort({ reason: reserve.reason, item: reserve.item });
        const compensation = await compensateReserve(reserve.done, null);
        if (compensation.failures.length) {
          console.error(`[reserve-compensation] order=${order.orderNumber || order._id} جبران ناقص ماند؛ دفترچهٔ نگهداشت برای بازیابی خودکار ثبت است:`, JSON.stringify(compensation.failures));
        }
        return { ok: false, reason: reserve.reason, item: reserve.item, compensationPending: compensation.failures.length > 0 };
      }
      const stamped = await stampReservation(order, session, reserve.holdKeys);
      if (!stamped) {
        if (session) throw reservationAbort({ reason: "order_cancelled_concurrently" });
        const compensation = await compensateReserve(reserve.done, null);
        if (compensation.failures.length) {
          console.error(`[reserve-compensation] order=${order.orderNumber || order._id} جبران ناقص ماند؛ دفترچهٔ نگهداشت برای بازیابی خودکار ثبت است:`, JSON.stringify(compensation.failures));
        }
        return { ok: false, reason: "order_cancelled_concurrently", compensationPending: compensation.failures.length > 0 };
      }
      return { ok: true };
    });
  } catch (error) {
    if (error?.reservationAbort) return { ok: false, reason: error.reservationAbort.reason || "reservation_aborted", item: error.reservationAbort.item };
    throw error;
  }
}

// گارد شروع پرداخت: سفارش باید رزرو معتبر داشته باشد. سفارش‌های بدون رزرو (سفارش‌های در جریانِ
// لحظهٔ استقرار، یا سفارشی که ثبت دفترچه‌اش با کرش ناتمام مانده) همین‌جا به‌صورت اتمیک رزرو می‌گیرند
// و در نبود موجودی، ورود به درگاه رد می‌شود — هیچ مسیر پرداختی بدون رزرو معتبر ادامه نمی‌یابد.
async function ensureReservation(order) {
  const state = order?.reservation?.state || "none";
  if (state === "reserved") {
    if (order.reservation.expiresAt && new Date(order.reservation.expiresAt) < new Date()) return { ok: false, reason: "reservation_expired" };
    return { ok: true };
  }
  if (state === "committed") return { ok: true };
  if (state === "released") return { ok: false, reason: "reservation_released" };
  const reserve = await reserveForNewOrder(order);
  return reserve.ok ? { ok: true } : { ok: false, reason: reserve.reason, item: reserve.item };
}

// پاک‌سازی ردیف‌های دفترچهٔ نگهداشتِ یک رزروی «قطعی‌شده» (committed) — فقط کلیدهای همان دفترچه؛
// ردیف‌های تلاش‌های ناموفقِ دیگرِ همان سفارش دست‌نخورده می‌مانند تا جبران/بازیابیِ خودشان انجام شود.
async function cleanupReservationHolds(order, session = null) {
  const keys = ((order?.reservation?.items) || []).map((item) => item.holdKey).filter(Boolean);
  if (!keys.length) return;
  await Product.updateMany(
    { "holds.key": { $in: keys } },
    { $pull: { holds: { key: { $in: keys } } } },
    session ? { session } : undefined,
  );
}

// تبدیل رزرو به فروش قطعی، دقیقاً یک‌بار (reserved → committed اتمیک).
// موجودی دوباره کسر نمی‌شود — در لحظهٔ رزرو کسر شده است؛ callback تکراری چیزی تغییر نمی‌دهد.
// سفارش‌های قدیمیِ فاقد رزرو (لحظهٔ استقرار) با همان مسیر قبلی کسرِ پس از پرداخت تکمیل می‌شوند.
async function commitReservation(order) {
  const state = order?.reservation?.state || "none";
  if (state === "none") {
    const legacy = await applyOrderStock(order);
    return { committed: legacy.applied, mode: "legacy", shortfalls: legacy.shortfalls };
  }
  const commit = await Order.findOneAndUpdate(
    { _id: order._id, "reservation.state": "reserved" },
    {
      $set: { "reservation.state": "committed", "reservation.committedAt": new Date(), "reservation.expiresAt": null },
      $push: { statusHistory: { status: order.status || "processing", note: "رزرو موجودی به فروش قطعی تبدیل شد", changedAt: new Date() } },
    },
    { returnDocument: "after" },
  );
  if (commit) {
    // ردیف‌های نگهداشتِ همین رزرو دیگر کاربردی ندارند؛ پاک‌سازیِ ناموفقشان خطرساز نیست و
    // بازیابیِ دوره‌ای آن‌ها را فقط پاک می‌کند (بدون برگرداندن موجودیِ فروش قطعی‌شده).
    await cleanupReservationHolds(commit).catch((error) => console.error("reservation holds cleanup error:", order.orderNumber || order._id, error.message));
    return { committed: true, mode: "reservation" };
  }
  const fresh = await Order.findById(order._id).lean();
  if (fresh?.reservation?.state === "committed") return { committed: true, mode: "reservation", already: true };
  return { committed: false, mode: "reservation", reason: fresh?.reservation?.state || "missing" };
}

// آزادسازی اتمیک و idempotent رزرو: claim وضعیت (فقط یک فراخوانی می‌تواند آزاد کند) و سپس
// برگرداندن واحدها فقط به‌اندازهٔ اقلام همین سفارش — رزرو سفارش دیگر تحت تأثیر قرار نمی‌گیرد.
// هر قلم با گاردِ دفترچهٔ نگهداشتش اتمیک برمی‌گردد؛ کرش در میانهٔ آزادسازی با بازیابیِ دوره‌ای
// کامل می‌شود و هیچ‌وقت دو بار موجودی برنمی‌گرداند.
async function releaseReservation(order, reason = "cancel") {
  const notes = {
    cancel: "رزرو موجودی پس از لغو سفارش آزاد شد",
    user_cancel: "رزرو موجودی پس از لغو سفارش آزاد شد",
    admin_cancel: "رزرو موجودی پس از لغو سفارش توسط ادمین آزاد شد",
    expired: "رزرو موجودی با پایان مهلت پرداخت آزاد شد",
    superseded: "رزرو موجودی پس از ثبت سفارش جدید آزاد شد",
    payment_failed: "رزرو موجودی پس از ناموفق بودن پرداخت آزاد شد",
    reconcile_cancelled: "رزرو موجودی در بازیابی خودکار آزاد شد (سفارش لغوشده با رزرو باز)",
  };
  return runInTransaction(async (session) => {
    const released = await Order.findOneAndUpdate(
      { _id: order._id, "reservation.state": "reserved" },
      {
        $set: {
          "reservation.state": "released",
          "reservation.releasedAt": new Date(),
          "reservation.releaseReason": String(reason || "cancel"),
          "reservation.stockRestored": false,
        },
        $push: { statusHistory: { status: "cancelled", note: notes[reason] || notes.cancel, changedAt: new Date() } },
      },
      session ? { session, returnDocument: "after" } : { returnDocument: "after" },
    );
    // قبلاً آزاد/مصرف شده یا اصلاً رزرو نداشته است — هیچ چیزی برای آزادکردن نیست (idempotent).
    if (!released) return { released: false };
    let restored = true;
    for (const item of released.reservation?.items || []) {
      const result = await restoreItemStock(item, session, item.holdKey || null);
      if (!result.ok && result.reason !== "hold_not_found") {
        restored = false;
        console.error(`[reservation-release] stock restore failed order=${order.orderNumber || order._id} item=${item.name} reason=${result.reason}`);
      }
    }
    await Order.updateOne({ _id: order._id }, { $set: { "reservation.stockRestored": restored } }, session ? { session } : undefined);
    return { released: true, stockRestored: restored };
  });
}

// تسویهٔ پرداخت موفق (چهار مسیر پرداخت همگی از این‌جا عبور می‌کنند):
//   رزرو معتبر    → تبدیل به فروش قطعی (بدون کسر دوباره)
//   بدون رزرو    → سفارش قدیمی لحظهٔ استقرار: همان مسیر کسرِ پس از پرداخت قبلی
//   رزرو آزادشده → پرداخت دیرهنگام: تلاش برای رزرو دوباره؛ در نبود موجودی، سفارش وارد روند عادی نمی‌شود
async function settleOrderPayment(order, { source = "" } = {}) {
  const state = order?.reservation?.state || "none";
  if (state === "reserved") {
    const result = await commitReservation(order);
    if (result.committed) return { mode: "reservation_committed", source };
    // در همین فاصله رزرو آزاد شده است (مسابقه با جاروی انقضا) → همان مسیر پرداخت دیرهنگام
    return settleLatePayment(order, source);
  }
  if (state === "released") return settleLatePayment(order, source);
  const legacy = await applyOrderStock(order);
  return { mode: "legacy_applied", source, applied: legacy.applied, shortfalls: legacy.shortfalls };
}

// پرداختِ بعد از انقضای رزرو: اگر موجودی هنوز در فروشگاه هست، اتمیک دوباره رزرو و مصرف می‌شود؛
// اگر نیست، پرداخت ثبت می‌شود اما سفارش به روند عادی (processing) وارد نمی‌شود: cancelled می‌ماند،
// پرچم stockShortfall می‌خورد و بازگشت وجه/رسیدگی دستی در تاریخچه ثبت می‌شود.
// رزروِ دوباره هم مثل ثبت سفارش داخل Transaction (replica set) یا با دفترچهٔ نگهداشت (استندالون) است.
async function settleLatePayment(order, source = "") {
  let attempt;
  try {
    attempt = await runInTransaction(async (session) => {
      const reserve = await reserveOrderStock(order, session);
      if (!reserve.ok) {
        if (session) throw reservationAbort({ reserve });
        const compensation = await compensateReserve(reserve.done, null);
        if (compensation.failures.length) {
          console.error(`[late-payment-compensation] order=${order.orderNumber || order._id} جبران ناقص ماند؛ دفترچهٔ نگهداشت برای بازیابی خودکار ثبت است:`, JSON.stringify(compensation.failures));
        }
        return { reserve, compensationPending: compensation.failures.length > 0 };
      }
      const stamp = await Order.findOneAndUpdate(
        { _id: order._id, "reservation.state": { $in: ["released", "none"] } },
        {
          $set: {
            "reservation.state": "committed",
            "reservation.reservedAt": new Date(),
            "reservation.committedAt": new Date(),
            "reservation.expiresAt": null,
            "reservation.items": reservationItemsSnapshot(order, reserve.holdKeys),
            "reservation.releaseReason": "",
            "reservation.stockRestored": false,
          },
          $push: { statusHistory: { status: "processing", note: "پرداخت دیرهنگام: موجودی دوباره رزرو و به فروش قطعی تبدیل شد", changedAt: new Date() } },
        },
        session ? { session, returnDocument: "after" } : { returnDocument: "after" },
      );
      if (!stamp) {
        if (session) throw reservationAbort({ stampConflict: true });
        const compensation = await compensateReserve(reserve.done, null);
        if (compensation.failures.length) {
          console.error(`[late-payment-compensation] order=${order.orderNumber || order._id} جبران ناقص ماند؛ دفترچهٔ نگهداشت برای بازیابی خودکار ثبت است:`, JSON.stringify(compensation.failures));
        }
        return { stampConflict: true, compensationPending: compensation.failures.length > 0 };
      }
      await cleanupReservationHolds(stamp, session);
      return { stamp };
    });
  } catch (error) {
    if (error?.reservationAbort?.reserve) attempt = { reserve: error.reservationAbort.reserve };
    else if (error?.reservationAbort?.stampConflict) attempt = { stampConflict: true };
    else throw error;
  }
  if (attempt?.reserve && !attempt.reserve.ok) {
    const reserve = attempt.reserve;
    // سفارشِ در حال پردازش دوباره لغو می‌شود و پرچم کمبود موجودی می‌خورد (در هر وضعیتی، پرچم ثبت می‌شود).
    await Order.updateOne(
      { _id: order._id, status: "processing" },
      { $push: { statusHistory: { status: "cancelled", note: `پرداخت دیرهنگام پس از انقضای رزرو تأیید شد اما موجودی آزاد شده بود؛ سفارش به روند عادی وارد نشد و به بازگشت وجه/رسیدگی دستی نیاز دارد (${reserve.reason})`, changedAt: new Date() } } },
    );
    await Order.updateOne(
      { _id: order._id, status: "processing" },
      { $set: { status: "cancelled" } },
    );
    await Order.updateOne(
      { _id: order._id, stockShortfall: { $ne: true } },
      { $set: { stockShortfall: true } },
    );
    // پس از این پرچم، جاروی دوره‌ای دوباره تلاش نمی‌کند (سیاست: رسیدگی دستی/بازگشت وجه؛
    // فعال‌سازی خودکارِ بعدی می‌توانست با بازگشت وجه ادمین تداخل کند).
    await Order.updateOne(
      { _id: order._id, "reservation.state": "released", "reservation.releaseReason": { $ne: "late_shortfall" } },
      { $set: { "reservation.releaseReason": "late_shortfall" } },
    );
    console.error(`[late-payment] order=${order.orderNumber || order._id} source=${source} no stock after reservation expiry (${reserve.reason})`);
    return { mode: "late_payment_shortfall", source };
  }
  if (attempt?.stampConflict) {
    // وضعیت سفارش در همین فاصله تغییر کرده؛ روی استندالون کسرها جبران شده و روی تراکنش همه‌چیز rollback شده است.
    return { mode: "late_payment_conflict", source };
  }
  return { mode: "late_payment_rereserved", source };
}

// برگرداندن اتمیک واحدهای یک ردیفِ دفترچهٔ نگهداشت؛ گاردِ «وجود همان ردیف» داخل خودِ
// به‌روزرسانی است، پس اجرای هم‌زمان یا دوباره هرگز دو بار موجودی برنمی‌گرداند (idempotent).
async function restoreHoldUnits(product, hold) {
  const key = String(hold.key);
  const quantity = Math.max(1, Math.floor(Number(hold.quantity) || 0));
  let result;
  if (hold.target === "variant") {
    result = await Product.updateOne(
      { _id: product._id, "holds.key": key, variants: { $elemMatch: { storage: hold.storage || "", "color.name": hold.color || "" } } },
      { $pull: { holds: { key } }, $inc: { "variants.$.stock": quantity, stock: quantity } },
    );
    if (!result.modifiedCount) {
      console.error(`[orphan-holds] تنوعِ هدف پیدا نشد product=${product._id} key=${key} storage=${hold.storage || ""} color=${hold.color || ""}`);
      return false;
    }
  } else if (hold.target === "noVariantStock") {
    result = await Product.updateOne(
      { _id: product._id, "holds.key": key, noVariantStock: { $exists: true, $ne: null } },
      { $pull: { holds: { key } }, $inc: { noVariantStock: quantity } },
    );
    if (!result.modifiedCount) {
      console.error(`[orphan-holds] فیلد noVariantStock محصول پیدا نشد product=${product._id} key=${key}`);
      return false;
    }
  } else {
    result = await Product.updateOne(
      { _id: product._id, "holds.key": key },
      { $pull: { holds: { key } }, $inc: { stock: quantity } },
    );
    if (!result.modifiedCount) {
      console.error(`[orphan-holds] برگرداندن موجودی محصول ناموفق بود product=${product._id} key=${key}`);
      return false;
    }
  }
  await syncProductAvailability(product._id, null);
  return true;
}

// پس از کرش در میانهٔ رزرو (کسرِ موجودی + ثبتِ ردیفِ نگهداشت، پیش از ثبتِ دفترچهٔ رزرو روی سفارش)،
// ردیف‌های نگهداشتِ بی‌دفترچهٔ «همین سفارش» باید پیش از هر رزروِ دوباره اتمیک برگردانند تا همان
// واحد دوباره کسر نشود (هیچ موجودی دوبار کم نشود). گاردِ سنِ ردیف تضمین می‌کند ردیفِ تلاشِ
// در جریان (چند میلی‌ثانیه تا ثبتِ دفترچه) هرگز دست نخورد؛ فقط ردیف‌های متروکِ قدیمی‌تر از
// HOLD_ORPHAN_MIN_AGE_MS برمی‌گردند. رزروهای سفارش‌های دیگر هرگز از این مسیر دست نمی‌خورند.
const HOLD_ORPHAN_MIN_AGE_MS = 60 * 1000;
async function restoreOrphanOwnHolds(order, session = null) {
  if ((order?.reservation?.state || "none") !== "none") return { restored: 0 };
  const cutoff = new Date(Date.now() - HOLD_ORPHAN_MIN_AGE_MS);
  const query = Product.find({ holds: { $elemMatch: { orderId: order._id, at: { $lte: cutoff } } } }).select("+holds");
  const products = await (session ? query.session(session).lean() : query.lean());
  let restored = 0;
  for (const product of products) {
    for (const hold of product.holds || []) {
      if (String(hold.orderId || "") !== String(order._id)) continue;
      if (!hold.at || new Date(hold.at) > cutoff) continue;
      if (await restoreHoldUnits(product, hold)) restored += 1;
    }
  }
  return { restored };
}

// بازیابی دفترچهٔ نگهداشتِ بی‌صاحب — «ثبتِ پایدار» برای استقرار بدون تراکنش:
// هر ردیفِ hold روی محصول، ردِ پایدارِ همان کسرِ اتمیک است. اگر سفارشِ صاحبش دیگر زنده نیست
// (حذف‌شده، لغو/جایگزین/برگشتی، منقضیِ بدون آزادسازی، یا کرش در میانهٔ جبران/آزادسازی)، همان
// واحدها با گاردِ اتمیک به استخر موجودی برمی‌گردند. سفارشِ در جریان (awaiting_payment تازه) و
// رزروِ باز دست‌نخورده می‌مانند و روی فروش قطعی فقط کلیدهای همان دفترچهٔ رزرو پاک می‌شوند.
async function recoverOrphanHolds({ staleMinutes = 15 } = {}) {
  const summary = { scannedProducts: 0, restored: 0, cleaned: 0, flagged: 0 };
  const products = await Product.find({ "holds.0": { $exists: true } }).select("+holds").limit(200).lean();
  summary.scannedProducts = products.length;
  if (!products.length) return summary;
  const orderRefs = [...new Set(products.flatMap((product) => (product.holds || []).map((hold) => String(hold.orderId || "")).filter(Boolean)))];
  const orders = await Order.find({ _id: { $in: orderRefs.filter((ref) => /^[a-f\d]{24}$/i.test(ref)) } })
    .select("_id status paymentStatus superseded createdAt reservation.state reservation.items.holdKey")
    .lean();
  const orderById = new Map(orders.map((order) => [String(order._id), order]));
  const committedKeysByOrder = new Map(
    orders
      .filter((order) => order.reservation?.state === "committed")
      .map((order) => [String(order._id), new Set((order.reservation?.items || []).map((item) => item.holdKey).filter(Boolean))]),
  );
  for (const product of products) {
    for (const hold of product.holds || []) {
      const key = String(hold.key || "");
      const orderId = String(hold.orderId || "");
      if (!key || !orderId) {
        summary.flagged += 1;
        console.error(`[orphan-holds] ردیفِ نگهداشت بدون شناسهٔ سفارش product=${product._id} key=${key}`);
        continue;
      }
      const order = orderById.get(orderId);
      let action = "skip";
      if (!order) action = "restore";
      else if (order.reservation?.state === "reserved") action = "skip";
      else if (order.reservation?.state === "committed") action = committedKeysByOrder.get(orderId)?.has(key) ? "cleanup" : "restore";
      else if (order.reservation?.state === "released") action = "restore";
      else if (order.status === "cancelled" || order.superseded === true || order.status === "returned") action = "restore";
      else if (order.status === "awaiting_payment" && order.paymentStatus !== "paid") {
        const ageMs = Date.now() - new Date(order.createdAt).getTime();
        action = Number.isFinite(ageMs) && ageMs > staleMinutes * 60 * 1000 ? "restore" : "skip";
      } else {
        console.error(`[orphan-holds] وضعیت نامشخص؛ دست‌نخورده ماند order=${orderId} key=${key} status=${order.status} state=${order.reservation?.state || "none"}`);
      }
      if (action === "skip") continue;
      try {
        if (action === "cleanup") {
          const pulled = await Product.updateOne({ _id: product._id, "holds.key": key }, { $pull: { holds: { key } } });
          if (pulled.modifiedCount) summary.cleaned += 1;
        } else if (await restoreHoldUnits(product, hold)) {
          summary.restored += 1;
        } else {
          summary.flagged += 1;
        }
      } catch (error) {
        summary.flagged += 1;
        console.error(`[orphan-holds] بازیابی/پاک‌سازی ناموفق order=${orderId} key=${key}:`, error.message);
      }
    }
  }
  return summary;
}

// بازیابی/مغایرت‌گیری دوره‌ای (در جاروی ۶۰ ثانیه‌ای سرور):
//   ۱) سفارش پرداخت‌شده با رزرو باز (کرش بین ثبت پرداخت و تبدیل رزرو) → تبدیل به فروش قطعی
//   ۲) سفارش پرداخت‌شده با رزرو آزادشده و بدون تسویه (کرش در پرداخت دیرهنگام) → تسویهٔ دیرهنگام امن
//   ۳) سفارش لغوشده با رزرو باز (کرش بین لغو و آزادسازی) → آزادسازی
//   ۴) رزرو آزادشده‌ای که واحدهایش برنگشته — اقلامِ دارای دفترچهٔ نگهداشت اتمیک و idempotent
//      خودکار برمی‌گردند؛ رزروهای قدیمیِ فاقد دفترچه مثل قبل پرچم بررسی دستی می‌خورند
//   ۵) دفترچهٔ نگهداشتِ بی‌صاحب روی محصولات (هر ۵ دقیقه یک‌بار) → بازیابی اتمیکِ همان واحدها
let lastOrphanHoldScanAt = 0;
async function reconcileReservations() {
  const summary = { committedRecovered: 0, lateSettled: 0, releasedRecovered: 0, flaggedManual: 0, holdsAutoRestored: 0, orphanHoldsRestored: 0, orphanHoldsCleaned: 0, orphanHoldsFlagged: 0 };
  const paidReserved = await Order.find({ paymentStatus: "paid", "reservation.state": "reserved" }).select("_id status reservation").limit(200);
  for (const order of paidReserved) {
    const result = await commitReservation(order);
    if (result.committed) summary.committedRecovered += 1;
  }
  const paidReleased = await Order.find({ paymentStatus: "paid", "reservation.state": "released", "reservation.releaseReason": { $ne: "late_shortfall" } }).select("_id status reservation").limit(200);
  for (const order of paidReleased) {
    const result = await settleLatePayment(order, "reconcile");
    if (result.mode === "late_payment_rereserved") summary.lateSettled += 1;
    else if (result.mode === "late_payment_shortfall") summary.flaggedManual += 1;
  }
  const cancelledReserved = await Order.find({ status: "cancelled", "reservation.state": "reserved" }).select("_id reservation").limit(200);
  for (const order of cancelledReserved) {
    const result = await releaseReservation(order, "reconcile_cancelled");
    if (result.released) summary.releasedRecovered += 1;
  }
  // فقط رزروهایی که چند دقیقه از آزادسازی‌شان گذشته (نه یک آزادسازی در جریان) وارد این مرحله می‌شوند.
  const stuckCutoff = new Date(Date.now() - 2 * 60 * 1000);
  const stuckReleased = await Order.find({
    "reservation.state": "released",
    "reservation.stockRestored": { $ne: true },
    "reservation.reconcileFlagged": { $ne: true },
    "reservation.releasedAt": { $lt: stuckCutoff },
  }).select("_id status reservation").limit(50);
  for (const order of stuckReleased) {
    const items = order.reservation?.items || [];
    const keyed = items.filter((item) => item.holdKey);
    const legacyCount = items.length - keyed.length;
    let autoRestorable = keyed.length > 0 && legacyCount === 0;
    for (const item of keyed) {
      const result = await restoreItemStock(item, null, item.holdKey);
      // hold_not_found یعنی همین قلم قبلاً با گاردِ اتمیک برگشته؛ شکست نیست.
      if (result.ok || result.reason === "hold_not_found") continue;
      autoRestorable = false;
      console.error(`[reservation-recovery] بازیابیِ خودکارِ قلم ناموفق بود order=${order._id} item=${item.name} reason=${result.reason}`);
    }
    if (autoRestorable) {
      const updated = await Order.updateOne(
        { _id: order._id, "reservation.stockRestored": { $ne: true } },
        {
          $set: { "reservation.stockRestored": true },
          $push: { statusHistory: { status: order.status, note: "بازیابی خودکار: واحدهای رزرویِ آزادشده با دفترچهٔ نگهداشت به‌صورت اتمیک و idempotent برگردانده شدند", changedAt: new Date() } },
        },
      );
      if (updated.modifiedCount) summary.holdsAutoRestored += 1;
    } else {
      const flagged = await Order.updateOne(
        { _id: order._id, "reservation.reconcileFlagged": { $ne: true } },
        {
          $set: { "reservation.reconcileFlagged": true },
          $push: { statusHistory: { status: order.status, note: `بررسی خودکار: آزادسازی رزرو ناقص مانده ${keyed.length ? "(برخی اقلام بازنگشته‌اند)" : "(رزرو فاقد دفترچهٔ نگهداشت است)"}؛ مغایرت موجودی این سفارش نیاز به بررسی دستی دارد`, changedAt: new Date() } },
        },
      );
      if (flagged.modifiedCount) summary.flaggedManual += 1;
    }
  }
  if (Date.now() - lastOrphanHoldScanAt > 5 * 60 * 1000) {
    lastOrphanHoldScanAt = Date.now();
    try {
      const orphan = await recoverOrphanHolds();
      summary.orphanHoldsRestored = orphan.restored;
      summary.orphanHoldsCleaned = orphan.cleaned;
      summary.orphanHoldsFlagged = orphan.flagged;
    } catch (error) {
      console.error("orphan holds scan error:", error.message);
    }
  }
  return summary;
}

// آزادسازی رزرو پس از شکست/انصراف پرداخت (ناموفق بودن درگاه، انصراف کاربر، خطای صدور فاکتور).
// claim اتمیک باعث می‌شود فقط رزروی که واقعاً باز است آزاد شود و دو بار آزادسازی رخ ندهد.
async function releaseOnPaymentFailure(order) {
  if (!order?._id) return { released: false };
  return releaseReservation(order, "payment_failed");
}

module.exports = {
  normalizeVariantValue,
  findVariant,
  resolveVariantTarget,
  variantSelectionError,
  variantSelectionIssue,
  availableStock,
  applyOrderStock,
  reserveForNewOrder,
  ensureReservation,
  commitReservation,
  releaseReservation,
  releaseOnPaymentFailure,
  settleOrderPayment,
  recoverOrphanHolds,
  reconcileReservations,
};
