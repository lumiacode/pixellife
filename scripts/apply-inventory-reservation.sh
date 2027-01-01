#!/usr/bin/env bash
# استقرار «رزرو اتمیک موجودی پیش از پرداخت» روی سرور — پس از merge شاخه به main
#
# این اسکریپت Fail-Closed است:
#   • شکست هر مرحله (حضور کد، npm install، تست‌های ضروری، health check) اجرا را با کد غیرصفر متوقف می‌کند.
#   • هیچ تستی با || echo مخفی نمی‌شود؛ هیچ SKIPِ ضروری اجازهٔ عبور ندارد.
#   • تا زمانی که همهٔ تست‌ها سبز نشده‌اند PM2 restart نمی‌شود.
#   • پس از restart، health check چندبار تکرار می‌شود؛ در شکست، در صورت امن‌بودن، نسخهٔ قبلی
#     به‌صورت کنترل‌شده بازیابی می‌شود وگرنه اسکریپت با دستورالعمل بازیابی متوقف می‌گردد.
#   • تست‌های MongoDB روی mongodb-memory-server (دیتابیس موقت در حافظه) اجرا می‌شوند؛
#     هرگز به دیتابیس واقعی فروشگاه وصل نمی‌شوند.
#   • وابستگیِ تست فقط به‌صورت «موقت و بیرون از پروژه» نصب می‌شود؛ package.json و node_modules
#     برنامهٔ Production دست‌نخورده می‌مانند (production فقط dependencyهای خودش را نصب می‌کند).
#
# پیش‌نیاز: روی سرور ابتدا git pull زده شده باشد تا این اسکریپت و کدهای جدید آمده باشند.
# اجرا:  bash scripts/apply-inventory-reservation.sh        (پیش‌فرض: مسیر خودِ مخزن)
#        bash scripts/apply-inventory-reservation.sh /مسیر/دیگر/پروژه
# متغیرهای اختیاری:  PORT (پورت سلامت؛ پیش‌فرض ۳۰۰۰)  PM2_APP (نام پروسه؛ پیش‌فرض pixellife)
#                    HEALTH_URL (آدرس سلامت؛ پیش‌فرض http://127.0.0.1:$PORT/api/health)
#                    HEALTH_TRIES / HEALTH_INTERVAL (تعداد و فاصلهٔ بررسیِ پس از restart)
set -Eeuo pipefail
export LC_ALL=C.UTF-8

APP="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
APP="$(cd "$APP" && pwd)"
cd "$APP"

PM2_APP="${PM2_APP:-pixellife}"
PORT="${PORT:-3000}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${PORT}/api/health}"
HEALTH_TRIES="${HEALTH_TRIES:-10}"
HEALTH_INTERVAL="${HEALTH_INTERVAL:-3}"
MMS_VERSION="${MMS_VERSION:-12.1.0}" # نسخهٔ پین‌شدهٔ وابستگیِ تست (فقط نصبِ موقتِ بیرون از پروژه)

step() { echo; echo "== $* =="; }
die()  { echo; echo "خطا: $*" >&2; exit 1; }
trap 'echo "خطا: اجرای اسکریپت در خط $LINENO شکست خورد (exit=$?). هیچ تغییر منتشرنشده‌ای بررسی نشده باقی می‌ماند." >&2' ERR

# بررسی واقعیِ پاسخِ سلامت: پاسخ باید JSON معتبر با success:true باشد (نه فقط کد ۲۰۰).
health_ok() {
  local payload
  payload="$(curl -fsS --max-time 10 "$HEALTH_URL" 2>/dev/null)" || return 1
  node -e '
    let raw = "";
    process.stdin.on("data", (chunk) => { raw += chunk; });
    process.stdin.on("end", () => {
      try {
        const json = JSON.parse(raw);
        process.exit(json && json.success === true ? 0 : 1);
      } catch (_) { process.exit(1); }
    });
  ' <<<"$payload"
}

# ─── ۱) حضور کد رزرو ────────────────────────────────────────────────────────────
step "۱) بررسی اینکه کد رزرو روی سرور آمده است"
grep -q "reserveForNewOrder" backend/routes/orders.js || die "کد رزرو در backend/routes/orders.js دیده نشد؛ ابتدا git pull بزنید."
grep -q "reconcileReservations" backend/app.js || die "جاروی بازیابی در backend/app.js دیده نشد؛ ابتدا git pull بزنید."
test -f tests/inventory-reservation.mongo.test.js || die "فایل تست tests/inventory-reservation.mongo.test.js پیدا نشد."
test -f tests/inventory-reservation-hardening.mongo.test.js || die "فایل تست tests/inventory-reservation-hardening.mongo.test.js پیدا نشد."
test -f package.json || die "package.json پیدا نشد؛ مسیر پروژه درست نیست."
echo "کد رزرو و فایل‌های تست روی سرور موجود است."

# ─── ۲) وابستگی‌های Production (شکست = توقف؛ بدون نصب devDependencies) ──────
step "۲) نصب وابستگی‌های Production (--omit=dev؛ شکست = توقف)"
npm install --omit=dev --no-audit --no-fund
echo "npm install موفق بود."

# ─── ۳) تست‌های ضروری سریع (بدون دیتابیس؛ شکست هرکدام = توقفِ بدون restart) ──
step "۳) تست‌های ضروری سریع (رگرسیون بدون دیتابیس فروشگاه)"
node tests/order-race-condition.test.js
node tests/order-expiry.test.js
node tests/checkout-pricing.test.js
echo "تست‌های سریع: PASS"

# ─── ۴) تست‌های MongoDB روی دیتابیس موقتِ ایزوله (شکست/SKIP = توقف) ──────────
step "۴) تست‌های رزرو روی MongoDB واقعیِ موقت (ایزوله؛ هرگز دیتابیس فروشگاه)"
if node -e "require.resolve('mongodb-memory-server')" >/dev/null 2>&1; then
  echo "وابستگیِ تست mongodb-memory-server از قبل در دسترس است."
else
  echo "وابستگیِ تست در دسترس نیست؛ نصبِ «موقت» در مسیر جدا از پروژه (نسخهٔ ${MMS_VERSION})..."
  TEST_DEPS_DIR="$(mktemp -d /tmp/pixellife-test-deps.XXXXXX)"
  if ! npm install --prefix "$TEST_DEPS_DIR" --no-audit --no-fund "mongodb-memory-server@${MMS_VERSION}" >/dev/null 2>&1; then
    rm -rf "$TEST_DEPS_DIR"
    die "نصبِ موقتِ mongodb-memory-server ناموفق بود. تست‌های MongoDB ضروری‌اند و SKIPشان مجاز نیست؛ با دسترسی اینترنت دوباره تلاش کنید یا بسته را از پیش دانلود کنید."
  fi
  export NODE_PATH="${TEST_DEPS_DIR}/node_modules${NODE_PATH:+:${NODE_PATH}}"
  echo "وابستگیِ تست به‌صورت موقت در ${TEST_DEPS_DIR} آماده شد (بیرون از node_modules پروژه)."
fi
node tests/inventory-reservation.mongo.test.js
node tests/inventory-reservation-hardening.mongo.test.js
echo "تست‌های رزرو (استندالون + replica set): PASS"

# ─── ۵) ثبتِ وضعیتِ پیش از restart و روشِ بازگشت ─────────────────────────────
step "۵) وضعیتِ فعلی برنامه و روشِ بازگشت"
PREV_COMMIT="$(git rev-parse HEAD 2>/dev/null || echo "")"
if [ -n "$PREV_COMMIT" ]; then
  echo "کامیتِ فعلی (نقطهٔ بازگشت): $PREV_COMMIT"
  if git diff --quiet && git diff --cached --quiet; then
    GIT_CLEAN=1
    echo "درختِ git تمیز است؛ بازگشتِ خودکارِ کنترل‌شده در صورت نیاز ممکن است (git reset --hard)."
  else
    GIT_CLEAN=0
    echo "هشدار: تغییراتِ محلیِ commitنشده در مخزن وجود دارد؛ بازگشتِ خودکار انجام نخواهد شد و دستورالعملِ دستی داده می‌شود."
  fi
else
  GIT_CLEAN=0
  echo "هشدار: این مسیر مخزن git نیست؛ بازگشتِ خودکار ممکن نیست (فقط دستورالعملِ دستی)."
fi
if command -v pm2 >/dev/null 2>&1; then
  export PM2_APP_NAME="$PM2_APP"
  PREV_PM2_STATUS="$(pm2 jlist 2>/dev/null | node -e '
    let raw = ""; process.stdin.on("data", (c) => { raw += c; }); process.stdin.on("end", () => {
      try {
        const list = JSON.parse(raw || "[]");
        const app = (list || []).find((p) => p && p.name === process.env.PM2_APP_NAME);
        if (!app) { process.exit(2); }
        console.log(app.pm2_env && app.pm2_env.status ? app.pm2_env.status : "unknown");
      } catch (_) { process.exit(3); }
    });' 2>/dev/null)" || PREV_PM2_STATUS="unknown"
  echo "وضعیتِ فعلی pm2/$PM2_APP: ${PREV_PM2_STATUS:-unknown}"
else
  echo "هشدار: pm2 در PATH نیست."
fi
if health_ok; then
  echo "Health checkِ پیش از استقرار: سالم (baseline)."
else
  echo "هشدار: برنامه در وضعیتِ فعلی سالم پاسخ نمی‌دهد ($HEALTH_URL). ادامه می‌دهیم؛ اگر پس از استقرار هم سالم نشد، بازگشت/توقف رخ می‌دهد."
fi
echo "روشِ بازگشتِ دستی در هر لحظه: git reset --hard ${PREV_COMMIT:-<کامیتِ قبلی>} && npm install --omit=dev && pm2 restart $PM2_APP --update-env"

# ─── ۶) restart فقط پس از سبز بودن همهٔ تست‌ها ───────────────────────────────
step "۶) راه‌اندازی مجدد اپ (فقط یک‌بار و فقط پس از موفقیتِ کامل تست‌ها)"
if ! command -v pm2 >/dev/null 2>&1; then
  die "pm2 یافت نشد؛ restart انجام نشد. اپ را دستی بالا بیاورید و health check را کنترل کنید، سپس این اسکریپت را دوباره اجرا کنید."
fi
pm2 restart "$PM2_APP" --update-env

# ─── ۷) health check تکراری پس از restart ────────────────────────────────────────────
step "۷) Health check پس از restart (${HEALTH_TRIES} تلاش با فاصلهٔ ${HEALTH_INTERVAL} ثانیه)"
healthy=0
for attempt in $(seq 1 "$HEALTH_TRIES"); do
  if health_ok; then
    healthy=1
    echo "سلامت در تلاشِ ${attempt}/${HEALTH_TRIES}: پاسخ معتبر success:true"
    break
  fi
  echo "تلاشِ ${attempt}/${HEALTH_TRIES}: پاسخ نامعتبر/ناموفق..."
  if [ "$attempt" -lt "$HEALTH_TRIES" ]; then sleep "$HEALTH_INTERVAL"; fi
done

if [ "$healthy" -ne 1 ]; then
  echo
  echo "خطا: برنامه پس از restart سالم نشد (health check همهٔ تلاش‌ها را رد کرد)."
  if [ "$GIT_CLEAN" -eq 1 ] && [ -n "$PREV_COMMIT" ]; then
    echo "بازگشتِ کنترل‌شده به نسخهٔ قبلی (${PREV_COMMIT}) آغاز می‌شود..."
    if git reset --hard "$PREV_COMMIT" && npm install --omit=dev --no-audit --no-fund && pm2 restart "$PM2_APP" --update-env; then
      rollback_ok=0
      for attempt in $(seq 1 "$HEALTH_TRIES"); do
        if health_ok; then rollback_ok=1; break; fi
        [ "$attempt" -lt "$HEALTH_TRIES" ] && sleep "$HEALTH_INTERVAL"
      done
      if [ "$rollback_ok" -eq 1 ]; then
        echo "نسخهٔ قبلی با موفقیت بازیابی شد و برنامه سالم است؛ اما استقرارِ نسخهٔ جدید ناموفق بود."
        echo "پیگیری: لاگ‌ها را بررسی کنید: pm2 logs $PM2_APP --lines 50"
        exit 1
      fi
      echo "خطا: حتی پس از بازگشت، برنامه سالم نشد؛ وضعیت نیازمند بررسیِ فوریِ دستی است."
      echo "دستورالعمل: pm2 logs $PM2_APP --lines 100 ؛ pm2 status ؛ بررسیِ پورت/دیتابیس؛ در صورت نیاز: pm2 delete $PM2_APP && pm2 start ecosystem.config.js"
      exit 1
    fi
    echo "خطا: بازگشتِ خودکار ناموفق بود."
  fi
  echo "بازگشتِ خودکار امن نیست (تغییراتِ محلی یا مخزنِ غیر-git). دستورالعملِ بازیابیِ دستی:"
  echo "  ۱) pm2 logs $PM2_APP --lines 100   — علتِ خروج"
  echo "  ۲) git status                       — تغییراتِ محلی را commit/stash کنید"
  echo "  ۳) git reset --hard ${PREV_COMMIT:-<کامیتِ قبلی>} && npm install --omit=dev"
  echo "  ۴) pm2 restart $PM2_APP --update-env && curl -fsS $HEALTH_URL"
  exit 1
fi

pm2 status
step "تمام: رزرو اتمیک موجودی پیش از پرداخت روی سرور فعال است — همهٔ تست‌ها PASS و health check سبز"
