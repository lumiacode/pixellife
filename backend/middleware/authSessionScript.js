// اسکریپت هم‌سازی نشست در همهٔ صفحه‌های HTML عمومی تزریق می‌شود (بجز پنل ادمین):
// دکمهٔ «خروج» هر صفحه حتماً کوکی نشست را هم روی سرور پاک کند، نه فقط وضعیت ظاهری را.
const TAG = '<script src="/js/auth-session.js?v=2" defer></script>';
// پنجرهٔ ورود | ثبت‌نام مشترک (جایگزین نسخه‌های جداگانهٔ هر صفحه)
const MODAL_TAG = '<script src="/js/auth-modal.js?v=5" defer></script>';
// تغییر نام کلیدهای digishop_* به pixellife_* — باید قبل از اسکریپت‌های درون‌خطی صفحه اجرا شود؛ بدون defer در <head> تزریق می‌گردد.
const KEYS_TAG = '<script src="/js/cart-keys.js?v=1"></script>';
// هم‌گام‌سازی سبد خرید بین دستگاه‌های یک حساب کاربری (انتهای body) — v3: ثبت همهٔ نشانگرهای حذف سرور در مرورگر
// (اصلاح خالی‌شدن ناگهانی سبد در صفحهٔ ثبت سفارش: افزودن دوبارهٔ کالای حذف‌شده در دستگاه دیگر حالا restored می‌فرستد)
const CART_SYNC_TAG = '<script src="/js/cart-sync.js?v=3" defer></script>';

function authSessionScript(req, res, next) {
  if (req.method !== "GET" || req.path.startsWith("/admin") || req.path.startsWith("/api/")) return next();
  const send = res.send.bind(res);
  res.send = (body) => {
    try {
      if (typeof body === "string" && /text\/html/i.test(String(res.get("Content-Type") || "")) && !body.includes("/js/auth-session.js") && body.includes("</body>")) {
        body = body.replace("</body>", `${TAG}\n</body>`);
      }
      if (typeof body === "string" && /text\/html/i.test(String(res.get("Content-Type") || "")) && !body.includes("/js/auth-modal.js") && body.includes("</body>")) {
        body = body.replace("</body>", `${MODAL_TAG}\n</body>`);
      }
      if (typeof body === "string" && /text\/html/i.test(String(res.get("Content-Type") || "")) && !body.includes("/js/cart-keys.js") && body.includes("</head>")) {
        body = body.replace("</head>", `${KEYS_TAG}\n</head>`);
      }
      if (typeof body === "string" && /text\/html/i.test(String(res.get("Content-Type") || "")) && !body.includes("/js/cart-sync.js") && body.includes("</body>")) {
        body = body.replace("</body>", `${CART_SYNC_TAG}\n</body>`);
      }
    } catch (error) {
      console.error("auth-session inject error:", error.message);
    }
    return send(body);
  };
  next();
}

module.exports = { authSessionScript, TAG, MODAL_TAG, KEYS_TAG, CART_SYNC_TAG };
