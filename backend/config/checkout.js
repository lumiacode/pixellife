// تنظیمات فرایند ثبت سفارش. برای افزودن روش پرداخت یا ارسال جدید (مثلاً اسنپ‌پی)
// یک مورد به لیست مربوطه اضافه کنید و enabled را true بگذارید.

// درگاه دیجی‌پی فقط وقتی فعال می‌شود که هر چهار مقدار اتصال (DIGIPAY_* در .env) موجود باشد؛
// تا آن زمان گزینهٔ «پرداخت اعتباری» در هیچ صفحه‌ای نمایش داده نمی‌شود و ثبت سفارش با آن پذیرفته نمی‌شود.
// (مستقیم از process.env خوانده می‌شود تا این ماژول به config/env وابسته نماند.)
const digipayConfigured = Boolean(
  process.env.DIGIPAY_USERNAME && process.env.DIGIPAY_PASSWORD && process.env.DIGIPAY_CLIENT_ID && process.env.DIGIPAY_CLIENT_SECRET,
);

module.exports = {
  // ارسال برای سفارش‌های با جمع کالای بیشتر یا مساوی این مبلغ (تومان) رایگان است.
  freeShippingThreshold: 5000000,

  shippingMethods: [
    {
      id: "post",
      title: "ارسال پستی",
      eta: "تحویل تا ۳ روز کاری پس از ثبت سفارش",
      fee: 150000,
      enabled: true,
    },
  ],

  // orderPaymentMethod مقدار فیلد paymentMethod در مدل Order است.
  paymentMethods: [
    {
      id: "zarinpal",
      title: "پرداخت اینترنتی",
      description: "پرداخت امن با کارت‌های عضو شتاب از طریق درگاه زرین‌پال",
      orderPaymentMethod: "online",
      enabled: true,
    },
    {
      id: "wallet",
      title: "پرداخت با کیف پول",
      description: "پرداخت از موجودی کیف پول پیکسل لایف",
      orderPaymentMethod: "wallet",
      enabled: true,
    },
    {
      // خرید اعتباری/قسطی از طریق درگاه دیجی‌پی؛ برای سفارش‌های گران‌قیمت مناسب است
      // چون برخلاف زرین‌پال سقف تراکنش ثابت ندارد (محدود به اعتبار خریدار در دیجی‌پی).
      id: "digipay",
      title: "پرداخت اعتباری (دیجی‌پی)",
      description: "پرداخت با اعتبار خرید دیجی‌پی، خرید قسطی یا کارت بانکی از طریق درگاه دیجی‌پی",
      orderPaymentMethod: "digipay",
      enabled: digipayConfigured,
    },
  ],
};
