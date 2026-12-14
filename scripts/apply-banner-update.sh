#!/usr/bin/env bash
# اعمال به‌روزرسانی روی سرور — نسخهٔ «از طریق مخزن گیت»:
#   ۱) اصلاح خالی‌شدن سبد خرید در صفحهٔ ثبت سفارش (cart-sync v3) — با git pull از مخزن می‌آید
#   ۲) بنر اصلی جدید صفحهٔ نخست (Galaxy S26 Ultra) در دو سایز دقیق دسکتاپ (2.84:1) و موبایل (1.65:1)
#   ۳) تغییر متن اسلاید اول به Galaxy S26 Ultra + اصلاح alt و aria-label
#   ۴) بازگردانی بنر iPhone Duo به‌عنوان اسلاید جداگانه در چرخهٔ اسلایدر (همان تصویر و متن‌های قبلی)
# پیش‌نیاز: ابتدا «git pull» زده شده باشد تا این اسکریپت و فایل‌ها روی سرور باشند.
# این اسکریپت idempotent است؛ اجرای مکرر آن بی‌خطر است.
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

echo "== ۴) به‌روزرسانی تصویر و متن‌های اسلاید اول در views/index.html =="
cp views/index.html "/tmp/index.html.backup-$(date +%s)"
# گارد: اگر اسلاید بازگردانی‌شدهٔ iPhone Duo وجود داشته باشد یعنی تبدیل قبلاً انجام شده
# و اجرای دوبارهٔ جابه‌جایی‌ها متن همان اسلاید را خراب می‌کند؛ پس فقط بار اول اجرا می‌شوند.
if ! grep -q 'اسلاید بنر iPhone Duo' views/index.html; then
  # ارجاع تصاویر → بنر جدید
  sed -i 's#/images/iphone-duo-hero-mobile\.webp#/images/pixel-hero-mobile.webp#g' views/index.html
  sed -i 's#/images/iphone-duo-hero-desktop\.webp#/images/pixel-hero-desktop.webp#g' views/index.html
  # عنوان بزرگ روی بنر: iPhone Duo → Galaxy S26 Ultra
  sed -i 's#<strong>iPhone Duo</strong>#<strong>Galaxy S26 Ultra</strong>#g' views/index.html
  sed -i 's#بنر روشن iPhone Duo#بنر اصلی گوشی#g' views/index.html
  # aria-label دکمهٔ اسلاید
  sed -i 's#مشاهده محصولات آیفون Duo#مشاهده محصولات موبایل#g' views/index.html
  # alt تصویر — مطابق گوشی روی بنر جدید (هر دو حالت: متن اصلی یا جملهٔ عمومی نسخهٔ قبلی)
  sed -i 's#آیفون Duo؛ نسل تازه‌ای از تجربهٔ اپل#گلکسی S26 اولترا؛ تجربهٔ تازهٔ پرچمدار سامسونگ#g' views/index.html
  sed -i 's#گوشی هوشمند پرچمدار؛ تجربهٔ تازهٔ عکاسی در پیکسل لایف#گلکسی S26 اولترا؛ تجربهٔ تازهٔ پرچمدار سامسونگ#g' views/index.html
  sed -i 's#<!-- اسلاید اول: آیفون Duo -->#<!-- اسلاید اول: بنر اصلی گوشی -->#' views/index.html
  echo "تبدیل اسلاید اول به Galaxy S26 Ultra انجام شد."
else
  echo "تبدیل قبلاً انجام شده است — رد شد (برای حفظ اسلاید بازگردانی‌شدهٔ iPhone Duo)."
fi

echo "== ۵) بازگردانی بنر iPhone Duo به‌عنوان اسلاید جداگانه =="
if grep -q '/images/iphone-duo-hero-desktop\.webp' views/index.html; then
  echo "اسلاید iPhone Duo از قبل موجود است."
elif [ -f public/images/iphone-duo-hero-desktop.webp ] && [ -f public/images/iphone-duo-hero-mobile.webp ]; then
  cat > /tmp/duo-slide-restore.html <<'DUOSLIDE'
            <!-- اسلاید بنر iPhone Duo -->
            <a class="hero-slide iphone-duo-hero" href="/mobiles" aria-label="مشاهده محصولات آیفون Duo">
              <picture>
                <source media="(max-width: 768px)" srcset="/images/iphone-duo-hero-mobile.webp" />
                <img src="/images/iphone-duo-hero-desktop.webp" alt="آیفون Duo؛ نسل تازه‌ای از تجربهٔ اپل" decoding="async">
              </picture>
              <span class="iphone-duo-copy">
                <strong>iPhone Duo</strong>
                <span>یک تجربهٔ تازه، در یک فرم متفاوت</span>
                <b>مشاهده محصولات <i class="ti ti-arrow-left"></i></b>
              </span>
            </a>
DUOSLIDE
  # درج پیش از اسلاید آبشار (لنگر یکتا: خط <a class="hero-slide iphone-waterfall-hero">)
  awk '
    BEGIN { while ((getline l < "/tmp/duo-slide-restore.html") > 0) blk = blk l ORS }
    index($0, "class=\"hero-slide iphone-waterfall-hero\"") > 0 { printf "%s", blk }
    { print }
  ' views/index.html > /tmp/index.html.new && mv /tmp/index.html.new views/index.html
  rm -f /tmp/duo-slide-restore.html
  if grep -q '/images/iphone-duo-hero-desktop\.webp' views/index.html; then
    echo "اسلاید iPhone Duo با موفقیت بازگردانی شد (بعد از اسلاید Galaxy S26 Ultra)."
  else
    echo "هشدار: درج اسلاید انجام نشد (لنگر اسلاید آبشار یافت نشد) — دستی بررسی کنید."
  fi
else
  echo "هشدار: فایل‌های تصویر iPhone Duo در public/images نیستند؛ git pull را بررسی کنید."
fi

echo "== ۶) وضعیت نهایی بنرها =="
echo "تعداد اسلایدهای بنر اصلی (باید ۵ باشد): $(grep -c 'class="hero-slide ' views/index.html)"
echo "ارجاع‌های تصویر Galaxy S26 Ultra (باید ۴ باشد): $(grep -c 'pixel-hero' views/index.html)"
echo "ارجاع تصویر iPhone Duo (باید ۱ باشد): $(grep -c '/images/iphone-duo-hero-desktop\.webp' views/index.html)"

echo "== ۷) تست هم‌گام‌سازی سبد خرید =="
node tests/cart-sync.test.js

echo "== ۸) اجرای مجدد سایت =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
  pm2 status
else
  echo "pm2 در این محیط یافت نشد — روی سرور دستی اجرا کنید: pm2 restart pixellife --update-env"
fi

echo "== تمام: اسلاید اول Galaxy S26 Ultra + اسلاید دوم iPhone Duo (بازگردانی‌شده) =="
