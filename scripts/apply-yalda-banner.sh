#!/usr/bin/env bash
# بنر یلدا صفحهٔ اصلی — نسخهٔ ۴ (خودتأیید و مقاوم به خطا):
#   ۱) دانلود دو تصویر بنر یلدا (دسکتاپ 1920×600 و موبایل 1080x654) — اگر دانلود شکست خورد اسکریپت متوقف نمی‌شود؛ HTML به‌هرحال وصله می‌شود و گزارش می‌دهد.
#   ۲) پچ views/index.html: درج اسلاید یلدا به‌عنوان اسلاید اولِ اسلایدر + استایل اختصاصی + انتقال preloadها به تصاویر یلدا
#   ۳) کامنت‌کردن ASSET_REVISION پین‌شده در .env (اگر باشد) — رفع ریشه‌ای مشکل کش یک‌ساله
#   ۴) راه‌اندازی مجدد pm2 و خودتأییدی از روی HTML زندهٔ سایت
# پیش‌نیاز:  cd ~/pixellife && git checkout -- . 2>/dev/null ; git pull --ff-only && bash scripts/apply-yalda-banner.sh
# این اسکریپت idempotent است؛ اجرای مکرر آن بی‌خطر است.
set -u
APP="${1:-$HOME/pixellife}"
cd "$APP" || { echo "خطا: پوشهٔ پروژه $APP یافت نشد."; exit 1; }
BANNER_BASE="https://pixellife-banner-5tw4.zai-ai.site"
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
fetch_image "$BANNER_BASE/pixellife-yalda-desktop-1920x600.webp" \
  public/images/pixellife-yalda-desktop-1920x600.webp \
  4ff64968e994aa73780c34ef3d6e73ab71acedc28c1b594de34acf17525bab6d || FAIL=1
fetch_image "$BANNER_BASE/pixellife-yalda-mobile-1080x654.webp" \
  public/images/pixellife-yalda-mobile-1080x654.webp \
  6ef7bf46db4bd14e1ae2d22bf6a49533ab102c077a7add3406e3f95c75b78bb6 || FAIL=1
[ "$FAIL" = 1 ] && echo "  هشدار: تصاویر ناقص‌اند؛ HTML وصله می‌شود اما بنر تا رفع دانلود تصویر نشان داده نمی‌شود."

echo "== ۲) درج اسلاید یلدا در views/index.html =="
if [ ! -f views/index.html ]; then
  echo "خطا: views/index.html یافت نشد."; exit 1
fi
if grep -q 'pixellife-yalda-desktop' views/index.html; then
  echo "  اسلاید یلدا از قبل موجود است."
else
  cp views/index.html "/tmp/index.html.backup-yalda-$(date +%s)"
  cat > /tmp/yalda-slide.html <<'YSLIDE'
            <!-- اسلاید اول: بنر یلدا؛ تصویر اختصاصی برای موبایل و دسکتاپ -->
            <a class="hero-slide yalda-hero" href="#featuredProductsGrid" aria-label="پیشنهادهای یلدا در پیکسل لایف">
              <picture>
                <source media="(max-width: 768px)" srcset="/images/pixellife-yalda-mobile-1080x654.webp" />
                <img src="/images/pixellife-yalda-desktop-1920x600.webp" alt="بنر یلدا؛ فروشگاه اینترنتی پیکسل لایف" fetchpriority="high" decoding="async">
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

echo "== ۳) استایل اختصاصی اسلاید یلدا =="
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

echo "== ۴) انتقال preloadها به تصاویر یلدا =="
sed -i -E 's#(as="image" href=")/images/[^"]+(" media="\(max-width: 768px\)")#\1/images/pixellife-yalda-mobile-1080x654.webp\2#' views/index.html
sed -i -E 's#(as="image" href=")/images/[^"]+(" media="\(min-width: 769px\)")#\1/images/pixellife-yalda-desktop-1920x600.webp\2#' views/index.html
echo "  preload موبایل: $(grep -c 'as="image" href="/images/pixellife-yalda-mobile' views/index.html || true) | preload دسکتاپ: $(grep -c 'as="image" href="/images/pixellife-yalda-desktop' views/index.html || true)"

echo "== ۵) بررسی پین‌شدن ASSET_REVISION در .env =="
if [ -f .env ] && grep -q "^ASSET_REVISION=" .env; then
  echo "  ASSET_REVISION پین شده بود — کامنت شد (از این پس pl_rev خودکار تازه می‌شود):"
  sed -i "s/^ASSET_REVISION=/# ASSET_REVISION=/" .env
  grep -n "ASSET_REVISION" .env || true
else
  echo "  پین نشده (محاسبهٔ خودکار فعال)."
fi

echo "== ۶) راه‌اندازی مجدد سایت =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
else
  echo "  ✗ pm2 یافت نشد — دستی اجرا کنید: pm2 restart pixellife --update-env"
  FAIL=1
fi

echo "== ۷) خودتأییدی از HTML زنده =="
LIVE=""
for i in 1 2 3 4; do
  sleep 2
  LIVE=$(curl -s --max-time 10 http://127.0.0.1:3000/ 2>/dev/null || true)
  [ -n "$LIVE" ] && break
done
if [ -n "$LIVE" ]; then
  if echo "$LIVE" | grep -q pixellife-yalda; then
    echo "  ✓ بنر یلدا در HTML زندهٔ سایت فعال است!"
  else
    echo "  ✗ بنر در HTML زنده دیده نشد — احتمالاً pm2 ری‌استارت لازم است: pm2 restart pixellife --update-env"
    FAIL=1
  fi
  echo "  اسلایدها: $(echo "$LIVE" | grep -c 'class="hero-slide ' || true) (انتظار: ۵) | pl_rev: $(echo "$LIVE" | grep -o 'pl_rev=[a-z0-9]*' | head -1 || true)"
  echo "  پاسخ تصویر دسکتاپ: $(curl -s --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/images/pixellife-yalda-desktop-1920x600.webp 2>/dev/null || true) (انتظار: ۲۰۰)"
else
  echo "  ✗ پاسخی از 127.0.0.1:3000 نگرفتم — وضعیت pm2 را ببینید: pm2 status pixellife"
  FAIL=1
fi

if [ "$FAIL" = 0 ]; then
  echo "== تمام شد: اسلاید اول صفحهٔ اصلی = بنر یلدا (نسخهٔ موبایل و دسکتاپ) =="
else
  echo "== با علامت ✗ کامل نشد؛ خروجی بالا را برای ادمین بفرستید. =="
fi
