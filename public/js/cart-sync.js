/* هم‌گام‌سازی سبد خرید بین دستگاه‌های یک حساب کاربری (موبایل ↔ کامپیوتر).
   سبد مرورگر (pixellife_cart) با سبد سمت سرور (/api/cart) هم‌گام می‌شود:
   - ورود به صفحه در حالت واردشده: اگر این دستگاه سبد خالی ولی حساب سبد داشته باشد، از سرور بیاور؛
     اگر هر دو سبد داشته باشند، با ادغام سمت سرور یکی می‌شوند (تعداد هر کالا = بیشترین مقدار).
   - هر تغییر سبد در همین دستگاه (رویداد cartUpdated) با تأخیر کوتاه روی سرور ذخیره می‌شود.
     حذف کالا به‌صورت «نشانگر حذف» (tombstone) هم ارسال می‌شود تا در دستگاه‌های دیگر هم حذف شود —
     بدون نشانگر، ادغام اتحادی (union) کالای حذف‌شده را دوباره زنده می‌کرد.
   - صفحهٔ باز هر ۳۰ ثانیه و هنگام بازگشت به تب، سبد را از سرور می‌کشد؛ پس حذف/افزودن در دستگاه
     دیگر بدون رفرش صفحه (حداکثر تا ~۳۰ ثانیه بعد) همین‌جا اعمال می‌شود.
   - افزودن دوبارهٔ کالای حذف‌شده، نشانگر حذف را باطل می‌کند (restored) تا کالا در همهٔ دستگاه‌ها بماند.
   سبد کاربر مهمان فقط محلی می‌ماند و پس از ورود، اولین بار روی حساب ذخیره می‌شود.
   پاک شدن سبد بعد از پرداخت موفق هم خودبه‌خود روی سرور اعمال می‌شود (همان مسیر cartUpdated). */
(function () {
  "use strict";
  if (window.__plCartSync) return;
  window.__plCartSync = true;

  var CART_KEY = "pixellife_cart";
  var TOMB_KEY = "pixellife_cart_deleted"; // نشانگرهای حذف این مرورگر: [{key, at}]
  var SYNCED_KEY = "pixellife_cart_synced"; // آخرین وضعیتی که با موفقیت روی سرور ذخیره شد
  var PUSH_DELAY_MS = 1200;
  var PULL_MIN_GAP_MS = 15000;
  var POLL_INTERVAL_MS = 30000;
  var MAX_ITEMS = 60;
  var TOMB_MAX = 100;
  var TOMB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var pushTimer = null;
  var applyingRemote = false; // در حین نوشتن وضعیت واصله از سرور، diff و push نباید اجرا شود
  var pullInFlight = false;
  var lastPullAt = 0;
  var lastSnapshot = [];
  var tombs = loadTombs();
  var pendingRestored = {}; // کلید → true؛ تا ذخیرهٔ موفق بعدی روی سرور

  // همان کلیدِ یکتای کالا+تنوع در backend/routes/cart.js — دو طرف باید یکسان بمانند
  function keyOf(item) {
    return [
      String(item && item.id != null ? item.id : ""),
      (item && item.color) || "",
      (item && item.storage) || "",
      (item && item.warranty) || "",
      (item && item.brand) || "",
    ].join("|");
  }

  function readLocal() {
    try {
      return JSON.parse(localStorage.getItem(CART_KEY)) || [];
    } catch (error) {
      return [];
    }
  }

  function writeLocal(items) {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(Array.isArray(items) ? items : []));
    } catch (error) { /* حافظهٔ پر؛ هم‌گام‌سازی بعدی دوباره تلاش می‌کند */ }
    window.dispatchEvent(new Event("cartUpdated"));
  }

  function snapshotNow() {
    lastSnapshot = readLocal();
  }

  function loadTombs() {
    try {
      var raw = JSON.parse(localStorage.getItem(TOMB_KEY));
      if (!Array.isArray(raw)) return [];
      var now = Date.now();
      return raw
        .filter(function (t) { return t && typeof t.key === "string" && t.key && now - (Number(t.at) || 0) < TOMB_TTL_MS; })
        .slice(0, TOMB_MAX);
    } catch (error) {
      return [];
    }
  }

  function saveTombs() {
    try {
      localStorage.setItem(TOMB_KEY, JSON.stringify(tombs.slice(0, TOMB_MAX)));
    } catch (error) { /* حافظهٔ پر */ }
  }

  function recordTombstones(keys) {
    var changed = false;
    (Array.isArray(keys) ? keys : []).forEach(function (key) {
      if (!key) return;
      for (var i = 0; i < tombs.length; i += 1) {
        if (tombs[i].key === key) { tombs[i].at = Date.now(); changed = true; return; }
      }
      tombs.push({ key: key, at: Date.now() });
      changed = true;
    });
    if (changed) saveTombs();
  }

  function activeTombstones() {
    var now = Date.now();
    tombs = tombs.filter(function (t) { return t && typeof t.key === "string" && now - (Number(t.at) || 0) < TOMB_TTL_MS; });
    return tombs.slice(0, TOMB_MAX).map(function (t) { return { key: t.key, at: t.at }; });
  }

  function readSynced() {
    try {
      return JSON.parse(localStorage.getItem(SYNCED_KEY));
    } catch (error) {
      return null;
    }
  }

  function saveSynced(items) {
    try {
      localStorage.setItem(SYNCED_KEY, JSON.stringify(Array.isArray(items) ? items : []));
    } catch (error) { /* حافظهٔ پر */ }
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

  // تفاوت وضعیت فعلی سبد با وضعیت قبلی: کالاهای حذف‌شده → نشانگر حذف؛
  // افزودن دوبارهٔ کالای نشان‌دار → ابطال نشانگر و ارسال restored در push بعدی.
  function diffAgainst(previous) {
    var current = readLocal();
    var currentKeys = {};
    var previousKeys = {};
    current.forEach(function (item) { if (item && item.id != null) currentKeys[keyOf(item)] = true; });
    (Array.isArray(previous) ? previous : []).forEach(function (item) { if (item && item.id != null) previousKeys[keyOf(item)] = true; });
    var removed = [];
    Object.keys(previousKeys).forEach(function (key) { if (!currentKeys[key]) removed.push(key); });
    var added = [];
    Object.keys(currentKeys).forEach(function (key) { if (!previousKeys[key]) added.push(key); });
    if (removed.length) recordTombstones(removed);
    added.forEach(function (key) {
      var hadTombstone = tombs.some(function (t) { return t.key === key; });
      if (hadTombstone) {
        tombs = tombs.filter(function (t) { return t.key !== key; });
        saveTombs();
        pendingRestored[key] = true;
      }
    });
  }

  function onCartMutated() {
    if (applyingRemote) { snapshotNow(); return; }
    diffAgainst(lastSnapshot);
    snapshotNow();
    schedulePush();
  }

  function schedulePush() {
    if (!isLoggedIn()) return;
    if (pushTimer) return;
    pushTimer = setTimeout(function () {
      pushTimer = null;
      var items = readLocal();
      api("/api/cart/sync", {
        items: items.slice(0, MAX_ITEMS),
        deleted: activeTombstones(),
        restored: Object.keys(pendingRestored),
      }).then(function (res) {
        if (res && res.success) {
          // بعد از تأیید سرور، نشانگر محلیِ کلیدهای احیاشده هم باید پاک شود؛
          // وگرنه در pushهای بعدی دوباره به‌عنوان deleted به سرور می‌رسید و کالا دوباره حذف می‌شد.
          var restoredNow = Object.keys(pendingRestored);
          if (restoredNow.length) {
            tombs = tombs.filter(function (t) { return restoredNow.indexOf(t.key) === -1; });
            saveTombs();
          }
          pendingRestored = {};
          saveSynced(items);
        }
      });
    }, PUSH_DELAY_MS);
  }

  function pull() {
    if (!isLoggedIn() || pullInFlight) return;
    pullInFlight = true;
    lastPullAt = Date.now();
    api("/api/cart").then(function (res) {
      pullInFlight = false;
      if (!res || !res.success || !Array.isArray(res.items)) return;
      var serverItems = res.items;
      var tombMap = {};
      (Array.isArray(res.tombstones) ? res.tombstones : []).forEach(function (t) {
        if (t && typeof t.key === "string") tombMap[t.key] = true;
      });
      var serverTombKeys = Object.keys(tombMap);
      if (serverTombKeys.length) {
        // همهٔ نشانگرهای حذف سرور باید در این مرورگر هم ثبت شوند؛ نه فقط آن‌هایی که آیتم محلی را پاک می‌کنند.
        // وگرنه افزودن دوبارهٔ کالای حذف‌شده در دستگاه دیگر (مثلاً موقع خرید) بی‌صدا رد می‌شد:
        // سرور نشانگر را همچنان فعال نگه می‌داشت و در نخستین واکشی بعدی سبد «خودبه‌خود» خالی می‌شد
        // (کالا در صفحهٔ پرداخت ناپدید می‌شد). با این ثبت، افزودن دوباره restored می‌فرستد
        // و نشانگر سرور باطل می‌شود؛ حذفِ انجام‌شده در دستگاه دیگر هم همچنان معتبر می‌ماند.
        // کلیدهای در انتظار restored نباید دوباره ثبت شوند؛ وگرنه نشانگرِ در شرفِ ابطال،
        // در pushهای بعدی دوباره به سرور می‌رسید و کالا دوباره حذف می‌شد.
        recordTombstones(serverTombKeys.filter(function (key) { return !pendingRestored[key]; }));
      }
      var local = readLocal();
      // کالایی که کاربر صریحاً دوباره افزوده (restored در انتظار ارسال) نباید با واکشیِ هم‌زمان پاک شود؛
      // افزودن دوباره از نشانگر حذف دستگاه دیگر قوی‌تر است تا ارسال restored خودش را به سرور برساند.
      var surviving = local.filter(function (item) { return item && item.id != null && (!tombMap[keyOf(item)] || pendingRestored[keyOf(item)]); });
      if (surviving.length !== local.length) {
        // این کالاها در دستگاه دیگری حذف شده‌اند؛ اینجا هم حذف می‌شوند (نشانگر محلی می‌ماند
        // تا اگر کاربر دوباره افزود، restored به سرور برسد)
        var removedKeys = [];
        local.forEach(function (item) { if (item && item.id != null && tombMap[keyOf(item)] && !pendingRestored[keyOf(item)]) removedKeys.push(keyOf(item)); });
        recordTombstones(removedKeys);
        applyingRemote = true;
        writeLocal(surviving);
        applyingRemote = false;
        snapshotNow();
        local = surviving;
      }
      if (!local.length && serverItems.length) {
        // این دستگاه تازه است و حساب کاربری روی دستگاه دیگری سبد داشته: از سرور بیاور
        applyingRemote = true;
        writeLocal(serverItems.filter(function (item) { return item && item.id != null && !tombMap[keyOf(item)]; }).slice(0, MAX_ITEMS));
        applyingRemote = false;
        snapshotNow();
        saveSynced(readLocal());
      } else if (local.length && serverItems.length) {
        // هر دو سبد دارند: ادغام سمت سرور (یکتا بر اساس کالا و تنوع + احترام به نشانگرهای حذف)
        api("/api/cart/sync", {
          items: local.slice(0, MAX_ITEMS),
          mode: "merge",
          deleted: activeTombstones(),
          restored: Object.keys(pendingRestored),
        }).then(function (merged) {
          if (!merged || !merged.success || !Array.isArray(merged.items)) return;
          applyingRemote = true;
          writeLocal(merged.items.slice(0, MAX_ITEMS));
          applyingRemote = false;
          snapshotNow();
          // نشانگر محلیِ کلیدهای احیاشده هم پاک شود تا در pushهای بعدی دوباره deleted نشوند
          var restoredNow = Object.keys(pendingRestored);
          if (restoredNow.length) {
            tombs = tombs.filter(function (t) { return restoredNow.indexOf(t.key) === -1; });
            saveTombs();
          }
          pendingRestored = {};
          saveSynced(merged.items);
        });
      } else if (local.length && !serverItems.length) {
        // سبد مهمانِ محلی هست و حساب روی سرور خالی است: اولین بار بارگذاری شود
        schedulePush();
      }
    });
  }

  function pullThrottled() {
    if (Date.now() - lastPullAt < PULL_MIN_GAP_MS) return;
    pull();
  }

  // ورود/خروج در همین تب هم تشخیص داده شود (رویداد storage فقط در تب‌های دیگر صدا زده می‌شود)
  var lastSeenUser = null;
  function checkLoginChange() {
    var current = isLoggedIn();
    if (current && lastSeenUser === false) pull();
    lastSeenUser = current;
  }

  window.addEventListener("cartUpdated", onCartMutated);
  window.addEventListener("storage", function (event) {
    if (event.key === CART_KEY) {
      // تغییر سبد در تب دیگر همین مرورگر: نمایش تازه + ثبت روی سرور
      window.dispatchEvent(new Event("cartUpdated"));
    }
  });
  window.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    checkLoginChange();
    pullThrottled();
  });
  setInterval(checkLoginChange, 5000);
  setInterval(function () { if (!document.hidden && isLoggedIn()) pullThrottled(); }, POLL_INTERVAL_MS);

  // حذف‌هایی که در همین مرورگر انجام شده ولی فرصت ارسال نداشته‌اند (مثلاً بستن سریع صفحه) از روی
  // آخرین وضعیت ذخیره‌شده روی سرور بازسازی می‌شوند تا در ادغام بعدی زنده نشوند.
  var synced = readSynced();
  if (synced && Array.isArray(synced)) diffAgainst(synced);
  snapshotNow();
  checkLoginChange();
  pull();
})();
