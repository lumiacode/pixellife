#!/usr/bin/env bash
# ═══ PixelLife — refine mobile category sheet (cat-refine v51) ═══
# منوی دسته‌بندی موبایل: ستون دسته‌ها فشرده‌تر و بدون اسکرول، حذف عنوان تکراری،
# فلش‌های یکدست رو به جلو، سربرگ و جست‌وجوی سبک‌تر، زیرمجموعه‌های مرتب با تورفتگی.
# اجرا روی سرور:  git pull && bash scripts/apply-category-refine.sh
set -euo pipefail
cd "$(dirname "$0")/.."

CSS="public/css/mobile-bottom-nav.css"
FILES=(backend/controllers/homeController.js views/amazing.html views/contact.html views/search.html)
TS="$(date +%Y%m%d-%H%M%S)"
BK="/tmp/cat-refine-backup-$TS"
mkdir -p "$BK"

echo "== 1) backup"
cp "$CSS" "$BK/mobile-bottom-nav.css"
for f in "${FILES[@]}"; do
  if [ -f "$f" ]; then cp "$f" "$BK/$(basename "$f")"; fi
done
echo "   backup dir: $BK"

echo "== 2) append override CSS (idempotent)"
if grep -q "pl-cat-refine" "$CSS"; then
  echo "   already applied — skip append"
else
cat >> "$CSS" <<'PLCAT'

/* ═══ pl-cat-refine v51 — منوی دسته‌بندی موبایل: فشرده، یکدست، ریسپانسیو ═══ */
@media (max-width: 768px) {
  /* ── A) سربرگ و جست‌وجو: سبک‌تر ── */
  .mobile-category-sheet__header { height: 46px; padding: 0 14px; border-bottom-color: #eef2f7; }
  .mobile-category-sheet__title { font-size: 16px; }
  .mobile-category-sheet__close { width: 36px; height: 36px; border-radius: 12px; background: transparent; color: #475569; font-size: 24px; font-weight: 600; }
  .mobile-category-sheet__search { height: 40px; margin: 10px 14px 8px; }

  /* ── B) ستون دسته‌ها: فشرده، بدون خط جدی، پخش‌وبسط یکنواخت، فعال = قرص سفید ── */
  .mobile-category-sheet__layout { grid-template-columns: 108px minmax(0, 1fr); height: calc(100% - 125px); }
  .mobile-category-sheet__rail { display: flex; flex-direction: column; justify-content: space-between; padding: 6px 0; border-left: 1px solid #eef2f7;
    scrollbar-width: none; }
  .mobile-category-sheet__rail::-webkit-scrollbar { display: none; }
  .mobile-category-sheet__content { scrollbar-width: none; }
  .mobile-category-sheet__content::-webkit-scrollbar { display: none; }
  .mobile-category-sheet__rail-item {
    min-height: 60px; padding: 6px 4px; gap: 4px; margin: 1px 0;
    border-bottom: 0; border-right: 0;
    border-radius: 16px 0 0 16px;
  }
  .mobile-category-sheet__rail-item .mobile-category-sheet__icon-image,
  .mobile-category-sheet__rail-item > svg { width: 30px; height: 30px; flex: 0 0 30px; }
  .mobile-category-sheet__rail-item.is-active {
    border-right: 3px solid #2563eb;
    background: #fff;
    box-shadow: 0 2px 10px rgba(15, 23, 42, .07);
  }

  /* ── C) محتوا: هم‌ترازی بالای ستون‌ها + سلسله‌مراتب روشن ── */
  .mobile-category-sheet__content { padding: 8px 16px 18px; }
  /* تکرار تایل فعالِ ستون راست حذف می‌شود؛ سربرگ «نتایج جست‌وجو» (بدون آیکن) می‌ماند */
  .mobile-category-sheet__content-head:has(img),
  .mobile-category-sheet__content-head:has(svg) { display: none; }
  .mobile-category-sheet__all-link { min-height: 44px; margin: 0 0 2px; padding: 9px 12px; border-radius: 12px; font-size: 13.5px; }
  /* سرگروه: برچسب کوچک خاکستری — دیگر شبیه ردیف لینک نیست */
  .mobile-category-sheet__group-title {
    margin: 12px 0 0; padding: 0 2px; border-right: 0;
    min-height: 30px; display: flex; align-items: center;
    font-size: 12px; font-weight: 800; color: #64748b; line-height: 1.6;
  }
  .mobile-category-sheet__group-title svg { width: 13px; height: 13px; }
  /* یکدست‌سازی فلش‌ها: همه به سمت جلو (چپ در RTL) */
  .mobile-category-sheet__link > svg,
  .mobile-category-sheet__all-link svg,
  .mobile-category-sheet__sub-link svg { transform: scaleX(-1); }
  /* حالت بازِ سرشاخه: فلش به پایین */
  .mobile-category-sheet__link--toggle[aria-expanded="true"] svg { transform: scaleX(-1) rotate(90deg); }
  /* ردیف‌های فشرده‌تر (ردیف‌های محصولِ جست‌وجو دست‌نخورده می‌مانند) */
  .mobile-category-sheet__link:not(.mobile-category-sheet__product) { min-height: 46px; padding: 8px 2px; }
  .mobile-category-sheet__group > .mobile-category-sheet__link { min-height: 44px; }
  /* زیرمجموعه‌ها: تورفتگی + فشرده‌تر، تا «داخلِ» سرگروه دیده شوند */
  .mobile-category-sheet__sub-list { margin: 2px 12px 8px 0; }
  .mobile-category-sheet__sub-link { min-height: 42px; padding: 6px 12px; font-size: 13px; }
}
/* ═══ end pl-cat-refine ═══ */
PLCAT
  echo "   override appended ($(wc -l < "$CSS") lines total)"
fi

echo "== 3) cache-bust mobile-bottom-nav.css v50 → v51"
BUMPED=0
for f in "${FILES[@]}"; do
  if [ -f "$f" ] && grep -q 'mobile-bottom-nav\.css?v=50' "$f"; then
    sed -i 's/mobile-bottom-nav\.css?v=50/mobile-bottom-nav.css?v=51/g' "$f"
    echo "   bumped: $f"
    BUMPED=1
  fi
done
if [ "$BUMPED" -eq 0 ]; then echo "   nothing to bump (ok on re-run)"; fi

echo "== 4) verify"
grep -c "pl-cat-refine" "$CSS" || true
grep -n "mobile-bottom-nav.css?v=" backend/controllers/homeController.js views/amazing.html views/contact.html views/search.html 2>/dev/null || echo "   (no versioned refs)"
node --check backend/controllers/homeController.js && echo "   homeController.js syntax OK"

echo "== 5) regression test"
if [ -f tests/cart-sync.test.js ]; then node tests/cart-sync.test.js; fi

echo "== 6) restart"
pm2 restart pixellife --update-env
echo "DONE — منوی دسته‌بندی موبایل به‌روز شد (v51). در گوشی یک بار کش را پاک کن (Ctrl+F5)."
