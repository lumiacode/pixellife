#!/usr/bin/env bash
# بنر یلدا صفحهٔ اصلی — نسخهٔ ۵ (تصحیح سایز دسکتاپ):
#   تصویر دسکتاپ جدید 1920×768 (نسبت ۲.۵:۱) جایگزین 1920×600 می‌شود تا در اسلایدرِ دسکتاپ
#   (که هر اسلایدش ~۲.۵:۱ است) بدون بریده‌شدن از چپ و راست نمایش داده شود — مثل بقیهٔ بنرها.
#   ۱) دانلود تصاویر بنر (دسکتاپ 1920×768 و موبایل 1080×654) با تأیید sha256
#   ۲) مهاجرت خودکار ارجاع‌های 1920x600 → 1920x768 در views/index.html + درج اسلاید/استایل برای نصب تازه
#   ۳) کامنت‌کردن ASSET_REVISION پین‌شده در .env (اگر باشد)
#   ۴) راه‌اندازی مجدد pm2 و خودتأییدی از روی HTML زندهٔ سایت
# اجرا:  cd ~/pixellife && git checkout -- . 2>/dev/null ; git pull --ff-only && bash scripts/apply-yalda-banner.sh
# این اسکریپت idempotent است؛ اجرای مکرر آن بی‌خطر است.
set -u
APP="${1:-$HOME/pixellife}"
cd "$APP" || { echo "خطا: پوشهٔ پروژه $APP یافت نشد."; exit 1; }
BANNER_BASE="https://pixellife-banner-5tw4.zai-ai.site"
DESKTOP_V2="pixellife-yalda-desktop-1920x768.webp"
FAIL=0

echo "== ۱) تصاویر بنر یلدا =="
mkdir -p public/images
fetch_image() {
  url="$1"; out="$2"; expected="$3"
  if [ -f "$out" ] && echo "$expected  $out" | sha256sum -c - >/dev/null 2>&1; then
    echo "  موجود و سالم: $out"
    return 0
  fi
  if curl -fsSL --retry 2 --retry-delay 2 --max-time 60 "$url" -o "$out" 2>/dev/null && echo "$expected  $out" | sha256sum -c - >/dev/null 2>&1; then
    echo "  دانلود شد: $out ($(wc -c < "$out") بایت)"
  else
    rm -f "$out"
    echo "  ✗ دانلود نشد: $url"
    return 1
  fi
}
fetch_image "$BANNER_BASE/$DESKTOP_V2" \
  "public/images/$DESKTOP_V2" \
  86d6001986aeedc41ebb47ec7a7ca06a534840393d823320178d6335a3f5c0de || FAIL=1
fetch_image "$BANNER_BASE/pixellife-yalda-mobile-1080x654.webp" \
  public/images/pixellife-yalda-mobile-1080x654.webp \
  6ef7bf46db4bd14e1ae2d22bf6a49533ab102c077a7add3406e3f95c75b78bb6 || FAIL=1
[ "$FAIL" = 1 ] && echo "  هشدار: تصاویر ناقص‌اند؛ HTML به‌هرحال وصله می‌شود اما بنر تا رفع دانلود تصویر نشان داده نمی‌شود."

echo "== ۲) مهاجرت ارجاع‌های دسکتاپ قدیمی (1920x600 → 1920x768) =="
if [ ! -f views/index.html ]; then
  echo "خطا: views/index.html یافت نشد."; exit 1
fi
OLD_REFS=$(grep -c 'pixellife-yalda-desktop-1920x600' views/index.html || true)
if [ "$OLD_REFS" -gt 0 ]; then
  sed -i 's/pixellife-yalda-desktop-1920x600\.webp/pixellife-yalda-desktop-1920x768.webp/g' views/index.html
  echo "  $OLD_REFS ارجاع به‌روزرسانی شد."
else
  echo "  ارجاع قدیمی وجود ندارد."
fi

echo "== ۳) درج اسلاید یلدا در views/index.html (فقط برای نصب تازه) =="
if grep -q 'pixellife-yalda-desktop' views/index.html; then
  echo "  اسلاید یلدا از قبل موجود است."
else
  cp views/index.html "/tmp/index.html.backup-yalda-$(date +%s)"
  cat > /tmp/yalda-slide.html <<'YSLIDE'
            <!-- اسلاید اول: بنر یلدا؛ تصویر اختصاصی برای موبایل و دسکتاپ -->
            <a class="hero-slide yalda-hero" href="#featuredProductsGrid" aria-label="پیشنهادهای یلدا در پیکسل لایف">
              <picture>
                <source media="(max-width: 768px)" srcset="/images/pixellife-yalda-mobile-1080x654.webp" />
                <img src="/images/pixellife-yalda-desktop-1920x768.webp" alt="بنر یلدا؛ فروشگاه اینترنتی پیکسل لایف" fetchpriority="high" decoding="async">
              </picture>
            </a>

YSLIDE
  awk '
    BEGIN { while ((getline l < "/tmp/yalda-slide.html") > 0) blk = blk l ORS }
    index($0, "class=\"hero-slider-track\"") > 0 { print; printf "%s", blk; next }
    { print }
  ' views/index.html > /tmp/index.html.yalda && mv /tmp/index.html.yalda views/index.html
  rm -f /tmp/yalda-slide.html
  grep -q 'pixellife-yalda-desktop' views/index.html && echo "  اسلاید یلدا درج شد (اسلاید اول)." || { echo "  ✗ درج اسلاید انجام نشد."; FAIL=1; }
fi

echo "== ۴) استایل اختصاصی اسلاید یلدا =="
if grep -q 'id="yalda-hero-style"' views/index.html; then
  echo "  استایل از قبل موجود است."
else
  cat > /tmp/yalda-style.html <<'YCSS'
    <!-- استایل اسلاید بنر یلدا — تصویر تمام‌عرض داخل اسلایدر (مثل بنر فروشگاه) -->
    <style id="yalda-hero-style">
      .hero-slide.yalda-hero { display: block; padding: 0; overflow: hidden; }
      .yalda-hero picture,
      .yalda-hero picture img { display: block; width: 100%; height: 100%; }
      .yalda-hero picture img { object-fit: cover; object-position: center; }
    </style>
YCSS
  awk '
    BEGIN { while ((getline l < "/tmp/yalda-style.html") > 0) blk = blk l ORS }
    index($0, "</head>") > 0 { printf "%s", blk }
    { print }
  ' views/index.html > /tmp/index.html.yalda && mv /tmp/index.html.yalda views/index.html
  rm -f /tmp/yalda-style.html
  grep -q 'id="yalda-hero-style"' views/index.html && echo "  استایل درج شد." || { echo "  ✗ درج استایل انجام نشد."; FAIL=1; }
fi

echo "== ۵) انتقال preloadها به تصاویر یلدا =="
sed -i -E 's#(as="image" href=")/images/[^"]+(" media="\(max-width: 768px\)")#\1/images/pixellife-yalda-mobile-1080x654.webp\2#' views/index.html
sed -i -E 's#(as="image" href=")/images/[^"]+(" media="\(min-width: 769px\)")#\1/images/'"$DESKTOP_V2"'\2#' views/index.html
echo "  preload موبایل: $(grep -c 'as="image" href="/images/pixellife-yalda-mobile' views/index.html || true) | preload دسکتاپ: $(grep -c "as=\"image\" href=\"/images/$DESKTOP_V2" views/index.html || true)"

echo "== ۶) بررسی پین‌شدن ASSET_REVISION در .env =="
if [ -f .env ] && grep -q "^ASSET_REVISION=" .env; then
  echo "  ASSET_REVISION پین شده بود — کامنت شد (از این پس pl_rev خودکار تازه می‌شود):"
  sed -i "s/^ASSET_REVISION=/# ASSET_REVISION=/" .env
  grep -n "ASSET_REVISION" .env || true
else
  echo "  پین نشده (محاسبهٔ خودکار فعال)."
fi

echo "== ۷) راه‌اندازی مجدد سایت =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
else
  echo "  ✗ pm2 یافت نشد — دستی اجرا کنید: pm2 restart pixellife --update-env"
  FAIL=1
fi

echo "== ۸) خودتأییدی از HTML زنده =="
LIVE=""
for i in 1 2 3 4; do
  sleep 2
  LIVE=$(curl -s --max-time 10 http://127.0.0.1:3000/ 2>/dev/null || true)
  [ -n "$LIVE" ] && break
done
if [ -n "$LIVE" ]; then
  if echo "$LIVE" | grep -q "$DESKTOP_V2"; then
    echo "  ✓ بنر یلدا (نسخهٔ دسکتاپ ۲.۵:۱) در HTML زندهٔ سایت فعال است!"
  elif echo "$LIVE" | grep -q pixellife-yalda; then
    echo "  ✗ بنر یلدا فعال است اما هنوز نسخهٔ قدیمی دسکتاپ (1920x600) رفرنس می‌شود — اسکریپت را دوباره اجرا کنید."
    FAIL=1
  else
    echo "  ✗ بنر در HTML زنده دیده نشد — احتمالاً pm2 ری‌استارت لازم است: pm2 restart pixellife --update-env"
    FAIL=1
  fi
  echo "  اسلایدها: $(echo "$LIVE" | grep -c 'class="hero-slide ' || true) (انتظار: ۵) | pl_rev: $(echo "$LIVE" | grep -o 'pl_rev=[a-z0-9]*' | head -1 || true)"
  echo "  پاسخ تصویر دسکتاپ جدید: $(curl -s --max-time 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:3000/images/$DESKTOP_V2" 2>/dev/null || true) (انتظار: ۲۰۰)"
else
  echo "  ✗ پاسخی از 127.0.0.1:3000 نگرفتم — وضعیت pm2 را ببینید: pm2 status pixellife"
  FAIL=1
fi

if [ "$FAIL" = 0 ]; then
  echo "== تمام شد: بنر یلدا با سایز درست دسکتاپ (۱۹۲۰×۷۶۸، نسبت ۲.۵:۱) فعال است =="
else
  echo "== با علامت ✗ کامل نشد؛ خروجی بالا را برای ادمین بفرستید. =="
fi
