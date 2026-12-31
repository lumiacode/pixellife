const mongoose = require("mongoose");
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
// (باگ «موجودی شبح‌وار» که در تست هم‌زمانی ثابت شده است).
//
// وضعیت «ناموجود» با نشانگر autoOutOfStock تفکیک شده است:
//   • وقتی موجودی به صفر می‌رسد «out» می‌شود و نشانگر می‌خورد (ناموجودِ خودکار سیستم).
//   • وقتی با آزادسازی رزرو یا برگشت موجودی، stock دوباره مثبت می‌شود، فقط «ناموجودِ خودکار»
//     به «in» برمی‌گردد؛ «ناموجودِ دستیِ ادمین» (بدون نشانگر) دست‌نخورده می‌ماند.
//   • ادمین در ذخیرهٔ محصول وضعیت را صریح ست می‌کند و نشانگرها را مدیریت می‌کند.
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
    // نشانگر پیشین برای تصمیمِ برگشت به «موجود» در مرحلهٔ بعد نگه داشته می‌شود.
    $set: {
      _autoOutOfStockPrev: { $ifNull: ["$autoOutOfStock", false] },
      autoOutOfStock: {
        $cond: [
          { $and: [{ $lte: ["$stock", 0] }, { $ne: ["$availability", "out"] }] },
          true,
          { $cond: [{ $gt: ["$stock", 0] }, false, { $ifNull: ["$autoOutOfStock", false] }] },
        ],
      },
    },
  },
  {
    $set: {
      availability: {
        $cond: [
          { $lte: ["$stock", 0] },
          "out",
          { $cond: [{ $eq: ["$_autoOutOfStockPrev", true] }, "in", "$availability"] },
        ],
      },
    },
  },
  { $unset: "_autoOutOfStockPrev" },
];

async function syncProductAvailability(productId, session = null) {
  await Product.updateOne({ _id: productId }, PRODUCT_AVAILABILITY_PIPELINE, session ? { updatePipeline: true, session } : { updatePipeline: true });
}

// کسر اتمیک موجودی یک قلم سفارش. بررسی «موجودی کافی» و کسر در یک عملیات سرور انجام می‌شود،
// پس دو درخواست هم‌زمان هرگز نمی‌توانند یک واحد موجودی را دو بار مصرف کنند و موجودی منفی نمی‌شود.
// خروجی { ok: true } یا { ok: false, reason } است؛ برخلاف نسخهٔ قبلی موجودیِ باقی‌ماندهٔ واقعی
// در صورت کمبود، مخربانه صفر نمی‌شود (قبلاً مثلاً موجودی ۲ با سفارشِ تعداد ۳ صفر می‌شد).
// پارامتر session اختیاری است و فقط برای اجرای چندسندی داخل MongoDB Transaction استفاده می‌شود.
async function decrementItem(item, session = null) {
  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));
  const product = session ? await Product.findById(item.product).session(session).lean() : await Product.findById(item.product).lean();
  if (!product) return { ok: false, reason: "product_missing" };
  const variant = findVariant(product, item);
  if (variant) {
    const filter = {
      _id: product._id,
      variants: { $elemMatch: { storage: variant.storage || "", "color.name": variantColorName(variant), stock: { $gte: quantity } } },
    };
    const result = await Product.updateOne(filter, { $inc: { "variants.$.stock": -quantity, stock: -quantity } }, session ? { session } : undefined);
    if (!result.modifiedCount) return { ok: false, reason: "insufficient_stock" };
  } else {
    const result = await Product.updateOne({ _id: product._id, stock: { $gte: quantity } }, { $inc: { stock: -quantity } }, session ? { session } : undefined);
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
// ─────────────────────────────────────────────────────────────────────────────

// اجرای چندسندی: روی replica set از MongoDB Transaction استفاده می‌کند تا عملیات چندسندی
// (رزرو اقلام + ثبت دفترچه، آزادسازی + برگرداندن موجودی) همه‌یا-هیچ‌کدام باشد.
// روی استقرار استندالون، همان منطق به‌صورت ترتیبی با جبران خطا اجرا می‌شود.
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

// اسنپ‌شات اقلام رزرو — مبنای آزادسازی دقیقاً به‌اندازهٔ همان سفارش.
function reservationItemsSnapshot(order) {
  return (order.items || []).map((item) => ({
    product: item.product,
    name: item.name || "",
    quantity: Math.max(1, Math.floor(Number(item.quantity) || 0)),
    color: item.color || "",
    storage: item.storage || "",
  }));
}

// برگرداندن اتمیک یک قلم رزرو به استخر موجودی (قرینهٔ decrementItem؛ بدون شرط سقف چون افزودن است).
async function restoreItemStock(item, session = null) {
  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));
  const product = session ? await Product.findById(item.product).session(session).lean() : await Product.findById(item.product).lean();
  if (!product) return { ok: false, reason: "product_missing" };
  const variant = findVariant(product, item);
  if (variant) {
    const filter = { _id: product._id, variants: { $elemMatch: { storage: variant.storage || "", "color.name": variantColorName(variant) } } };
    const result = await Product.updateOne(filter, { $inc: { "variants.$.stock": quantity, stock: quantity } }, session ? { session } : undefined);
    if (!result.modifiedCount) return { ok: false, reason: "variant_missing" };
  } else {
    const result = await Product.updateOne({ _id: product._id }, { $inc: { stock: quantity } }, session ? { session } : undefined);
    if (!result.modifiedCount) return { ok: false, reason: "product_missing" };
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
async function reserveOrderStock(order, session = null) {
  const done = [];
  for (const item of order.items || []) {
    let result;
    try {
      result = await decrementItem(item, session);
    } catch (error) {
      if (isTransientTransactionError(error)) throw error;
      console.error("reserveOrderStock decrement error:", item.name, error.message);
      return { ok: false, reason: "error", item: { name: item.name, quantity: item.quantity, color: item.color || "", storage: item.storage || "" }, done };
    }
    if (!result.ok) {
      return { ok: false, reason: result.reason, item: { name: item.name, quantity: item.quantity, color: item.color || "", storage: item.storage || "" }, done };
    }
    done.push(item);
  }
  return { ok: true, done };
}

async function compensateReserve(reserved, session = null) {
  for (const item of reserved || []) {
    await restoreItemStock(item, session).catch((error) => console.error("reserve compensation error:", item.name, error.message));
  }
}

// ثبت دفترچهٔ رزرو روی سفارش تازه — فقط اگر سفارش هنوز «در انتظار پرداخت» و بدون رزرو باشد.
// اگر در همین فاصله سفارش لغو/جایگزین شده باشد، null برمی‌گردد تا کسرها جبران شوند.
async function stampReservation(order, session = null) {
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
        "reservation.items": reservationItemsSnapshot(order),
      },
    },
    session ? { session, returnDocument: "after" } : { returnDocument: "after" },
  );
}

// رزرو کامل یک سفارش تازه‌ساخته‌شده: کسر اتمیک همهٔ اقلام + ثبت دفترچه؛ در هر شکستی هیچ اثری نمی‌ماند.
async function reserveForNewOrder(order) {
  return runInTransaction(async (session) => {
    const reserve = await reserveOrderStock(order, session);
    if (!reserve.ok) {
      // در هر دو حالت (با و بدون تراکنش) اقلامِ کسرشده داخل همین بدنه جبران می‌شوند؛
      // در حالت تراکنش همه‌چیز با هم commit می‌شود و اثر خالص صفر است.
      await compensateReserve(reserve.done, session);
      return { ok: false, reason: reserve.reason, item: reserve.item };
    }
    const stamped = await stampReservation(order, session);
    if (!stamped) {
      // سفارش در همین فاصله لغو/جایگزین شده است؛ کسرها جبران می‌شوند تا هیچ واحدی قفل نماند.
      await compensateReserve(reserve.done, session);
      return { ok: false, reason: "order_cancelled_concurrently" };
    }
    return { ok: true };
  });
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
  if (commit) return { committed: true, mode: "reservation" };
  const fresh = await Order.findById(order._id).lean();
  if (fresh?.reservation?.state === "committed") return { committed: true, mode: "reservation", already: true };
  return { committed: false, mode: "reservation", reason: fresh?.reservation?.state || "missing" };
}

// آزادسازی اتمیک و idempotent رزرو: claim وضعیت (فقط یک فراخوانی می‌تواند آزاد کند) و سپس
// برگرداندن واحدها فقط به‌اندازهٔ اقلام همین سفارش — رزرو سفارش دیگر تحت تأثیر قرار نمی‌گیرد.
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
      const result = await restoreItemStock(item, session);
      if (!result.ok) {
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
async function settleLatePayment(order, source = "") {
  const reserve = await reserveOrderStock(order);
  if (!reserve.ok) {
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
  const stamp = await Order.findOneAndUpdate(
    { _id: order._id, "reservation.state": { $in: ["released", "none"] } },
    {
      $set: {
        "reservation.state": "committed",
        "reservation.reservedAt": new Date(),
        "reservation.committedAt": new Date(),
        "reservation.expiresAt": null,
        "reservation.items": reservationItemsSnapshot(order),
        "reservation.releaseReason": "",
        "reservation.stockRestored": false,
      },
      $push: { statusHistory: { status: "processing", note: "پرداخت دیرهنگام: موجودی دوباره رزرو و به فروش قطعی تبدیل شد", changedAt: new Date() } },
    },
    { returnDocument: "after" },
  );
  if (!stamp) {
    // وضعیت سفارش در همین فاصله تغییر کرده؛ کسرها جبران می‌شوند.
    await compensateReserve(reserve.done);
    return { mode: "late_payment_conflict", source };
  }
  return { mode: "late_payment_rereserved", source };
}

// بازیابی/مغایرت‌گیری دوره‌ای (در جاروی ۶۰ ثانیه‌ای سرور):
//   ۱) سفارش پرداخت‌شده با رزرو باز (کرش بین ثبت پرداخت و تبدیل رزرو) → تبدیل به فروش قطعی
//   ۲) سفارش پرداخت‌شده با رزرو آزادشده و بدون تسویه (کرش در پرداخت دیرهنگام) → تسویهٔ دیرهنگام امن
//   ۳) سفارش لغوشده با رزرو باز (کرش بین لغو و آزادسازی) → آزادسازی
//   ۴) رزرو آزادشده‌ای که واحدهایش برنگشته (فقط در استقرار بدون تراکنش ممکن است) → پرچم بررسی دستی
async function reconcileReservations() {
  const summary = { committedRecovered: 0, lateSettled: 0, releasedRecovered: 0, flaggedManual: 0 };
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
  // فقط رزروهایی که چند دقیقه از آزادسازی‌شان گذشته (نه یک آزادسازی در جریان) پرچم می‌خورند.
  const stuckCutoff = new Date(Date.now() - 2 * 60 * 1000);
  const stuckReleased = await Order.find({
    "reservation.state": "released",
    "reservation.stockRestored": { $ne: true },
    "reservation.reconcileFlagged": { $ne: true },
    "reservation.releasedAt": { $lt: stuckCutoff },
  }).limit(50);
  for (const order of stuckReleased) {
    const flagged = await Order.updateOne(
      { _id: order._id, "reservation.reconcileFlagged": { $ne: true } },
      {
        $set: { "reservation.reconcileFlagged": true },
        $push: { statusHistory: { status: order.status, note: "بررسی خودکار: آزادسازی رزرو ناقص مانده (احتمال کرش در میانهٔ آزادسازی روی استقرار بدون تراکنش)؛ مغایرت موجودی این سفارش نیاز به بررسی دستی دارد", changedAt: new Date() } },
      },
    );
    if (flagged.modifiedCount) summary.flaggedManual += 1;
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
  availableStock,
  applyOrderStock,
  reserveForNewOrder,
  ensureReservation,
  commitReservation,
  releaseReservation,
  releaseOnPaymentFailure,
  settleOrderPayment,
  reconcileReservations,
};
