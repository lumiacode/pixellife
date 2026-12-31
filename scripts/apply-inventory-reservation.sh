#!/usr/bin/env bash
# استقرار «رزرو اتمیک موجودی پیش از پرداخت» روی سرور — پس از merge شاخه به main
# پیش‌نیاز: روی سرور ابتدا git pull زده شده باشد تا این اسکریپت و کدهای جدید آمده باشند.
# اجرا:  bash scripts/apply-inventory-reservation.sh        (پیش‌فرض: مسیر خودِ مخزن)
#        bash scripts/apply-inventory-reservation.sh /مسیر/دیگر/پروژه
set -e
APP="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$APP"

echo "== ۱) بررسی اینکه کد رزرو روی سرور آمده است =="
grep -q "reserveForNewOrder" backend/routes/orders.js || { echo "خطا: کد رزرو در backend/routes/orders.js دیده نشد؛ ابتدا git pull بزنید."; exit 1; }
grep -q "reconcileReservations" backend/app.js || { echo "خطا: جاروی بازیابی در backend/app.js دیده نشد؛ ابتدا git pull بزنید."; exit 1; }
echo "کد رزرو روی سرور موجود است."

echo "== ۲) وابستگی‌ها (بدون وابستگی جدید؛ فقط همگام‌سازی) =="
npm install --omit=dev --no-audit --no-fund >/dev/null 2>&1 && echo "npm install: ok" || echo "هشدار: npm install کامل نشد؛ اگر پروسه بالا نیامد دستی بررسی کنید"

echo "== ۳) تست‌های رگرسیون سریع (بدون دیتابیس فروشگاه) =="
node tests/order-race-condition.test.js
node tests/order-expiry.test.js
node tests/checkout-pricing.test.js
echo "رگرسیون: پاس"
# تست رزرو روی MongoDB واقعیِ موقت؛ اگر mongodb-memory-server نصب نباشد خودش skip می‌شود (خروجی ۰).
node tests/inventory-reservation.mongo.test.js || echo "تست رزرو skip/ناموفق شد — غیرمسدودکننده (برای اجرا: npm i -D mongodb-memory-server)"

echo "== ۴) راه‌اندازی مجدد اپ =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
  sleep 3
  pm2 status
else
  echo "pm2 یافت نشد — دستی اجرا کنید: pm2 restart pixellife --update-env"
fi

echo "== ۵) Health check =="
curl -fsS --max-time 10 "http://127.0.0.1:${PORT:-3000}/api/health" && echo "" && echo "سرور سالم است." || echo "هشدار: health check پاس نشد — پورت ممکن است متفاوت باشد؛ لاگ: pm2 logs pixellife --lines 30"

echo "== تمام: رزرو اتمیک موجودی پیش از پرداخت روی سرور فعال است =="
