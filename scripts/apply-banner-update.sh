#!/usr/bin/env bash
# اعمال به‌روزرسانی روی سرور — نسخهٔ «از طریق مخزن گیت»:
#   ۱) اصلاح خالی‌شدن سبد خرید در صفحهٔ ثبت سفارش (cart-sync v3) — با git pull از مخزن می‌آید
#   ۲) بنر اصلی جدید صفحهٔ نخست (Galaxy S26 Ultra) در دو سایز دقیق دسکتاپ (2.84:1) و موبایل (1.65:1)
#   ۳) تغییر متن اسلاید اول به Galaxy S26 Ultra + اصلاح alt و aria-label
#   ۴) بازگردانی بنر iPhone Duo به‌عنوان اسلاید جداگانه در چرخهٔ اسلایدر (همان تصویر و متن‌های قبلی)
#   ۵) کوچک‌کردن و جابه‌جایی متن اسلاید Galaxy S26 Ultra به کارت سفید کوچک، خارج از تصویر گوشی
#      (واکنش‌گرا با clamp، مشابه سبک متن بنرهای دیگر؛ فقط اسلاید اول، بدون تغییر اسلاید Duo)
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

echo "== ۶) اصلاح جای و اندازهٔ متن اسلاید Galaxy S26 Ultra (خارج از تصویر گوشی) =="
# ۶-الف) برچسب یکتا فقط برای اسلاید اول (S26)؛ اسلاید بازگردانی‌شدهٔ iPhone Duo دست‌نخورده می‌ماند.
if grep -q 'class="hero-slide iphone-duo-hero s26-hero"' views/index.html; then
  echo "برچسب s26-hero از قبل موجود است."
else
  sed -i 's#<a class="hero-slide iphone-duo-hero" href="/mobiles" aria-label="مشاهده محصولات موبایل">#<a class="hero-slide iphone-duo-hero s26-hero" href="/mobiles" aria-label="مشاهده محصولات موبایل">#' views/index.html
  if grep -q 'class="hero-slide iphone-duo-hero s26-hero"' views/index.html; then
    echo "برچسب s26-hero به اسلاید اول اضافه شد."
  else
    echo "هشدار: تگ اسلاید Galaxy S26 Ultra یافت نشد؛ اصلاح متن اعمال نشد — دستی بررسی کنید."
  fi
fi
# ۶-ب) استایل اختصاصی: عنوان کوچک‌تر با clamp (واکنش‌گرا مثل بنرهای دیگر)؛
#      دسکتاپ: همان سمت چپ روی آسمان ولی ریزتر — موبایل: کارت سفید کوچک عموداً وسط،
#      حداکثر ۴۴٪ عرض (کاملاً بیرون از تصویر گوشی که از ۴۷٪ عرض شروع می‌شود).
if grep -q 'id="s26-hero-style"' views/index.html; then
  echo "استایل s26-hero از قبل موجود است."
else
  cat > /tmp/s26-style.html <<'S26CSS'
    <!-- استایل اختصاصی اسلاید Galaxy S26 Ultra — متن کوچک، واکنش‌گرا و خارج از تصویر گوشی -->
    <style id="s26-hero-style">
      .s26-hero .iphone-duo-copy {
        top: 50%;
        left: clamp(28px, 6vw, 96px);
        gap: 8px;
      }
      .s26-hero .iphone-duo-copy strong {
        font-size: clamp(22px, 2.4vw, 34px);
        letter-spacing: -.02em;
      }
      .s26-hero .iphone-duo-copy > span {
        font-size: clamp(12px, 1vw, 15px);
      }
      .s26-hero .iphone-duo-copy b {
        margin-top: 4px;
        padding: 7px 13px;
        font-size: 12px;
      }
      @media (max-width: 768px) {
        .s26-hero .iphone-duo-copy {
          box-sizing: border-box;
          top: 50%;
          left: 10px;
          transform: translateY(-50%);
          max-width: 44%;
          padding: 9px 11px;
          gap: 3px;
          border: 1px solid rgba(255, 255, 255, .6);
          border-radius: 12px;
          background: rgba(255, 255, 255, .85);
          box-shadow: 0 5px 16px rgba(40, 60, 100, .15);
        }
        .s26-hero .iphone-duo-copy strong { font-size: clamp(14px, 4.2vw, 17px); }
        .s26-hero .iphone-duo-copy > span { font-size: 10.5px; line-height: 1.5; }
        .s26-hero .iphone-duo-copy b { margin-top: 3px; padding: 5px 9px; font-size: 9.5px; }
      }
    </style>
S26CSS
  awk '
    BEGIN { while ((getline l < "/tmp/s26-style.html") > 0) blk = blk l ORS }
    index($0, "</head>") > 0 { printf "%s", blk }
    { print }
  ' views/index.html > /tmp/index.html.new && mv /tmp/index.html.new views/index.html
  rm -f /tmp/s26-style.html
  if grep -q 'id="s26-hero-style"' views/index.html; then
    echo "استایل s26-hero درج شد (متن کوچک‌تر و خارج از تصویر گوشی)."
  else
    echo "هشدار: درج استایل انجام نشد — دستی بررسی کنید."
  fi
fi

echo "== ۷) وضعیت نهایی بنرها =="
echo "تعداد اسلایدهای بنر اصلی (باید ۵ باشد): $(grep -c 'class="hero-slide ' views/index.html)"
echo "ارجاع‌های تصویر Galaxy S26 Ultra (باید ۴ باشد): $(grep -c 'pixel-hero' views/index.html)"
echo "ارجاع تصویر iPhone Duo (باید ۱ باشد): $(grep -c '/images/iphone-duo-hero-desktop\.webp' views/index.html)"
echo "برچسب s26-hero روی اسلاید اول (باید ۱ باشد): $(grep -c 'class="hero-slide iphone-duo-hero s26-hero"' views/index.html)"
echo "بلوک استایل s26-hero (باید ۱ باشد): $(grep -c 'id="s26-hero-style"' views/index.html)"

echo "== ۸) تست هم‌گام‌سازی سبد خرید =="
node tests/cart-sync.test.js

echo "== ۹) اجرای مجدد سایت =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
  pm2 status
else
  echo "pm2 در این محیط یافت نشد — روی سرور دستی اجرا کنید: pm2 restart pixellife --update-env"
fi

echo "== تمام: اسلاید اول Galaxy S26 Ultra (متن کوچک، خارج از تصویر گوشی) + اسلاید دوم iPhone Duo =="
