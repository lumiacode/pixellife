const express = require("express");
const axios = require("axios");
const router = express.Router();
const { paymentDeadline, isPendingPayment, cancelPending } = require("../services/orderExpiry");
const { protect } = require("../middleware/authMiddleware");
const Order = require("../models/Order");
const env = require("../config/env");
const { ensureReservation, settleOrderPayment, releaseOnPaymentFailure, variantSelectionError } = require("../services/inventory");

// پاسخ استاندارد «کمبود موجودی» برای گارد رزرو در شروع پرداخت؛ مشتری قبل از ورود به درگاه آن را می‌بیند.
function reservationError(reserve) {
  if (reserve.reason === "reservation_expired" || reserve.reason === "reservation_released") {
    return { status: 409, body: { success: false, code: "RESERVATION_EXPIRED", message: "مهلت پرداخت این سفارش تمام شده است؛ لطفاً سفارش را دوباره ثبت کنید" } };
  }
  if (reserve.reason === "order_cancelled_concurrently") {
    return { status: 409, body: { success: false, code: "ORDER_SUPERSEDED", message: "سفارش قابل پرداخت نیست؛ صفحه را دوباره بارگذاری کنید" } };
  }
  // خطای انتخابِ Variant (ناقص/نامعتبر/مبهم) با کد و متنِ مشخص رد می‌شود تا مشتری بداند چه چیزی را باید اصلاح کند.
  const variantError = variantSelectionError(reserve.reason);
  if (variantError) {
    const variantSubject = reserve.item?.name ? `«${reserve.item.name}»` : "انتخاب‌شده";
    return { status: 409, body: { success: false, code: variantError.code, message: `${variantSubject}: ${variantError.message}` } };
  }
  const subject = reserve.item?.name ? `«${reserve.item.name}»` : "انتخاب‌شده";
  return { status: 409, body: { success: false, code: "INSUFFICIENT_STOCK", message: `محصول ${subject} موجود نیست` } };
}

const apiBase = env.zarinpalSandbox
  ? "https://sandbox.zarinpal.com/pg/v4/payment"
  : "https://payment.zarinpal.com/pg/v4/payment";
const payBase = env.zarinpalSandbox
  ? "https://sandbox.zarinpal.com/pg/StartPay/"
  : "https://www.zarinpal.com/pg/StartPay/";

// حداقل مبلغ تراکنش زرین‌پال ۱۵۰۰۰ ریال (۱۵۰۰ تومان) است؛ کمتر از آن درگاه با ۴۲۲ رد می‌کند.
const ZARINPAL_MIN_RIAL = 15000;

function rialAmount(order) {
  return Math.max(1, Math.round(Number(order.total) * 10));
}

router.post("/request", protect, async (req, res, next) => {
  try {
    if (!env.zarinpalMerchantId) return res.status(503).json({ success: false, message: "درگاه زرین‌پال تنظیم نشده است" });
    const order = await Order.findOne({ _id: req.body.orderId, user: req.user._id });
    if (!order) return res.status(404).json({ success: false, message: "سفارش پیدا نشد" });
    if (order.paymentStatus === "paid") return res.status(400).json({ success: false, message: "این سفارش قبلاً پرداخت شده است" });
    if (order.status === "cancelled") return res.status(400).json({ success: false, message: "این سفارش لغو شده است؛ سفارش را دوباره از سبد خرید ثبت کنید" });
    if (isPendingPayment(order) && Date.now() > paymentDeadline(order).getTime()) {
      await cancelPending(order, "مهلت ۱۰ دقیقه‌ای پرداخت تمام شد");
      return res.status(400).json({ success: false, message: "مهلت ۱۰ دقیقه‌ای پرداخت این سفارش تمام شده و لغو شد؛ سفارش را دوباره ثبت کنید" });
    }
    // گارد رزرو: هیچ سفارشی بدون رزرو معتبر وارد درگاه نمی‌شود (سفارش بدون رزرو همین‌جا اتمیک رزرو می‌گیرد).
    const reserve = await ensureReservation(order);
    if (!reserve.ok) {
      const error = reservationError(reserve);
      return res.status(error.status).json(error.body);
    }
    const amount = rialAmount(order);
    if (!Number.isFinite(amount) || amount < ZARINPAL_MIN_RIAL) {
      return res.status(400).json({ success: false, message: "مبلغ این سفارش کمتر از حداقل مجاز درگاه (۱۵۰۰ تومان) است" });
    }
    // validateStatus: پاسخ خطای زرین‌پال (مثل ۴۲۲) exception نمی‌سازد تا پیام واقعی درگاه لاگ شود.
    const result = await axios.post(`${apiBase}/request.json`, {
      merchant_id: env.zarinpalMerchantId,
      amount,
      callback_url: env.zarinpalCallbackUrl,
      description: `پرداخت سفارش ${order.orderNumber}`,
      metadata: { mobile: req.user.mobile || "", email: req.user.email || "" },
    }, { timeout: 15000, validateStatus: () => true });
    const data = result.data?.data;
    const errors = result.data?.errors;
    if (!data || Number(data.code) !== 100 || !data.authority) {
      const reason = errors?.message || data?.message || "پاسخ نامعتبر";
      console.error(`[zarinpal] request failed order=${order.orderNumber} amountRial=${amount} http=${result.status} code=${errors?.code ?? data?.code ?? "-"} reason=${reason}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: `خطا در ایجاد پرداخت زرین‌پال: ${reason}` });
      await order.save();
      // شکست در ایجاد پرداخت → رزرو آزاد می‌شود تا واحد برای مشتری‌های دیگر قابل فروش بماند؛ تلاش دوباره، رزرو تازه می‌گیرد.
      await releaseOnPaymentFailure(order).catch((error) => console.error("releaseOnPaymentFailure error:", order.orderNumber, error.message));
      return res.status(502).json({ success: false, message: "ایجاد پرداخت در زرین‌پال ناموفق بود" });
    }
    order.zarinpal.authority = data.authority;
    order.paymentMethod = "online";
    await order.save();
    res.json({ success: true, authority: data.authority, paymentUrl: `${payBase}${data.authority}` });
  } catch (error) { next(error); }
});

router.get("/callback", async (req, res, next) => {
  try {
    const authority = String(req.query.Authority || "").slice(0, 100);
    const status = String(req.query.Status || "").toUpperCase();
    const order = authority ? await Order.findOne({ "zarinpal.authority": authority }) : null;
    if (!order) return res.status(404).send("سفارش پرداخت پیدا نشد");
    if (order.paymentStatus === "paid") return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
    if (status !== "OK") {
      order.paymentStatus = "failed";
      await order.save();
      // انصراف کاربر در درگاه → رزرو آزاد می‌شود؛ سفارش تا پایان مهلت قابل پرداخت دوباره است.
      await releaseOnPaymentFailure(order).catch((error) => console.error("releaseOnPaymentFailure error:", order.orderNumber, error.message));
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=cancelled`);
    }
    const result = await axios.post(`${apiBase}/verify.json`, {
      merchant_id: env.zarinpalMerchantId,
      amount: rialAmount(order),
      authority,
    }, { timeout: 15000, validateStatus: () => true });
    const data = result.data?.data;
    const errors = result.data?.errors;
    if (![100, 101].includes(Number(data?.code))) {
      const reason = errors?.message || data?.message || "پاسخ نامعتبر";
      console.error(`[zarinpal] verify failed order=${order.orderNumber} authority=${authority} http=${result.status} code=${errors?.code ?? data?.code ?? "-"} reason=${reason}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: `تأیید پرداخت زرین‌پال ناموفق بود: ${reason}` });
      await order.save();
      await releaseOnPaymentFailure(order).catch((error) => console.error("releaseOnPaymentFailure error:", order.orderNumber, error.message));
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=failed`);
    }
    // اگر مبلغ از حساب کسر شده، حتی بعد از لغوِ مهلت هم پرداخت پذیرفته می‌شود.
    // گذار به «پرداخت‌شده» اتمیک است: دو بازگشت هم‌زمان از درگاه، یا پرداخت هم‌زمان با کیف پول، فقط یک‌بار سفارش را پرداخت‌شده می‌کند.
    const now = new Date();
    const history = [];
    if (order.status === "cancelled") history.push({ status: "processing", note: "پرداخت بعد از پایان مهلت انجام شد و سفارش دوباره فعال شد", changedAt: now });
    history.push({ status: "processing", note: `پرداخت زرین‌پال تأیید شد؛ کد رهگیری ${data.ref_id || ""}`, changedAt: now });
    const paid = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: { $ne: "paid" } },
      { $set: { paymentStatus: "paid", status: "processing", "zarinpal.refId": Number(data.ref_id || 0) || null, "zarinpal.cardPan": String(data.card_pan || ""), "zarinpal.paidAt": now }, $push: { statusHistory: { $each: history } } },
      { returnDocument: "after" },
    );
    if (!paid) {
      // سفارش در همین فاصله با روش دیگری پرداخت شده بود؛ این مبلغ درگاه اضافه است و باید دستی به مشتری برگردد.
      console.error(`[double-payment] order=${order.orderNumber} zarinpalRef=${data.ref_id || ""} amountRial=${rialAmount(order)}`);
      await Order.updateOne({ _id: order._id }, { $push: { statusHistory: { status: "processing", note: `هشدار: پرداخت دوبارهٔ این سفارش از درگاه زرین‌پال (کد رهگیری ${data.ref_id || ""})؛ مبلغ درگاه باید به مشتری برگردانده شود`, changedAt: now } } }).catch(() => {});
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
    }
    await settleOrderPayment(paid, { source: "zarinpal" }).catch((error) => console.error("settleOrderPayment error:", error.message));
    res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
  } catch (error) { next(error); }
});

module.exports = router;
