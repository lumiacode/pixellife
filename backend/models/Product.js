const mongoose = require("mongoose");
const slugify = require("slugify");
const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    slug: {
      type: String,
      unique: true,
      required: true,
    },
    legacyId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    brand: {
      type: String,
      trim: true,
      default: "نامشخص",
    },
    category: {
      type: String,
      default: "عمومی",
    },
    price: {
      type: Number,
      default: 0,
      min: 0,
    },
    discount: {
      type: Number,
      default: 0,
    },
    description: {
      type: String,
    },
    introTitle: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "معرفی کالا",
    },
    reviewTitle: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "بررسی تخصصی",
    },
    attentionNote: {
      type: String,
      trim: true,
      default: "",
    },
    specs: {
      type: String,
    },
    // مشخصات گروه‌بندی‌شده برای نمایش حرفه‌ای در صفحهٔ محصول.
    // specs قدیمی برای سازگاری با محصولاتی که قبلاً ثبت شده‌اند نگه داشته می‌شود.
    technicalSpecs: [{
      title: { type: String, trim: true, maxlength: 80 },
      subtitle: { type: String, trim: true, maxlength: 120, default: "" },
      description: { type: String, trim: true, maxlength: 1200, default: "" },
      items: [{
        label: { type: String, trim: true, maxlength: 100 },
        value: { type: String, trim: true, maxlength: 500 },
      }],
    }],
    // مشخصات فنی برای کالاهایی که جدول مشخصات ندارند، قابل غیرفعال‌کردن است.
    showSpecs: { type: Boolean, default: true },
    featured: {
      type: Boolean,
      default: false,
    },
    availability: {
      type: String,
      default: "in",
    },
    // نشانگر «ناموجودِ خودکار»: وقتی موجودی با رزرو/فروش به صفر می‌رسد true می‌شود؛ با برگشت
    // موجودی (آزادسازی رزرو) فقط ناموجودِ خودکار دوباره «in» می‌شود، نه ناموجودِ دستیِ ادمین.
    autoOutOfStock: {
      type: Boolean,
      default: false,
    },
    images: [
      {
        type: String,
      },
    ],
    mainImage: {
      type: String,
      default: "",
    },
    // لینک عمومی ویدیو (مثلاً از فضای ابری آروان). فایل ویدیو روی سرور فروشگاه ذخیره نمی‌شود.
    videoUrl: {
      type: String,
      trim: true,
      default: "",
    },
    // تا پنج ویدیو در گالری هر محصول؛ videoUrl برای سازگاری با محصولات قبلی نگه داشته شده است.
    videoUrls: [{
      type: String,
      trim: true,
    }],
    // تا پنج ویدیوی بررسی مستقل از گالری محصول.
    reviewVideoUrls: [{
      type: String,
      trim: true,
    }],
    colors: [
      {
        name: { type: String, trim: true },
        hex: { type: String, default: "#334155" },
      },
    ],
    // رنگ‌ها برای کالای ناموجود به‌صورت پیش‌فرض در صفحه محصول پنهان می‌شوند.
    hideColorsWhenOutOfStock: { type: Boolean, default: true },
    // هر ردیف یک ترکیب واقعیِ قابل فروش است: حافظه + رنگ + موجودی.
    // برای محصولات قدیمی که تنوع ندارند، stock اصلی همچنان معتبر می‌ماند.
    variants: [
      {
        _id: false,
        storage: { type: String, trim: true, default: "" },
        color: {
          name: { type: String, trim: true, default: "" },
          hex: { type: String, default: "#334155" },
        },
        stock: { type: Number, default: 0, min: 0 },
        price: { type: Number, min: 0 },
      },
    ],
    // موجودیِ مستقلِ «فروش بدون انتخاب تنوع»: فقط برای محصولات Variantدار که ادمین برای حالتِ
    // بدون انتخابِ رنگ/حافظه تعریف می‌کند (مثلاً فروش عمومی همان کالا کنار تنوع‌ها). تعریف‌نشده
    // (null) یعنی چنین حالتی مجاز نیست و رزروِ بدون انتخابِ Variant مطلقاً رد می‌شود.
    noVariantStock: { type: Number, min: 0, default: null },
    // دفترچهٔ نگهداشتِ اتمیک واحدها (هر رزرو در جریان یک ردیف): در همان به‌روزرسانیِ اتمیکِ کسرِ
    // موجودی ثبت می‌شود و مبنای جبران خطا، آزادسازیِ idempotent و بازیابیِ پس از کرش است.
    // داخلی است؛ با select:false از خروجی‌های عادی پنهان می‌ماند و در پنل ادمین نمایش داده نمی‌شود.
    holds: {
      type: [{
        _id: false,
        key: { type: String, required: true },
        orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
        quantity: { type: Number, default: 0 },
        target: { type: String, default: "product" },
        storage: { type: String, default: "" },
        color: { type: String, default: "" },
        at: { type: Date, default: Date.now },
      }],
      select: false,
    },
    storages: [{ type: String }],
    // مدل‌های سازگار (برای قاب، گلس، شارژر و کیف): مثلاً «آیفون ۱۵ پرو». در فیلتر «سازگار با» صفحهٔ دسته نمایش داده می‌شود.
    compatibleModels: [{ type: String, trim: true }],
    // لوازم جانبی و کالاهای بدون ظرفیت انتخابی، نباید گزینهٔ حافظه در صفحهٔ محصول داشته باشند.
    hasStorage: { type: Boolean, default: true },
    warranties: [{ type: String }],
    // گارانتی هم می‌تواند برای محصولاتی مثل لوازم جانبی غیرفعال شود.
    hasWarranty: { type: Boolean, default: true },
    reviewImages: [{ type: String }],
    showReview: { type: Boolean, default: false },
    reviewSections: [{
      _id: false,
      enabled: { type: Boolean, default: true },
      title: { type: String, trim: true, default: "" },
      content: { type: String, default: "" },
      images: [{ type: String }],
      // اندازهٔ نمایش هر عکس، با همان ترتیب آرایهٔ images ذخیره می‌شود.
      imageSizes: [{ type: String, enum: ["small", "medium", "large", "full"], default: "large" }],
    }],
    // محتوای اختصاصی بخش نقاط قوت/ضعف و جمع‌بندی بررسی تخصصی.
    reviewPros: [{ type: String, trim: true }],
    reviewCons: [{ type: String, trim: true }],
    reviewVerdict: { type: String, trim: true, default: "" },
    reviewVerdictScore: { type: Number, min: 0, max: 10, default: null },
    rating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    comingSoon: { type: Boolean, default: false },
    amazingOffer: { type: Boolean, default: false },
    amazingOfferEndsAt: { type: Date, default: null },
    stock: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);
productSchema.pre("validate", function () {
  if (this.isModified("name") && !this.slug) {
    this.slug = slugify(`${this.name}-${Date.now()}`, {
      lower: true,
      strict: true,
    });
  }
});
productSchema.index({ category: 1, featured: -1, createdAt: -1 });
productSchema.index({ category: 1, price: 1 });
// صفحهٔ اصلی و «تازه‌ها» همهٔ محصولات را بر اساس تاریخ می‌خوانند (بدون فیلتر دسته)؛ بدون این ایندکس، مرتب‌سازی در حافظه انجام می‌شود.
productSchema.index({ createdAt: -1 });
module.exports = mongoose.model("Product", productSchema);
