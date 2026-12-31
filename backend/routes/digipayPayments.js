// درگاه پرداخت دیجی‌پی (UPG): صدور تیکت خرید اعتباری، بازگشت از درگاه و تأیید پرداخت.
// الگو از zarinpalPayments.js: گاردهای همان سفارش، گذار اتمیک به «پرداخت‌شده»، احیای سفارش لغوشده پس از پرداخت و کسر موجودی فقط یک‌بار.
// مستندات: https://www.mydigipay.com/developers/docs/upg
// ابزار پرداخت در بازگشت از درگاه (type): 11 کیف پول دیجی‌پی، 5 اعتبار خرید، 13 خرید قسطی (BNPL)، 24 کارت اعتباری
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

const apiBase = String(env.digipayApiBase || "https://api.mydigipay.com/digipay/api").replace(/\/+$/, "");
// هدر الزامی Digipay-Version: تاریخ پیاده‌سازی اتصال به فرمت yyyy-MM-dd (طبق مستندات دیجی‌پی).
const DIGIPAY_VERSION = String(env.digipayVersion || "2026-12-12");

function rialAmount(order) {
  return Math.max(1, Math.round(Number(order.total) * 10));
}

// توکن دسترسی ۱ ساعت اعتبار دارد؛ در حافظه کش می‌شود و پیش از انقضا با refresh_token تازه می‌شود.
let tokenCache = { accessToken: "", refreshToken: "", expiresAt: 0 };
// درخواست‌های هم‌زمان از یک Promise مشترک استفاده می‌کنند تا چندبار لاگین نشود.
let tokenPromise = null;

function oauthHeaders() {
  // طبق مستندات OAuth دیجی‌پی: هدر Basic با base64(client_id:client_secret)
  return {
    Authorization: "Basic " + Buffer.from(`${env.digipayClientId}:${env.digipayClientSecret}`).toString("base64"),
    "Content-Type": "application/x-www-form-urlencoded",
  };
}

function digipayHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json; charset=UTF-8",
    Agent: "WEB",
    "Digipay-Version": DIGIPAY_VERSION,
  };
}

async function oauthToken(body) {
  const result = await axios.post(`${apiBase}/oauth/token`, new URLSearchParams(body).toString(), {
    headers: oauthHeaders(),
    timeout: 15000,
    // پاسخ خطای OAuth exception نمی‌سازد تا پیام واقعی درگاه لاگ شود.
    validateStatus: () => true,
  });
  const data = result.data || {};
  if (result.status !== 200 || !data.access_token) {
    const reason = data.error_description || data.error || data.message || `پاسخ نامعتبر (HTTP ${result.status})`;
    throw new Error(reason);
  }
  return data;
}

function applyToken(data) {
  tokenCache = {
    accessToken: String(data.access_token || ""),
    refreshToken: String(data.refresh_token || "") || tokenCache.refreshToken,
    // یک دقیقه زودتر از انقضا تازه‌سازی می‌کنیم تا توکن وسط تراکنش نمرده باشد.
    expiresAt: Date.now() + Math.max(30, Number(data.expires_in) || 3600) * 1000 - 60000,
  };
  return tokenCache.accessToken;
}

function getDigipayToken() {
  if (tokenCache.accessToken && Date.now() < tokenCache.expiresAt) return Promise.resolve(tokenCache.accessToken);
  if (!tokenPromise) {
    tokenPromise = (async () => {
      if (tokenCache.refreshToken) {
        try {
          const refreshed = await oauthToken({ grant_type: "refresh_token", refresh_token: tokenCache.refreshToken });
          return applyToken(refreshed);
        } catch (error) {
          console.error(`[digipay] refresh failed: ${error.message}؛ دوباره با نام کاربری لاگین می‌کنیم`);
        }
      }
      const loggedIn = await oauthToken({ username: env.digipayUsername, password: env.digipayPassword, grant_type: "password" });
      return applyToken(loggedIn);
    })().finally(() => { tokenPromise = null; });
  }
  return tokenPromise;
}

router.post("/request", protect, async (req, res, next) => {
  try {
    if (!env.digipayConfigured) return res.status(503).json({ success: false, message: "درگاه دیجی‌پی تنظیم نشده است" });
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
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: "مبلغ سفارش معتبر نیست" });
    }
    // دیجی‌پی شمارهٔ موبایل پرداخت‌کننده را الزامی می‌داند (فرمت 09xxxxxxxxx).
    const digits = String(req.user.mobile || "").replace(/\D/g, "");
    const cellNumber = digits.startsWith("98") && digits.length === 12 ? "0" + digits.slice(2) : digits.slice(-11);
    if (!/^09\d{9}$/.test(cellNumber)) {
      return res.status(400).json({ success: false, message: "شمارهٔ موبایل حساب شما معتبر نیست؛ برای پرداخت با دیجی‌پی به پشتیبانی اطلاع دهید" });
    }
    const accessToken = await getDigipayToken();
    // providerId باید برای هر تلاش خرید یکتا باشد؛ شمارهٔ سفارش + زمان، تا تلاش دوباره روی همان سفارش تداخل نسازد.
    const providerId = `${order.orderNumber}-${Date.now().toString(36)}`.slice(0, 100);
    // برای خرید اعتباری، جزئیات سبد خرید الزامی است (کالای بادوام/فیزیکی: productType=1).
    const payload = {
      amount,
      cellNumber,
      providerId,
      callbackUrl: env.digipayCallbackUrl,
      basketDetailsDto: {
        basketId: String(order.orderNumber).slice(0, 30),
        items: (order.items || []).map((item) => ({
          productCode: String(item.product || item.name || "").slice(0, 30),
          brand: String(item.brand || "GENERAL").slice(0, 30),
          productType: 1,
          count: Math.max(1, Math.floor(Number(item.quantity) || 1)),
        })),
      },
    };
    const result = await axios.post(`${apiBase}/tickets/business?type=11`, payload, {
      headers: digipayHeaders(accessToken),
      timeout: 20000,
      // پاسخ خطای دیجی‌پی exception نمی‌سازد تا پیام واقعی درگاه لاگ شود.
      validateStatus: () => true,
    });
    const data = result.data || {};
    const isSuccess = Number(data.result?.status) === 0 && String(data.result?.title || "").toUpperCase() === "SUCCESS" && data.redirectUrl;
    if (!isSuccess) {
      const reason = data.result?.message || data.message || "پاسخ نامعتبر";
      console.error(`[digipay] ticket failed order=${order.orderNumber} amountRial=${amount} http=${result.status} status=${data.result?.status ?? "-"} reason=${reason}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: `خطا در ایجاد پرداخت دیجی‌پی: ${reason}` });
      await order.save();
      // شکست در ایجاد پرداخت → رزرو آزاد می‌شود؛ تلاش دوباره، رزرو تازه می‌گیرد.
      await releaseOnPaymentFailure(order).catch((error) => console.error("releaseOnPaymentFailure error:", order.orderNumber, error.message));
      return res.status(502).json({ success: false, message: "ایجاد پرداخت در دیجی‌پی ناموفق بود" });
    }
    order.digipay.providerId = providerId;
    order.digipay.ticket = String(data.ticket || "");
    order.paymentMethod = "digipay";
    await order.save();
    res.json({ success: true, providerId, paymentUrl: data.redirectUrl });
  } catch (error) { next(error); }
});

router.get("/callback", async (req, res, next) => {
  try {
    const providerId = String(req.query.providerId || "").slice(0, 100);
    const trackingCode = String(req.query.trackingCode || "").slice(0, 100);
    // ابزار پرداختی که کاربر در درگاه انتخاب کرده (11 کیف پول دیجی‌پی، 5 اعتبار خرید، 13 خرید قسطی، 24 کارت اعتباری)
    const type = Number.parseInt(String(req.query.type || ""), 10);
    const result = String(req.query.result || "").toUpperCase();
    const order = providerId ? await Order.findOne({ "digipay.providerId": providerId }) : null;
    if (!order) return res.status(404).send("سفارش پرداخت پیدا نشد");
    if (order.paymentStatus === "paid") return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
    if (result !== "SUCCESS") {
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: "پرداخت دیجی‌پی ناموفق بود یا کاربر انصراف داد" });
      await order.save();
      // انصراف/شکست در درگاه → رزرو آزاد می‌شود؛ سفارش تا پایان مهلت قابل پرداخت دوباره است.
      await releaseOnPaymentFailure(order).catch((error) => console.error("releaseOnPaymentFailure error:", order.orderNumber, error.message));
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=cancelled`);
    }
    // مبلغ بازگشتی فقط برای لاگ سنجیده می‌شود؛ مرجعِ نهایی پاسخ Verify خود دیجی‌پی است.
    const callbackAmount = Number(req.query.amount);
    if (Number.isFinite(callbackAmount) && callbackAmount > 0 && Math.abs(callbackAmount - rialAmount(order)) > 1) {
      console.error(`[digipay] amount mismatch order=${order.orderNumber} expectedRial=${rialAmount(order)} callbackRial=${callbackAmount}`);
    }
    // تأیید باید بلافاصله در بازگشت از درگاه انجام شود؛ طبق مستندات دیجی‌پی اگر تا ۳ دقیقه Verify زده نشود تراکنش خودکار برگشت می‌خورد.
    const verifyType = Number.isFinite(type) ? type : 11;
    try {
      const accessToken = await getDigipayToken();
      const verify = await axios.post(`${apiBase}/purchases/verify?type=${verifyType}`, { trackingCode, providerId }, {
        headers: digipayHeaders(accessToken),
        timeout: 20000,
        validateStatus: () => true,
      });
      const verifyData = verify.data || {};
      if (verify.status !== 200 || Number(verifyData.result?.status) !== 0 || String(verifyData.result?.title || "").toUpperCase() !== "SUCCESS") {
        const reason = verifyData.result?.message || verifyData.message || `HTTP ${verify.status}`;
        console.error(`[digipay] verify failed order=${order.orderNumber} providerId=${providerId} trackingCode=${trackingCode} type=${verifyType} http=${verify.status} reason=${reason}`);
        order.paymentStatus = "failed";
        order.statusHistory.push({ status: order.status, note: `تأیید پرداخت دیجی‌پی ناموفق بود: ${reason}` });
        await order.save();
        await releaseOnPaymentFailure(order).catch((error) => console.error("releaseOnPaymentFailure error:", order.orderNumber, error.message));
        return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=failed`);
      }
    } catch (error) {
      console.error(`[digipay] verify error order=${order.orderNumber} providerId=${providerId} trackingCode=${trackingCode}: ${error.message}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: "تأیید پرداخت دیجی‌پی ناموفق بود؛ در صورت کسر مبلغ، تا ۷۲ ساعت برمی‌گردد" });
      await order.save();
      await releaseOnPaymentFailure(order).catch((e) => console.error("releaseOnPaymentFailure error:", order.orderNumber, e.message));
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=failed`);
    }
    // اگر مبلغ از حساب کاربر کسر شده، حتی بعد از لغوِ مهلت هم پرداخت پذیرفته می‌شود.
    // گذار به «پرداخت‌شده» اتمیک است: دو بازگشت هم‌زمان از درگاه، یا پرداخت هم‌زمان با روش دیگر، فقط یک‌بار سفارش را پرداخت‌شده می‌کند.
    const now = new Date();
    const history = [];
    if (order.status === "cancelled") history.push({ status: "processing", note: "پرداخت بعد از پایان مهلت انجام شد و سفارش دوباره فعال شد", changedAt: now });
    history.push({ status: "processing", note: `پرداخت دیجی‌پی تأیید شد؛ کد رهگیری ${trackingCode}`, changedAt: now });
    const paid = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: { $ne: "paid" } },
      { $set: { paymentStatus: "paid", status: "processing", "digipay.trackingCode": trackingCode, "digipay.type": verifyType, "digipay.rrn": String(req.query.rrn || ""), "digipay.paidAt": now }, $push: { statusHistory: { $each: history } } },
      { returnDocument: "after" },
    );
    if (!paid) {
      // سفارش در همین فاصله با روش دیگری پرداخت شده بود؛ این مبلغ درگاه اضافه است و باید دستی به مشتری برگردد.
      console.error(`[double-payment] order=${order.orderNumber} gateway=digipay trackingCode=${trackingCode} amountRial=${rialAmount(order)}`);
      await Order.updateOne({ _id: order._id }, { $push: { statusHistory: { status: "processing", note: `هشدار: پرداخت دوبارهٔ این سفارش از درگاه دیجی‌پی (کد رهگیری ${trackingCode})؛ مبلغ باید به مشتری برگردانده شود`, changedAt: now } } }).catch(() => {});
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
    }
    await settleOrderPayment(paid, { source: "digipay" }).catch((error) => console.error("settleOrderPayment error:", error.message));
    res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
  } catch (error) { next(error); }
});

module.exports = router;
