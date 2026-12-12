/* هم‌گام‌سازی سبد خرید بین دستگاه‌های یک حساب کاربری (موبایل ↔ کامپیوتر).
   سبد مرورگر (pixellife_cart) با سبد سمت سرور (/api/cart) هم‌گام می‌شود:
   - ورود به صفحه در حالت واردشده: اگر این دستگاه سبد خالی ولی حساب سبد داشته باشد، از سرور بیاور؛
     اگر هر دو سبد داشته باشند، با ادغام سمت سرور یکی می‌شوند (تعداد هر کالا = بیشترین مقدار).
   - هر تغییر سبد در همین دستگاه (رویداد cartUpdated) با تأخیر کوتاه روی سرور ذخیره می‌شود.
   - تغییر سبد در تب دیگر هم به این تب نمایش داده می‌شود و روی سرور ثبت می‌گردد.
   سبد کاربر مهمان فقط محلی می‌ماند و پس از ورود، اولین بار روی حساب ذخیره می‌شود.
   پاک شدن سبد بعد از پرداخت موفق هم خودبه‌خود روی سرور اعمال می‌شود (همان مسیر cartUpdated). */
(function () {
  "use strict";
  if (window.__plCartSync) return;
  window.__plCartSync = true;

  var CART_KEY = "pixellife_cart";
  var PUSH_DELAY_MS = 1200;
  var MAX_ITEMS = 60;
  var pushTimer = null;
  var skipNextPush = false;
  var lastSeenUser = null;

  function readLocal() {
    try {
      return JSON.parse(localStorage.getItem(CART_KEY)) || [];
    } catch (error) {
      return [];
    }
  }

  function writeLocal(items, dispatch) {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(Array.isArray(items) ? items : []));
    } catch (error) { /* حافظهٔ پر؛ هم‌گام‌سازی بعدی دوباره تلاش می‌کند */ }
    if (dispatch !== false) window.dispatchEvent(new Event("cartUpdated"));
  }

  // ورود/خروج فقط با نشانی «user» در localStorage سنجیده می‌شود؛ توکن واقعی در کوکی httpOnly است
  // و خودکار با هر درخواست fetch (credentials: same-origin) همراه می‌شود.
  function isLoggedIn() {
    try {
      return Boolean(localStorage.getItem("user"));
    } catch (error) {
      return false;
    }
  }

  function api(url, body) {
    try {
      return fetch(url, {
        method: body ? "POST" : "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
        .then(function (res) {
          if (!res) return null;
          return res.json().catch(function () { return null; });
        })
        .catch(function () { return null; });
    } catch (error) {
      return Promise.resolve(null);
    }
  }

  function schedulePush() {
    if (!isLoggedIn()) return;
    if (skipNextPush) {
      skipNextPush = false;
      return;
    }
    if (pushTimer) return;
    pushTimer = setTimeout(function () {
      pushTimer = null;
      var items = readLocal();
      api("/api/cart/sync", { items: items.slice(0, MAX_ITEMS) });
    }, PUSH_DELAY_MS);
  }

  function pull() {
    if (!isLoggedIn()) return;
    api("/api/cart").then(function (res) {
      if (!res || !res.success || !Array.isArray(res.items)) return;
      var serverItems = res.items;
      var local = readLocal();
      if (!local.length && serverItems.length) {
        // این دستگاه تازه است و حساب کاربری روی دستگاه دیگری سبد داشته: از سرور بیاور
        skipNextPush = true;
        writeLocal(serverItems.slice(0, MAX_ITEMS));
      } else if (local.length && serverItems.length) {
        // هر دو سبد دارند: ادغام سمت سرور (یکتا بر اساس کالا و تنوع) و پذیرش نتیجه
        api("/api/cart/sync", { items: local.slice(0, MAX_ITEMS), mode: "merge" }).then(function (merged) {
          if (!merged || !merged.success || !Array.isArray(merged.items)) return;
          skipNextPush = true;
          writeLocal(merged.items);
        });
      } else if (local.length && !serverItems.length) {
        // سبد مهمانِ محلی هست و حساب روی سرور خالی است: اولین بار بارگذاری شود
        schedulePush();
      }
    });
  }

  // ورود/خروج در همین تب هم تشخیص داده شود (رویداد storage فقط در تب‌های دیگر صدا زده می‌شود)
  function checkLoginChange() {
    var current = isLoggedIn();
    if (current && lastSeenUser === false) pull();
    lastSeenUser = current;
  }

  window.addEventListener("cartUpdated", schedulePush);
  window.addEventListener("storage", function (event) {
    if (event.key === CART_KEY) {
      // تغییر سبد در تب دیگر: نمایش تازه در همین تب + ثبت روی سرور
      window.dispatchEvent(new Event("cartUpdated"));
      schedulePush();
    }
  });
  window.addEventListener("visibilitychange", function () {
    if (!document.hidden) checkLoginChange();
  });
  setInterval(checkLoginChange, 5000);
  checkLoginChange();
  pull();
})();
