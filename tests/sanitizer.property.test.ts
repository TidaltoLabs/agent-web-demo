import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  sanitizeHtmlDocument,
  sanitizeSafeUrl,
} from "../src/utils/htmlSanitizer.js";

/** 与净化器保持一致的不可见字符集合，用于在属性断言中归一化混淆协议。 */
const INVISIBLE_CHARS_RE = /[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u202a-\u202e\ufeff]+/g;

/** 属性测试端独立的基础实体解码，防止通过 HTML 实体绕过断言检查。 */
function normalizeProtocol(raw: string): string {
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
    .replace(/&amp;/gi, "&")
    .replace(INVISIBLE_CHARS_RE, "")
    .toLowerCase();
}

/** 将关键字随机变换为大小写混淆形式。 */
function mixedCaseArb(word: string): fc.Arbitrary<string> {
  return fc
    .array(fc.boolean(), { minLength: word.length, maxLength: word.length })
    .map((flags) =>
      word
        .split("")
        .map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase()))
        .join(""),
    );
}

/** 生成带有随机空白、控制字符、零宽字符或 HTML 实体的混淆字符。 */
const obfuscationNoiseArb = fc.constantFrom(
  "",
  " ",
  "\t",
  "\n",
  "\r",
  "\u0000",
  "\u000b",
  "\u000c",
  "\u200b",
  "\ufeff",
  "&#x09;",
  "&#10;",
  "&tab;",
  "&newline;",
);

/** 在协议字符串各字符之间随机插入混淆噪声，并做大小写变换。 */
function obfuscatedSchemeArb(scheme: string): fc.Arbitrary<string> {
  return fc
    .tuple(
      obfuscationNoiseArb,
      mixedCaseArb(scheme),
      fc.array(obfuscationNoiseArb, { minLength: scheme.length, maxLength: scheme.length }),
      fc.constantFrom(":", "&colon;", "&#58;", "&#x3a;"),
      fc.string({ maxLength: 30 }),
    )
    .map(([lead, cased, gaps, colon, tail]) => {
      const mixed = cased
        .split("")
        .map((ch, idx) => `${gaps[idx] ?? ""}${ch}`)
        .join("");
      return `${lead}${mixed}${colon}${tail}`;
    });
}

/** 构造危险协议 URL 生成器（javascript / vbscript / data:text/html / data:image/svg+xml）。 */
const dangerousUrlArb = fc.oneof(
  obfuscatedSchemeArb("javascript"),
  obfuscatedSchemeArb("vbscript"),
  fc
    .tuple(
      obfuscationNoiseArb,
      mixedCaseArb("data"),
      fc.constantFrom(":", "&colon;"),
      obfuscationNoiseArb,
      fc.constantFrom("text/html", "TEXT/HTML", "image/svg+xml", "IMAGE/SVG+XML"),
      fc.string({ maxLength: 24 }),
    )
    .map(([lead, dataWord, colon, mid, mime, tail]) => `${lead}${dataWord}${colon}${mid}${mime}${tail}`),
  fc
    .tuple(
      fc.constantFrom("//", "/\\", "\\/", "\\\\", "/&#x5c;", "&#92;/"),
      fc.constantFrom("evil.example", "attacker.test/x"),
    )
    .map(([prefix, host]) => `${prefix}${host}`),
);

/** 构造包含随机安全与危险协议的 URL 生成器。 */
const mixedUrlArb = fc.oneof(
  dangerousUrlArb,
  fc.constantFrom(
    "https://example.com/a?b=1",
    "http://example.org/img.png",
    "/relative/path",
    "./local.html",
    "../parent",
    "#anchor",
    "mailto:test@example.com",
    "data:image/png;base64,iVBORw0KGgo=",
    "",
  ),
  fc.string({ maxLength: 40 }),
);

/** 构造大小写混淆的事件处理属性名生成器。 */
const eventAttrNameArb = fc
  .constantFrom(
    "onclick",
    "onerror",
    "onload",
    "onmouseover",
    "onfocus",
    "onanimationstart",
    "ontoggle",
    "onpointerenter",
  )
  .chain(mixedCaseArb);

/** 构造危险标签与 SVG/MathML 载体生成器。 */
const dangerousTagArb = fc
  .constantFrom("script", "iframe", "object", "embed", "svg", "math", "noembed", "xmp", "noscript", "title")
  .chain(mixedCaseArb);

/** 构造随机 HTML 属性片段（事件属性、href/src 危险或合法 URL、普通文本属性）。 */
const randomAttrArb = fc.oneof(
  fc
    .tuple(eventAttrNameArb, fc.constantFrom("alert(1)", "fetch('//evil')", "1"))
    .map(([name, val]) => `${name}="${val}"`),
  fc
    .tuple(fc.constantFrom("href", "HREF", "src", "SRC"), mixedUrlArb)
    .map(([name, val]) => `${name}="${val.replaceAll('"', "&quot;")}"`),
  fc
    .tuple(fc.constantFrom("style", "srcdoc", "formaction", "xlink:href", "ping", "background"), mixedUrlArb)
    .map(([name, val]) => `${name}="${val.replaceAll('"', "&quot;")}"`),
  fc
    .tuple(fc.constantFrom("class", "id", "title", "alt"), fc.string({ maxLength: 16 }))
    .map(([name, val]) => `${name}="${val.replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}"`),
);

/** 构造随机 HTML/SVG 混合文档片段生成器。 */
const mixedHtmlFragmentArb = fc.oneof(
  fc
    .tuple(
      dangerousTagArb,
      fc.array(randomAttrArb, { maxLength: 3 }),
      fc.string({ maxLength: 24 }),
    )
    .map(([tag, attrs, inner]) => `<${tag} ${attrs.join(" ")}>${inner}</${tag}>`),
  fc
    .tuple(
      fc.constantFrom("div", "span", "p", "a", "img", "section", "table", "td"),
      fc.array(randomAttrArb, { maxLength: 4 }),
      fc.string({ maxLength: 20 }),
    )
    .map(([tag, attrs, text]) =>
      tag === "img" ? `<img ${attrs.join(" ")}>` : `<${tag} ${attrs.join(" ")}>${text}</${tag}>`,
    ),
  fc.constantFrom(
    "<svg onload=alert(1)><script>alert(2)</script></svg>",
    "</sty</style>le><script>alert(3)</script>",
    "<iframe srcdoc='<script>alert(4)</script>'></iframe>",
    "<object data='javascript:alert(5)'></object>",
    "<embed src='data:text/html,<script>alert(6)</script>'>",
  ),
  fc.string({ maxLength: 32 }),
);

const mixedHtmlDocArb = fc
  .tuple(
    fc.array(mixedHtmlFragmentArb, { maxLength: 4 }),
    fc.array(mixedHtmlFragmentArb, { minLength: 1, maxLength: 6 }),
  )
  .map(
    ([headParts, bodyParts]) =>
      `<!doctype html><html><head>${headParts.join("")}</head><body>${bodyParts.join("")}</body></html>`,
  );

describe("htmlSanitizer fast-check 属性模糊测试", () => {
  it("属性 1：sanitizeHtmlDocument 输出永不包含 <script/<iframe/<object/<embed 标签", () => {
    fc.assert(
      fc.property(mixedHtmlDocArb, (rawHtml) => {
        const { bodyHtml } = sanitizeHtmlDocument(rawHtml);
        expect(bodyHtml).not.toMatch(/<\s*(?:script|iframe|object|embed)\b/i);
        const parsed = new DOMParser().parseFromString(bodyHtml, "text/html");
        expect(parsed.body.querySelector("script, iframe, object, embed")).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it("属性 2：sanitizeHtmlDocument 输出永不包含可执行 on[a-z]+= 事件处理属性", () => {
    fc.assert(
      fc.property(mixedHtmlDocArb, (rawHtml) => {
        const { bodyHtml } = sanitizeHtmlDocument(rawHtml);
        const parsed = new DOMParser().parseFromString(bodyHtml, "text/html");
        for (const el of Array.from(parsed.body.querySelectorAll("*"))) {
          for (const attr of Array.from(el.attributes)) {
            expect(attr.name.toLowerCase()).not.toMatch(/^on[a-z]+$/);
          }
        }
        // 核对任意元素起始标签内部也不应出现独立 on[a-z]+= 属性声明
        const openTags = bodyHtml.match(/<[a-z][^>]*>/gi) ?? [];
        for (const tag of openTags) {
          expect(tag).not.toMatch(/\son[a-z]+\s*=/i);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("属性 3：href/src 与 sanitizeSafeUrl 永不放行 javascript:/vbscript:/data:text/html 混淆协议", () => {
    fc.assert(
      fc.property(
        dangerousUrlArb,
        fc.constantFrom<"link" | "image">("link", "image"),
        (rawUrl, kind) => {
          const sanitized = sanitizeSafeUrl(rawUrl, kind);
          if (sanitized !== "") {
            const norm = normalizeProtocol(sanitized);
            expect(norm.startsWith("javascript:")).toBe(false);
            expect(norm.startsWith("vbscript:")).toBe(false);
            expect(norm.startsWith("data:text/html")).toBe(false);
            expect(norm.startsWith("data:image/svg+xml")).toBe(false);
            expect(norm.startsWith("//")).toBe(false);
            expect(norm.startsWith("/\\")).toBe(false);
            expect(norm.startsWith("\\/")).toBe(false);
            expect(norm.startsWith("\\\\")).toBe(false);
          }
        },
      ),
      { numRuns: 200 },
    );

    fc.assert(
      fc.property(mixedHtmlDocArb, (rawHtml) => {
        const { bodyHtml } = sanitizeHtmlDocument(rawHtml);
        const parsed = new DOMParser().parseFromString(bodyHtml, "text/html");
        for (const el of Array.from(parsed.body.querySelectorAll("[href], [src]"))) {
          for (const attrName of ["href", "src"]) {
            const value = el.getAttribute(attrName);
            if (value === null) continue;
            const norm = normalizeProtocol(value);
            expect(norm.startsWith("javascript:")).toBe(false);
            expect(norm.startsWith("vbscript:")).toBe(false);
            expect(norm.startsWith("data:text/html")).toBe(false);
            expect(norm.startsWith("data:image/svg+xml")).toBe(false);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("属性 4：escapeHtml 输出不含裸 <、>、\"、' 字符", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 100 }), (text) => {
        const escaped = escapeHtml(text);
        expect(escaped).not.toMatch(/[<>'"]/);
      }),
      { numRuns: 200 },
    );
  });
});
