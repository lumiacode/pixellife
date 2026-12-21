#!/usr/bin/env bash
# بنر یلدا صفحهٔ اصلی — نسخهٔ «از طریق مخزن گیت»:
#   ۱) دانلود دو تصویر بنر یلدا (دسکتاپ 1920×600 و موبایل 1080×654) از مخزن توزیع و گذاشتن در public/images
#   ۲) تأیید سلامت تصاویر با sha256 (تصویر موجود و سالم دوباره دانلود نمی‌شود)
#   ۳) راه‌اندازی مجدد سایت؛ تزریق اسلاید یلدا به‌عنوان اسلاید اولِ اسلایدر، خودکار در homeController انجام می‌شود.
# پیش‌نیاز: ابتدا «git pull» زده شده باشد تا این اسکریپت و homeController تازه روی سرور باشند.
# این اسکریپت idempotent است؛ اجرای مکرر آن بی‌خطر است.
# اجرا:  bash scripts/apply-yalda-banner.sh        (پیش‌فرض: ~/pixellife)
#        bash scripts/apply-yalda-banner.sh /مسیر/دیگر   (در صورت متفاوت‌بودن مسیر پروژه)
# نکته: تصاویر بنر در گیت نگهداری نمی‌شوند و در public/images سرور می‌مانند؛ با git pull پاک نمی‌شوند.
set -e
APP="${1:-$HOME/pixellife}"
cd "$APP"
BANNER_BASE="https://pixellife-banner-5tw4.zai-ai.site"

echo "== ۱) بررسی اینکه نسخهٔ تازه از مخزن آمده است =="
if grep -q "injectYaldaBanner" backend/controllers/homeController.js; then
  echo "کد تزریق بنر یلدا در homeController موجود است."
else
  echo "هشدار: injectYaldaBanner در backend/controllers/homeController.js دیده نشد؛ احتمالاً git pull انجام نشده."
  echo "ابتدا اجرا کنید:  cd ~/pixellife && git pull --ff-only"
  exit 1
fi

echo "== ۲) دانلود تصاویر بنر یلدا (فقط در صورت نبود یا ناسالم‌بودن) =="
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

echo "== ۳) راه‌اندازی مجدد سایت (تزریق اسلاید یلدا + pl_rev تازه) =="
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart pixellife --update-env
else
  echo "pm2 در این محیط یافت نشد — روی سرور دستی اجرا کنید: pm2 restart pixellife --update-env"
fi
sleep 3

echo "== ۴) خودتأییدی =="
echo "ارجاع‌های بنر یلدا در صفحهٔ اصلی: $(curl -s --max-time 10 http://127.0.0.1:3000/ | grep -c pixellife-yalda || true) (انتظار: ۴ — دو ارجاع اسلاید + دو preload)"
echo "پاسخ تصویر دسکتاپ: $(curl -s --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/images/pixellife-yalda-desktop-1920x600.webp || true) (انتظار: ۲۰۰)"
echo "pl_rev فعلی: $(curl -s --max-time 10 http://127.0.0.1:3000/ | grep -o 'pl_rev=[a-z0-9]*' | head -1 || true)"
echo "== تمام: اسلاید اولِ اسلایدر صفحهٔ اصلی = بنر یلدا (نسخهٔ اختصاصی موبایل و دسکتاپ) =="
