/**
 * 轻量级 HTML / URL 安全净化工具（配合 `iframe sandbox=""` 与严格 CSP 双重防线）：
 * 仅保留 `escapeHtml`、`sanitizeSafeUrl`、极简 CSP `<meta>` 与基础 `<script>`/`</style>`/`on*` 剥离。
 */

/** `iframe sandbox=""` 文档头注入的极简严格 CSP 标签。 */
export const SANDBOX_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: http: data:; font-src data:;">';

const DROP_TAGS = new Set([
  "script", "style", "iframe", "object", "embed", "applet", "form", "input", "button",
  "textarea", "select", "svg", "math", "template", "base", "meta", "link", "frameset", "frame",
  "noembed", "noframes", "noscript", "xmp", "plaintext", "title",
]);
const DROP_ATTRS = new Set([
  "srcdoc", "formaction", "style", "srcset", "poster", "ping",
  "xlink:href", "action", "data", "background", "attributionsrc",
]);
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp);base64,[a-z0-9+/=]+$/i;
const SAFE_DATA_FONT_RE =
  /^data:(?:font\/(?:woff2?|ttf|otf)|application\/(?:font-woff2?|x-font-(?:ttf|woff)));base64,[a-z0-9+/=]+$/i;
const URL_INVISIBLE_CHARS_RE = /[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u202a-\u202e\ufeff]+/g;
const STYLE_BREAKOUT_RE = /<\s*\/?\s*(?:style|script)\b|\\0{0,4}3c\s*\/?\s*(?:style|script)/gi;
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const CSS_IMPORT_RE = /@import\b[^;]*(?:;|$)/gi;
const CSS_URL_FUNC_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*(?:\)|$)/gi;
const CSS_ESCAPED_RISK_RE = /@import\b|url\s*\(/i;
const SAFE_TAG_NAME_RE = /^[A-Za-z][A-Za-z0-9-]*$/;
const SAFE_ATTR_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

function decodeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);?/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&colon;/gi, ":").replace(/&tab;/gi, "\t").replace(/&newline;/gi, "\n").replace(/&amp;/gi, "&");
}

function isSafeRelativeUrl(url: string): boolean {
  if (url.startsWith("//") || url.startsWith("/\\") || url.startsWith("\\/") || url.startsWith("\\\\")) return false;
  return url.startsWith("/") || url.startsWith("./") || url.startsWith("../") || url.startsWith("#");
}

/** 循环剥离 `</style>` / `<script>` 逃逸序列直至不动点，防 `</sty</style>le>` 重组绕过。 */
function stripBreakoutsToFixpoint(input: string): string {
  let prev = input;
  for (;;) {
    const next = prev.replace(STYLE_BREAKOUT_RE, "");
    if (next === prev) return next;
    prev = next;
  }
}

/** 还原 CSS 反斜杠转义，用于检测 `\75 rl(...)` 或 `\@import` 等混淆外带绕过。 */
function normalizeCssTokenForCheck(raw: string): string {
  return raw
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\\([\s\S])/g, "$1")
    .toLowerCase();
}

/**
 * 净化 `<head><style>` 文本：
 * - 循环剥离 `</style>` / `<script>` 逃逸；
 * - 剥离 CSS 注释、`@import` 与非安全 `data:` 的外带 `url(...)`（保留合法颜色/布局/内联图片字体规则）；
 * - 若解码转义后仍残留 `@import` 或 `url(`，则 fail-closed 清空样式块；
 * - 最终转义残留 `<`，确保不可逃逸出 `<style>` 标签。
 */
function sanitizeStyleBlock(css: string): string {
  let prev = stripBreakoutsToFixpoint(css).replace(CSS_COMMENT_RE, "");
  for (;;) {
    const next = prev
      .replace(CSS_IMPORT_RE, "")
      .replace(CSS_URL_FUNC_RE, (match, doubleQuoted?: string, singleQuoted?: string, bare?: string) => {
        const arg = (doubleQuoted ?? singleQuoted ?? bare ?? "").trim();
        return match.endsWith(")") && (SAFE_DATA_IMAGE_RE.test(arg) || SAFE_DATA_FONT_RE.test(arg)) ? match : "none";
      });
    if (next === prev) break;
    prev = next;
  }
  const withoutSafeUrls = prev.replace(CSS_URL_FUNC_RE, "none");
  if (CSS_ESCAPED_RISK_RE.test(normalizeCssTokenForCheck(withoutSafeUrls))) {
    return "";
  }
  return prev.replaceAll("<", "\\3c ").trim();
}

/** 转义纯文本及 HTML 属性值中的特殊字符。 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** 严格协议白名单校验 URL（拦截 `javascript:`、`vbscript:`、危险 `data:` 与反斜杠混合协议相对路径）。 */
export function sanitizeSafeUrl(raw: string | null | undefined, kind: "link" | "image"): string {
  if (typeof raw !== "string") return "";
  const compact = decodeBasicHtmlEntities(raw).replace(URL_INVISIBLE_CHARS_RE, "");
  if (!compact) return "";
  const lower = compact.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) return "";
  if (kind === "image") {
    if (lower.startsWith("data:")) return !lower.includes("svg+xml") && SAFE_DATA_IMAGE_RE.test(compact) ? compact : "";
    return isSafeRelativeUrl(compact) || lower.startsWith("http://") || lower.startsWith("https://") ? compact : "";
  }
  if (lower.startsWith("data:")) return "";
  return isSafeRelativeUrl(compact) || /^(?:https?|mailto|tel):/.test(lower) ? compact : "";
}

/** 递归移除注释节点（防 `<?<object >` 等畸形序列被解析为注释后残留危险标签片段）。 */
function removeCommentNodes(root: Node): void {
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === 8) {
      child.parentNode?.removeChild(child);
    } else if (child.hasChildNodes()) {
      removeCommentNodes(child);
    }
  }
}

/** 清理子树中的高危标签、Raw Text 标签、注释节点、内联 `on*`/外带欺骗属性及危险 URL 属性。 */
function cleanSubtree(root: ParentNode): void {
  removeCommentNodes(root as Node);
  for (const el of Array.from(root.querySelectorAll("*"))) {
    const rawTag = el.tagName;
    const tag = rawTag.toLowerCase();
    // 先对原始标签名与属性名做纯 ASCII 校验，防 `U+212A` (`K`) 等 Unicode 大小写折叠绕过及差异化解析风险。
    if (!SAFE_TAG_NAME_RE.test(rawTag) || DROP_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const rawName = attr.name;
      const name = rawName.toLowerCase();
      if (!SAFE_ATTR_NAME_RE.test(rawName) || name.startsWith("on") || DROP_ATTRS.has(name)) {
        el.removeAttribute(rawName);
      } else if (name === "href" || name === "src") {
        const safe = sanitizeSafeUrl(attr.value, name === "href" ? "link" : "image");
        if (safe) {
          el.setAttribute(name, safe);
          if (name === "href") el.setAttribute("rel", "noopener noreferrer");
        } else {
          el.removeAttribute(rawName);
        }
      }
    }
  }
}

/** 净化完整 HTML 文档：剥离 `<style>` 闭合逃逸并转义 `<`；无 DOM 环境安全降级为转义纯文本。 */
export function sanitizeHtmlDocument(rawHtml: string): { bodyHtml: string; stylesCss: string } {
  if (!rawHtml) return { bodyHtml: "", stylesCss: "" };
  if (typeof DOMParser === "undefined") {
    return { bodyHtml: escapeHtml(rawHtml), stylesCss: "" };
  }
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  const stylesCss = Array.from(doc.head.querySelectorAll("style"))
    .map((el) => sanitizeStyleBlock(el.textContent ?? ""))
    .filter(Boolean)
    .join("\n");
  cleanSubtree(doc.body);
  return { bodyHtml: stripBreakoutsToFixpoint(doc.body.innerHTML), stylesCss };
}
