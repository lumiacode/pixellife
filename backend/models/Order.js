const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    items: [{
      product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
      name: { type: String, required: true }, brand: { type: String, default: "" }, image: { type: String, default: "" },
      price: { type: Number, required: true, min: 0 }, quantity: { type: Number, required: true, min: 1 },
      color: { type: String, default: "" }, storage: { type: String, default: "" }, warranty: { type: String, default: "" },
    }],
    shippingAddress: {
      receiverName: { type: String, required: true }, receiverMobile: { type: String, required: true },
      province: { type: String, required: true }, city: { type: String, required: true },
      fullAddress: { type: String, required: true }, postalCode: { type: String, default: "" },
      location: { type: new mongoose.Schema({ lat: Number, lng: Number, accuracy: Number }, { _id: false }), default: undefined },
    },
    shippingMethod: { id: { type: String, default: "post" }, title: { type: String, default: "ارسال پستی" } },
    discountCode: { type: String, default: "" },
    // سفارش پرداخت‌نشده‌ای که با ثبت سفارش جدید جایگزین شده؛ در لیست سفارش‌های کاربر نمایش داده نمی‌شود.
    superseded: { type: Boolean, default: false },
    // موجودی کالاها بعد از تأیید پرداخت فقط یک بار کم می‌شود.
    stockApplied: { type: Boolean, default: false },
    // اگر هنگام کسرِ پس از پرداخت، موجودی کافی نباشد (فروش هم‌زمان) true می‌شود تا سفارش پرداخت‌شدهٔ
    // بدون موجودی بی‌صدا نماند؛ ادمین از یادداشت تاریخچهٔ وضعیت، بررسی دستی و بازگشت وجه را انجام می‌دهد.
    stockShortfall: { type: Boolean, default: false },
    // ── رزرو پیش از پرداخت ──
    // هر واحد موجودی در لحظهٔ ثبت سفارش به‌صورت اتمیک از استخر قابل فروش خارج می‌شود و سرنوشت آن
    // با این دفترچه قابل ردیابی و بازیابی است: none (بدون رزرو/سفارش قدیمی) → reserved (رزرو شده)
    // → committed (پرداخت موفق و تبدیل به فروش قطعی) یا released (لغو/انقضا و آزادسازی).
    reservation: {
      state: { type: String, enum: ["none", "reserved", "committed", "released"], default: "none", index: true },
      items: [{ _id: false, product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" }, name: { type: String, default: "" }, quantity: { type: Number, default: 0 }, color: { type: String, default: "" }, storage: { type: String, default: "" }, holdKey: { type: String, default: "" } }],
      reservedAt: { type: Date, default: null },
      committedAt: { type: Date, default: null },
      releasedAt: { type: Date, default: null },
      // همان مهلت ۱۰ دقیقه‌ای پرداخت؛ پس از آن جاروی دوره‌ای رزرو را آزاد می‌کند.
      expiresAt: { type: Date, default: null },
      releaseReason: { type: String, default: "" },
      // آیا واحدهای رزروشده پس از آزادسازی به استخر موجودی برگشته‌اند؟ (برای بازیابی پس از کرش)
      stockRestored: { type: Boolean, default: false },
      // اگر بازیابی خودکار نتوانست وضعیت را قطعی کند، یک‌بار برای بررسی دستی ادمین پرچم می‌خورد.
      reconcileFlagged: { type: Boolean, default: false },
    },
    subtotal: { type: Number, required: true, min: 0 }, deliveryFee: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 }, total: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ["online", "bale", "wallet", "digipay"], default: "online" },
    // مبلغ سفارشِ پرداخت‌شده با کیف پول فقط با دستور صریح ادمین (دکمهٔ بازگشت وجه) و فقط یک‌بار به کیف پول برمی‌گردد؛ هیچ‌چیز خودکار نیست.
    walletRefunded: { type: Boolean, default: false },
    // فقط بین «ثبت پرداخت» و «کسر موجودی» true است؛ اگر موجودی کافی نباشد، با همین علامت وضعیت سفارش برمی‌گردد.
    walletPaying: { type: Boolean },
    paymentStatus: { type: String, enum: ["unpaid", "paid", "failed"], default: "unpaid" },
    status: { type: String, enum: ["awaiting_payment", "processing", "shipped", "delivered", "cancelled", "returned"], default: "awaiting_payment", index: true },
    statusHistory: [{ _id: false, status: String, note: String, changedAt: { type: Date, default: Date.now } }],
    // مرحله‌های روند ارسال که ادمین تیک زده است (به ترتیب: confirmed، packed، shipped، delivered)
    // کد رهگیری مرسوله‌ای که اداره پست (یا شرکت حمل) برای همین سفارش می‌دهد؛ ادمین بعد از ارسال وارد می‌کند.
    shipment: {
      trackingCode: { type: String, default: "" },
      carrier: { type: String, default: "پست" },
      updatedAt: { type: Date, default: null },
    },
    trackingSteps: [{ _id: false, key: { type: String, required: true }, at: { type: Date, default: Date.now } }],
    balePayment: {
      payload: { type: String, default: "", index: true },
      chatId: { type: String, default: "" },
      amountRial: { type: Number, default: 0 },
      status: { type: String, enum: ["created", "sent", "paid", "failed"], default: "created" },
      chargeId: { type: String, default: "" },
      expiresAt: { type: Date, default: null },
      paidAt: { type: Date, default: null },
    },
    zarinpal: {
      authority: { type: String, default: "", index: true },
      refId: { type: Number, default: null },
      cardPan: { type: String, default: "" },
      paidAt: { type: Date, default: null },
    },
    // درگاه دیجی‌پی: شناسهٔ یکتای هر تلاش پرداخت نزد دیجی‌پی (providerId) و نتیجهٔ نهایی پرداخت
    digipay: {
      providerId: { type: String, default: "", index: true },
      ticket: { type: String, default: "" },
      trackingCode: { type: String, default: "" },
      type: { type: Number, default: null },
      rrn: { type: String, default: "" },
      paidAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
// جاروی رزروهای گیرکرده/منقضی‌شده (بازیابی پس از کرش) روی این ایندکس سریع است.
orderSchema.index({ "reservation.state": 1, "reservation.expiresAt": 1 });

orderSchema.pre("validate", function () {
  if (!this.orderNumber) this.orderNumber = `PL-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  if (!this.statusHistory?.length) this.statusHistory = [{ status: this.status, note: "سفارش ثبت شد" }];
});

module.exports = mongoose.model("Order", orderSchema);
