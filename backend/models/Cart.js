const mongoose = require("mongoose");

// سبد خرید سمت سرور — برای هم‌گام‌سازی سبد بین دستگاه‌های یک حساب کاربری (موبایل ↔ کامپیوتر).
// ساختار آیتم‌ها همان ساختار سبد مرورگر است (id، name، price، image، quantity/qty،
// color، storage، warranty، brand، stock، available)؛ هر کاربر فقط به سبد خودش دسترسی دارد.
//
// tombstones — نشانگر حذف: کالایی که در یک دستگاه حذف شده با «کلید یکتای کالا+تنوع» علامت
// می‌خورد تا در ادغام اتحادی (union) و واکشی دستگاه‌های دیگر زنده نشود؛ بدون این نشانگر،
// حذف کالا در یک دستگاه به دستگاه‌های دیگر پخش نمی‌شد. سقف تعداد و پاک‌سازی زمانی
// نشانگرها در backend/routes/cart.js انجام می‌شود.
const MAX_ITEMS = 60;

const cartItemSchema = new mongoose.Schema(
  {
    id: mongoose.Schema.Types.Mixed,
    name: String,
    price: Number,
    image: String,
    quantity: Number,
    qty: Number,
    color: String,
    storage: String,
    warranty: String,
    brand: String,
    stock: Number,
    available: Boolean,
  },
  { _id: false, strict: false },
);

const tombstoneSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    deletedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const cartSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    items: { type: [cartItemSchema], default: [] },
    tombstones: { type: [tombstoneSchema], default: [] },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

cartSchema.path("items").validate(function (value) {
  return !value || value.length <= MAX_ITEMS;
}, `سبد خرید حداکثر ${MAX_ITEMS} کالا می‌تواند داشته باشد`);

const Cart = mongoose.model("Cart", cartSchema);
Cart.MAX_ITEMS = MAX_ITEMS;

module.exports = Cart;
