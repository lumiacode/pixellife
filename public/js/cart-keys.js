/* تغییر نام کلیدهای ذخیره‌سازی مرورگر از digishop_* به pixellife_* با حفظ کامل سازگاری.
   این فایل باید قبل از همهٔ اسکریپت‌های درون‌خطی صفحه اجرا شود (در <head> تزریق می‌شود):
   هر خواندن/نوشتن با نام‌های قدیمی، شفاف به نام‌های جدید پیکسل‌لایف ترجمه می‌شود و
   داده‌های موجود کاربران (سبد خرید و علاقه‌مندی‌ها) یک‌بار به کلیدهای جدید منتقل می‌شود؛
   هیچ سبد یا علاقه‌مندی از دست نمی‌رود و صفحه‌های فعلی بدون تغییر کار می‌کنند. */
(function () {
  "use strict";
  if (window.__plCartKeys) return;
  window.__plCartKeys = true;

  var RENAME = { digishop_cart: "pixellife_cart", digishop_wishlist: "pixellife_wishlist" };
  var getItem = Storage.prototype.getItem;
  var setItem = Storage.prototype.setItem;
  var removeItem = Storage.prototype.removeItem;

  Storage.prototype.getItem = function (key) {
    return getItem.call(this, Object.prototype.hasOwnProperty.call(RENAME, key) ? RENAME[key] : key);
  };
  Storage.prototype.setItem = function (key, value) {
    return setItem.call(this, Object.prototype.hasOwnProperty.call(RENAME, key) ? RENAME[key] : key, String(value));
  };
  Storage.prototype.removeItem = function (key) {
    return removeItem.call(this, Object.prototype.hasOwnProperty.call(RENAME, key) ? RENAME[key] : key);
  };

  // مهاجرت یک‌بارهٔ دادهٔ قدیمی: اگر فقط دادهٔ قدیمی هست، به نام جدید منتقل می‌شود؛
  // اگر هر دو هست و محتوایشان یکی است، نسخهٔ قدیمی پاک می‌شود؛ در غیر این صورت قدیمی به‌عنوان پشتیبان می‌ماند.
  Object.keys(RENAME).forEach(function (oldKey) {
    var newKey = RENAME[oldKey];
    try {
      var oldValue = getItem.call(localStorage, oldKey);
      if (oldValue == null) return;
      var newValue = getItem.call(localStorage, newKey);
      if (newValue == null) setItem.call(localStorage, newKey, oldValue);
      else if (newValue === oldValue) removeItem.call(localStorage, oldKey);
    } catch (error) { /* حافظهٔ پر یا حالت خصوصی مرورگر؛ رفتار پیش‌فرض حفظ می‌شود */ }
  });
})();
