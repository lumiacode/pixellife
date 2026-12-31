const Product = require("../models/Product");
const DiscountCode = require("../models/DiscountCode");
const ApiError = require("../utils/ApiError");
const checkoutConfig = require("../config/checkout");
const { availableStock, variantSelectionIssue, variantSelectionError } = require("./inventory");
const { loadShippingMethods } = require("./shippingSettings");

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

function findShippingMethod(id) {
  const methods = checkoutConfig.shippingMethods.filter((method) => method.enabled);
  return methods.find((method) => method.id === id) || methods[0] || null;
}

function findPaymentMethod(id) {
  const methods = checkoutConfig.paymentMethods.filter((method) => method.enabled);
  return methods.find((method) => method.id === id) || null;
}

// آستانهٔ ارسال رایگان روی خود روش ارسال می‌آید (از تنظیم ادمین)؛ صفر یعنی ارسال رایگان نداریم.
function shippingFee(method, subtotal) {
  if (!method) return 0;
  const threshold = method.freeThreshold !== undefined ? Number(method.freeThreshold) : checkoutConfig.freeShippingThreshold;
  return threshold > 0 && subtotal >= threshold ? 0 : method.fee;
}

// روش‌های ارسال با هزینهٔ تنظیم‌شده در پنل ادمین
async function loadShippingMethod(id) {
  const methods = (await loadShippingMethods()).filter((method) => method.enabled);
  return methods.find((method) => method.id === id) || methods[0] || null;
}

// قیمت‌ها همیشه از دیتابیس خوانده می‌شوند؛ قیمتی که مرورگر می‌فرستد معتبر نیست.
const MAX_ORDER_LINES = 50;
const MAX_LINE_QUANTITY = 1000;
const shortText = (value) => String(value == null ? "" : value).replace(/[<>]/g, "").trim().slice(0, 80);
async function loadLineItems(rawItems, { collectUnavailable = false } = {}) {
  const requestedItems = (Array.isArray(rawItems) ? rawItems : []).filter((item) => item && typeof item === "object");
  if (!requestedItems.length) throw new ApiError(400, "سبد خرید خالی است");
  if (requestedItems.length > MAX_ORDER_LINES) throw new ApiError(400, "تعداد اقلام سبد خرید بیش از حد مجاز است");
  const products = await Promise.all(requestedItems.map((item) => {
    const id = String(item.productId || "").trim();
    if (OBJECT_ID_RE.test(id)) return Product.findById(id).lean();
    return Product.findOne({ $or: [{ slug: id }, { legacyId: id }] }).lean();
  }));
  const unavailable = [];
  const lines = [];
  // مجموع تعدادِ هر کالا/تنوع در کل سبد با موجودی سنجیده می‌شود (چند ردیف جدا از یک کالا نباید از سقف موجودی عبور کند).
  const requestedTotals = new Map();
  const totalKey = (product, item) => `${product._id}|${String(item.storage || "").trim()}|${String(item.color || "").trim()}`;
  requestedItems.forEach((item, index) => {
    const product = products[index];
    if (!product) return;
    const quantity = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(Number(item.quantity) || 0)));
    requestedTotals.set(totalKey(product, item), (requestedTotals.get(totalKey(product, item)) || 0) + quantity);
  });
  requestedItems.forEach((item, index) => {
    const product = products[index];
    const quantity = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(Number(item.quantity) || 0)));
    const selection = { storage: item.storage, color: item.color };
    if (!product || availableStock(product, selection) < Math.max(quantity, requestedTotals.get(totalKey(product, item)) || 0)) {
      if (!collectUnavailable) {
        // خطای انتخابِ Variant (ناقص/نامعتبر/مبهم) با کد و متنِ مشخص رد می‌شود تا مشتری/API بداند چه چیزی را باید اصلاح کند.
        const variantReason = product ? variantSelectionIssue(product, selection) : null;
        const variantError = variantReason ? variantSelectionError(variantReason) : null;
        if (variantError) throw new ApiError(409, `${product.name}: ${variantError.message}`, { code: variantError.code });
        throw new ApiError(409, `محصول «${product?.name || "انتخاب‌شده"}» موجود نیست`);
      }
      const variantReason = product ? variantSelectionIssue(product, selection) : null;
      unavailable.push({ productId: String(item.productId || ""), name: product?.name || "", deleted: !product, ...(variantReason ? { variantReason } : {}) });
      return;
    }
    const originalPrice = Math.round(Number(product.price));
    const price = Math.round(originalPrice * (1 - Math.min(100, Math.max(0, Number(product.discount) || 0)) / 100));
    lines.push({
      product: product._id,
      name: product.name,
      brand: product.brand,
      image: product.mainImage || product.images?.[0] || "",
      category: product.category || "",
      price,
      originalPrice,
      quantity,
      color: shortText(item.color),
      storage: shortText(item.storage),
      warranty: shortText(item.warranty),
    });
  });
  return collectUnavailable ? { lines, unavailable } : lines;
}

// بررسی کد تخفیف؛ خروجی { amount, error } است و هیچ‌وقت exception نمی‌دهد.
function evaluateDiscount(doc, subtotal, now = new Date()) {
  if (!doc || !doc.isActive) return { amount: 0, error: "کد تخفیف معتبر نیست" };
  if (doc.expiresAt && new Date(doc.expiresAt) < now) return { amount: 0, error: "مهلت استفاده از این کد تخفیف تمام شده است" };
  if (doc.usageLimit > 0 && doc.usedCount >= doc.usageLimit) return { amount: 0, error: "ظرفیت استفاده از این کد تخفیف تمام شده است" };
  if (subtotal < doc.minOrderAmount) {
    return { amount: 0, error: `این کد برای سفارش‌های بالای ${doc.minOrderAmount.toLocaleString("fa-IR")} تومان قابل استفاده است` };
  }
  let amount = doc.type === "percent" ? Math.floor(subtotal * Math.min(doc.value, 100) / 100) : doc.value;
  if (doc.type === "percent" && doc.maxDiscount > 0) amount = Math.min(amount, doc.maxDiscount);
  return { amount: Math.max(0, Math.min(amount, subtotal)), error: "" };
}

function computePricing({ items, shippingMethod, discountAmount = 0 }) {
  const originalSubtotal = items.reduce((sum, item) => sum + item.originalPrice * item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const productDiscount = originalSubtotal - subtotal;
  const shipping = shippingFee(shippingMethod, subtotal);
  const codeDiscount = Math.max(0, Math.min(discountAmount, subtotal));
  const total = subtotal + shipping - codeDiscount;
  return {
    itemsCount: items.reduce((sum, item) => sum + item.quantity, 0),
    originalSubtotal,
    subtotal,
    productDiscount,
    shipping,
    codeDiscount,
    total,
    savings: productDiscount + codeDiscount,
  };
}

async function findDiscountCode(rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return null;
  return DiscountCode.findOne({ code });
}

// آیتم‌ها + قیمت‌گذاری + کد تخفیف در یک مرحله
async function buildQuote({ items, shippingMethodId, discountCode }) {
  const { lines, unavailable } = await loadLineItems(items, { collectUnavailable: true });
  if (unavailable.length) {
    // اولویت با خطای انتخابِ Variant است: کد و متنِ مشخص به پاسخ می‌رسد تا مشتری بداند چه چیزی را باید اصلاح کند.
    const variantIssue = unavailable.find((item) => item.variantReason);
    if (variantIssue?.variantReason) {
      const variantError = variantSelectionError(variantIssue.variantReason);
      throw new ApiError(409, `${variantIssue.name}: ${variantError.message}`, { code: variantError.code });
    }
    const names = unavailable.map((item) => item.name).filter(Boolean).map((name) => `«${name}»`).join("، ");
    throw new ApiError(409, names ? `کالای ${names} دیگر موجود نیست` : "برخی کالاهای سبد خرید دیگر موجود نیستند", { unavailable });
  }
  const shippingMethod = await loadShippingMethod(shippingMethodId);
  if (!shippingMethod) throw new ApiError(400, "روش ارسال معتبر نیست");
  const subtotal = lines.reduce((sum, item) => sum + item.price * item.quantity, 0);
  let discount = null;
  let discountError = "";
  const doc = await findDiscountCode(discountCode);
  if (String(discountCode || "").trim()) {
    const result = evaluateDiscount(doc, subtotal);
    if (result.error) discountError = result.error;
    else discount = { doc, amount: result.amount };
  }
  const pricing = computePricing({ items: lines, shippingMethod, discountAmount: discount?.amount || 0 });
  return { lines, shippingMethod, discount, discountError, pricing };
}

module.exports = { findShippingMethod, loadShippingMethod, findPaymentMethod, shippingFee, loadLineItems, evaluateDiscount, computePricing, buildQuote };
