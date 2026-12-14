#!/usr/bin/env bash
# اعمال به‌روزرسانی روی سرور — نسخهٔ «از طریق مخزن گیت»:
#   ۱) اصلاح خالی‌شدن سبد خرید در صفحهٔ ثبت سفارش (cart-sync v3) — با git pull از مخزن می‌آید
#   ۲) بنر اصلی جدید صفحهٔ نخست در دو سایز دقیق دسکتاپ (2.84:1) و موبایل (1.65:1) — با curl دانلود می‌شود
#   ۳) تغییر متن روی بنر: عنوان «iPhone Duo» → «Galaxy S26 Ultra» + اصلاح alt و aria-label
# پیش‌نیاز: ابتدا «git pull» زده شده باشد تا این اسکریپت و فایل‌های اصلاح سبد روی سرور باشند.
# این اسکریپت idempotent است؛ اجرای مکرر آن بی‌خطر است (هر اجرا فقط بخش‌های باقی‌مانده را اصلاح می‌کند).
# اجرا:  bash scripts/apply-banner-update.sh        (پیش‌فرض: ~/pixellife)
#        bash scripts/apply-banner-update.sh /مسیر/دیگر   (در صورت متفاوت‌بودن مسیر پروژه)
set -e
APP="${1:-$HOME/pixellife}"
cd "$APP"
BANNER_BASE="https://pixel-banner-udvi.zai-ai.site"

echo "== ۱) بررسی اینکه فایل‌های اصلاح سبد (cart-sync v3) از مخزن آمده‌اند =="
if grep -q "cart-sync.js?v=3" backend/middleware/authSessionScript.js; then
  echo "کارت سینک نسخهٔ ۳ روی سرور موجود است."
else
  echo "هشدار: نسخهٔ ۳ در backend/middleware/authSessionScript.js دیده نشد؛ احتمالاً git pull انجام نشده."
  echo "ابتدا اجرا کنید:  cd ~/pixellife && git pull"
  exit 1
fi

echo "== ۲) دانلود دو تصویر بنر جدید =="
curl -fsSL --retry 3 --retry-delay 2 "$BANNER_BASE/pixel-hero-desktop.webp" -o public/images/pixel-hero-desktop.webp
curl -fsSL --retry 3 --retry-delay 2 "$BANNER_BASE/pixel-hero-mobile.webp" -o public/images/pixel-hero-mobile.webp
echo "پس‌کپی: $(wc -c < public/images/pixel-hero-desktop.webp) بایت دسکتاپ، $(wc -c < public/images/pixel-hero-mobile.webp) بایت موبایل"

echo "== ۳) تأیید سلامت تصاویر (sha256) =="
echo "c753317053fe405507afc917a26ad9e0ab71d79f3ddfda1d3be557dd91501734  public/images/pixel-hero-desktop.webp" | sha256sum -c -
echo "a40435d37916a7ac8bec67c26f53a0743f749806738c6b19182a6e4b58de1170  public/images/pixel-hero-mobile.webp" | sha256sum -c -

echo "== ۴) به‌روزرسانی تصویر و متن‌های بنر در views/index.html =="
cp views/index.html "/tmp/index.html.backup-$(date +%s)"
# ارجاع تصاویر → بنر جدید
sed -i 's#/images/iphone-duo-hero-mobile\.webp#/images/pixel-hero-mobile.webp#g' views/index.html
sed -i 's#/images/iphone-duo-hero-desktop\.webp#/images/pixel-hero-desktop.webp#g' views/index.html
# عنوان بزرگ روی بنر: iPhone Duo → Galaxy S26 Ultra
sed -i 's#<strong>iPhone Duo</strong>#<strong>Galaxy S26 Ultra</strong>#g' views/index.html
sed -i 's#بنر روشن iPhone Duo#بنر اصلی گوشی#g' views/index.html
# aria-label دکمهٔ اسلاید
sed -i 's#مشاهده محصولات آیفون Duo#مشاهده محصولات موبایل#g' views/index.html
# alt تصویر — مطابق گوشی روی بنر جدید
# دو حالت: نسخهٔ قبلی اسکریپت متن alt را به جملهٔ عمومی تغییر داده بود؛ هر دو حالت پوشش داده می‌شود
sed -i 's#آیفون Duo؛ نسل تازه‌ای از تجربهٔ اپل#گلکسی S26 اولترا؛ تجربهٔ تازهٔ پرچمدار سامسونگ#g' views/index.html
sed -i 's#گوشی هوشمند پرچمدار؛ تجربهٔ تازهٔ عکاسی در پیکسل لایف#گلکسی S26 اولترا؛ تجربهٔ تازهٔ پرچمدار سامسونگ#g' views/index.html
sed -i 's#<!-- اسلاید اول: آیفون Duo -->#<!-- اسلاید اول: بنر اصلی گوشی -->#' views/index.html
echo "تعداد ارجاع‌های تصویر جدید (باید ۴ باشد): $(grep -c 'pixel-hero' views/index.html)"
if grep -qE 'iPhone Duo|آیفون Duo' views/index.html; then
  echo "هشدار: هنوز متنی با نام iPhone Duo در index.html باقی مانده — دستی بررسی کنید:"
  grep -nE 'iPhone Duo|آیفون Duo' views/index.html
else
  echo "نام iPhone Duo به‌طور کامل از متن‌ها حذف شد."
fi

echo "== ۵) تست هم‌گام‌سازی سبد خرید =="
node tests/cart-sync.test.js

echo "== ۶) اجرای مجدد سایت =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
  pm2 status
else
  echo "pm2 در این محیط یافت نشد — روی سرور دستی اجرا کنید: pm2 restart pixellife --update-env"
fi

echo "== تمام: سایت با هر دو تغییر بالا آمد =="
