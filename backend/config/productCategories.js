function normalizeText(value) {
  return String(value || "").trim().replace(/[يى]/g, "ی").replace(/[ك]/g, "ک").replace(/\s+/g, " ");
}

const CATEGORY_ALIASES = {
    "موبایل": [
      "موبایل",
      "mobile",
      "گوشی موبایل",
      "گوشی",
      "phone",
      "آیفون",
      "ایفون",
      "iphone",
      "گوشی اپل",
      "apple phone",
    ],
    "تبلت": ["تبلت", "tablet", "آیپد", "ایپد", "ipad", "ipad pro", "galaxy tab", "xiaomi pad", "redmi pad"],
    "لوازم جانبی موبایل": ["لوازم جانبی موبایل", "mobile accessories", "accessories", "کابل، شارژر و آداپتور", "کابل شارژ و آداپتور", "کابل و شارژر", "chargers", "cables", "chargers and adapters", "قاب و کاور", "قاب", "کاور", "قاب موبایل", "قاب گوشی", "case", "cases", "cover", "گلس و محافظ صفحه", "گلس", "محافظ صفحه", "screen protector", "کیف و جلد", "کیف", "جلد", "کیف موبایل", "کیف گوشی"],
    // زیرمجموعه‌های لوازم جانبی (صفحه‌های /accessories/<برند>/<نوع>): هر کدام فقط نام‌های خودش را می‌گیرد.
    "قاب و کاور": ["قاب و کاور موبایل", "قاب و کاور", "قاب", "کاور", "قاب موبایل", "قاب گوشی", "case", "cases", "cover", "phone case"],
    "گلس و محافظ صفحه": ["گلس و محافظ صفحه نمایش", "گلس و محافظ صفحه", "گلس", "محافظ صفحه", "محافظ صفحه نمایش", "screen protector", "glass"],
    "کیف و جلد": ["کیف و جلد موبایل", "کیف و جلد", "کیف", "جلد", "کیف موبایل", "کیف گوشی", "bag", "pouch"],
    "کابل، شارژر و آداپتور": ["کابل، شارژر و آداپتور", "کابل شارژ و آداپتور", "کابل و شارژر", "chargers", "cables", "chargers and adapters"],
    // محصولات کنسول در پنل‌های مختلف با نام‌های متفاوتی ثبت شده‌اند. همهٔ
    // نام‌های رایج سونی/پلی‌استیشن باید در صفحهٔ «کنسول بازی» دیده شوند.
    "کنسول بازی": [
      "کنسول بازی",
      "کنسول بازی سونی",
      "کنسول",
      "پلی استیشن",
      "پلی‌استیشن",
      "سونی پلی استیشن",
      "sony playstation",
      "playstation",
      "play station",
      "ps4",
      "ps5",
      "console",
      "gaming console",
      "xbox",
      "microsoft xbox",
      "ایکس باکس",
      "ایکس‌باکس",
      "مایکروسافت ایکس‌باکس",
    ],
    "هدفون و هندزفری": ["هدفون و هندزفری", "هدفون", "هندزفری", "هدفون بلوتوثی", "هندزفری بلوتوثی", "ایرپاد", "airpods", "headphones", "earphones", "earbuds"],
    "ساعت هوشمند": ["ساعت هوشمند", "ساعت", "اپل واچ", "apple watch", "گلکسی واچ", "galaxy watch", "smartwatch", "smart watch"],
  };

function canonicalCategory(value) {
  const normalized = normalizeText(value);
  const key = normalized.toLowerCase();
  if (!key) return "";
  for (const name of Object.keys(CATEGORY_ALIASES)) {
    if (normalizeText(name).toLowerCase() === key) return name;
  }
  const entries = Object.entries(CATEGORY_ALIASES).sort(([a], [b]) => Number(a === "لوازم جانبی موبایل") - Number(b === "لوازم جانبی موبایل"));
  for (const [name, aliases] of entries) {
    if (aliases.some((alias) => normalizeText(alias).toLowerCase() === key)) return name;
  }
  return normalized;
}

function categoryPattern(category) {
  const normalized = canonicalCategory(category);
  const values = normalized === "لوازم جانبی موبایل" ? [
    ...CATEGORY_ALIASES[normalized],
    ...["قاب و کاور","گلس و محافظ صفحه","کیف و جلد","کابل، شارژر و آداپتور"].flatMap((name) => CATEGORY_ALIASES[name]),
  ] : (CATEGORY_ALIASES[normalized] || [normalized]);
  const escaped = values.map((value) => value.replace(/[.*+?^$()|[\]\\]/g, "\\$&"));
  return new RegExp("^\\s*(?:" + escaped.join("|") + ")\\s*$", "i");
}

module.exports = { normalizeText, canonicalCategory, categoryPattern };
