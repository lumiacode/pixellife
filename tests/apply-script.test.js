// تست ایزولهٔ اسکریپت استقرار (Fail-Closed بودن) — روی هیچ سرور، VPS یا دیتابیسی اجرا نمی‌شود.
//
// اسکریپتِ واقعی scripts/apply-inventory-reservation.sh داخل یک مخزنِ git موقت با شیم‌های
// npm/pm2/curl اجرا می‌شود و ثابت می‌کند:
//   ۱) شکست npm install → خروجِ غیرصفر و بدون restart
//   ۲) شکست تستِ عادی → خروجِ غیرصفر و بدون restart
//   ۳) شکست تستِ MongoDB → خروجِ غیرصفر و بدون restart
//   ۴) نصب‌نشدنِ وابستگیِ تست MongoDB → خروجِ غیرصفر و بدون restart (SKIPِ ضروری مجاز نیست)
//   ۵) شکست health check پس از restart → خروجِ غیرصفر (+ بازیابیِ کنترل‌شده یا دستورالعملِ دستی)
//   ۶) در صورت شکست تست‌ها، PM2 restart نمی‌شود؛ در مسیرِ موفق، restart دقیقاً یک‌بار انجام می‌شود.
//
// اجرا: npm run test:apply-script   (فقط در محیط CI/آزمایشی؛ هرگز روی VPS)
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "apply-inventory-reservation.sh");

let passed = 0;
function ok(message) {
  passed += 1;
  console.log(`  ✓ ${message}`);
}

const scriptText = fs.readFileSync(SCRIPT, "utf8");
assert.ok(scriptText.includes("set -Eeuo pipefail"), "اسکریپت واقعی با set -Eeuo pipefail شروع می‌شود");

// فایل تستِ جعلی: کدِ خروجِ خودش را از متغیر محیطیِ هم‌نام می‌خواند (FAKE_EXIT_<نام_فایل>)
const fakeTestBody = (key) => `process.exit(Number(process.env[${JSON.stringify(key)}] || "0"));`;
const fakeTests = [
  ["order-race-condition.test.js", "FAKE_EXIT_order_race_condition"],
  ["order-expiry.test.js", "FAKE_EXIT_order_expiry"],
  ["checkout-pricing.test.js", "FAKE_EXIT_checkout_pricing"],
  ["inventory-reservation.mongo.test.js", "FAKE_EXIT_inventory_reservation"],
  ["inventory-reservation-hardening.mongo.test.js", "FAKE_EXIT_inventory_reservation_hardening"],
];

function writeShim(binDir, name, body) {
  const file = path.join(binDir, name);
  fs.writeFileSync(file, body);
  fs.chmodSync(file, 0o755);
}

function makeFixture({ withGit }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixellife-apply-test-"));
  const binDir = path.join(dir, "bin");
  fs.mkdirSync(binDir);
  fs.mkdirSync(path.join(dir, "backend", "routes"), { recursive: true });
  fs.mkdirSync(path.join(dir, "backend"), { recursive: true });
  fs.mkdirSync(path.join(dir, "tests"), { recursive: true });
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  // نشانه‌های حضوری که اسکریپت با grep بررسی می‌کند
  fs.writeFileSync(path.join(dir, "backend", "routes", "orders.js"), "// fixture\nreserveForNewOrder(order);\n");
  fs.writeFileSync(path.join(dir, "backend", "app.js"), "// fixture\nreconcileReservations();\n");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fixture", private: true }));
  for (const [name, key] of fakeTests) fs.writeFileSync(path.join(dir, "tests", name), fakeTestBody(key));
  // اسکریپتِ واقعیِ مخزن — هیچ نسخهٔ کپی‌شدهٔ جداگانه‌ای ملاک نیست
  fs.writeFileSync(path.join(dir, "scripts", "apply-inventory-reservation.sh"), scriptText, { mode: 0o755 });
  // شیم‌های npm / pm2 / curl
  writeShim(binDir, "npm", [
    "#!/usr/bin/env bash",
    'echo "npm $*" >> "$FAKE_LOG"',
    'if [ "${FAKE_NPM_FAIL:-0}" = "1" ]; then echo "fake npm failure" >&2; exit 1; fi',
    'if [ "${FAKE_MMS_INSTALL_FAIL:-0}" = "1" ] && [ "$1" = "install" ] && [ "$2" = "--prefix" ]; then echo "fake mms install failure" >&2; exit 1; fi',
    "exit 0",
  ].join("\n"));
  writeShim(binDir, "pm2", [
    "#!/usr/bin/env bash",
    'echo "pm2 $*" >> "$FAKE_LOG"',
    'if [ "$1" = "jlist" ]; then echo \'[{"name":"pixellife","pm2_env":{"status":"online"}}]\'; fi',
    "exit 0",
  ].join("\n"));
  writeShim(binDir, "curl", [
    "#!/usr/bin/env bash",
    'cf="$FAKE_DIR/health_calls"',
    "n=$(cat \"$cf\" 2>/dev/null || echo 0); n=$((n+1)); echo \"$n\" > \"$cf\"",
    'if [ "$n" -le "${FAKE_HEALTH_FAIL_COUNT:-0}" ]; then exit 7; fi',
    "echo '{\"success\":true,\"message\":\"سرور فعال است\",\"database\":\"connected\"}'",
    "exit 0",
  ].join("\n"));
  if (withGit) {
    const git = (args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
    git(["init", "-q"]);
    git(["-c", "user.email=test@test", "-c", "user.name=test", "add", "."]);
    git(["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-qm", "fixture"]);
  }
  return dir;
}

function runScript(dir, extraEnv = {}) {
  const log = path.join(dir, "fake.log");
  const result = spawnSync("bash", [path.join(dir, "scripts", "apply-inventory-reservation.sh"), dir], {
    cwd: dir,
    encoding: "utf8",
    timeout: 240000,
    env: {
      ...process.env,
      PATH: `${path.join(dir, "bin")}:${process.env.PATH}`,
      FAKE_LOG: log,
      FAKE_DIR: dir,
      HEALTH_TRIES: "2",
      HEALTH_INTERVAL: "0",
      ...extraEnv,
    },
  });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  const restarts = fs.existsSync(log) ? (fs.readFileSync(log, "utf8").match(/^pm2 restart/gm) || []).length : 0;
  return { status: result.status, output, restarts };
}

console.log("━━━ تست ایزولهٔ اسکریپت استقرار (npm/pm2/curl جعلی؛ بدون سرور) ━━━");

// ۱) مسیر موفق: همهٔ تست‌ها سبز و health سالم → دقیقاً یک restart و پیام موفقیت در پایان
{
  const dir = makeFixture({ withGit: true });
  const { status, output, restarts } = runScript(dir);
  assert.strictEqual(status, 0, `مسیرِ موفق باید صفر تمام شود:\n${output.slice(-1500)}`);
  assert.strictEqual(restarts, 1, `در مسیر موفق دقیقاً یک restart: ${restarts}`);
  assert.ok(output.includes("تمام: رزرو اتمیک موجودی پیش از پرداخت"), "پیامِ موفقیت فقط در پایان چاپ شده");
  ok("مسیر موفق: خروج صفر، دقیقاً یک restart، پیام موفقیت در انتها");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ۲) شکست npm install → توقف، بدون restart
{
  const dir = makeFixture({ withGit: true });
  const { status, output, restarts } = runScript(dir, { FAKE_NPM_FAIL: "1" });
  assert.notStrictEqual(status, 0, "شکست npm install باید خروجِ غیرصفر بدهد");
  assert.strictEqual(restarts, 0, "با شکست npm install هیچ restartی انجام نشده");
  assert.ok(!output.includes("تمام: رزرو اتمیک"), "پیام موفقیت چاپ نشده");
  ok("شکست npm install → خروج غیرصفر و بدون restart");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ۳) شکست تستِ ضروریِ عادی → توقف، بدون restart
{
  const dir = makeFixture({ withGit: true });
  const { status, restarts } = runScript(dir, { FAKE_EXIT_order_race_condition: "1" });
  assert.notStrictEqual(status, 0, "شکست تستِ عادی باید خروجِ غیرصفر بدهد");
  assert.strictEqual(restarts, 0, "با شکست تستِ عادی هیچ restartی انجام نشده");
  ok("شکست تست ضروری عادی → خروج غیرصفر و بدون restart");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ۴) شکست تستِ MongoDB → توقف، بدون restart
{
  const dir = makeFixture({ withGit: true });
  const { status, restarts } = runScript(dir, { FAKE_EXIT_inventory_reservation: "1" });
  assert.notStrictEqual(status, 0, "شکست تست MongoDB باید خروجِ غیرصفر بدهد");
  assert.strictEqual(restarts, 0, "با شکست تست MongoDB هیچ restartی انجام نشده");
  ok("شکست تست MongoDB → خروج غیرصفر و بدون restart");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ۵) SKIPِ ضروری ممنوع: نصب‌نشدنِ وابستگیِ تست MongoDB → توقف، بدون restart
{
  const dir = makeFixture({ withGit: true });
  const { status, restarts, output } = runScript(dir, { FAKE_MMS_INSTALL_FAIL: "1" });
  assert.notStrictEqual(status, 0, "نصب‌نشدنِ وابستگیِ تست MongoDB باید خروجِ غیرصفر بدهد");
  assert.strictEqual(restarts, 0, "بدون تستِ MongoDB هیچ restartی انجام نشده");
  assert.ok(output.includes("SKIP") === false || status !== 0, "SKIP به‌عنوان موفقیت گزارش نشده");
  ok("نصب‌نشدن وابستگی تست MongoDB → توقف صریح (SKIP مجاز نیست) و بدون restart");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ۶) شکست health check پس از restart، در مخزنِ تمیز → بازیابیِ کنترل‌شدهٔ نسخهٔ قبلی + خروجِ غیرصفر
{
  const dir = makeFixture({ withGit: true });
  // baseline(۱) + ۲ تلاشِ پس از restart = ۳ فراخوانِ ناموفق؛ سپس پاسخِ سالم برای بررسیِ پس از بازیابی
  const { status, restarts, output } = runScript(dir, { FAKE_HEALTH_FAIL_COUNT: "3" });
  assert.notStrictEqual(status, 0, "استقرارِ ناموفق باید خروجِ غیرصفر بدهد حتی با بازیابیِ موفق");
  assert.strictEqual(restarts, 2, `بازیابی: restartِ اول + restartِ بازیابی = ۲: ${restarts}`);
  assert.ok(output.includes("بازگشتِ کنترل‌شده به نسخهٔ قبلی"), "بازیابیِ کنترل‌شدهٔ نسخهٔ قبلی اجرا شده");
  assert.ok(output.includes("نسخهٔ قبلی با موفقیت بازیابی شد"), "سالم‌شدنِ پس از بازیابی گزارش شده");
  ok("شکست health check → بازیابی کنترل‌شده (restart دوم) و خروج غیرصفرِ استقرار");
  fs.rmSync(dir, { recursive: true, force: true });
}

// ۷) شکست health check در مسیرِ بدون git → بدون بازگشتِ خودکار؛ دستورالعملِ دستی + خروجِ غیرصفر
{
  const dir = makeFixture({ withGit: false });
  const { status, restarts, output } = runScript(dir, { FAKE_HEALTH_FAIL_COUNT: "99" });
  assert.notStrictEqual(status, 0, "شکست health check باید خروجِ غیرصفر بدهد");
  assert.strictEqual(restarts, 1, "بدون امکانِ بازگشتِ امن، فقط همان restartِ اول");
  assert.ok(output.includes("دستورالعملِ بازیابیِ دستی"), "دستورالعملِ بازیابیِ دستی چاپ شده");
  ok("شکست health check بدون بازگشتِ امن → توقف صریح با دستورالعمل بازیابی");
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\nApply-script isolation test passed — ${passed} سناریو.`);
console.log("APPLY-SCRIPT-TESTS: PASSED");
process.exit(0);
