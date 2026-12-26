const assert = require("assert");
const { mobileCatalogFilter } = require("../backend/config/mobileCatalog");

function matches(product, filter = mobileCatalogFilter()) {
  return filter.$or.some((branch) => {
    const category = product.category ?? null;
    const rule = branch.category;
    const categoryMatches = rule instanceof RegExp
      ? rule.test(category || "")
      : rule.$in.some((value) => value instanceof RegExp
          ? value.test(category || "")
          : value === category);
    return categoryMatches && (!branch.name || branch.name.test(product.name || ""));
  });
}

assert.ok(matches({ name: "iPhone 15", category: "موبایل" }));
assert.ok(!matches({ name: "آیفون ۱۵", category: "عمومی" }));
assert.ok(matches({ name: "Samsung Galaxy S24" }));
assert.ok(!matches({ name: "قاب آیفون ۱۵", category: "قاب و کاور" }));
assert.ok(!matches({ name: "iPhone 15 silicone cover", category: "قاب و کاور" }));
assert.ok(!matches({ name: "iPhone 15 silicone cover", category: "عمومی" }));
assert.ok(!matches({ name: "iPhone 15", category: "گلس و محافظ صفحه" }));
assert.ok(!matches({ name: "iPad Pro", category: "تبلت" }));
assert.ok(!matches({ name: "iPhone charger", category: "" }));
console.log("Mobile catalog category tests passed.");
