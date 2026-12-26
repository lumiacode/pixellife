const assert = require("assert");
const express = require("express");
const path = require("path");
let lastFilter;
const chain = {
  select() { return this; }, sort() { return this; }, limit() { return this; },
  maxTimeMS() { return this; }, async lean() { return []; }
};
function stub(modulePath, exports) {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub("../backend/models/Product", { find(filter) { lastFilter = filter; return chain; } });
stub("../backend/services/reviewStats", { withApprovedReviewStats: async (items) => items });
const router = require("../backend/routes/products");
const app = express();
app.use("/products", router);
const server = app.listen(0, async () => {
  try {
    const base = "http://127.0.0.1:" + server.address().port + "/products";
    for (const category of ["موبایل", "تبلت", "هدفون و هندزفری", "ساعت هوشمند", "کنسول بازی", "قاب و کاور", "گلس و محافظ صفحه", "کیف و جلد", "کابل، شارژر و آداپتور"]) {
      const response = await fetch(base + "?" + new URLSearchParams({ category }));
      const body = await response.json();
      assert.strictEqual(response.status, 200, JSON.stringify(body));
      assert.ok(body.success);
      if (category === "موبایل") {
        assert.ok(lastFilter.$and[0].$or[0].category.test(category));
      } else {
        assert.ok(lastFilter.category.test(category));
        assert.ok(!lastFilter.category.test("قاب آیفون"));
      }
    }
    console.log("Catalog category route tests passed.");
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { server.close(); }
});
