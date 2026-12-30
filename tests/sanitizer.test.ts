import { describe, expect, it } from "vitest";
import {
  SANDBOX_CSP_META,
  escapeHtml,
  sanitizeHtmlDocument,
  sanitizeSafeUrl,
} from "../src/utils/htmlSanitizer.js";

describe("htmlSanitizer 轻量净化与协议白名单安全测试", () => {
  it("暴露严格 CSP <meta> 标签并正确转义 HTML 文本", () => {
    expect(SANDBOX_CSP_META).toContain("default-src 'none'");
    expect(SANDBOX_CSP_META).toContain("Content-Security-Policy");
    expect(escapeHtml("<script>&\"'</script>")).toBe("&lt;script&gt;&amp;&quot;&#39;&lt;/script&gt;");
  });

  it("严格清洗实体混淆与控制字符伪协议 URL，拒绝 data:image/svg+xml 与混合反斜杠相对路径", () => {
    expect(sanitizeSafeUrl("java&#x09;script:alert(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("&#106;avascript:alert(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("java\u200Bscript:alert(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("vbscript:msgbox(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("data:text/html,<script>alert(1)</script>", "link")).toBe("");
    expect(sanitizeSafeUrl("data:image/svg+xml;base64,PHN2Zz4=", "image")).toBe("");
    expect(sanitizeSafeUrl("data:image/png;base64,iVBORw0KGgo=", "image")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(sanitizeSafeUrl("https://example.com/report?a=1", "link")).toBe("https://example.com/report?a=1");
    expect(sanitizeSafeUrl("mailto:ops@example.com", "link")).toBe("mailto:ops@example.com");
    expect(sanitizeSafeUrl("/\\evil.com", "link")).toBe("");
    expect(sanitizeSafeUrl("/&#x5c;evil.com", "link")).toBe("");
    expect(sanitizeSafeUrl("\\/evil.com", "link")).toBe("");
    expect(sanitizeSafeUrl("\\\\evil.com", "image")).toBe("");
  });

  it("sanitizeHtmlDocument 剥离 script/iframe/svg/math/on* 事件、危险 URL 与 </style> 逃逸", () => {
    const raw = [
      '<!doctype html><html><head><style>.page{color:#111;} </style><script>alert(1)</script>',
      "<style>.bad{color:red} \\00003c/style><script>alert(2)</script></style></head>",
      '<body><div class="page" onclick="evil()">正文</div>',
      '<svg onload="alert(3)"><circle r="10"/></svg>',
      '<iframe srcdoc="<script>alert(4)</script>"></iframe>',
      '<a href="javascript:alert(5)" target="_blank">危险链接</a>',
      '<a href="https://example.com" target="_blank">合法链接</a>',
      '<img src="data:image/svg+xml;base64,PHN2Zz4=" onerror="alert(6)" alt="bad">',
      '<img src="https://example.com/chart.png" alt="ok">',
      "<script>alert(7)</script></body></html>",
    ].join("");

    const doc = sanitizeHtmlDocument(raw);
    expect(doc.stylesCss).toContain(".page{color:#111;}");
    expect(doc.stylesCss).not.toMatch(/<\/style/i);
    expect(doc.stylesCss).not.toMatch(/<script/i);
    expect(doc.bodyHtml).toContain('<div class="page">正文</div>');
    expect(doc.bodyHtml).toContain('href="https://example.com"');
    expect(doc.bodyHtml).toContain('rel="noopener noreferrer"');
    expect(doc.bodyHtml).toContain('src="https://example.com/chart.png"');
    expect(doc.bodyHtml).not.toMatch(/<(?:script|iframe|svg|math)\b/i);
    expect(doc.bodyHtml).not.toContain("onclick=");
    expect(doc.bodyHtml).not.toContain("onerror=");
    expect(doc.bodyHtml).not.toContain("javascript:");
    expect(doc.bodyHtml).not.toContain("svg+xml");
  });

  it("封堵 </sty</style>le> 重组、Raw Text 标签、外带欺骗属性与无 DOMParser 环境降级", () => {
    const raw = [
      '<!doctype html><html><head><style>.a{color:#111;} </sty</style>le> .b{content:"<x";}</style></head>',
      '<body><div style="background:url(https://evil.com/p)" data="evil" action="/steal" ping="https://evil.com">安全文本</div>',
      '<table background="https://evil.com/track.png"><tr><td background="https://evil.com/cell.png">单元格</td></tr></table>',
      '<img src="https://example.com/a.png" srcset="https://evil.com/b.png 2x" poster="https://evil.com/p.png" alt="ok">',
      '<a href="https://example.com" xlink:href="javascript:alert(1)">链</a>',
      "<noembed><img src=x onerror=alert(1)></noembed>",
      "<noframes>evil</noframes>",
      "<noscript>evil</noscript>",
      "<xmp><script>evil</script></xmp>",
      "<plaintext>raw_tail",
      "<title>evil_title</title>",
      "</body></html>",
    ].join("");

    const doc = sanitizeHtmlDocument(raw);
    expect(doc.stylesCss).not.toMatch(/<\/style/i);
    expect(doc.stylesCss).not.toContain("<");
    expect(doc.stylesCss).toContain("\\3c ");
    expect(doc.bodyHtml).toContain("<div>安全文本</div>");
    expect(doc.bodyHtml).not.toMatch(/\s(?:style|srcset|poster|ping|xlink:href|action|data|background)=/i);
    expect(doc.bodyHtml).toContain("<td>单元格</td>");
    expect(doc.bodyHtml).not.toMatch(/<(?:noembed|noframes|noscript|xmp|plaintext|title)\b/i);
    expect(doc.bodyHtml).not.toContain("evil_title");
    expect(doc.bodyHtml).not.toContain("raw_tail");

    // 模拟 SSR / 无 DOMParser 环境：安全降级为转义纯文本
    const origParser = globalThis.DOMParser;
    try {
      // @ts-expect-error 测试临时移除 DOMParser
      delete globalThis.DOMParser;
      const fallback = sanitizeHtmlDocument('<script>alert("x")</script><p>hi</p>');
      expect(fallback.stylesCss).toBe("");
      expect(fallback.bodyHtml).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&lt;p&gt;hi&lt;/p&gt;");
    } finally {
      globalThis.DOMParser = origParser;
    }
  });

  it("剥离 HTML 注释节点，防止 <?<object > 畸形序列残留危险标签片段", () => {
    const malformed =
      "<!doctype html><html><head></head><body><?<object ></object><svg onload=alert(1)><script>alert(2)</script></svg></body></html>";
    const malformedDoc = sanitizeHtmlDocument(malformed);
    expect(malformedDoc.bodyHtml).not.toContain("<!--");
    expect(malformedDoc.bodyHtml).not.toMatch(/<\s*(?:script|iframe|object|embed)\b/i);

    const normalComment = "<!doctype html><html><head></head><body><!--<script>x</script>--><p>安全</p></body></html>";
    const doc = sanitizeHtmlDocument(normalComment);
    expect(doc.bodyHtml).not.toContain("<!--");
    expect(doc.bodyHtml).toBe("<p>安全</p>");
  });

  it("剔除包含 < 或特殊字符的畸形属性名，防止 <a <iframe=\"\"> 等差异化解析风险", () => {
    const samples = [
      '<!doctype html><html><body><a <iframe=""></a></body></html>',
      '<!doctype html><html><body><r }<embed src="data:text/html,<script>alert(1)</script>"></r></body></html>',
      '<!doctype html><html><body><yogu?g<embed src="x">hi</yogu></body></html>',
      '<!doctype html><html><body><r/<<eMbeD class="ok"></r></body></html>',
      '<!doctype html><html><body><div n<="1" x/onclick="alert(1)">ok</div></body></html>',
    ];
    for (const raw of samples) {
      const { bodyHtml } = sanitizeHtmlDocument(raw);
      expect(bodyHtml).not.toMatch(/<\s*(?:script|iframe|object|embed)\b/i);
      const parsed = new DOMParser().parseFromString(bodyHtml, "text/html");
      expect(parsed.body.querySelector("script, iframe, object, embed")).toBeNull();
      for (const el of Array.from(parsed.body.querySelectorAll("*"))) {
        for (const attr of Array.from(el.attributes)) {
          expect(attr.name).toMatch(/^[A-Za-z][A-Za-z0-9_-]*$/);
        }
      }
    }
  });

  it("按原始属性名拦截 U+212A (K) 折叠绕过，并剥离 attributionsrc 与 <head><style> 外带 url(...)", () => {
    const raw = [
      "<!doctype html><html><head><style>",
      ".page{color:#111;font-weight:600;}",
      "@import url(https://evil.com/steal.css);",
      ".leak1{background:url(https://evil.com/p1);}",
      '.leak2{background-image:url("http://evil.com/p2");}',
      ".leak3{list-style-image:url('//evil.com/p3');}",
      ".leak4{background:url(/track?x=1);}",
      ".leak5{background:u/*x*/rl(https://evil.com/p5);}",
      ".leak6{background:url(data:image/svg+xml;base64,PHN2Zz4=);}",
      '.safe-img{background:url("data:image/png;base64,iVBORw0KGgo=");}',
      '.safe-font{src:url("data:font/woff2;base64,d09GMg==");}',
      "</style></head><body>",
      '<div class="page">正文</div>',
      '<a href="https://example.com" attributionsrc="https://evil.com/attr">外链</a>',
      '<img src="https://example.com/a.png" attributionsrc alt="ok">',
      "</body></html>",
    ].join("");

    const doc = sanitizeHtmlDocument(raw);
    expect(doc.stylesCss).toContain(".page{color:#111;font-weight:600;}");
    expect(doc.stylesCss).toContain('.safe-img{background:url("data:image/png;base64,iVBORw0KGgo=");}');
    expect(doc.stylesCss).toContain('.safe-font{src:url("data:font/woff2;base64,d09GMg==");}');
    expect(doc.stylesCss).not.toContain("evil.com");
    expect(doc.stylesCss).not.toContain("/track");
    expect(doc.stylesCss).not.toContain("svg+xml");
    expect(doc.stylesCss).not.toMatch(/@import/i);
    expect(doc.bodyHtml).toContain('<div class="page">正文</div>');
    expect(doc.bodyHtml).not.toMatch(/attributionsrc/i);

    const parsed = new DOMParser().parseFromString(doc.bodyHtml, "text/html");
    for (const el of Array.from(parsed.body.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.name).toMatch(/^[A-Za-z][A-Za-z0-9_-]*$/);
      }
    }

    // happy-dom 的 HTML 解析器会切分含 U+212A 的属性名，因此直接验证 DOM 层保留原始 U+212A 属性名时的拦截语义
    const origParseFromString = DOMParser.prototype.parseFromString;
    const removedAttrs: string[] = [];
    try {
      DOMParser.prototype.parseFromString = function (html: string, type: DOMParserSupportedType): Document {
        const parsedDoc = origParseFromString.call(this, html, type);
        const div = parsedDoc.body.querySelector("div");
        if (div) {
          const fakeAttrs = [
            { name: "\u212aey", value: "1" },
            { name: "onclic\u212a", value: "alert(1)" },
            { name: "data-ok", value: "yes" },
          ];
          Object.defineProperty(div, "attributes", {
            configurable: true,
            get: () => fakeAttrs,
          });
          div.removeAttribute = (name: string) => {
            removedAttrs.push(name);
          };
        }
        return parsedDoc;
      };
      sanitizeHtmlDocument('<!doctype html><html><body><div>正文</div></body></html>');
    } finally {
      DOMParser.prototype.parseFromString = origParseFromString;
    }
    expect(removedAttrs).toEqual(["\u212aey", "onclic\u212a"]);

    // 同时验证 HTML 文本含 onclicK / Key 经 happy-dom 净化后不残留 U+212A 或可执行事件
    const rawKelvin = sanitizeHtmlDocument(
      '<!doctype html><html><body><div class="page" onclic\u212a="alert(1)" \u212aey="1">正文</div></body></html>'
    );
    expect(rawKelvin.bodyHtml).not.toContain("\u212a");
    expect(rawKelvin.bodyHtml).not.toMatch(/\son[a-z]+\s*=/i);

    // CSS 反斜杠转义混淆 \75 rl(...) 触发 fail-closed 清空
    const escapedCss = sanitizeHtmlDocument(
      '<!doctype html><html><head><style>.safe{color:#111;} .bad{background:\\75 rl(https://evil.com/x);}</style></head><body><p>ok</p></body></html>'
    );
    expect(escapedCss.stylesCss).toBe("");
    expect(escapedCss.bodyHtml).toBe("<p>ok</p>");

    // 未闭合的 url(...) 即使前缀形似合法 data:image 也不应原样放行
    const withUnclosedDataUrl = sanitizeHtmlDocument(
      '<!doctype html><html><head><style>.ok{color:#111;} .bad{background:url(data:image/png;base64,iVBORw0KGgo=}</style></head><body><p>ok</p></body></html>'
    );
    expect(withUnclosedDataUrl.stylesCss).toContain(".ok{color:#111;}");
    expect(withUnclosedDataUrl.stylesCss).not.toContain("url(");
  });
});
