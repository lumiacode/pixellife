// نگهبان بهینه‌سازی‌های سرعت: تصویر اصلی سبک، بدون جابه‌جایی چیدمان در بنر و لیست‌ها، CSS کوچک درون‌خطی و پیش‌بارگذاری فونت.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const size = (file) => fs.statSync(path.join(root, "public", file)).size;

const index = read("views/index.html");
const controller = read("backend/controllers/homeController.js");

// HTML attributes may span lines and appear in any order.
function attributesFor(tagName) {
  const tags = index.match(new RegExp("<" + tagName + "\\b[^>]*>", "gi")) || [];
  return tags.map((tag) => Object.fromEntries(
    [...tag.matchAll(/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)]
      .map((match) => [match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? ""]),
  ));
}
const links = attributesFor("link");
const images = attributesFor("img");

// تصویر اصلی صفحه (LCP): WebP سبک، با preload و اولویت بالا؛ نسخهٔ JPG سنگین دیگر بارگذاری نمی‌شود
assert.ok(!/iphone-duo-hero-(mobile|desktop)\.jpg/.test(index), "بنر اصلی نباید JPG باشد");
assert.ok(links.some((link) => link.rel?.toLowerCase().split(/\s+/).includes("preload") &&
  link.as === "image" && link.href === "/images/iphone-duo-hero-mobile.webp" &&
  link.media?.replace(/\s/g, "") === "(max-width:768px)" && link.fetchpriority === "high"),
  "پیش‌بارگذاری تصویر موبایل با اولویت بالا");
assert.ok(images.some((image) => image.src === "/images/iphone-duo-hero-desktop.webp" &&
  image.fetchpriority === "high"), "تصویر دسکتاپ با اولویت بالا");
assert.ok(size("images/iphone-duo-hero-mobile.webp") < 60 * 1024, "بنر موبایل زیر ۶۰ کیلوبایت");
assert.ok(size("images/iphone-duo-hero-desktop.webp") < 90 * 1024, "بنر دسکتاپ زیر ۹۰ کیلوبایت");
// بنرهای بعدی تنبل بارگذاری می‌شوند
assert.ok(/iphone-waterfall-hero-desktop\.webp"[^>]*loading="lazy"/.test(index));
// لوگوهای کوچک، فایل کوچک
assert.ok(size("images/trust/ecunion-logo.webp") < 12 * 1024 && size("images/brand-nokia.webp") < 20 * 1024);
for (const file of ["views/index.html", "views/partials/footer.html", "backend/controllers/homeController.js"]) assert.ok(!read(file).includes("ecunion-logo.png"), file);

// بنر: جای اسلایدها فقط با transform عوض می‌شود (تغییر order = جابه‌جایی چیدمان در هر اسلاید خودکار)
assert.ok(index.includes('item.style.order = "0";') &&
  /item\.style\.transform\s*=\s*"translateX\(calc\(\(100% \+ var\(--hero-gap, 0px\)\) \* "\s*\+\s*\(rel \+ 2 - i\)/.test(index),
  "جای اسلایدها باید با transform و موقعیت نسبی محاسبه شود");
assert.ok(!index.includes("item.style.order = String(rel)"));
// لیست محصولات: تا رسیدن داده، جای فهرست رزرو است
assert.ok(/data-database-catalog="loading"\]\)\{min-height:110vh\}/.test(controller));

assert.ok(controller.includes(".pl-catalog-layout{min-height:100vh}"));
assert.ok(read("public/js/database-catalog-amazing-v1.js").includes("activeFilters.hidden = true;") && read("public/js/database-catalog-amazing-v1.js").includes('fetchpriority="high"'));
assert.ok(/#featuredChips\s*\[\s*hidden\s*\]\s*\{\s*display\s*:\s*flex\s*;\s*visibility\s*:\s*hidden\s*;?\s*\}/.test(index),
  "فیلترهای پنهان باید فضای چیدمان را حفظ کنند");
// CSS کوچک درون‌خطی، فونت اصلی preload، دادهٔ دسته‌ها بدون درخواست جدا
assert.ok(controller.includes("function inlineSmallCss") && controller.includes("INLINE_CSS_MAX_BYTES = 4096"));
assert.ok(controller.includes('rel="preload" as="font" type="font/woff2" href="/fonts/vazirmatn-arabic.woff2" crossorigin'));
assert.ok(controller.includes('id="pl-category-data"'));
// فونت: woff2 با font-display: swap
const fonts = read("public/css/local-fonts.css");
assert.ok((fonts.match(/font-display:\s*swap/g) || []).length === 2 && (fonts.match(/format\("woff2"\)/g) || []).length === 2);
// ایندکس مرتب‌سازی بر اساس تاریخ
assert.ok(read("backend/models/Product.js").includes("productSchema.index({ createdAt: -1 })"));
// فشرده‌سازی و کش فایل‌های ثابت
const app = read("backend/app.js");
assert.ok(app.includes("app.use(compression(") && app.includes("max-age=31536000, immutable") &&
  app.includes("matchesAsset(req.path, req.query.pl_rev)") && app.includes("no-cache, max-age=0, must-revalidate"));
console.log("Performance guard test passed.");
