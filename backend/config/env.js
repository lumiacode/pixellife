const path = require("path");
require("dotenv").config({
  path: path.join(__dirname, "../../.env"),
});

const env = {
  port: process.env.PORT || 3000,
  nodeEnv: process.env.NODE_ENV || "development",

  mongoUri: process.env.MONGO_URI,

  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "30d",

  kavehNegarApiKey: process.env.KAVEH_NEGAR_API_KEY,
  kavehNegarSender: process.env.KAVEH_NEGAR_SENDER || "2000660110",
  kavehNegarOtpTemplate: process.env.KAVEH_NEGAR_OTP_TEMPLATE,
  // template (پیش‌فرض): VerifyLookup با قالب پنل | send: متن را سایت می‌سازد (برای پر شدن خودکار کد با WebOTP؛ نیاز به خط ارسال اختصاصی)
  kavehNegarOtpMode: String(process.env.KAVEH_NEGAR_OTP_MODE || "template").toLowerCase(),

  otpLength: parseInt(process.env.OTP_LENGTH, 10) || 5,
  otpExpiryMinutes: parseInt(process.env.OTP_EXPIRY_MINUTES, 10) || 2,

  // دستیار خرید هوشمند (اختیاری؛ بدون کلید، حالت پاسخ جایگزین فعال می‌ماند)
  openaiApiKey: process.env.OPENAI_API_KEY || "",
  openaiModel: process.env.OPENAI_MODEL || "gpt-4o-mini",

  // درگاه پرداخت بله
  baleBotToken: process.env.BALE_BOT_TOKEN || "",
  balePaymentToken: process.env.BALE_PAYMENT_TOKEN || "",
  baleBotUsername: process.env.BALE_BOT_USERNAME || "pixellifepaybot",
  baleWebhookSecret: process.env.BALE_WEBHOOK_SECRET || "",
  siteUrl: process.env.SITE_URL || "https://pixellife.ir",

  zarinpalMerchantId: process.env.ZARINPAL_MERCHANT_ID || "",
  zarinpalSandbox: String(process.env.ZARINPAL_SANDBOX || "false").toLowerCase() === "true",
  zarinpalCallbackUrl: process.env.ZARINPAL_CALLBACK_URL || "https://pixellife.ir/api/payments/zarinpal/callback",

  // درگاه پرداخت دیجی‌پی (پرداخت اعتباری) — مقادیر اتصال از پنل دیجی‌پی
  digipayUsername: process.env.DIGIPAY_USERNAME || "",
  digipayPassword: process.env.DIGIPAY_PASSWORD || "",
  digipayClientId: process.env.DIGIPAY_CLIENT_ID || "",
  digipayClientSecret: process.env.DIGIPAY_CLIENT_SECRET || "",
  digipayCallbackUrl: process.env.DIGIPAY_CALLBACK_URL || "https://pixellife.ir/api/payments/digipay/callback",
  digipayApiBase: process.env.DIGIPAY_API_BASE || "https://api.mydigipay.com/digipay/api",
  digipayVersion: process.env.DIGIPAY_VERSION || "2026-12-12",
};

// درگاه دیجی‌پی فقط وقتی فعال است که هر چهار مقدار اتصال در .env موجود باشد؛
// فعال/غیرفعال بودن نمایش روش پرداخت در config/checkout.js از همین قاعده پیروی می‌کند.
env.digipayConfigured = Boolean(
  env.digipayUsername && env.digipayPassword && env.digipayClientId && env.digipayClientSecret,
);

const requiredVars = ["mongoUri", "jwtSecret"];

requiredVars.forEach((key) => {
  if (!env[key]) {
    console.error(`❌ متغیر محیطی ${key} الزامی است`);
    process.exit(1);
  }
});

if (!env.kavehNegarApiKey) {
  console.warn(
    "⚠️ KAVEH_NEGAR_API_KEY تنظیم نشده — ارسال پیامک کاوه‌نگار غیرفعال است",
  );
}

module.exports = env;
