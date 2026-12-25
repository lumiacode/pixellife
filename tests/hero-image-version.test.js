const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createHeroImageVersioner } = require("../backend/utils/heroImageVersion");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "hero-version-"));
try {
  fs.mkdirSync(path.join(root, "images"));
  const file = path.join(root, "images", "banner.webp");
  fs.writeFileSync(file, "first");
  const version = createHeroImageVersioner(root);
  const html = '<a class="hero-slide pixel-life-hero"><picture><source srcset="/images/banner.webp"><img src="/images/banner.webp"></picture></a><img src="/images/banner.webp">';
  const first = version(html);
  const hashes = [...first.matchAll(/pl_rev=([a-f0-9]{16})/g)].map((m) => m[1]);
  assert.strictEqual(hashes.length, 2);
  assert.strictEqual(hashes[0], hashes[1]);
  assert.ok(first.endsWith('<img src="/images/banner.webp">'));
  assert.strictEqual(version(html), first);
  fs.writeFileSync(file, "second version");
  const second = version(html);
  assert.notStrictEqual(second, first);
  assert.strictEqual(version(second), second);
  assert.strictEqual(version('<a class="hero-slide"><img src="/images/missing.webp"></a>'), '<a class="hero-slide"><img src="/images/missing.webp"></a>');
  console.log("Hero image version tests passed.");
} finally { fs.rmSync(root, { recursive: true, force: true }); }
