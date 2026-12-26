const assert = require("assert");
const { canonicalCategory, categoryPattern } = require("../backend/config/productCategories");

const categories = ["موبایل", "تبلت", "هدفون و هندزفری", "ساعت هوشمند", "کنسول بازی",
  "قاب و کاور", "گلس و محافظ صفحه", "کیف و جلد", "کابل، شارژر و آداپتور"];
const parent = "لوازم جانبی موبایل";
const accessories = categories.slice(5);
for (const category of categories) {
  assert.strictEqual(canonicalCategory(category), category);
  assert.ok(categoryPattern(category).test(category));
  for (const other of categories) {
    if (category !== other) assert.ok(!categoryPattern(category).test(other), category + " / " + other);
  }
}
for (const accessory of accessories) assert.ok(categoryPattern(parent).test(accessory));
assert.strictEqual(canonicalCategory("قاب"), "قاب و کاور");
assert.strictEqual(canonicalCategory("قاب و کاور موبایل"), "قاب و کاور");
assert.strictEqual(canonicalCategory("Apple Watch"), "ساعت هوشمند");
assert.strictEqual(canonicalCategory("iPad"), "تبلت");
assert.strictEqual(canonicalCategory("PS5"), "کنسول بازی");
assert.strictEqual(canonicalCategory("  دسته جدید  "), "دسته جدید");
console.log("Product category tests passed.");
