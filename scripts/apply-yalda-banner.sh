#!/usr/bin/env bash
# بنر یلدا صفحهٔ اصلی — نسخهٔ «از طریق مخزن گیت»:
#   ۱) دانلود دو تصویر بنر یلدا (دسکتاپ 1920×600 و موبایل 1080×654) از مخزن توزیع و گذاشتن در public/images + تأیید sha256
#   ۲) پچ views/index.html: درج اسلاید یلدا به‌عنوان اسلاید اولِ اسلایدر + استایل اختصاصی + انتقال preloadها به تصاویر یلدا
#   ۳) بررسی پین‌شدن ASSET_REVISION در .env، راه‌اندازی مجدد سایت و خودتأییدی
# پیش‌نیاز: ابتدا «git pull» زده شده باشد تا این اسکریپت روی سرور باشد.
# این اسکریپت idempotent است؛ اجرای مکرر آن بی‌خطر است.
# اجرا:  bash scripts/apply-yalda-banner.sh        (پیش‌فرض: ~/pixellife)
#        bash scripts/apply-yalda-banner.sh /مسیر/دیگر   (در صورت متفاوت‌بودن مسیر پروژه)
# نکته: تصاویر در گیت نگهداری نمی‌شوند و در public/images سرور می‌مانند؛ با git pull پاک نمی‌شوند.
# views/index.html پس از این اسکریپت روی سرور تغییر می‌کند؛ برای pullهای بعدی در صورت خطا:
#   git checkout -- views/index.html && git pull --ff-only && bash scripts/apply-yalda-banner.sh
set -e
APP="${1:-$HOME/pixellife}"
cd "$APP"
BANNER_BASE="https://pixellife-banner-5tw4.zai-ai.site"

echo "== ۱) دانلود تصاویر بنر یلدا (فقط در صورت نبود یا ناسالم‌بودن) =="
mkdir -p public/images
fetch_image() {
  url="$1"; out="$2"; expected="$3"
  if [ -f "$out" ] && echo "$expected  $out" | sha256sum -c - >/dev/null 2>&1; then
    echo "موجود و سالم: $out"
    return 0
  fi
  curl -fsSL --retry 3 --retry-delay 2 "$url" -o "$out"
  echo "$expected  $out" | sha256sum -c -
}
fetch_image "$BANNER_BASE/pixellife-yalda-desktop-1920x600.webp" \
  public/images/pixellife-yalda-desktop-1920x600.webp \
  4ff64968e994aa73780c34ef3d6e73ab71acedc28c1b594de34acf17525bab6d
fetch_image "$BANNER_BASE/pixellife-yalda-mobile-1080x654.webp" \
  public/images/pixellife-yalda-mobile-1080x654.webp \
  6ef7bf46db4bd14e1ae2d22bf6a49533ab102c077a7add3406e3f95c75b78bb6
echo "پس‌کپی: $(wc -c < public/images/pixellife-yalda-desktop-1920x600.webp) بایت دسکتاپ، $(wc -c < public/images/pixellife-yalda-mobile-1080x654.webp) بایت موبایل"

echo "== ۲) درج اسلاید یلدا در views/index.html =="
if [ ! -f views/index.html ]; then
  echo "خطا: views/index.html یافت نشد."
  exit 1
fi
if grep -q 'pixellife-yalda-desktop' views/index.html; then
  echo "اسلاید یلدا از قبل موجود است — درج رد شد."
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
  if grep -q 'pixellife-yalda-desktop' views/index.html; then
    echo "اسلاید یلدا درج شد (اسلاید اول اسلایدر)."
  else
    echo "هشدار: درج اسلاید انجام نشد (لنگر heroTrack یافت نشد) — دستی بررسی کنید."
  fi
fi

echo "== ۳) استایل اختصاصی اسلاید یلدا =="
if grep -q 'id="yalda-hero-style"' views/index.html; then
  echo "استایل یلدا از قبل موجود است."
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
  if grep -q 'id="yalda-hero-style"' views/index.html; then
    echo "استایل یلدا درج شد."
  else
    echo "هشدار: درج استایل انجام نشد — دستی بررسی کنید."
  fi
fi

echo "== ۴) انتقال preloadها به تصاویر یلدا (اولین تصویر صفحه) =="
sed -i -E 's#(as="image" href=")/images/[^"]+(" media="\(max-width: 768px\)")#\1/images/pixellife-yalda-mobile-1080x654.webp\2#' views/index.html
sed -i -E 's#(as="image" href=")/images/[^"]+(" media="\(min-width: 769px\)")#\1/images/pixellife-yalda-desktop-1920x600.webp\2#' views/index.html
echo "preload موبایل: $(grep -c 'as="image" href="/images/pixellife-yalda-mobile' views/index.html || true)"
echo "preload دسکتاپ: $(grep -c 'as="image" href="/images/pixellife-yalda-desktop' views/index.html || true)"

echo "== ۵) بررسی پین‌شدن ASSET_REVISION در .env =="
if [ -f .env ] && grep -q "^ASSET_REVISION=" .env; then
  echo "هشدار: ASSET_REVISION در .env پین شده؛ برای تغییر pl_rev کامنت می‌شود."
  sed -i "s/^ASSET_REVISION=/# ASSET_REVISION=/" .env
  grep -n "ASSET_REVISION" .env || true
else
  echo "ASSET_REVISION پین نشده است (محاسبهٔ خودکار فعال)."
fi

echo "== ۶) راه‌اندازی مجدد سایت (تزریق اسلاید یلدا + pl_rev تازه) =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
else
  echo "pm2 در این محیط یافت نشد — روی سرور دستی اجرا کنید: pm2 restart pixellife --update-env"
fi
sleep 3

echo "== ۷) خودتأییدی =="
echo "تعداد اسلایدهای اسلایدر: $(grep -c 'class="hero-slide ' views/index.html || true) (با بنر یلدا باید ۶ باشد)"
echo "ارجاع تصویر دسکتاپ یلدا: $(grep -c 'pixellife-yalda-desktop' views/index.html || true) (انتظار: ۲ — اسلاید + preload)"
echo "استایل یلدا: $(grep -c 'id="yalda-hero-style"' views/index.html || true) (انتظار: ۱)"
echo "بنرها در HTML زنده: $(curl -s --max-time 10 http://127.0.0.1:3000/ | grep -c pixellife-yalda || true) (انتظار: ۴)"
echo "پاسخ تصویر دسکتاپ: $(curl -s --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/images/pixellife-yalda-desktop-1920x600.webp || true) (انتظار: ۲۰۰)"
echo "pl_rev فعلی: $(curl -s --max-time 10 http://127.0.0.1:3000/ | grep -o 'pl_rev=[a-z0-9]*' | head -1 || true)"
echo "== تمام: اسلاید اولِ اسلایدر صفحهٔ اصلی = بنر یلدا (نسخهٔ اختصاصی موبایل و دسکتاپ) =="
