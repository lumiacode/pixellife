const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function createHeroImageVersioner(publicDir) {
  const cache = new Map();
  const root = path.resolve(publicDir);
  function revision(urlPath) {
    const file = path.resolve(root, "." + urlPath);
    if (!file.startsWith(root + path.sep)) return null;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) return null;
      const stamp = [stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino].join(":");
      const cached = cache.get(file);
      if (cached && cached.stamp === stamp) return cached.hash;
      const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16);
      cache.set(file, { stamp, hash });
      return hash;
    } catch (_) { return null; }
  }
  return function versionHeroImages(html) {
    return html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, (anchor) => {
      const opening = anchor.slice(0, anchor.indexOf(">") + 1);
      const classMatch = opening.match(/\bclass\s*=\s*(["'])([^"']*)\1/i);
      if (!classMatch || !classMatch[2].split(/\s+/).includes("hero-slide")) return anchor;
      return anchor.replace(/(\b(?:src|srcset)\s*=\s*)(["'])(\/images\/[^"'?#\s,]+)(?:\?[^"']*)?\2/gi, (match, prefix, quote, urlPath) => {
        const hash = revision(urlPath);
        return hash ? prefix + quote + urlPath + "?pl_rev=" + hash + quote : match;
      });
    });
  };
}

module.exports = { createHeroImageVersioner };
