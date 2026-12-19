/**
 * 零第三方依赖的 HTML / URL / CSS 安全净化工具：
 * 基于浏览器原生 `DOMParser` 解析文档树，再经严格白名单 AST 重建序列化为安全 HTML 字符串，
 * 全程不读取也不写入任何原始 HTML 注入属性。
 */

/** 命中即整树丢弃的高危或非正文容器标签集合。 */
const DROP_SUBTREE_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "applet",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "svg",
  "math",
  "template",
  "noscript",
  "base",
  "meta",
  "link",
  "title",
  "head",
  "frameset",
  "frame",
]);

/** 允许保留的正文语义与排版标签白名单。 */
const ALLOWED_TAGS = new Set([
  "div",
  "span",
  "p",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "article",
  "section",
  "header",
  "footer",
  "main",
  "aside",
  "nav",
  "blockquote",
  "pre",
  "code",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "ins",
  "mark",
  "small",
  "sub",
  "sup",
  "a",
  "img",
  "figure",
  "figcaption",
  "details",
  "summary",
]);

/** HTML 空元素集合（无需输出闭合标签）。 */
const VOID_TAGS = new Set(["br", "hr", "img", "col"]);

/** 所有允许标签通用的安全属性白名单。 */
const GLOBAL_ALLOWED_ATTRS = new Set([
  "class",
  "id",
  "title",
  "dir",
  "lang",
  "role",
  "aria-label",
  "aria-hidden",
]);

/** 各标签专属的附加安全属性白名单。 */
const TAG_ALLOWED_ATTRS: Readonly<Record<string, ReadonlySet<string>>> = {
  a: new Set(["href", "target", "rel"]),
  img: new Set(["src", "alt", "width", "height", "loading"]),
  td: new Set(["colspan", "rowspan", "scope", "align"]),
  th: new Set(["colspan", "rowspan", "scope", "align"]),
  col: new Set(["span"]),
  colgroup: new Set(["span"]),
  ol: new Set(["start", "type", "reversed"]),
  details: new Set(["open"]),
};

/** 明确禁止的危险属性集合。 */
const FORBIDDEN_ATTRS = new Set(["style", "srcdoc", "formaction", "xlink:href", "xmlns"]);

/** 合法标签名正则，封堵 `<scr<script>ipt>` 等畸形标签绕过。 */
const VALID_TAG_NAME_RE = /^[a-z][a-z0-9]*$/;

/** 安全 `data-*` 属性名正则。 */
const SAFE_DATA_ATTR_RE = /^data-[a-z0-9-]+$/;

/** ASCII 控制字符、空白字符与零宽字符正则。 */
const URL_INVISIBLE_CHARS_RE = /[\u0000-\u0020\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

/** 允许的 `data:` 位图图片前缀正则（显式排除 `image/svg+xml`）。 */
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=]+$/i;

/** 安全相对路径前缀判断（拒绝 `//`、`/\`、`\/`、`\\` 等协议相对地址）。 */
function isSafeRelativeUrl(cleaned: string): boolean {
  if (/^[/\\]{2}/.test(cleaned)) return false;
  return (
    cleaned.startsWith("/") ||
    cleaned.startsWith("./") ||
    cleaned.startsWith("../") ||
    cleaned.startsWith("#") ||
    cleaned.startsWith("?")
  );
}

/** 反复剥离 CSS 注释（未闭合注释直接截断至末尾，防注释嵌套或分裂关键字绕过）。 */
function stripCssComments(raw: string): string {
  let out = raw;
  let prev = "";
  while (out !== prev) {
    prev = out;
    const start = out.indexOf("/*");
    if (start === -1) break;
    const end = out.indexOf("*/", start + 2);
    out = end === -1 ? out.slice(0, start) : `${out.slice(0, start)}${out.slice(end + 2)}`;
  }
  return out;
}

/**
 * 将 CSS 字符串内的十六进制与简单反斜杠转义解码（仅供校验镜像使用，绝不二次作用在 HTML 实体解码结果上）。
 */
function decodeCssHexAndSimpleEscapes(raw: string): string {
  return raw
    .replace(/\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\\([^\r\n\f0-9a-fA-F])/g, "$1");
}

/**
 * 按 CSS Syntax Level 3 §4.3.5 扫描单/双引号字符串：
 * - `\\\r\n` 跳过 3 字符，普通 `\\` + 任意单字符跳过 2 字符（保留合法 `\\\n` 续行）；
 * - 遇到未转义 `\n` / `\r` / `\f` 或到末尾未闭合时返回 `closed: false`（`<bad-string-token>`）。
 */
function scanCssString(src: string, start: number): { end: number; closed: boolean } {
  const len = src.length;
  const quote = src[start]!;
  let j = start + 1;
  while (j < len) {
    const ch = src[j]!;
    if (ch === "\\") {
      if (src[j + 1] === "\r" && src[j + 2] === "\n") {
        j += 3;
        continue;
      }
      if (j + 1 < len) {
        j += 2;
        continue;
      }
      return { end: len, closed: false };
    }
    if (ch === "\n" || ch === "\r" || ch === "\f") {
      return { end: j, closed: false };
    }
    if (ch === quote) {
      return { end: j + 1, closed: true };
    }
    j += 1;
  }
  return { end: len, closed: false };
}

/** 扫描括号配对区间（从 `openIdx` 的 `(` 开始），失败返回 `{ end: len, closed: false }`。 */
function scanBalancedParens(src: string, openIdx: number): { end: number; closed: boolean } {
  const len = src.length;
  let depth = 1;
  let p = openIdx + 1;
  while (p < len && depth > 0) {
    const cur = src[p]!;
    if (cur === "'" || cur === '"') {
      const str = scanCssString(src, p);
      if (!str.closed) return { end: str.end, closed: false };
      p = str.end;
      continue;
    }
    if (cur === "(") {
      depth += 1;
    } else if (cur === ")") {
      depth -= 1;
      if (depth === 0) return { end: p, closed: true };
    }
    p += 1;
  }
  return { end: len, closed: false };
}

/** 匹配十六进制 CSS 转义前缀（使用固定长度窗口避免 O(n^2) 切片）。 */
const CSS_HEX_ESCAPE_RE = /^\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\r\n\f])?/;

/** 判断给定索引前一个字符是否构成 CSS 标识符边界（排除 `-` 以免误伤 `scroll-behavior`）。 */
function isCssIdentBoundary(src: string, idx: number): boolean {
  if (idx <= 0) return true;
  return !/[a-zA-Z0-9_-]/.test(src[idx - 1]!);
}

/**
 * 无长度上限地从 `start` 匹配小写关键字 + 任意空白 + 终止字符（如 `:` 或 `(`），
 * 匹配成功返回终止字符的下一位置，否则返回 `-1`。
 */
function matchKeywordWithOptionalWs(
  textLower: string,
  start: number,
  keywordLower: string,
  terminatorChar: string
): number {
  if (!textLower.startsWith(keywordLower, start)) return -1;
  const len = textLower.length;
  let k = start + keywordLower.length;
  while (k < len && /\s/.test(textLower[k]!)) k += 1;
  return textLower[k] === terminatorChar ? k + 1 : -1;
}

/**
 * 无长度上限地匹配 `@` + 任意空白 + `import` 关键字（遵守右侧单词边界），
 * 匹配成功返回关键字结束后的索引，否则返回 `-1`。
 */
function matchAtImport(textLower: string, start: number): number {
  if (textLower[start] !== "@") return -1;
  const len = textLower.length;
  let k = start + 1;
  while (k < len && /\s/.test(textLower[k]!)) k += 1;
  if (!textLower.startsWith("import", k)) return -1;
  const end = k + 6;
  if (end < len && /[a-z0-9_-]/.test(textLower[end]!)) return -1;
  return end;
}

/**
 * 仅在引号外解码会还原为 ASCII 标识符字符（`[a-zA-Z0-9_-]`）的 CSS 转义序列：
 * - 统一复用 `scanCssString` 完整保留字符串内内容与合法续行；
 * - 完整跳过 `url(...)` 参数区间，保留协议相对绕过反斜杠原貌送达严格校验。
 */
function decodeCssKeywordEscapesOutsideQuotes(raw: string): string {
  const lower = raw.toLowerCase();
  const len = raw.length;
  let out = "";
  let i = 0;

  while (i < len) {
    const ch = raw[i]!;
    if (ch === "'" || ch === '"') {
      const str = scanCssString(raw, i);
      if (!str.closed) return out;
      out += raw.slice(i, str.end);
      i = str.end;
      continue;
    }

    // 跳过 url(...) 参数区间（无固定空白窗口上限），确保反斜杠与转义序列 100% 原样送达 sanitizeCssUrlInner 校验
    if (isCssIdentBoundary(raw, i)) {
      const urlAfterParen = matchKeywordWithOptionalWs(lower, i, "url", "(");
      if (urlAfterParen !== -1) {
        const parens = scanBalancedParens(raw, urlAfterParen - 1);
        if (!parens.closed) return out;
        out += raw.slice(i, parens.end + 1);
        i = parens.end + 1;
        continue;
      }
    }

    if (ch === "\\") {
      const hexMatch = CSS_HEX_ESCAPE_RE.exec(raw.slice(i, i + 10));
      if (hexMatch) {
        const code = Number.parseInt(hexMatch[1]!, 16);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          const decodedCh = String.fromCodePoint(code);
          if (/^[a-zA-Z0-9_-]$/.test(decodedCh)) {
            out += decodedCh;
            i += hexMatch[0].length;
            continue;
          }
        }
        // 非标识符字符的转义保留原样，供后续校验按失败关闭规则拦截
        out += hexMatch[0];
        i += hexMatch[0].length;
        continue;
      }
      if (i + 1 < len) {
        const next = raw[i + 1]!;
        // 解码引号外非十六进制的简单 ASCII 标识符转义（如 \i、\r、\p、\g、\l），继续原样保留 \/、\\、\"、\'
        out += /^[a-zA-Z0-9_-]$/.test(next) ? next : raw.slice(i, i + 2);
        i += 2;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * 若 CSS 文本（在还原十六进制 `<` 转义后）出现 `</style` 逃逸，按原始索引安全截断后续全部内容。
 */
function truncateEscapedStyleClose(raw: string): string {
  const len = raw.length;
  let normalized = "";
  const origIndices: number[] = [];
  let i = 0;

  while (i < len) {
    const ch = raw[i]!;
    if (ch === "\\") {
      const hexMatch = CSS_HEX_ESCAPE_RE.exec(raw.slice(i, i + 10));
      if (hexMatch) {
        const code = Number.parseInt(hexMatch[1]!, 16);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          normalized += String.fromCodePoint(code);
          origIndices.push(i);
          i += hexMatch[0].length;
          continue;
        }
      }
      if (i + 1 < len) {
        normalized += raw[i + 1]!;
        origIndices.push(i);
        i += 2;
        continue;
      }
    }
    normalized += ch;
    origIndices.push(i);
    i += 1;
  }

  const closeMatch = /<\/\s*style/i.exec(normalized);
  if (closeMatch) {
    const cutIdx = origIndices[closeMatch.index] ?? closeMatch.index;
    return raw.slice(0, cutIdx);
  }
  const tagLtMatch = /</.exec(normalized);
  if (tagLtMatch) {
    // 发现字面或十六进制转义的左尖括号时，仅移除该位置字符或截断闭合风险
    const lower = normalized.toLowerCase();
    if (lower.includes("</style") || lower.includes("<script") || lower.includes("<iframe")) {
      const cutIdx = origIndices[tagLtMatch.index] ?? tagLtMatch.index;
      return raw.slice(0, cutIdx);
    }
  }
  return raw;
}

/**
 * 按 CSS §4.3.5 检测非法或未闭合字符串（`<bad-string-token>`），一旦命中直接截断至起始引号。
 */
function truncateUnclosedCssString(css: string): string {
  const len = css.length;
  let i = 0;
  while (i < len) {
    const ch = css[i]!;
    if (ch === "'" || ch === '"') {
      const str = scanCssString(css, i);
      if (!str.closed) {
        return css.slice(0, i);
      }
      i = str.end;
      continue;
    }
    i += 1;
  }
  return css;
}

/** 引号感知且括号配对的 CSS 函数调用扫描替换器（复用 `scanCssString` 与 `scanBalancedParens`）。 */
function replaceCssFunctionCalls(
  css: string,
  fnNameLower: string,
  replacer: (inner: string) => string
): string {
  const lower = css.toLowerCase();
  const len = css.length;
  const fnLen = fnNameLower.length;
  let out = "";
  let i = 0;

  while (i < len) {
    const ch = css[i]!;
    if (ch === "'" || ch === '"') {
      const str = scanCssString(css, i);
      if (!str.closed) return out;
      out += css.slice(i, str.end);
      i = str.end;
      continue;
    }

    if (isCssIdentBoundary(css, i) && lower.startsWith(fnNameLower, i)) {
      let k = i + fnLen;
      while (k < len && /\s/.test(css[k]!)) k += 1;
      if (css[k] === "(") {
        const parens = scanBalancedParens(css, k);
        if (!parens.closed) {
          // 未闭合函数调用或内部存在非法字符串时按失败关闭策略整段替换
          out += "none";
          return out;
        }
        const inner = css.slice(k + 1, parens.end);
        out += replacer(inner);
        i = parens.end + 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * 转义 CSS 字符串上下文中的 URL：
 * 保留合法查询串中的 `&`，严格拒绝引号、反斜杠、换行、控制字符、尖括号与 `</style` 逃逸。
 */
function formatSafeCssUrl(url: string): string {
  if (/[\u0000-\u001F\u007F"'\\<>]/.test(url) || /<\/\s*style/i.test(url)) {
    return "none";
  }
  return `url("${url}")`;
}

/**
 * 校验 CSS `url(...)` 参数白名单：
 * 严禁对 HTML 实体解码结果二次执行 CSS 转义解码；
 * 先独立检查原始/HTML 实体解码串与 CSS 转义校验镜像中的协议相对绕过（`//`、`/\`、`\/`、`\\`、`\2f \5c`），
 * 再按严格白名单放行安全位图 data URI、安全相对路径或 `http(s)://`，并保留合法查询串 `&`。
 */
function sanitizeCssUrlInner(rawInner: string): string {
  const unquoted = rawInner.trim().replace(/^["']|["']$/g, "");
  if (!unquoted) return "none";

  // 1. HTML 实体解码检查（禁止再二次执行 CSS 转义解码）
  const htmlDecoded = decodeBasicHtmlEntities(unquoted);
  const htmlCompact = htmlDecoded.replace(URL_INVISIBLE_CHARS_RE, "");
  if (!htmlCompact || /^[/\\]{2}/.test(htmlCompact) || htmlCompact.includes("\\")) {
    return "none";
  }

  // 2. 基于原始未实体解码参数生成 CSS 转义校验镜像，拦截 \2f \5c 与 \6a avascript 等混淆
  const cssCheck = decodeCssHexAndSimpleEscapes(unquoted).replace(URL_INVISIBLE_CHARS_RE, "");
  if (!cssCheck || /^[/\\]{2}/.test(cssCheck) || cssCheck.includes("\\")) {
    return "none";
  }
  const cssCheckLower = cssCheck.toLowerCase();
  if (cssCheckLower.startsWith("javascript:") || cssCheckLower.startsWith("vbscript:")) {
    return "none";
  }

  // 3. 严格白名单放行（与 HTML img 共享 SAFE_DATA_IMAGE_RE，保持 avif|bmp 白名单一致）
  const lower = htmlCompact.toLowerCase();
  if (lower.startsWith("data:")) {
    return SAFE_DATA_IMAGE_RE.test(htmlCompact) &&
      SAFE_DATA_IMAGE_RE.test(cssCheck) &&
      !lower.includes("svg+xml") &&
      !cssCheckLower.includes("svg+xml")
      ? formatSafeCssUrl(htmlCompact)
      : "none";
  }
  if (isSafeRelativeUrl(htmlCompact) && isSafeRelativeUrl(cssCheck)) {
    return formatSafeCssUrl(htmlCompact);
  }
  if (
    (lower.startsWith("http://") || lower.startsWith("https://")) &&
    (cssCheckLower.startsWith("http://") || cssCheckLower.startsWith("https://"))
  ) {
    return formatSafeCssUrl(htmlCompact);
  }
  return "none";
}

/** 解码基础 HTML 数字/命名实体，防止直接传入 `java&#x09;script:` 或 `&#106;avascript:` 绕过协议校验。 */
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
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n")
    .replace(/&amp;/gi, "&");
}

/**
 * 转义纯文本节点中的 HTML 特殊字符。
 *
 * @param text - 原始文本
 * @returns 安全 HTML 文本
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * 转义 HTML 属性值中的特殊字符。
 *
 * @param value - 原始属性值
 * @returns 安全 HTML 属性值
 */
function escapeHtmlAttr(value: string): string {
  return escapeHtml(value).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/**
 * 校验并清洗超链接或图片 URL：
 * 先解码基础实体并剥离 ASCII 控制字符、空白字符与零宽字符，再严格按协议白名单放行。
 *
 * @param raw - 原始 URL 字符串
 * @param kind - 目标用途（`link` 链接 / `image` 图片）
 * @returns 清洗后的安全 URL；若不合法则返回空字符串
 */
export function sanitizeSafeUrl(raw: string | null | undefined, kind: "link" | "image"): string {
  if (typeof raw !== "string") return "";
  const decoded = decodeBasicHtmlEntities(raw);
  const compact = decoded.replace(URL_INVISIBLE_CHARS_RE, "");
  if (!compact) return "";

  const lower = compact.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) {
    return "";
  }

  if (kind === "image") {
    if (lower.startsWith("data:")) {
      if (lower.includes("svg+xml")) return "";
      return SAFE_DATA_IMAGE_RE.test(compact) ? compact : "";
    }
    if (isSafeRelativeUrl(compact)) return compact;
    if (lower.startsWith("http://") || lower.startsWith("https://")) return compact;
    return "";
  }

  if (lower.startsWith("data:")) return "";
  if (isSafeRelativeUrl(compact)) return compact;
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("tel:")
  ) {
    return compact;
  }
  return "";
}

/** 在引号外跳过整条危险声明直至 `;` 或末尾（无固定窗口上限，复用 `scanCssString`，保住 `scroll-behavior`）。 */
function stripDangerousCssRulesOutsideQuotes(css: string): string {
  const lower = css.toLowerCase();
  const len = css.length;
  let out = "";
  let i = 0;

  while (i < len) {
    const ch = css[i]!;
    if (ch === "'" || ch === '"') {
      const str = scanCssString(css, i);
      if (!str.closed) return out;
      out += css.slice(i, str.end);
      i = str.end;
      continue;
    }

    let ruleEnd = matchAtImport(lower, i);
    if (ruleEnd === -1 && isCssIdentBoundary(css, i)) {
      ruleEnd = matchKeywordWithOptionalWs(lower, i, "-moz-binding", ":");
      if (ruleEnd === -1) {
        ruleEnd = matchKeywordWithOptionalWs(lower, i, "behavior", ":");
      }
    }
    if (ruleEnd !== -1) {
      let j = ruleEnd;
      while (j < len) {
        const cur = css[j]!;
        if (cur === "'" || cur === '"') {
          const str = scanCssString(css, j);
          if (!str.closed) return out;
          j = str.end;
          continue;
        }
        if (cur === ";") {
          j += 1;
          break;
        }
        j += 1;
      }
      out += " ";
      i = j;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * 出口 fail-closed 终审哨兵：
 * 在最终返回值前做一次引号外线性词法扫描（无固定空白窗口上限），确认不存在非法字符串、
 * 残留 `\`/`<`、未清洗的 `@import`/`-moz-binding:`/`behavior:`/`expression(`、非法 `url(` 或任意位置 `</style`。
 */
function passesCssExitSentinel(css: string): boolean {
  if (/<\/\s*style/i.test(css)) return false;
  const lower = css.toLowerCase();
  const len = css.length;
  let i = 0;
  while (i < len) {
    const ch = css[i]!;
    if (ch === "'" || ch === '"') {
      const str = scanCssString(css, i);
      if (!str.closed) return false;
      i = str.end;
      continue;
    }
    if (ch === "\\" || ch === "<") return false;
    if (matchAtImport(lower, i) !== -1) return false;
    if (isCssIdentBoundary(css, i)) {
      if (matchKeywordWithOptionalWs(lower, i, "-moz-binding", ":") !== -1) return false;
      if (matchKeywordWithOptionalWs(lower, i, "behavior", ":") !== -1) return false;
      if (matchKeywordWithOptionalWs(lower, i, "expression", "(") !== -1) return false;
      const urlAfterParen = matchKeywordWithOptionalWs(lower, i, "url", "(");
      if (urlAfterParen !== -1) {
        const openIdx = urlAfterParen - 1;
        const parens = scanBalancedParens(css, openIdx);
        if (!parens.closed) return false;
        const inner = css.slice(openIdx + 1, parens.end);
        const normalized = sanitizeCssUrlInner(inner);
        if (normalized === "none" || css.slice(i, parens.end + 1) !== normalized) {
          return false;
        }
        i = parens.end + 1;
        continue;
      }
    }
    i += 1;
  }
  return true;
}

/**
 * 独立清洗内联或 `<head>` 中的 CSS 文本：
 * 先截断字面/转义 `</style` 逃逸、注释与非法 `<bad-string-token>` 字符串，
 * 再仅在引号外还原标识符转义并再次校验引号闭合，随后循环剥离危险规则至不动点，
 * 经引号感知且括号配对扫描清洗 `expression(...)` 与白名单 `url(...)`，最后执行出口 fail-closed 终审哨兵。
 *
 * @param rawCss - 原始 CSS 文本
 * @returns 清洗后的安全 CSS 文本；若出口哨兵检测到任何异常残留则返回空字符串
 */
export function sanitizeCssText(rawCss: string): string {
  if (!rawCss) return "";
  // 1. 截断字面与十六进制转义 </style 逃逸、反复剥离注释，并前置拦截 <bad-string-token>
  let css = rawCss.replace(/<\/\s*style[\s\S]*$/gi, "");
  css = truncateEscapedStyleClose(css);
  css = stripCssComments(css);
  css = truncateEscapedStyleClose(css).replace(/<\/\s*style[\s\S]*$/gi, "").replaceAll("<", "");
  css = truncateUnclosedCssString(css);
  // 2. 仅在引号外解码标识符转义，保留 \" / \' / \\ 与 url() 参数原貌，并再次校验引号闭合
  css = decodeCssKeywordEscapesOutsideQuotes(css);
  css = truncateUnclosedCssString(css);
  // 3. 以空格替换危险规则并循环清洗直至不动点（封堵拼装、换行与引号内误删）
  for (let pass = 0; pass < 16; pass += 1) {
    const prev = css;
    css = stripDangerousCssRulesOutsideQuotes(css);
    if (css === prev) break;
  }
  // 4. 引号感知与括号配对扫描清洗 expression(...) 与白名单 url(...)
  css = replaceCssFunctionCalls(css, "expression", () => "none");
  css = replaceCssFunctionCalls(css, "url", sanitizeCssUrlInner);
  // 5. 出口 fail-closed 终审哨兵
  return passesCssExitSentinel(css) ? css : "";
}

/**
 * 序列化单个白名单元素的安全属性列表。
 */
function serializeElementAttrs(el: Element, tag: string): string {
  const allowedTagAttrs = TAG_ALLOWED_ATTRS[tag];
  const parts: string[] = [];
  let hasHref = false;

  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith("on") || FORBIDDEN_ATTRS.has(name)) {
      continue;
    }
    const isAllowed =
      GLOBAL_ALLOWED_ATTRS.has(name) ||
      Boolean(allowedTagAttrs?.has(name)) ||
      SAFE_DATA_ATTR_RE.test(name);
    if (!isAllowed) {
      continue;
    }

    if (tag === "a" && name === "rel") {
      // 由序列化器统一强制写入 noopener noreferrer
      continue;
    }
    if (tag === "a" && name === "href") {
      const safeHref = sanitizeSafeUrl(attr.value, "link");
      if (!safeHref) continue;
      hasHref = true;
      parts.push(`href="${escapeHtmlAttr(safeHref)}"`);
      continue;
    }
    if (tag === "a" && name === "target") {
      const safeTarget = attr.value === "_blank" || attr.value === "_self" ? attr.value : "";
      if (!safeTarget) continue;
      parts.push(`target="${safeTarget}"`);
      continue;
    }
    if (tag === "img" && name === "src") {
      const safeSrc = sanitizeSafeUrl(attr.value, "image");
      if (!safeSrc) continue;
      parts.push(`src="${escapeHtmlAttr(safeSrc)}"`);
      continue;
    }
    if (name === "reversed" || name === "open") {
      parts.push(name);
      continue;
    }

    parts.push(`${name}="${escapeHtmlAttr(attr.value)}"`);
  }

  if (tag === "a") {
    if (!hasHref) {
      // 剔除无有效 href 链接上的 target 属性，避免产生误导交互
      const filtered = parts.filter((item) => !item.startsWith("target="));
      filtered.push('rel="noopener noreferrer"');
      return filtered.length > 0 ? ` ${filtered.join(" ")}` : "";
    }
    parts.push('rel="noopener noreferrer"');
  }

  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

/**
 * 递归按 AST 白名单将 DOM 节点序列化为安全 HTML 片段。
 */
function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtml(node.textContent ?? "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  // 畸形标签名或整树禁用标签直接丢弃，防止绕过与嵌套注入
  if (!VALID_TAG_NAME_RE.test(tag) || DROP_SUBTREE_TAGS.has(tag)) {
    return "";
  }

  const childrenHtml = Array.from(el.childNodes).map(serializeNode).join("");
  if (!ALLOWED_TAGS.has(tag)) {
    // 非禁用但不在白名单中的普通包裹标签仅解包保留子节点文本
    return childrenHtml;
  }

  const attrs = serializeElementAttrs(el, tag);
  if (VOID_TAGS.has(tag)) {
    return `<${tag}${attrs}>`;
  }
  return `<${tag}${attrs}>${childrenHtml}</${tag}>`;
}

/**
 * 净化 HTML 片段：所有 `DROP_SUBTREE_TAGS`（含 `<style>`/`<script>`/`<svg>`/`<math>` 等）均整树丢弃。
 *
 * @param rawHtml - 原始不可信 HTML 片段
 * @returns 严格白名单重建后的安全 HTML 字符串
 */
export function sanitizeHtmlFragment(rawHtml: string): string {
  if (!rawHtml) return "";
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, "text/html");
  return Array.from(doc.body.childNodes).map(serializeNode).join("");
}

/**
 * 净化完整 HTML 文档（供报告阅读器 `srcdoc` 沙箱使用）：
 * 仅从 `<head><style>` 提取并经 `sanitizeCssText` 净化样式，正文严格经白名单 AST 重建序列化。
 *
 * @param rawHtml - 下游返回的 HTML 文档或片段
 * @returns 净化后的正文片段与独立安全样式文本
 */
export function sanitizeHtmlDocument(rawHtml: string): { bodyHtml: string; stylesCss: string } {
  if (!rawHtml) {
    return { bodyHtml: "", stylesCss: "" };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, "text/html");
  const stylesCss = Array.from(doc.head.querySelectorAll("style"))
    .map((styleEl) => sanitizeCssText(styleEl.textContent ?? ""))
    .filter((css) => css.trim().length > 0)
    .join("\n");
  const bodyHtml = Array.from(doc.body.childNodes).map(serializeNode).join("");
  return { bodyHtml, stylesCss };
}
