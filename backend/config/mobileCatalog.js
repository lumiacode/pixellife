// An explicit category takes precedence over a model name. Only uncategorized
// legacy products may be inferred from their name.
const mobileCategory = /^\s*(?:موبایل|mobile|گوشی موبایل|گوشی|phone|آیفون|ایفون|iphone|گوشی اپل|apple phone)\s*$/i;
const unspecifiedCategory = /^\s*(?:عمومی|general|uncategorized)?\s*$/i;
const legacyPhoneName = /^(?!.*(?:قاب|کاور|گلس|محافظ|کیف|جلد|شارژر|آداپتور|کابل|case|cover|protector|charger|cable|pouch|adapter|ipad|آیپد|ایپد|tablet|تبلت|galaxy\s*tab|xiaomi\s*pad|redmi\s*pad))(?:گوشی\s*موبایل|iphone|آیفون|ایفون|سامسونگ\s*galaxy|samsung\s*galaxy|شیائومی\s*(?:mi|redmi|poco)?|xiaomi\s*(?:mi|redmi|poco)?|redmi|poco)/i;

function mobileCatalogFilter() {
  return { $or: [
    { category: mobileCategory },
    { category: { $in: [null, unspecifiedCategory] }, name: legacyPhoneName },
  ] };
}

module.exports = { mobileCatalogFilter, mobileCategory, unspecifiedCategory, legacyPhoneName };
