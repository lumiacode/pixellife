const express = require("express");
const axios = require("axios");
const router = express.Router();
const { paymentDeadline, isPendingPayment, cancelPending } = require("../services/orderExpiry");
const { protect } = require("../middleware/authMiddleware");
const Order = require("../models/Order");
const env = require("../config/env");
const { applyOrderStock } = require("../services/inventory");

const apiBase = env.digipayApiBase || "https://api.mydigipay.com/digipay/api";
// هدر الزامی Digipay-Version: تاریخ پیاده‌سازی اتصال (yyyy-MM-dd) طبق مستندات دیجی‌پی.
const DIGIPAY_VERSION = "2026-12-12";

function rialAmount(order) {
  return Math.max(1, Math.round(Number(order.total) * 10));
}

// ───────── توکن: لاگین OAuth با یک Promise مشترک تا درخواست‌های هم‌زمان چندبار لاگین نکنند ─────────
let tokenCache = { accessToken: "", refreshToken: "", expiresAt: 0 };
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

function applyToken(data) {
  const ttl = Math.max(30, Number(data.expires_in) || 3600);
  const refreshToken = String(data.refresh_token || "") || tokenCache.refreshToken;
  const accessToken = String(data.access_token || "");
  if (!accessToken) throw new Error("توکن دیجی‌پی در پاسخ لاگین خالی بود");
  // یک دقیقه زودتر از انقضا تازه‌سازی می‌کنیم تا توکن وسط تراکنش نمرده باشد.
  tokenCache = { accessToken, refreshToken, expiresAt: Date.now() + ttl * 1000 - 60000 };
  return accessToken;
}

async function postOAuth(body) {
  const result = await axios.post(`${apiBase}/oauth/token`, new URLSearchParams(body).toString(), {
    headers: oauthHeaders(),
    timeout: 15000,
    // پاسخ خطای دیجی‌پی exception نمی‌سازد تا پیام واقعی لاگ شود (درس زرین‌پال: validateStatus).
    validateStatus: () => true,
  });
  const data = result.data || {};
  if (result.status !== 200 || !data.access_token) {
    const reason = data.error_description || data.error || data.message || "پاسخ نامعتبر";
    throw new Error(`oauth http=${result.status} reason=${reason}`);
  }
  return applyToken(data);
}

function getDigipayToken() {
  if (tokenCache.accessToken && Date.now() < tokenCache.expiresAt) return Promise.resolve(tokenCache.accessToken);
  if (!tokenPromise) {
    tokenPromise = (async () => {
      if (tokenCache.refreshToken) {
        try {
          return await postOAuth({ grant_type: "refresh_token", refresh_token: tokenCache.refreshToken });
        } catch (error) {
          console.error(`[digipay] refresh failed (${error.message}); login again`);
        }
      }
      return postOAuth({ username: env.digipayUsername, password: env.digipayPassword, grant_type: "password" });
    })().finally(() => { tokenPromise = null; });
  }
  return tokenPromise;
}

// تماس سرویس‌های دیجی‌پی؛ اگر توکن وسط کار منقضی شود (۴۰۱) یک‌بار با توکن تازه تکرار می‌شود.
async function postDigipay(path, payload) {
  const token = await getDigipayToken();
  let result = await axios.post(`${apiBase}${path}`, payload, { headers: digipayHeaders(token), timeout: 20000, validateStatus: () => true });
  if (result.status === 401) {
    tokenCache = { accessToken: "", refreshToken: tokenCache.refreshToken, expiresAt: 0 };
    const fresh = await getDigipayToken();
    result = await axios.post(`${apiBase}${path}`, payload, { headers: digipayHeaders(fresh), timeout: 20000, validateStatus: () => true });
  }
  return result;
}

function resultMessage(data) {
  return data?.result?.message || data?.message || data?.error_description || "پاسخ نامعتبر";
}

// طبق مستندات: result.status === 0 و result.title === "SUCCESS" یعنی موفق
function isResultSuccess(data) {
  return Boolean(data && data.result && Number(data.result.status) === 0 && String(data.result.title || "").toUpperCase() === "SUCCESS");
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
    const amount = rialAmount(order);
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ success: false, message: "مبلغ سفارش معتبر نیست" });
    // دیجی‌پی شمارهٔ موبایل پرداخت‌کننده را الزامی دارد (فرمت 09xxxxxxxxx).
    let cellNumber = String(req.user.mobile || "").replace(/\D/g, "");
    if (/^98\d{10}$/.test(cellNumber)) cellNumber = "0" + cellNumber.slice(2);
    if (!/^09\d{9}$/.test(cellNumber)) {
      return res.status(400).json({ success: false, message: "شمارهٔ موبایل حساب شما معتبر نیست؛ برای پرداخت با دیجی‌پی به شمارهٔ موبایل نیاز است" });
    }
    // providerId باید برای هر تلاش پرداخت یکتا باشد؛ با شمارهٔ سفارش + زمان می‌سازیم تا تلاش دوباره مشکلی نسازد.
    const providerId = `${order.orderNumber}-${Date.now().toString(36)}`.slice(0, 100);
    // سبد خرید برای ابزارهای اعتباری (Credit/BNPL) الزامی است؛ کالاهای فروشگاه فیزیکی (بادوام = 1) هستند.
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
    const result = await postDigipay("/tickets/business?type=11", payload);
    const data = result.data || {};
    if (!isResultSuccess(data) || !data.redirectUrl) {
      const reason = resultMessage(data);
      console.error(`[digipay] ticket failed order=${order.orderNumber} amountRial=${amount} http=${result.status} status=${data?.result?.status ?? "-"} reason=${reason}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: `خطا در ایجاد پرداخت دیجی‌پی: ${reason}` });
      await order.save();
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
    const callbackType = Number.parseInt(String(req.query.type || ""), 10);
    const resultState = String(req.query.result || "").toUpperCase();
    const order = providerId ? await Order.findOne({ "digipay.providerId": providerId }) : null;
    if (!order) return res.status(404).send("سفارش پرداخت پیدا نشد");
    if (order.paymentStatus === "paid") return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
    if (resultState !== "SUCCESS") {
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: "پرداخت دیجی‌پی ناموفق بود یا کاربر انصراف داد" });
      await order.save();
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=cancelled`);
    }
    // مبلغ کال‌بک باید با مبلغ سفارش بخواند؛ ناهم‌خوانی یعنی درخواست دستکاری‌شده است.
    const callbackAmount = Number(req.query.amount);
    if (Number.isFinite(callbackAmount) && callbackAmount > 0 && Math.abs(callbackAmount - rialAmount(order)) > 1) {
      console.error(`[digipay] amount mismatch order=${order.orderNumber} expectedRial=${rialAmount(order)} callbackRial=${callbackAmount}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: "مبلغ بازگشتی از دیجی‌پی با مبلغ سفارش نمی‌خواند؛ پرداخت پذیرفته نشد" });
      await order.save();
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=failed`);
    }
    // تأیید فوری: طبق مستندات دیجی‌پی اگر Verify تا ۳ دقیقه بعد از پرداخت زده نشود تراکنش خودکار برگشت می‌خورد.
    const verifyType = Number.isFinite(callbackType) ? callbackType : 11;
    const verify = await postDigipay(`/purchases/verify?type=${verifyType}`, { trackingCode, providerId });
    const verifyData = verify.data || {};
    if (verify.status !== 200 || !isResultSuccess(verifyData)) {
      const reason = resultMessage(verifyData);
      console.error(`[digipay] verify failed order=${order.orderNumber} providerId=${providerId} trackingCode=${trackingCode} http=${verify.status} reason=${reason}`);
      order.paymentStatus = "failed";
      order.statusHistory.push({ status: order.status, note: `تأیید پرداخت دیجی‌پی ناموفق بود: ${reason}` });
      await order.save();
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
      { $set: { paymentStatus: "paid", status: "processing", "digipay.trackingCode": trackingCode, "digipay.type": Number.isFinite(callbackType) ? callbackType : null, "digipay.rrn": String(req.query.rrn || ""), "digipay.paidAt": now }, $push: { statusHistory: { $each: history } } },
      { returnDocument: "after" },
    );
    if (!paid) {
      // سفارش در همین فاصله با روش دیگری پرداخت شده بود؛ این پرداخت دیجی‌پی اضافه است و باید دستی به مشتری برگردد.
      console.error(`[double-payment] order=${order.orderNumber} gateway=digipay trackingCode=${trackingCode}`);
      await Order.updateOne({ _id: order._id }, { $push: { statusHistory: { status: "processing", note: `هشدار: پرداخت دوبارهٔ این سفارش از درگاه دیجی‌پی (کد رهگیری ${trackingCode})؛ مبلغ باید به مشتری برگردانده شود`, changedAt: new Date() } } }).catch(() => {});
      return res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
    }
    await applyOrderStock(paid).catch((error) => console.error("applyOrderStock error:", error.message));
    res.redirect(`/checkout/result?order=${encodeURIComponent(order.orderNumber)}&status=success`);
  } catch (error) { next(error); }
});

module.exports = router;
