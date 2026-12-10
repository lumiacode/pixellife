(() => {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const configs = {
    "/headphones": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "هدفون و هندزفری", title: "هدفون و هندزفری", noFallback: true },
    "/smartwatches": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "ساعت هوشمند", title: "ساعت هوشمند", noFallback: true },
    // مسیر /mobiles با قالب مشترک iphone.html رندر می‌شود؛ گرید درست همان .iphone-grid است.
    "/mobiles": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "موبایل", title: "همه محصولات موبایل", noFallback: true },
    "/iphone": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", brand: "اپل", category: "موبایل", noFallback: true },
    "/mobile/apple": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", brand: "اپل", category: "موبایل", noFallback: true },
    "/samsung": { grid: ".samsung-grid", card: "samsung-card", name: "samsung-card-name", image: "samsung-card-image", body: "samsung-card-body", desc: "samsung-card-desc", brand: "سامسونگ", category: "موبایل", noFallback: true },
    "/xiaomi": { grid: ".xiaomi-grid", card: "xiaomi-card", name: "xiaomi-card-name", image: "xiaomi-card-image", body: "xiaomi-card-body", desc: "xiaomi-card-desc", brand: "شیائومی", category: "موبایل", noFallback: true },
    "/accessories": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "لوازم جانبی موبایل", title: "همه لوازم جانبی موبایل", noFallback: true },
    "/accessories/chargers": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "کابل، شارژر و آداپتور", title: "کابل، شارژر و آداپتور", noFallback: true },
    "/accessories/apple": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", brand: "اپل", category: "لوازم جانبی موبایل", noFallback: true },
    "/accessories/samsung": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", brand: "سامسونگ", category: "لوازم جانبی موبایل", noFallback: true },
    "/accessories/xiaomi": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", brand: "شیائومی", category: "لوازم جانبی موبایل", noFallback: true },
    "/tablets": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "تبلت", title: "همه محصولات تبلت", noFallback: true },
    "/ipad": { grid: ".prod-grid", card: "prod-card", name: "prod-card-name", image: "prod-card-image", body: "prod-card-body", desc: "prod-card-desc", brand: "اپل", category: "تبلت", noFallback: true },
    "/samsungtab": { grid: ".prod-grid", card: "prod-card", name: "prod-card-name", image: "prod-card-image", body: "prod-card-body", desc: "prod-card-desc", brand: "سامسونگ", category: "تبلت", noFallback: true },
    "/xiaomitab": { grid: ".xiaomitab-grid", card: "xiaomitab-card", name: "xiaomitab-card-name", image: "xiaomitab-card-image", body: "xiaomitab-card-body", desc: "xiaomitab-card-desc", brand: "شیائومی", category: "تبلت", noFallback: true },
    // دسته‌ای که پنل ادمین برای کنسول‌ها ذخیره می‌کند «کنسول بازی» است.
    // نبودن تطابق دقیق باعث نمایش کارت‌های نمونهٔ ناقص می‌شد.
    // مسیر /console با قالب مشترک iphone.html رندر می‌شود؛ بنابراین باید
    // همان گرید و کلاس‌های آن قالب را هدف بگیرد، نه .console-grid قدیمی.
    "/console": { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", category: "کنسول بازی", noFallback: true },
  };

  // زیرمجموعهٔ لوازم جانبی هر برند: /accessories/<apple|samsung|xiaomi>/<case|glass|charger|bag>
  // (همان نگاشت backend/config/accessoryCatalog.js؛ تست tests/accessory-subcategories.test.js یکسان‌بودنشان را بررسی می‌کند)
  const accessoryBrands = { apple: "اپل", samsung: "سامسونگ", xiaomi: "شیائومی" };
  const accessoryTypes = { case: "قاب و کاور", glass: "گلس و محافظ صفحه", charger: "کابل، شارژر و آداپتور", bag: "کیف و جلد" };
  Object.keys(accessoryBrands).forEach((brandKey) => Object.keys(accessoryTypes).forEach((typeKey) => {
    configs["/accessories/" + brandKey + "/" + typeKey] = { grid: ".iphone-grid", card: "iphone-card", name: "iphone-card-name", image: "iphone-card-image", body: "iphone-card-body", desc: "iphone-card-desc", brand: accessoryBrands[brandKey], category: accessoryTypes[typeKey], title: accessoryTypes[typeKey] + " " + accessoryBrands[brandKey], noFallback: true };
  }));

  const config = configs[path];
  if (!config) return;
  if (config.title) document.title = config.title + " | پیکسل لایف";
  const grid = document.querySelector(config.grid);
  if (!grid) return;
  grid.classList.add("pl-v2");
  const isAccessoryCatalog = path.startsWith("/accessories/");
  if (isAccessoryCatalog) document.body.classList.add("accessory-catalog-page");

  if (!document.getElementById("database-catalog-image-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-image-style";
    style.textContent = "html{scroll-behavior:auto!important}.pl-catalog-card{display:flex!important;flex-direction:column!important;align-self:stretch!important;box-sizing:border-box!important;height:auto!important;min-height:0!important;padding:12px!important;background:#fff!important;border:0!important;border-inline-end:1px solid #e5e7eb!important;border-block-end:1px solid #e5e7eb!important;border-radius:0!important;box-shadow:none!important;overflow:hidden!important;transition:none!important}.pl-catalog-card:hover{transform:none!important;border-color:#e5e7eb!important;box-shadow:none!important}.pl-catalog-media,.pl-catalog-image,.pl-catalog-card .iphone-card-image,.pl-catalog-card .samsung-card-image,.pl-catalog-card .xiaomi-card-image,.pl-catalog-card .prod-card-image,.pl-catalog-card .xiaomitab-card-image,.pl-catalog-card .console-card-image{box-sizing:border-box!important;height:250px!important;min-height:250px!important;flex:0 0 250px!important;display:flex!important;align-items:center!important;justify-content:center!important;width:100%!important;align-self:center!important;margin:44px auto 12px!important;padding:8px!important;background:#fff!important;border:0!important;border-radius:10px!important;overflow:hidden!important;position:relative!important}.pl-catalog-media img,.pl-catalog-image img,.pl-catalog-card .iphone-card-image img,.pl-catalog-card .samsung-card-image img,.pl-catalog-card .xiaomi-card-image img,.pl-catalog-card .prod-card-image img,.pl-catalog-card .xiaomitab-card-image img,.pl-catalog-card .console-card-image img{width:100%!important;height:100%!important;max-width:100%!important;max-height:100%!important;object-fit:contain!important;object-position:center center!important;display:block!important;margin:0!important;transform:none!important;position:static!important}.pl-catalog-body{display:flex!important;flex:1 1 auto!important;min-width:0!important;min-height:0!important;flex-direction:column!important;overflow:visible!important;margin:0!important;padding:0 2px!important}.pl-catalog-brand{font-size:12px!important;line-height:18px!important;height:18px!important;overflow:hidden!important;color:#64748b!important;margin:0 0 3px!important}.pl-catalog-card .iphone-card-name,.pl-catalog-card .samsung-card-name,.pl-catalog-card .xiaomi-card-name,.pl-catalog-card .prod-card-name,.pl-catalog-card .xiaomitab-card-name,.pl-catalog-card .console-card-name,.pl-catalog-card .card-name{font-size:15px!important;font-weight:800!important;line-height:25px!important;height:50px!important;min-height:50px!important;margin:0!important;color:#172033!important;overflow:hidden!important;display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical!important}.pl-catalog-card .iphone-card-desc,.pl-catalog-card .samsung-card-desc,.pl-catalog-card .xiaomi-card-desc,.pl-catalog-card .prod-card-desc,.pl-catalog-card .xiaomitab-card-desc,.pl-catalog-card .console-card-desc{font-size:12px!important;line-height:20px!important;height:40px!important;min-height:40px!important;margin:4px 0!important;color:#718096!important;overflow:hidden!important;display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical!important}.pl-catalog-color-dots{position:absolute!important;top:10px!important;left:10px!important;display:flex!important;flex-direction:column!important;gap:5px!important;z-index:2!important}.pl-catalog-color-dot{width:10px!important;height:10px!important;border:1px solid rgba(15,23,42,.18)!important;box-shadow:0 1px 2px rgba(15,23,42,.18)!important;border-radius:50%!important}.pl-catalog-footer{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;min-height:34px!important;margin:4px 0 0!important;padding-top:7px!important;border-top:0!important;overflow:hidden!important}.pl-catalog-status{display:inline-flex!important;align-items:center!important;gap:5px!important;font-size:12px!important;font-weight:700!important;white-space:nowrap!important}.pl-catalog-status.in{color:#16803a!important}.pl-catalog-status.out{color:#c2413a!important}.pl-catalog-price{font-size:14px!important;font-weight:800!important;color:#172033!important;white-space:nowrap!important}.pl-catalog-loading{grid-column:1/-1;min-height:180px;display:grid;place-items:center;color:#64748b;font:600 14px Vazirmatn,Tahoma,sans-serif;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px}@media(max-width:640px){.pl-catalog-card{height:auto!important;padding:10px!important;border-radius:0!important}.pl-catalog-media,.pl-catalog-image,.pl-catalog-card .iphone-card-image,.pl-catalog-card .samsung-card-image,.pl-catalog-card .xiaomi-card-image,.pl-catalog-card .prod-card-image,.pl-catalog-card .xiaomitab-card-image,.pl-catalog-card .console-card-image{height:205px!important;min-height:205px!important;flex-basis:205px!important;padding:6px!important;margin-top:32px!important;margin-bottom:10px!important}.pl-catalog-brand{font-size:11px!important;height:16px!important;line-height:16px!important}.pl-catalog-card .iphone-card-name,.pl-catalog-card .samsung-card-name,.pl-catalog-card .xiaomi-card-name,.pl-catalog-card .prod-card-name,.pl-catalog-card .xiaomitab-card-name,.pl-catalog-card .console-card-name,.pl-catalog-card .card-name{font-size:13px!important;line-height:22px!important;height:44px!important;min-height:44px!important}.pl-catalog-card .iphone-card-desc,.pl-catalog-card .samsung-card-desc,.pl-catalog-card .xiaomi-card-desc,.pl-catalog-card .prod-card-desc,.pl-catalog-card .xiaomitab-card-desc,.pl-catalog-card .console-card-desc{font-size:11px!important;line-height:18px!important;height:36px!important;min-height:36px!important}.pl-catalog-footer{min-height:28px!important;padding-top:5px!important}.pl-catalog-price,.pl-catalog-status{font-size:11px!important}}.pl-catalog-footer{display:flex!important;flex-direction:column!important;align-items:stretch!important;justify-content:flex-end!important;gap:4px!important;min-height:48px!important;margin-top:auto!important}.pl-catalog-stock{display:flex!important;min-width:0!important;overflow:hidden!important}.pl-catalog-status{max-width:100%!important;overflow:hidden!important;text-overflow:ellipsis!important}.pl-catalog-price{display:block!important;max-width:100%!important;overflow:hidden!important;text-overflow:ellipsis!important;line-height:24px!important;text-align:start!important}.iphone-grid,.samsung-grid,.xiaomi-grid,.prod-grid,.xiaomitab-grid,.console-grid,.grid{grid-template-columns:repeat(auto-fill,minmax(280px,1fr))!important;gap:0!important;border:0!important;background:#fff!important}.pl-catalog-card{width:100%!important;min-width:0!important;margin:0!important;direction:rtl!important}@media(max-width:640px){.iphone-grid,.samsung-grid,.xiaomi-grid,.prod-grid,.xiaomitab-grid,.console-grid,.grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:0!important}.pl-catalog-footer{min-height:40px!important;gap:2px!important}.pl-catalog-price{line-height:19px!important}}.pl-catalog-card .iphone-card-desc,.pl-catalog-card .samsung-card-desc,.pl-catalog-card .xiaomi-card-desc,.pl-catalog-card .prod-card-desc,.pl-catalog-card .xiaomitab-card-desc,.pl-catalog-card .console-card-desc{display:none!important}";
    document.head.appendChild(style);
  }

  if (!document.getElementById("database-catalog-amazing-timer-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-amazing-timer-style";
    style.textContent = ".pl-catalog-discount{position:absolute!important;left:10px!important;top:10px!important;z-index:9!important;background:#dc2626!important;color:#fff!important;padding:4px 7px!important;border-radius:8px!important;font:800 11px Vazirmatn,Tahoma,sans-serif!important;direction:ltr!important}.pl-amazing-timer{display:flex!important;align-items:center!important;justify-content:center!important;gap:5px!important;margin:0!important;padding:7px 8px!important;border-radius:9px!important;background:#fff1f2!important;color:#be123c!important;font:800 12px Vazirmatn,Tahoma,sans-serif!important;line-height:1.45!important;white-space:nowrap!important}.pl-amazing-timer i{font-size:15px!important}.pl-amazing-timer-slot{display:block!important;flex:0 0 37px!important;height:37px!important;min-height:37px!important;margin-top:8px!important;overflow:visible!important}@media(max-width:640px){.pl-amazing-timer{font-size:10px!important;padding:6px 5px!important;gap:3px!important}}";
    document.head.appendChild(style);
  }

  if (!document.getElementById("database-catalog-discount-price-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-discount-price-style";
    style.textContent = ".pl-catalog-prices{display:flex!important;flex-direction:column!important;align-items:flex-start!important;gap:3px!important;max-width:100%!important}.pl-catalog-price-meta{display:flex!important;align-items:center!important;gap:7px!important;min-height:20px!important}.pl-catalog-price-badge{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:34px!important;padding:3px 7px!important;border-radius:999px!important;background:#ef4444!important;color:#fff!important;font:800 11px Vazirmatn,Tahoma,sans-serif!important;direction:ltr!important}.pl-catalog-old-price{color:#9ca3af!important;font-size:11px!important;font-weight:400!important;line-height:1.4!important;text-decoration:line-through!important;text-decoration-thickness:1px!important;white-space:nowrap!important}.pl-catalog-price{font-weight:700!important}@media(max-width:640px){.pl-catalog-prices{gap:2px!important}.pl-catalog-price-meta{gap:5px!important;min-height:18px!important}.pl-catalog-price-badge{min-width:30px!important;padding:2px 6px!important;font-size:10px!important}.pl-catalog-old-price{font-size:10px!important}}";
    document.head.appendChild(style);
  }

  if (!document.getElementById("database-catalog-coming-soon-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-coming-soon-style";
    style.textContent = ".pl-catalog-card{position:relative!important}.pl-coming-soon{position:absolute;top:12px;right:12px;z-index:6;display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:999px;background:#2563eb;color:#fff;font:700 12px Vazirmatn,Tahoma,sans-serif;line-height:1.4;box-shadow:0 4px 12px rgba(37,99,235,.18)}";
    document.head.appendChild(style);
  }

  // The previous loading state occupied only one short row. Replacing it with
  // a full catalog after the API returned changed document height by thousands
  // of pixels and made a user's active scroll jump. These placeholders reserve
  // the same grid geometry before any network request completes.
  if (!document.getElementById("database-catalog-skeleton-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-skeleton-style";
    style.textContent = ".pl-catalog-skeleton{box-sizing:border-box;min-height:453px;padding:12px;background:#fff;border-inline-end:1px solid #e5e7eb;border-block-end:1px solid #e5e7eb;overflow:hidden}.pl-catalog-skeleton__image{height:250px;margin:44px 0 12px;border-radius:10px;background:linear-gradient(110deg,#f1f5f9 25%,#f8fafc 37%,#f1f5f9 63%);background-size:200% 100%;animation:pl-catalog-skeleton-shimmer 1.5s linear infinite}.pl-catalog-skeleton__line{height:14px;margin:9px 2px;border-radius:999px;background:#e8eef5}.pl-catalog-skeleton__line--short{width:58%}.pl-catalog-skeleton__footer{height:40px;margin:16px 2px 0;border-top:1px solid #f1f5f9;background:linear-gradient(90deg,#eef2f7 38%,transparent 38%);background-size:100% 12px;background-repeat:no-repeat;background-position:center}@keyframes pl-catalog-skeleton-shimmer{to{background-position:-200% 0}}@media(max-width:640px){.pl-catalog-skeleton{min-height:370px;padding:10px}.pl-catalog-skeleton__image{height:205px;margin-top:32px;margin-bottom:10px}.pl-catalog-skeleton__line{height:12px;margin-top:8px}.pl-catalog-skeleton__footer{height:34px;margin-top:12px}}@media(prefers-reduced-motion:reduce){.pl-catalog-skeleton__image{animation:none}}";
    document.head.appendChild(style);
  }

  if (isAccessoryCatalog && !document.getElementById("accessory-catalog-card-style")) {
    const style = document.createElement("style");
    style.id = "accessory-catalog-card-style";
    style.textContent = "body.accessory-catalog-page .iphone-grid{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))!important;gap:0!important;border:0!important;background:#fff!important}body.accessory-catalog-page .pl-catalog-card{height:auto!important;border:0!important;border-inline-end:1px solid #e5e7eb!important;border-block-end:1px solid #e5e7eb!important;border-radius:0!important}body.accessory-catalog-page .pl-catalog-card .iphone-card-image{height:250px!important;min-height:250px!important;flex-basis:250px!important}@media(max-width:640px){body.accessory-catalog-page .iphone-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:0!important}body.accessory-catalog-page .pl-catalog-card{height:auto!important}body.accessory-catalog-page .pl-catalog-card .iphone-card-image{height:205px!important;min-height:205px!important;flex-basis:205px!important}}";
    document.head.appendChild(style);
  }

  // فیلتر مشترک همهٔ فهرست‌های محصول. داده‌ها پس از دریافت از API فیلتر می‌شوند
  // تا انتخاب کاربر بدون بارگذاری دوبارهٔ صفحه اعمال شود.
  if (!document.getElementById("pixel-catalog-filter-style")) {
    const style = document.createElement("style");
    style.id = "pixel-catalog-filter-style";
    style.textContent = `
      .pl-catalog-layout{display:grid;grid-template-columns:260px minmax(0,1fr);gap:20px;align-items:start;margin-top:18px;direction:rtl}
      .pl-catalog-results{min-width:0}.pl-filter-panel{position:sticky;top:112px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;color:#172033}
      .pl-filter-head{display:flex;align-items:center;justify-content:space-between;padding:17px 16px;border-bottom:1px solid #e2e8f0;font-size:18px;font-weight:800}.pl-filter-head-actions{display:flex;align-items:center;gap:8px}.pl-filter-reset{border:0;background:none;padding:4px;color:#2563eb;font:700 12px Vazirmatn,Tahoma,sans-serif;cursor:pointer}.pl-filter-close{display:none;width:34px;height:34px;align-items:center;justify-content:center;border:0;border-radius:9px;background:#f1f5f9;color:#475569;font-size:21px;cursor:pointer}
      .pl-filter-stock{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:15px 16px;border-bottom:1px solid #e2e8f0;font-weight:750;font-size:14px;cursor:pointer}.pl-filter-stock input{appearance:none;width:38px;height:22px;border-radius:20px;background:#cbd5e1;position:relative;cursor:pointer;transition:.18s}.pl-filter-stock input:after{content:'';position:absolute;width:16px;height:16px;right:3px;top:3px;background:#fff;border-radius:50%;transition:.18s;box-shadow:0 1px 3px #64748b}.pl-filter-stock input:checked{background:#2563eb}.pl-filter-stock input:checked:after{right:19px}
      .pl-filter-section{border-bottom:1px solid #e2e8f0}.pl-filter-section:last-child{border-bottom:0}.pl-filter-section summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;padding:15px 16px;font-size:15px;font-weight:800}.pl-filter-section summary::-webkit-details-marker{display:none}.pl-filter-section summary:after{content:'⌄';font-size:20px;color:#64748b;line-height:1;transform:rotate(0);transition:.18s}.pl-filter-section[open] summary:after{transform:rotate(180deg)}.pl-filter-options{padding:0 16px 14px;max-height:220px;overflow:auto}.pl-filter-option{display:flex;align-items:center;gap:8px;min-height:31px;color:#475569;font-size:13px;cursor:pointer}.pl-filter-option input{accent-color:#2563eb;width:16px;height:16px;flex:0 0 auto}.pl-filter-color{width:12px;height:12px;border-radius:50%;border:1px solid #cbd5e1;flex:0 0 12px}.pl-price-fields{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:0 16px 15px}.pl-price-field{min-width:0;border:1px solid #cbd5e1;border-radius:9px;padding:8px;font:600 12px Vazirmatn,Tahoma,sans-serif;outline:0;color:#172033;direction:ltr}.pl-price-field:focus{border-color:#2563eb;box-shadow:0 0 0 3px #dbeafe}.pl-catalog-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 12px}.pl-catalog-count{color:#64748b;font-size:13px;font-weight:650}.pl-catalog-sort{border:1px solid #e2e8f0;border-radius:9px;background:#fff;padding:8px 10px;color:#334155;font:650 12px Vazirmatn,Tahoma,sans-serif;outline:0}.pl-mobile-filter-btn{display:none;align-items:center;justify-content:center;gap:7px;border:1px solid #2563eb;background:#fff;color:#2563eb;border-radius:9px;padding:8px 12px;font:750 13px Vazirmatn,Tahoma,sans-serif;cursor:pointer}.pl-filter-backdrop{display:none}
      @media(max-width:800px){.pl-catalog-layout{display:block;margin-top:12px}.pl-catalog-toolbar{margin:0 0 10px}.pl-mobile-filter-btn{display:inline-flex}.pl-filter-panel{position:fixed;z-index:2000;right:0;top:0;bottom:0;width:min(360px,92vw);border-radius:20px 0 0 20px;transform:translateX(105%);transition:transform .25s ease;overflow:auto;touch-action:pan-y}.pl-filter-panel.is-open{transform:translateX(0)}.pl-filter-backdrop{position:fixed;z-index:1999;inset:0;background:rgba(15,23,42,.42)}.pl-filter-backdrop.is-open{display:block}.pl-filter-panel .pl-filter-head{position:sticky;top:0;background:#fff;z-index:1}.pl-filter-close{display:inline-flex}.pl-catalog-sort{max-width:175px}.pl-catalog-count{font-size:12px}.pl-catalog-layout .iphone-grid,.pl-catalog-layout .samsung-grid,.pl-catalog-layout .xiaomi-grid,.pl-catalog-layout .prod-grid,.pl-catalog-layout .xiaomitab-grid,.pl-catalog-layout .console-grid,.pl-catalog-layout .grid{width:100%}}
    `;
    document.head.appendChild(style);
  }


  // طراحی سادهٔ کارت محصول (نسخهٔ ۲): کارت‌های گرد با فاصله، عکس مربعی روی زمینهٔ روشن، قیمت واضح.
  // عمداً آخرین استایل است و با کلاس‌های pl-card-v2 / pl-v2 مقدم می‌شود؛ حذف این بلوک ظاهر قبلی را برمی‌گرداند.
  if (!document.getElementById("database-catalog-card-v2-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-card-v2-style";
    style.textContent = `
      html body .iphone-grid.pl-v2,html body .samsung-grid.pl-v2,html body .xiaomi-grid.pl-v2,html body .prod-grid.pl-v2,html body .xiaomitab-grid.pl-v2,html body .console-grid.pl-v2,html body .grid.pl-v2{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))!important;gap:14px!important;padding:2px!important;border:0!important;background:transparent!important}
      html body .pl-catalog-card.pl-card-v2{padding:10px!important;background:var(--pl-surface,#fff)!important;border:1px solid var(--pl-line,#e2e8f0)!important;border-radius:var(--pl-radius-lg,16px)!important;box-shadow:none!important;transition:transform var(--pl-dur,.2s) var(--pl-ease,ease),box-shadow var(--pl-dur,.2s) var(--pl-ease,ease),border-color var(--pl-dur,.2s) var(--pl-ease,ease)!important}
      html body .pl-catalog-card.pl-card-v2:hover{transform:translateY(-3px)!important;border-color:transparent!important;box-shadow:var(--pl-shadow,0 4px 20px rgba(15,23,42,.08))!important}
      html body .pl-card-v2 .pl-catalog-media,html body .pl-card-v2 .iphone-card-image,html body .pl-card-v2 .samsung-card-image,html body .pl-card-v2 .xiaomi-card-image,html body .pl-card-v2 .prod-card-image,html body .pl-card-v2 .xiaomitab-card-image,html body .pl-card-v2 .console-card-image{height:auto!important;min-height:0!important;flex:0 0 auto!important;aspect-ratio:1/1!important;margin:0 0 10px!important;padding:12px!important;background:#fff!important;border-radius:var(--pl-radius,12px)!important}
      html body .pl-card-v2 .pl-catalog-media img,html body .pl-card-v2 .iphone-card-image img,html body .pl-card-v2 .samsung-card-image img,html body .pl-card-v2 .xiaomi-card-image img,html body .pl-card-v2 .prod-card-image img,html body .pl-card-v2 .xiaomitab-card-image img,html body .pl-card-v2 .console-card-image img{mix-blend-mode:multiply!important}
      html body .pl-card-v2 .pl-catalog-body{padding:0 2px!important}
      html body .pl-card-v2 .pl-catalog-brand{height:18px!important;font-size:12px!important;font-weight:400!important;color:var(--pl-text-3,#64748b)!important;margin:0 0 2px!important}
      html body .pl-card-v2 .iphone-card-name,html body .pl-card-v2 .samsung-card-name,html body .pl-card-v2 .xiaomi-card-name,html body .pl-card-v2 .prod-card-name,html body .pl-card-v2 .xiaomitab-card-name,html body .pl-card-v2 .console-card-name,html body .pl-card-v2 .card-name{font-size:14px!important;font-weight:600!important;line-height:22px!important;height:44px!important;min-height:44px!important;color:var(--pl-text,#0f172a)!important}
      html body .pl-card-v2 .pl-catalog-footer{min-height:0!important;margin-top:auto!important;padding-top:8px!important;gap:6px!important}
      html body .pl-card-v2 .pl-catalog-price{font-size:15px!important;font-weight:800!important;line-height:22px!important;color:var(--pl-text,#0f172a)!important}
      html body .pl-card-v2 .pl-catalog-price-badge{background:var(--pl-red,#ef4444)!important;min-width:0!important;padding:2px 8px!important;font-size:11px!important}
      html body .pl-card-v2 .pl-catalog-old-price{font-size:12px!important;color:var(--pl-text-4,#94a3b8)!important}
      html body .pl-card-v2 .pl-catalog-status{font-size:12px!important;font-weight:600!important}
      html body .pl-card-v2 .pl-catalog-status.low{color:var(--pl-amber,#f59e0b)!important}
      html body .pl-card-v2 .pl-catalog-status.in{color:var(--pl-green,#16a34a)!important}
      html body .pl-card-v2[data-stock="0"] .pl-catalog-media img,html body .pl-card-v2[data-stock="0"] .iphone-card-image img,html body .pl-card-v2[data-stock="0"] .samsung-card-image img,html body .pl-card-v2[data-stock="0"] .xiaomi-card-image img,html body .pl-card-v2[data-stock="0"] .prod-card-image img,html body .pl-card-v2[data-stock="0"] .xiaomitab-card-image img,html body .pl-card-v2[data-stock="0"] .console-card-image img{filter:grayscale(1)!important;opacity:.55!important}
      html body .pl-catalog-skeleton{min-height:360px!important;border:1px solid var(--pl-line,#e2e8f0)!important;border-radius:var(--pl-radius-lg,16px)!important}
      @media(max-width:640px){
        html body .iphone-grid.pl-v2,html body .samsung-grid.pl-v2,html body .xiaomi-grid.pl-v2,html body .prod-grid.pl-v2,html body .xiaomitab-grid.pl-v2,html body .console-grid.pl-v2,html body .grid.pl-v2{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;padding:0!important}
        html body .pl-catalog-card.pl-card-v2{padding:8px!important;border-radius:14px!important}
        html body .pl-card-v2 .pl-catalog-media,html body .pl-card-v2 .iphone-card-image,html body .pl-card-v2 .samsung-card-image,html body .pl-card-v2 .xiaomi-card-image,html body .pl-card-v2 .prod-card-image,html body .pl-card-v2 .xiaomitab-card-image,html body .pl-card-v2 .console-card-image{height:auto!important;min-height:0!important;flex-basis:auto!important;padding:8px!important;margin-bottom:8px!important}
        html body .pl-card-v2 .iphone-card-name,html body .pl-card-v2 .samsung-card-name,html body .pl-card-v2 .xiaomi-card-name,html body .pl-card-v2 .prod-card-name,html body .pl-card-v2 .xiaomitab-card-name,html body .pl-card-v2 .console-card-name,html body .pl-card-v2 .card-name{font-size:13px!important;line-height:20px!important;height:40px!important;min-height:40px!important}
        html body .pl-card-v2 .pl-catalog-price{font-size:14px!important}
        html body .pl-catalog-skeleton{min-height:290px!important}
      }
    `;
    document.head.appendChild(style);
  }


  // موبایل: فهرست عمودی به سبک دیجیکالا (عکس سمت راست، عنوان و قیمت کنارش، فقط خط جداکننده بین ردیف‌ها). دسکتاپ بدون تغییر.
  // با حذف این بلوک، شبکهٔ دوستونهٔ قبلی برمی‌گردد.
  if (!document.getElementById("database-catalog-mobile-list-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-mobile-list-style";
    style.textContent = `
      @media(max-width:640px){
        html body .iphone-grid.pl-v2,html body .samsung-grid.pl-v2,html body .xiaomi-grid.pl-v2,html body .prod-grid.pl-v2,html body .xiaomitab-grid.pl-v2,html body .console-grid.pl-v2,html body .grid.pl-v2{display:block!important;gap:0!important;padding:0 4px!important;border:0!important;background:#fff!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2{display:flex!important;flex-direction:row!important;align-items:flex-start!important;gap:14px!important;width:100%!important;min-height:0!important;margin:0!important;padding:16px 0!important;border:0!important;border-bottom:1px solid #eceff3!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;transform:none!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2:last-child{border-bottom:0!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2>div:first-of-type{flex:0 0 108px!important;width:108px!important;height:108px!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;border-radius:10px!important;background:transparent!important;position:relative!important;overflow:hidden!important;aspect-ratio:auto!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2>div:first-of-type img{position:static!important;display:block!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;aspect-ratio:auto!important;object-fit:contain!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-color-dots{display:none!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2>div:nth-of-type(2){flex:1 1 0!important;min-width:0!important;align-self:stretch!important;display:flex!important;flex-direction:column!important;padding:0!important;margin:0!important;background:transparent!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-brand{display:none!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-n-rest{display:none!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2>div:nth-of-type(2)>div:nth-of-type(2){display:-webkit-box!important;-webkit-line-clamp:2!important;-webkit-box-orient:vertical!important;overflow:hidden!important;min-height:0!important;height:auto!important;margin:0!important;padding:0!important;font-size:13px!important;font-weight:700!important;line-height:1.9!important;color:#1e293b!important;text-align:right!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-footer{display:flex!important;flex-direction:column!important;align-items:flex-start!important;justify-content:flex-end!important;gap:4px!important;margin-top:auto!important;padding:8px 0 0!important;border:0!important;min-height:0!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-stock{display:block!important;min-height:0!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-prices{display:flex!important;flex-direction:column!important;align-items:flex-start!important;gap:2px!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-price-meta{display:flex!important;align-items:center!important;gap:6px!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-catalog-price{font-size:15px!important;font-weight:800!important;color:#0f172a!important;white-space:nowrap!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-amazing-timer-slot{height:auto!important;margin-top:6px!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-amazing-timer-slot:empty{display:none!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2 .pl-coming-soon{top:auto!important;bottom:16px!important;left:0!important;right:auto!important;font-size:11px!important;padding:4px 9px!important}
        html body .pl-v2 .pl-catalog-card.pl-card-v2>span:first-child:not(.pl-coming-soon){top:16px!important;right:0!important}
        html body .pl-catalog-skeleton{min-height:140px!important}
      }
    `;
    document.head.appendChild(style);
  }

  // طراحی ساده‌تر فیلتر و مرتب‌سازی (نسخهٔ ۲). با حذف این بلوک، ظاهر قبلی برمی‌گردد.
  if (!document.getElementById("database-catalog-filters-v2-style")) {
    const style = document.createElement("style");
    style.id = "database-catalog-filters-v2-style";
    style.textContent = `
      html body .pl-catalog-layout{gap:24px!important}
      html body .pl-filter-panel{border:1px solid var(--pl-line,#e2e8f0)!important;border-radius:var(--pl-radius-lg,16px)!important;box-shadow:none!important;overflow:hidden}
      html body .pl-filter-head{padding:16px 18px!important;border-bottom:1px solid var(--pl-line,#e2e8f0)!important;font-size:16px!important;font-weight:800!important}
      html body .pl-filter-reset{font-size:13px!important;font-weight:600!important}
      html body .pl-filter-stock{padding:14px 18px!important;font-size:14px!important;font-weight:600!important}
      html body .pl-filter-section{border-bottom:1px solid var(--pl-line,#e2e8f0)!important}
      html body .pl-filter-section summary{padding:14px 18px!important;font-size:14px!important;font-weight:600!important;color:var(--pl-text,#0f172a)!important}
      html body .pl-filter-options{display:flex!important;flex-wrap:wrap!important;gap:8px!important;padding:0 18px 16px!important}
      html body .pl-filter-option{display:inline-flex!important;align-items:center!important;gap:6px!important;margin:0!important;padding:0!important;position:relative!important;cursor:pointer}
      html body .pl-filter-option input{position:absolute!important;opacity:0!important;width:100%!important;height:100%!important;margin:0!important;cursor:pointer}
      html body .pl-filter-option>span:not(.pl-filter-color){display:inline-block!important;padding:6px 14px!important;border:1px solid var(--pl-line,#e2e8f0)!important;border-radius:999px!important;font-size:13px!important;color:var(--pl-text-2,#334155)!important;background:var(--pl-surface,#fff)!important;transition:all var(--pl-dur,.2s) var(--pl-ease,ease)}
      html body .pl-filter-option input:checked+span{background:var(--pl-blue-soft,#eff6ff)!important;border-color:var(--pl-blue,#3b82f6)!important;color:var(--pl-blue-strong,#2563eb)!important;font-weight:600}
      html body .pl-filter-option input:focus-visible+span{outline:2px solid var(--pl-blue,#3b82f6);outline-offset:2px}
      html body .pl-filter-option .pl-filter-color{width:14px!important;height:14px!important;border-radius:50%!important;border:1px solid rgba(15,23,42,.18)!important;flex:0 0 14px}
      html body .pl-price-fields{padding:0 18px 16px!important;gap:8px!important}
      html body .pl-price-field{border-radius:10px!important;font-size:13px!important}
      html body .pl-catalog-toolbar{display:flex!important;align-items:center!important;gap:12px!important;margin:0 0 10px!important}
      html body .pl-catalog-count{font-size:13px!important;color:var(--pl-text-3,#64748b)!important;margin-inline-end:auto}
      html body .pl-catalog-sort{display:none!important}
      html body .pl-sort-chips{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 10px;scrollbar-width:none}
      html body .pl-sort-chips::-webkit-scrollbar{display:none}
      html body .pl-sort-chip,html body .pl-active-chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border:1px solid var(--pl-line,#e2e8f0);border-radius:999px;background:var(--pl-surface,#fff);color:var(--pl-text-2,#334155);font:600 13px Vazirmatn,Tahoma,sans-serif;cursor:pointer;transition:all var(--pl-dur,.2s) var(--pl-ease,ease)}
      html body .pl-sort-chip:hover{border-color:var(--pl-blue,#3b82f6)}
      html body .pl-sort-chip.is-active{background:var(--pl-text,#0f172a);border-color:var(--pl-text,#0f172a);color:var(--pl-surface,#fff)}
      html body .pl-active-filters{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}
      html body .pl-active-filters[hidden]{display:none!important}
      html body .pl-active-chip{background:var(--pl-blue-soft,#eff6ff);border-color:transparent;color:var(--pl-blue-strong,#2563eb);padding:5px 12px}
      html body .pl-active-chip i{font-size:14px}
      html body .pl-active-clear{border:0;background:none;color:var(--pl-text-3,#64748b);font:600 13px Vazirmatn,Tahoma,sans-serif;text-decoration:underline;cursor:pointer;padding:5px 6px}
      html body .pl-filter-apply{display:none}
      html body .pl-nav-chip{display:inline-flex;align-items:center;padding:6px 14px;border:1px solid var(--pl-line,#e2e8f0);border-radius:999px;background:var(--pl-surface,#fff);color:var(--pl-text-2,#334155);font:600 13px Vazirmatn,Tahoma,sans-serif;text-decoration:none;cursor:pointer}
      html body .pl-nav-chip:hover{border-color:var(--pl-blue,#3b82f6);color:var(--pl-blue-strong,#2563eb)}
      html body .pl-nav-chip.is-current{background:var(--pl-blue-soft,#eff6ff);border-color:var(--pl-blue,#3b82f6);color:var(--pl-blue-strong,#2563eb);font-weight:800;pointer-events:none}
      html body .pl-filter-stock[hidden]{display:none}
      html body #toast{pointer-events:none!important}
      @media(max-width:800px){
        html body .pl-filter-panel{display:flex;flex-direction:column;border-radius:0!important}
        html body .pl-filter-apply{display:block;position:sticky;bottom:0;margin-top:auto;padding:12px 16px;background:var(--pl-surface,#fff);border-top:1px solid var(--pl-line,#e2e8f0)}
        html body .pl-filter-apply-btn{width:100%;padding:13px;border:0;border-radius:12px;background:var(--pl-blue,#3b82f6);color:#fff;font:800 15px Vazirmatn,Tahoma,sans-serif;cursor:pointer}
        html body .pl-mobile-filter-btn{border-radius:999px!important;padding:8px 16px!important}
        html body .pl-sort-chips{margin-inline:-4px}
      }
    `;
    document.head.appendChild(style);
  }

  const escapeHtml = (value) => {
    const element = document.createElement("div");
    element.textContent = value == null ? "" : String(value);
    return element.innerHTML;
  };
  function isOutOfStock(product) {
    return product.availability === "out" || Number(product.stock) <= 0;
  }
  function priceInfo(product) {
    const original = Math.max(0, Number(product.price) || 0);
    const percent = Math.min(99, Math.max(0, Number(product.discountPercent ?? product.discount) || 0));
    const final = percent > 0 ? Math.round(original * (100 - percent) / 100) : original;
    return { original, percent, final };
  }

  function priceMarkup(product) {
    const info = priceInfo(product);
    const current = info.final.toLocaleString("fa-IR") + " تومان";
    if (!info.percent) return '<div class="pl-catalog-prices"><span class="pl-catalog-price">' + current + '</span></div>';
    return '<div class="pl-catalog-prices"><div class="pl-catalog-price-meta"><span class="pl-catalog-price-badge">' +
      info.percent.toLocaleString("fa-IR") + '٪</span><span class="pl-catalog-old-price">' +
      info.original.toLocaleString("fa-IR") + '</span></div><span class="pl-catalog-price">' + current + '</span></div>';
  }

  const sizedImage = (src, w) => (/^\/api\/products\/image\/[a-f0-9]{24}$/i.test(String(src || "")) ? src + "?w=" + w : src);

  function imageMarkup(product, name) {
    // mainImage اولویت دارد، ولی اگر یک فایل قدیمی/حذف‌شده باشد، تمام عکس‌های
    // همان محصول به‌ترتیب امتحان می‌شوند؛ نه این‌که فوراً placeholder نمایش داده شود.
    const rawCandidates = [
      product.mainImage,
      ...(Array.isArray(product.images) ? product.images : []),
    ].filter(Boolean);
    const version = product.updatedAt || product._id || "";
    const candidates = [...new Set(rawCandidates)].map((source0) => {
      const source = sizedImage(source0, 480);
      if (!version || String(source).startsWith("data:")) return source;
      return source + (String(source).includes("?") ? "&" : "?") +
        "v=" + encodeURIComponent(version);
    });
    const primary = candidates[0] || "/images/product-placeholder.svg";
    const fallbacks = candidates.slice(1).join("|");
    return `<img src="${escapeHtml(primary)}" data-fallbacks="${escapeHtml(fallbacks)}" alt="${name}" loading="lazy" decoding="async" onerror="var urls=(this.dataset.fallbacks||'').split('|').filter(Boolean);var next=urls.shift();this.dataset.fallbacks=urls.join('|');if(next){this.src=next;}else{this.onerror=null;this.src='/images/product-placeholder.svg';}">`;
  }

  function colorDots(product, outOfStock) {
    if (outOfStock || !Array.isArray(product.colors)) return "";
    const colors = product.colors
      .map((color) => (typeof color === "string" ? color : color?.hex))
      .filter((color) => /^#[0-9a-f]{3,8}$/i.test(String(color || "")))
      .slice(0, 4);
    if (!colors.length) return "";
    return '<div class="pl-catalog-color-dots" aria-label="رنگ‌های موجود">' +
      colors.map((color) => '<span class="pl-catalog-color-dot" style="background:' +
        escapeHtml(color) + '"></span>').join("") +
      '</div>';
  }

  // عنوان کوتاه برای کارت موبایل: بخش اصلی (مثلاً «گوشی موبایل اپل مدل iPhone 17 Pro ZAA») نشان داده می‌شود و ادامه‌اش
  // (تک/دو سیم، ظرفیت، رم، eSim …) فقط در دسکتاپ دیده می‌شود. نام کامل محصول تغییری نمی‌کند.
  function splitName(raw) {
    const text = String(raw == null ? "" : raw);
    const cut = text.match(/\s(?:تک|دو)\s*سیم|\sظرفیت|\sرم\s|\s\+\s|\s\d+\s*(?:GB|TB|گیگ|ترابایت)|\seSim/i);
    if (!cut || cut.index < 8) return { main: text, rest: "" };
    return { main: text.slice(0, cut.index), rest: text.slice(cut.index) };
  }
  function nameHtml(raw) {
    const parts = splitName(raw);
    return escapeHtml(parts.main) + (parts.rest ? '<span class="pl-n-rest">' + escapeHtml(parts.rest) + "</span>" : "");
  }

  function card(product) {
    const name = escapeHtml(product.name);
    const href = "/product/" + encodeURIComponent(product.slug);
    const outOfStock = isOutOfStock(product);
    const stock = Math.max(0, Number(product.stock) || 0);
    // برای سادگی، وضعیت فقط وقتی نشان داده می‌شود که کالا ناموجود یا رو به اتمام (۵ عدد یا کمتر) باشد.
    const status = outOfStock
      ? '<span class="pl-catalog-status out"><i class="ti ti-circle-x"></i> ناموجود</span>'
      : stock <= 5
        ? '<span class="pl-catalog-status low"><i class="ti ti-alert-circle"></i> فقط ' + stock.toLocaleString("fa-IR") + ' عدد باقی مانده</span>'
        : '';
    const priceHtml = outOfStock
      ? ""
      : priceMarkup(product);
    const imageClass = config.image || "pl-catalog-media";
    const bodyClass = config.body
      ? config.body + (config.body.includes("pl-catalog-body") ? "" : " pl-catalog-body")
      : "pl-catalog-body";
    const comingSoonBadge = product.comingSoon
      ? '<span class="pl-coming-soon"><i class="ti ti-clock"></i> به‌زودی</span>'
      : "";
    const amazingActive = product.amazingOffer && (!product.amazingOfferEndsAt || new Date(product.amazingOfferEndsAt) > new Date());
    const amazingRibbon = amazingActive
      ? '<span style="position:absolute;top:10px;right:10px;z-index:8;background:#dc2626;color:#fff;padding:5px 10px;border-radius:9px;font-size:11px;font-weight:800;box-shadow:0 3px 9px rgba(220,38,38,.22)">شگفت‌انگیز</span>'
      : "";
    const amazingTimer = amazingActive && product.amazingOfferEndsAt
      ? '<div class="pl-amazing-timer"><i class="ti ti-clock"></i><span data-amazing-end="' + escapeHtml(product.amazingOfferEndsAt) + '"></span></div>'
      : "";
    // نام برند فقط یک‌بار، بالای مدل محصول نمایش داده می‌شود.
    return `<a href="${href}" class="${config.card} pl-catalog-card pl-card-v2" data-stock="${outOfStock ? 0 : stock}" style="color:inherit;text-decoration:none;position:relative">${amazingRibbon}${comingSoonBadge}<div class="${imageClass}">${colorDots(product, outOfStock)}${imageMarkup(product, name)}</div><div class="${bodyClass}"><div class="pl-catalog-brand">${escapeHtml(product.brand || "")}</div><div class="${config.name}">${nameHtml(product.name)}</div>${amazingTimer ? '<div class="pl-amazing-timer-slot">' + amazingTimer + '</div>' : ''}<div class="pl-catalog-footer"><div class="pl-catalog-stock">${status}</div>${priceHtml}</div></div></a>`;
  }

  function uniqueValues(products, valueFor) {
    return [...new Set(products.map(valueFor).flat().map((value) => String(value || "").trim()).filter(Boolean))];
  }

  function mountCatalogFilters() {
    const originalParent = grid.parentNode;
    const layout = document.createElement("div");
    layout.className = "pl-catalog-layout";
    const panel = document.createElement("aside");
    panel.className = "pl-filter-panel";
    panel.setAttribute("aria-label", "فیلتر محصولات");
    const results = document.createElement("div");
    results.className = "pl-catalog-results";
    const backdrop = document.createElement("div");
    backdrop.className = "pl-filter-backdrop";
    originalParent.insertBefore(layout, grid);
    layout.append(panel, results);
    results.append(grid);
    document.body.append(backdrop);

    const setPanelOpen = (open) => {
      panel.style.transform = "";
      panel.style.transition = "";
      panel.classList.toggle("is-open", open);
      backdrop.classList.toggle("is-open", open);
      document.body.style.overflow = open ? "hidden" : "";
    };
    backdrop.addEventListener("click", () => setPanelOpen(false));
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") setPanelOpen(false); });

    let allProducts = [];
    const selected = { brands: new Set(), colors: new Set(), storages: new Set(), models: new Set(), inStock: false, sale: false, min: "", max: "", sort: "newest" };
    const option = (kind, value, extra = "") => `<label class="pl-filter-option">${extra}<input type="checkbox" data-filter-kind="${kind}" value="${escapeHtml(value)}"><span>${escapeHtml(value)}</span></label>`;
    const detail = (title, content, open = false) => `<details class="pl-filter-section"${open ? " open" : ""}><summary>${title}</summary><div class="pl-filter-options">${content}</div></details>`;

    // «برند» و «دسته‌بندی»: لینک به صفحهٔ همان بخش برای برند/نوع دیگر؛ چون هر صفحه فقط کالاهای خودش را دارد،
    // این لینک‌ها به کاربر اجازه می‌دهند بدون برگشتن به منو برند یا دستهٔ دیگر را انتخاب کند.
    function navMarkup() {
      const chip = (label, href, current) => `<a class="pl-nav-chip${current ? " is-current" : ""}" href="${href}"${current ? ' aria-current="page"' : ""}>${escapeHtml(label)}</a>`;
      const section = (title, chips) => (chips.length > 1 ? detail(title, chips.join(""), true) : "");
      const short = { case: "قاب", glass: "گلس", charger: "شارژر", bag: "کیف" };
      let m = path.match(/^\/accessories\/(apple|samsung|xiaomi)(?:\/(case|glass|charger|bag))?$/);
      if (m) {
        const [, brandKey, typeKey] = m;
        const types = [chip("همه", "/accessories/" + brandKey, !typeKey), ...Object.keys(accessoryTypes).map((t) => chip(short[t], "/accessories/" + brandKey + "/" + t, typeKey === t))];
        const brands = Object.keys(accessoryBrands).map((b) => chip(accessoryBrands[b], "/accessories/" + b + (typeKey ? "/" + typeKey : ""), b === brandKey));
        return section("دسته‌بندی", types) + section("برند", brands);
      }
      if (path === "/accessories") {
        return section("برند", Object.keys(accessoryBrands).map((b) => chip(accessoryBrands[b], "/accessories/" + b, false)));
      }
      const families = [
        { all: "/mobiles", items: [["اپل", "/iphone"], ["سامسونگ", "/samsung"], ["شیائومی", "/xiaomi"]] },
        { all: "/tablets", items: [["اپل", "/ipad"], ["سامسونگ", "/samsungtab"], ["شیائومی", "/xiaomitab"]] },
      ];
      const family = families.find((f) => f.items.some((item) => item[1] === path) || f.all === path);
      if (family) return section("برند", [chip("همه", family.all, path === family.all), ...family.items.map(([label, href]) => chip(label, href, path === href))]);
      return "";
    }

    panel.innerHTML = `<div class="pl-filter-head"><span>فیلترها</span><div class="pl-filter-head-actions"><button type="button" class="pl-filter-reset">حذف فیلترها</button><button type="button" class="pl-filter-close" aria-label="بستن فیلترها" title="بستن"><i class="ti ti-x"></i></button></div></div>
      ${navMarkup()}
      <label class="pl-filter-stock"><span>فقط کالاهای موجود</span><input type="checkbox" data-filter-stock></label>
      <label class="pl-filter-stock" data-filter-sale-row hidden><span>فقط کالاهای تخفیف‌دار</span><input type="checkbox" data-filter-sale></label>
      ${detail("بازه قیمت", `<div class="pl-price-fields"><input class="pl-price-field" inputmode="numeric" data-filter-min placeholder="از (تومان)"><input class="pl-price-field" inputmode="numeric" data-filter-max placeholder="تا (تومان)"></div>`, true)}
      <div data-filter-dynamic></div>`;
    panel.querySelector(".pl-filter-close").addEventListener("click", () => setPanelOpen(false));
    results.insertAdjacentHTML("afterbegin", `<div class="pl-catalog-toolbar"><button type="button" class="pl-mobile-filter-btn"><i class="ti ti-adjustments-horizontal"></i> فیلترها</button><span class="pl-catalog-count"></span><select class="pl-catalog-sort" aria-label="مرتب‌سازی"><option value="newest">جدیدترین</option><option value="price-asc">ارزان‌ترین</option><option value="price-desc">گران‌ترین</option><option value="rating">بیشترین امتیاز</option></select></div>`);
    results.querySelector(".pl-mobile-filter-btn").addEventListener("click", () => setPanelOpen(true));

    // مرتب‌سازی با چیپ (select همچنان منبع مقدار است و مخفی می‌شود) + ردیف فیلترهای فعال + دکمهٔ «نمایش N کالا» در کشوی موبایل
    const sortSelect = results.querySelector(".pl-catalog-sort");
    const sortChips = document.createElement("div");
    sortChips.className = "pl-sort-chips";
    sortChips.setAttribute("role", "group");
    sortChips.setAttribute("aria-label", "مرتب‌سازی");
    sortChips.innerHTML = Array.from(sortSelect.options).map((o) => `<button type="button" class="pl-sort-chip" data-sort="${escapeHtml(o.value)}">${escapeHtml(o.textContent)}</button>`).join("");
    const activeFilters = document.createElement("div");
    activeFilters.className = "pl-active-filters";
    activeFilters.hidden = true; // تا وقتی فیلتری فعال نیست جا نمی‌گیرد (وگرنه با رسیدن محصولات فهرست ۱۲ پیکسل بالا می‌پرید)
    results.querySelector(".pl-catalog-toolbar").after(sortChips, activeFilters);
    const applyBar = document.createElement("div");
    applyBar.className = "pl-filter-apply";
    applyBar.innerHTML = '<button type="button" class="pl-filter-apply-btn">نمایش کالاها</button>';
    panel.append(applyBar);
    applyBar.querySelector("button").addEventListener("click", () => setPanelOpen(false));

    let filterSwipe = null;
    const clearFilterSwipe = () => {
      panel.style.transform = "";
      panel.style.transition = "";
      filterSwipe = null;
    };
    const finishFilterSwipe = (event) => {
      if (!filterSwipe || event.pointerId !== filterSwipe.pointerId) return;
      const distance = Math.max(0, event.clientX - filterSwipe.startX);
      const shouldClose = filterSwipe.axis === "horizontal" && distance >= Math.max(72, panel.clientWidth * 0.22);
      clearFilterSwipe();
      if (shouldClose) setPanelOpen(false);
    };
    panel.addEventListener("pointerdown", (event) => {
      if (!window.matchMedia("(max-width: 800px)").matches || !panel.classList.contains("is-open") || event.pointerType === "mouse") return;
      filterSwipe = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, axis: null };
      panel.setPointerCapture?.(event.pointerId);
    });
    panel.addEventListener("pointermove", (event) => {
      if (!filterSwipe || event.pointerId !== filterSwipe.pointerId) return;
      const deltaX = event.clientX - filterSwipe.startX;
      const deltaY = event.clientY - filterSwipe.startY;
      if (!filterSwipe.axis && Math.max(Math.abs(deltaX), Math.abs(deltaY)) > 8) filterSwipe.axis = deltaX > Math.abs(deltaY) ? "horizontal" : "vertical";
      if (filterSwipe.axis !== "horizontal" || deltaX <= 0) return;
      event.preventDefault();
      panel.style.transition = "none";
      panel.style.transform = "translateX(" + Math.min(deltaX, panel.clientWidth) + "px)";
    });
    panel.addEventListener("pointerup", finishFilterSwipe);
    panel.addEventListener("pointercancel", finishFilterSwipe);

    function normalizeNumber(value) {
      return Number(String(value || "").replace(/[٬,]/g, "").replace(/[۰-۹]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit))) || 0;
    }
    function renderOptions() {
      const brands = uniqueValues(allProducts, (p) => p.brand).sort();
      const colors = uniqueValues(allProducts, (p) => (p.colors || []).map((c) => typeof c === "string" ? c : c?.name)).sort();
      const colorHex = new Map();
      allProducts.forEach((p) => (p.colors || []).forEach((c) => { if (c?.name && c?.hex) colorHex.set(c.name, c.hex); }));
      const storages = uniqueValues(allProducts, (p) => [...(p.storages || []), ...(p.variants || []).map((v) => v?.storage)]).sort();
      // «تخفیف‌دار» فقط وقتی نشان داده می‌شود که حداقل یک کالای این صفحه تخفیف داشته باشد.
      panel.querySelector("[data-filter-sale-row]").hidden = !allProducts.some((p) => !isOutOfStock(p) && priceInfo(p).percent > 0);
      const models = uniqueValues(allProducts, (p) => p.compatibleModels).sort((a, b) => a.localeCompare(b, "fa"));
      const dynamic = panel.querySelector("[data-filter-dynamic]");
      dynamic.innerHTML = (models.length ? detail("سازگار با", models.map((v) => option("models", v)).join(""), true) : "") + (brands.length > 1 ? detail("برند", brands.map((v) => option("brands", v)).join(""), true) : "") +
        (colors.length ? detail("رنگ", colors.map((v) => option("colors", v, `<span class="pl-filter-color" style="background:${escapeHtml(colorHex.get(v) || "#e2e8f0")}"></span>`)).join("")) : "") +
        (storages.length ? detail("حافظه", storages.map((v) => option("storages", v)).join("")) : "");
    }
    function matches(product) {
      const productColors = (product.colors || []).map((c) => String(typeof c === "string" ? c : c?.name || "").trim());
      const productStorages = [...(product.storages || []), ...(product.variants || []).map((v) => v?.storage)].map((v) => String(v || "").trim());
      const stock = Math.max(0, Number(product.stock) || 0);
      const productPrice = priceInfo(product).final;
      return (!selected.inStock || (!isOutOfStock(product) && stock > 0)) &&
        (!selected.sale || (!isOutOfStock(product) && priceInfo(product).percent > 0)) &&
        (!selected.min || productPrice >= normalizeNumber(selected.min)) &&
        (!selected.max || productPrice <= normalizeNumber(selected.max)) &&
        (!selected.brands.size || selected.brands.has(String(product.brand || "").trim())) &&
        (!selected.colors.size || productColors.some((v) => selected.colors.has(v))) &&
        (!selected.storages.size || productStorages.some((v) => selected.storages.has(v))) &&
        (!selected.models.size || (product.compatibleModels || []).some((v) => selected.models.has(String(v).trim())));
    }
    function render() {
      const products = allProducts.filter(matches).sort((a, b) => {
        if (selected.sort === "price-asc") return priceInfo(a).final - priceInfo(b).final;
        if (selected.sort === "price-desc") return priceInfo(b).final - priceInfo(a).final;
        if (selected.sort === "rating") return Number(b.rating || 0) - Number(a.rating || 0);
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });
      grid.innerHTML = products.length ? products.map(card).join("").replace(/loading="lazy"/, 'loading="eager" fetchpriority="high"').replace(/loading="lazy"/, 'loading="eager"') : '<div class="pl-catalog-loading">کالایی با این فیلترها پیدا نشد.</div>';
      const count = results.querySelector(".pl-catalog-count");
      if (count) count.textContent = products.length.toLocaleString("fa-IR") + " کالا";
      sortChips.querySelectorAll(".pl-sort-chip").forEach((chip) => chip.classList.toggle("is-active", chip.dataset.sort === selected.sort));
      const applyBtn = applyBar.querySelector("button");
      if (applyBtn) applyBtn.textContent = "نمایش " + products.length.toLocaleString("fa-IR") + " کالا";
      renderActiveFilters();
    }
    function renderActiveFilters() {
      const chips = [];
      selected.brands.forEach((v) => chips.push({ kind: "brands", value: v, label: v }));
      selected.colors.forEach((v) => chips.push({ kind: "colors", value: v, label: v }));
      selected.storages.forEach((v) => chips.push({ kind: "storages", value: v, label: v }));
      selected.models.forEach((v) => chips.push({ kind: "models", value: v, label: "سازگار با " + v }));
      if (selected.inStock) chips.push({ kind: "inStock", label: "فقط موجود" });
      if (selected.sale) chips.push({ kind: "sale", label: "فقط تخفیف‌دار" });
      if (selected.min) chips.push({ kind: "min", label: "از " + normalizeNumber(selected.min).toLocaleString("fa-IR") });
      if (selected.max) chips.push({ kind: "max", label: "تا " + normalizeNumber(selected.max).toLocaleString("fa-IR") });
      activeFilters.hidden = !chips.length;
      activeFilters.innerHTML = chips.map((c) => `<button type="button" class="pl-active-chip" data-kind="${c.kind}" data-value="${escapeHtml(c.value || "")}">${escapeHtml(c.label)} <i class="ti ti-x"></i></button>`).join("") +
        (chips.length > 1 ? '<button type="button" class="pl-active-clear">حذف همه</button>' : "");
    }
    sortChips.addEventListener("click", (event) => {
      const chip = event.target.closest(".pl-sort-chip");
      if (!chip) return;
      sortSelect.value = chip.dataset.sort;
      selected.sort = chip.dataset.sort;
      render();
    });
    activeFilters.addEventListener("click", (event) => {
      if (event.target.closest(".pl-active-clear")) return panel.querySelector(".pl-filter-reset").click();
      const chip = event.target.closest(".pl-active-chip");
      if (!chip) return;
      const { kind, value } = chip.dataset;
      if (kind === "inStock") { selected.inStock = false; panel.querySelector("[data-filter-stock]").checked = false; }
      else if (kind === "sale") { selected.sale = false; panel.querySelector("[data-filter-sale]").checked = false; }
      else if (kind === "min" || kind === "max") { selected[kind] = ""; panel.querySelector(kind === "min" ? "[data-filter-min]" : "[data-filter-max]").value = ""; }
      else {
        selected[kind].delete(value);
        panel.querySelectorAll('[data-filter-kind="' + kind + '"]').forEach((input) => { if (input.value === value) input.checked = false; });
      }
      render();
    });
    panel.addEventListener("change", (event) => {
      const input = event.target;
      if (input.matches("[data-filter-stock]")) selected.inStock = input.checked;
      if (input.matches("[data-filter-sale]")) selected.sale = input.checked;
      if (input.matches("[data-filter-kind]")) selected[input.dataset.filterKind][input.checked ? "add" : "delete"](input.value);
      render();
    });
    panel.addEventListener("input", (event) => {
      if (event.target.matches("[data-filter-min]")) selected.min = event.target.value;
      if (event.target.matches("[data-filter-max]")) selected.max = event.target.value;
      render();
    });
    results.querySelector(".pl-catalog-sort").addEventListener("change", (event) => { selected.sort = event.target.value; render(); });
    panel.querySelector(".pl-filter-reset").addEventListener("click", () => {
      selected.brands.clear(); selected.colors.clear(); selected.storages.clear(); selected.models.clear(); selected.inStock = false; selected.sale = false; selected.min = ""; selected.max = "";
      panel.querySelectorAll("input").forEach((input) => { input.checked = false; if (input.type !== "checkbox") input.value = ""; });
      render();
    });
    return { setProducts(products) { allProducts = products; renderOptions(); render(); } };
  }

  const catalogFilters = mountCatalogFilters();

  const requestedParams = new URLSearchParams(window.location.search);
  const requestedCategory = requestedParams.get("category");
  const requestedBrand = requestedParams.get("brand");
  const isApplePhoneCatalog = path === "/iphone" || path === "/mobile/apple";
  const isConsoleCatalog = path === "/console";
  const params = new URLSearchParams({
    // فیلتر و مرتب‌سازی در مرورگر انجام می‌شود؛ بنابراین باید کل موجودی این
    // دسته دریافت شود تا محصولات قدیمی‌تر یا تخفیف‌خورده از فهرست حذف نشوند.
    limit: "100",
  });
  const categoryForRequest = requestedCategory || config.category;
  // در داده‌های قدیمی بعضی آیفون‌ها با دستهٔ «آیفون» یا «عمومی» ثبت شده‌اند.
  // صفحهٔ اپل ابتدا همهٔ محصولات برند اپل را می‌گیرد و پایین‌تر فقط آیفون‌ها
  // را نگه می‌دارد تا محصول معتبر به‌خاطر دسته‌بندی قدیمی گم نشود.
  if (categoryForRequest && !(isApplePhoneCatalog && !requestedCategory) && !(isConsoleCatalog && !requestedCategory)) {
    params.set("category", categoryForRequest);
  }
  if ((requestedBrand || config.brand) && !(isApplePhoneCatalog && !requestedBrand)) {
    params.set("brand", requestedBrand || config.brand);
  }
  if (isApplePhoneCatalog && !requestedCategory && !requestedBrand) {
    params.set("search", "iphone");
  }
  if (isConsoleCatalog && !requestedCategory && !requestedBrand) {
    params.set("search", "console");
  }

  // دادهٔ قدیمیِ داخل HTML فقط نقش پشتیبان دارد. قبل از اولین رنگ‌کردن
  // صفحه پنهان می‌شود تا کاربر هرگز جابه‌جایی بین کارت‌های قدیمی و دیتابیس را نبیند.
  const fallbackHtml = grid.innerHTML;
  grid.dataset.databaseCatalog = "loading";
  grid.setAttribute("aria-busy", "true");
  const loadingCard = '<div class="pl-catalog-skeleton" aria-hidden="true"><div class="pl-catalog-skeleton__image"></div><div class="pl-catalog-skeleton__line pl-catalog-skeleton__line--short"></div><div class="pl-catalog-skeleton__line"></div><div class="pl-catalog-skeleton__footer"></div></div>';
  grid.innerHTML = Array.from({ length: Number(params.get("limit")) || 24 }, () => loadingCard).join("");
  grid.style.visibility = "visible";

  const catalogRequestController = new AbortController();
  const catalogRequestTimer = window.setTimeout(
    () => catalogRequestController.abort(),
    7000,
  );

  fetch("/api/products?" + params, { signal: catalogRequestController.signal, cache: "default" })
    .then((response) => {
      if (!response.ok) throw new Error("catalog request failed");
      return response.json();
    })
    .then((data) => {
      if (!data.success || !Array.isArray(data.products)) {
        throw new Error("catalog is empty");
      }

      if (!data.products.length) {
        if (config.noFallback) {
          grid.innerHTML =
            '<div class="pl-catalog-loading">هنوز محصولی برای این برند ثبت نشده است.</div>';
          grid.dataset.databaseCatalog = "empty";
          return;
        }
        throw new Error("catalog is empty");
      }

      // فقط همین مسیر اجازهٔ بازنویسی گرید را دارد؛ هیچ observer یا اسکریپت
      // موازی نباید دادهٔ قدیمی را دوباره برگرداند.
      const catalogProducts = isApplePhoneCatalog && !requestedCategory
        ? data.products.filter((product) => {
            const name = String(product.name || "").trim();
            const brand = String(product.brand || "").trim();
            const category = String(product.category || "").trim();
            // نام کامل فروشگاهی معمولاً با «گوشی موبایل اپل مدل» شروع می‌شود؛
            // وجود iPhone/آیفون در هر بخش نام برای شناسایی محصول کافی است.
            const isIphoneName = /iphone|آیفون|ایفون/i.test(name);
            const isAppleBrand = /(?:^|\s)(?:اپل|apple)(?:\s|$)/i.test(brand);
            const isMobileCategory = /^(?:موبایل|mobile|گوشی موبایل|گوشی|phone|آیفون|ایفون|iphone)$/i.test(category);
            return isIphoneName || (isAppleBrand && isMobileCategory);
          })
        : data.products;
      catalogFilters.setProducts(catalogProducts);
      grid.dataset.databaseCatalog = "ready";
      const updateAmazingTimers = () => {
        let expired = false;
        grid.querySelectorAll("[data-amazing-end]").forEach((el) => {
          const diff = new Date(el.dataset.amazingEnd).getTime() - Date.now();
          if (diff <= 0) { expired = true; return; }
          const h = Math.floor(diff / 3600000);
          const m = Math.floor((diff % 3600000) / 60000);
          const s = Math.floor((diff % 60000) / 1000);
          el.textContent = h + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0") + " باقی‌مانده";
        });
        if (expired) window.location.reload();
      };
      updateAmazingTimers();
      window.setInterval(updateAmazingTimers, 1000);
    })
    .catch(() => {
      if (config.noFallback) {
        grid.innerHTML =
          '<div class="pl-catalog-loading">خطا در دریافت محصولات. دوباره تلاش کنید.</div>';
        grid.dataset.databaseCatalog = "error";
        return;
      }
      // اگر API واقعاً در دسترس نبود، صفحه همچنان قابل استفاده می‌ماند.
      grid.innerHTML = fallbackHtml;
      grid.dataset.databaseCatalog = "fallback";
    })
    .finally(() => {
      window.clearTimeout(catalogRequestTimer);
      grid.removeAttribute("aria-busy");
    });
})();

// کارت‌های فشردهٔ فهرست محصول در دسکتاپ
(() => {
  const compactCatalogStyle = document.createElement("style");
  compactCatalogStyle.id = "compact-product-list-cards";
  compactCatalogStyle.textContent = `
    @media (min-width: 769px) {
      .iphone-grid, .samsung-grid, .xiaomi-grid, .prod-grid, .xiaomitab-grid, .console-grid, .grid {
        grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
        gap: 0 !important;
      }
      .pl-catalog-card { padding: 10px !important; }
      .pl-catalog-media, .pl-catalog-image, .pl-catalog-card .iphone-card-image, .pl-catalog-card .samsung-card-image, .pl-catalog-card .xiaomi-card-image, .pl-catalog-card .prod-card-image, .pl-catalog-card .xiaomitab-card-image, .pl-catalog-card .console-card-image {
        height: 200px !important;
        min-height: 200px !important;
        flex-basis: 200px !important;
        margin: 26px auto 8px !important;
        padding: 4px !important;
      }
      .pl-catalog-brand { font-size: 11px !important; line-height: 16px !important; height: 16px !important; }
      .pl-catalog-card .iphone-card-name, .pl-catalog-card .samsung-card-name, .pl-catalog-card .xiaomi-card-name, .pl-catalog-card .prod-card-name, .pl-catalog-card .xiaomitab-card-name, .pl-catalog-card .console-card-name, .pl-catalog-card .card-name {
        font-size: 13px !important; line-height: 22px !important; height: 44px !important; min-height: 44px !important;
      }
      .pl-catalog-footer { min-height: 42px !important; gap: 2px !important; }
      .pl-catalog-price, .pl-catalog-status { font-size: 12px !important; }
    }
  `;
  document.head.appendChild(compactCatalogStyle);
})();
