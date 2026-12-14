// تست هم‌گام‌سازی سبد خرید:
// ۱) سیاست ادغام دو سبد (mergeCarts) و نشانگرهای حذف (tombstone) به‌صورت واحد؛
// ۲) تزریق اسکریپت‌های cart-keys/cart-sync در پاسخ‌های HTML؛
// ۳) دودِ راه‌اندازی: مسیرهای /api/cart بدون نشست باید ۴۰۱ بدهند (نه ۴۰۴ — یعنی مسیر درست سوار شده).
const assert = require("assert");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:1/pixellife-cart-test?serverSelectionTimeoutMS=500";

const cartRoute = require(path.join(__dirname, "..", "backend", "routes", "cart"));
const { authSessionScript, KEYS_TAG, CART_SYNC_TAG } = require(path.join(__dirname, "..", "backend", "middleware", "authSessionScript"));

// ── ۱) سیاست ادغام سبد ──
(function testMergeCarts() {
  const phone = (over) => ({ id: "p1", name: "گوشی", price: 100, quantity: 1, ...(over || {}) });

  // ادغام کالای یکسان: تعداد = بیشترین مقدار
  let merged = cartRoute.mergeCarts([{ ...phone(), quantity: 2 }], [{ ...phone(), quantity: 5 }]);
  assert.strictEqual(merged.length, 1, "کالای یکسان باید یکی شود");
  assert.strictEqual(merged[0].quantity, 5, "تعداد باید بیشترین مقدار باشد");
  assert.strictEqual(merged[0].qty, 5, "qty هم باید هم‌اندازهٔ quantity شود");

  // تنوع متفاوت (رنگ/حافظه) = دو آیتم جدا
  merged = cartRoute.mergeCarts([{ ...phone(), color: "مشکی" }], [{ ...phone(), color: "آبی" }]);
  assert.strictEqual(merged.length, 2, "رنگ متفاوت باید دو آیتم جدا باشد");

  // آیتم بدون id باید حذف شود
  merged = cartRoute.mergeCarts([{ name: "بدون شناسه", quantity: 1 }], [{ id: "p2", quantity: 3 }]);
  assert.strictEqual(merged.length, 1, "آیتم بدون id نباید ادغام شود");
  assert.strictEqual(merged[0].id, "p2");

  // تعداد نامعتبر/ناموجود = ۱
  merged = cartRoute.mergeCarts([{ id: "p3", quantity: 0 }], []);
  assert.strictEqual(merged[0].quantity, 1, "تعداد صفر باید به ۱ برگردد");
  merged = cartRoute.mergeCarts([{ id: "p4" }], []);
  assert.strictEqual(merged[0].quantity, 1, "بدون تعداد باید ۱ فرض شود");

  // سقف ۶۰ آیتم
  const many = Array.from({ length: 80 }, (_, i) => ({ id: `x${i}`, quantity: 1 }));
  assert.strictEqual(cartRoute.mergeCarts(many, []).length, 60, "سبد ادغام‌شده باید به ۶۰ آیتم محدود شود");

  // ورودی نامعتبر نباید خطا بدهد
  assert.deepStrictEqual(cartRoute.mergeCarts(null, undefined), []);
  console.log("mergeCarts policy tests passed.");
})();

// ── ۱-ب) نشانگرهای حذف (tombstone) — حذف کالا بین دستگاه‌ها ──
(function testTombstones() {
  const phone = (over) => ({ id: "p1", name: "گوشی", price: 100, quantity: 1, ...(over || {}) });

  // کلید یکتا باید با تنوع ساخته شود
  assert.strictEqual(cartRoute.keyOf({ id: "p1", color: "مشکی" }), "p1|مشکی|||");

  // ادغام با نشانگر حذف: کالای حذف‌شده در دستگاهی دیگر نباید در نتیجهٔ ادغام زنده شود
  const tombMap = new Map([[cartRoute.keyOf(phone()), new Date("2026-01-02T00:00:00Z")]]);
  const merged = cartRoute.mergeCarts([phone()], [phone(), { id: "p2", quantity: 3 }], tombMap);
  assert.strictEqual(merged.length, 1, "کالای نشان‌حذف‌شده نباید در ادغام بیاید");
  assert.strictEqual(merged[0].id, "p2");

  // پاک‌سازی ورودی نشانگرها: رشتهٔ ساده و {key, at} پذیرفته می‌شوند، ورودی نامعتبر حذف می‌شود
  const tombs = cartRoute.sanitizeTombstones(["a", { key: "b", at: "2026-01-01T00:00:00Z" }, null, { key: "" }, 42, { key: "c", at: "تاریخ نامعتبر" }]);
  assert.deepStrictEqual(tombs.map((t) => t.key), ["a", "b", "c"]);
  assert.ok(tombs[1].deletedAt instanceof Date, "زمان حذف باید Date باشد");
  assert.ok(tombs[2].deletedAt instanceof Date, "زمان نامعتبر باید به اکنون برگردد");
  assert.deepStrictEqual(cartRoute.sanitizeTombstones(undefined), []);
  assert.deepStrictEqual(cartRoute.sanitizeTombstones("بدون آرایه"), []);

  // ادغام نشانگرهای سرور و مرورگر: جدیدترین زمان حذف می‌ماند و کلید restored کنار گذاشته می‌شود
  let map = cartRoute.mergeTombstones(
    [{ key: "a", deletedAt: new Date("2026-01-01T00:00:00Z") }, { key: "c", deletedAt: new Date("2026-01-01T00:00:00Z") }],
    [{ key: "a", deletedAt: new Date("2026-01-03T00:00:00Z") }],
    new Set(["c"]),
  );
  assert.strictEqual(map.size, 1, "کلید restored باید کنار گذاشته شود");
  assert.strictEqual(map.get("a").toISOString(), "2026-01-03T00:00:00.000Z", "جدیدترین زمان حذف باید بماند");

  // فشرده‌سازی: جدیدترین اول، قدیمی‌تر از ۳۰ روز پاک می‌شود
  const now = new Date("2026-02-01T00:00:00Z").getTime();
  map = new Map([
    ["old", new Date(now - 40 * 24 * 60 * 60 * 1000)],
    ["new1", new Date(now - 1000)],
    ["new2", new Date(now - 2000)],
  ]);
  const compacted = cartRoute.compactTombstones(map, now);
  assert.deepStrictEqual(compacted.map((t) => t.key), ["new1", "new2"], "نشانگر قدیمی‌تر از ۳۰ روز باید پاک شود");

  // اعمال نشانگرها روی فهرست آیتم‌ها
  const items = [phone(), { id: "p2", quantity: 2 }];
  const filtered = cartRoute.applyTombstones(items, new Map([[cartRoute.keyOf(phone()), new Date()]]));
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].id, "p2");
  assert.strictEqual(cartRoute.applyTombstones(items, null).length, 2, "بدون نشانگر، همهٔ آیتم‌ها باید بمانند");

  console.log("tombstone policy tests passed.");
})();

// ── ۲) تزریق اسکریپت‌ها در پاسخ HTML ──
(function testInjection() {
  const html = '<!DOCTYPE html><html lang="fa"><head><title>تست</title></head><body><h1>سلام</h1></body></html>';
  const fakeRes = {
    get: () => "text/html; charset=utf-8",
    send: (body) => body,
  };
  let nextCalled = false;
  authSessionScript({ method: "GET", path: "/" }, fakeRes, () => { nextCalled = true; });
  const out = fakeRes.send(html);
  assert.ok(nextCalled, "next باید همیشه صدا زده شود");
  assert.ok(out.includes(KEYS_TAG) && out.indexOf(KEYS_TAG) < out.indexOf("</head>"), "cart-keys باید در head تزریق شود");
  assert.ok(out.includes(CART_SYNC_TAG) && out.indexOf(CART_SYNC_TAG) > out.indexOf("<body>"), "cart-sync باید در انتهای body تزریق شود");
  assert.ok(CART_SYNC_TAG.includes("v=3"), "نسخهٔ اسکریپت cart-sync باید v=3 باشد تا کش مرورگر باطل شود");
  assert.ok(out.includes("/js/auth-session.js"), "تزریق قبلی auth-session نباید از بین برود");

  // مسیرهای API و ادمین نباید تزریق شوند
  function render(reqPath) {
    let captured = null;
    let wasNext = false;
    const res = {
      get: () => "text/html; charset=utf-8",
      send: (body) => { captured = body; },
    };
    authSessionScript({ method: "GET", path: reqPath }, res, () => { wasNext = true; });
    return { captured, wasNext };
  }
  const api = render("/api/cart");
  assert.ok(api.wasNext && !api.captured, "مسیرهای API نباید رهگیری شوند");
  const admin = render("/admin/login");
  assert.ok(admin.wasNext && !admin.captured, "مسیرهای ادمین نباید تزریق شوند");
  console.log("authSessionScript injection tests passed.");
})();

// ── ۲-ب) اصلاح خالی‌شدن سبد در صفحهٔ ثبت سفارش ──
// واکشی (/api/cart) باید «همهٔ» نشانگرهای حذف سرور را در مرورگر ثبت کند تا افزودن دوبارهٔ کالای
// حذف‌شده در دستگاه دیگر، restored بفرستد و نشانگر سرور باطل شود؛ وگرنه سرور افزودن دوباره را
// بی‌صدا رد می‌کرد و در نخستین واکشی بعدی، سبد در صفحهٔ پرداخت خودبه‌خود خالی می‌شد.
// همچنین کالای در انتظار restored نباید با واکشی هم‌زمان پاک شود.
(function testPullRecordsServerTombstones() {
  const source = fs.readFileSync(path.join(__dirname, "..", "public", "js", "cart-sync.js"), "utf8");
  assert.ok(/recordTombstones\(serverTombKeys\.filter/.test(source), "pull باید همهٔ نشانگرهای حذف سرور را (به‌جز کلیدهای در انتظار restored) در مرورگر ثبت کند");
  assert.ok(/pendingRestored\[keyOf\(item\)\]/.test(source), "کالای در انتظار restored نباید در واکشی پاک شود");
  // ترتیب مهم است: ثبت نشانگرهای سرور باید قبل از فیلتر surviving انجام شود.
  assert.ok(
    source.indexOf("recordTombstones(serverTombKeys.filter") < source.indexOf("var surviving"),
    "ثبت نشانگرهای سرور باید پیش از فیلتر آیتم‌های باقی‌مانده باشد",
  );
  // بعد از تأیید سرور، نشانگر محلی کلیدهای احیاشده پاک می‌شود تا در push بعدی دوباره deleted نشوند.
  assert.ok(/restoredNow\.indexOf\(t\.key\) === -1/.test(source), "نشانگر محلی کلیدهای احیاشده باید بعد از تأیید سرور پاک شود");
  console.log("cart-sync pull tombstone-recording tests passed.");
})();

// ── ۳) دودِ راه‌اندازی: مسیرها سوار شده‌اند و بدون نشست ۴۰۱ می‌دهند ──
const port = 20000 + Math.floor(Math.random() * 20000);
const child = spawn(process.execPath, [path.join(__dirname, "..", "backend", "app.js")], {
  env: {
    ...process.env,
    PORT: String(port),
    NODE_ENV: "test",
    JWT_SECRET: "test-secret",
    ADMIN_PASSWORD: "isolated-test-admin-password",
    MONGO_URI: "mongodb://127.0.0.1:1/pixellife-cart-smoke?serverSelectionTimeoutMS=500",
    SESSION_SECRET: "test-session-secret-123456",
    BALE_BOT_TOKEN: "",
    BALE_PAYMENT_TOKEN: "",
    BALE_WEBHOOK_AUTO_SETUP: "false",
    KAVEH_NEGAR_API_KEY: "",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
let exited = null;
child.stdout.on("data", (d) => { output += d; });
child.stderr.on("data", (d) => { output += d; });
child.on("exit", (code) => { exited = code; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let up = false;
  for (let i = 0; i < 40 && exited === null; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${port}/robots.txt`); if (res.status === 200) { up = true; break; } } catch (_) { /* هنوز بالا نیامده */ }
    await sleep(250);
  }
  assert.strictEqual(exited, null, "برنامه هنگام راه‌اندازی از کار افتاد:\n" + output.slice(-1500));
  assert.ok(up, "برنامه روی پورت جواب نداد:\n" + output.slice(-1500));

  const getCart = await fetch(`http://127.0.0.1:${port}/api/cart`);
  assert.strictEqual(getCart.status, 401, "GET /api/cart بدون نشست باید ۴۰۱ بدهد");
  const syncCart = await fetch(`http://127.0.0.1:${port}/api/cart/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: [] }),
  });
  assert.strictEqual(syncCart.status, 401, "POST /api/cart/sync بدون نشست باید ۴۰۱ بدهد");
  console.log("App boot cart route tests passed.");
  console.log("All cart-sync tests passed.");
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; }).finally(() => { child.kill("SIGKILL"); setTimeout(() => process.exit(process.exitCode || 0), 100); });
