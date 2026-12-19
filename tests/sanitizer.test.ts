import { describe, expect, it } from "vitest";
import {
  sanitizeCssText,
  sanitizeHtmlDocument,
  sanitizeHtmlFragment,
  sanitizeSafeUrl,
} from "../src/utils/htmlSanitizer.js";

describe("htmlSanitizer 白名单 AST 净化安全测试", () => {
  it("整树丢弃 svg/math/iframe/script/object/embed 等高危标签", () => {
    const payload = [
      "<p>安全段落</p>",
      '<svg onload="alert(1)"><circle r="10" /></svg>',
      '<math><mtext>evil</mtext><script>alert(2)</script></math>',
      '<iframe srcdoc="<script>alert(3)</script>"></iframe>',
      '<object data="evil.swf"></object>',
      '<embed src="evil.swf">',
      "<script>alert(4)</script>",
      '<form action="/steal"><input name="pw"><button>提交</button></form>',
    ].join("");

    const out = sanitizeHtmlFragment(payload);
    expect(out).toContain("<p>安全段落</p>");
    expect(out).not.toMatch(/<(?:svg|math|iframe|script|object|embed|form|input|button)\b/i);
    expect(out).not.toContain("alert(");
    expect(out).not.toContain("srcdoc");
  });

  it("封堵畸形嵌套标签绕过与 </style><script> 逃逸", () => {
    const malformed = "<p>前置正文</p><scr<script>ipt>alert(1)</script>";
    const outMalformed = sanitizeHtmlFragment(malformed);
    expect(outMalformed).not.toContain("<script");
    expect(outMalformed).not.toContain("scr<script");
    expect(outMalformed).not.toContain("alert(1)");
    expect(outMalformed).toContain("<p>前置正文</p>");

    const styleBreakout = '<style>.a{color:red}</style><script>alert(9)</script><h2>标题</h2>';
    const outBreakout = sanitizeHtmlFragment(styleBreakout);
    expect(outBreakout).not.toContain("<style");
    expect(outBreakout).not.toContain("<script");
    expect(outBreakout).not.toContain("alert(9)");
    expect(outBreakout).toContain("<h2>标题</h2>");
  });

  it("严格清洗实体混淆与控制字符伪协议 URL，并显式拒绝 data:image/svg+xml", () => {
    expect(sanitizeSafeUrl("java&#x09;script:alert(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("&#106;avascript:alert(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("java\u200Bscript:alert(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("vbscript:msgbox(1)", "link")).toBe("");
    expect(sanitizeSafeUrl("data:text/html,<script>alert(1)</script>", "link")).toBe("");
    expect(sanitizeSafeUrl("data:image/svg+xml;base64,PHN2Zz4=", "image")).toBe("");
    expect(sanitizeSafeUrl("data:image/png;base64,iVBORw0KGgo=", "image")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(sanitizeSafeUrl("https://example.com/report?a=1", "link")).toBe("https://example.com/report?a=1");
    // 封堵反斜杠与混合协议相对路径绕过（link & image 均拦）
    expect(sanitizeSafeUrl("/\\evil.com", "link")).toBe("");
    expect(sanitizeSafeUrl("/&#x5c;evil.com", "link")).toBe("");
    expect(sanitizeSafeUrl("\\/evil.com", "link")).toBe("");
    expect(sanitizeSafeUrl("\\\\evil.com", "image")).toBe("");
    expect(sanitizeSafeUrl("/\\evil.com/x.png", "image")).toBe("");
    expect(sanitizeSafeUrl("/&#x5c;evil.com/x.png", "image")).toBe("");

    const html = [
      '<a href="java&#x09;script:alert(1)" target="_blank">危险链接</a>',
      '<a href="https://example.com" target="_blank">合法链接</a>',
      '<img src="x" onerror="alert(2)" alt="x">',
      '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="bad-svg">',
      '<img src="https://example.com/chart.png" alt="图表">',
    ].join("");

    const out = sanitizeHtmlFragment(html);
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("onerror=");
    expect(out).not.toContain("svg+xml");
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain('src="https://example.com/chart.png"');

    // 验证属性值引号转义防属性逃逸
    const quoteEscaped = sanitizeHtmlFragment('<a href="https://example.com/?q=1&quot;onclick=&quot;alert(1)">逃逸测试</a>');
    expect(quoteEscaped).not.toContain('onclick="');
    expect(quoteEscaped).toContain("&quot;");
  });

  it("独立清洗 CSS 文本，剥离 @import、expression、-moz-binding、behavior 与危险 url()", () => {
    const rawCss = [
      "@import url('https://evil.example/a.css');",
      "@\\69 mport url('https://evil.example/esc.css');",
      "@im/**/port url('https://evil.example/cmt.css');",
      ".safe { color: #111; font-size: 14px; background-image: url('https://example.com/bg.png'); }",
      ".evil { background: url(javascript:alert(1)); width: expression(a(b) + alert(2)); -moz-binding: url(x.xml); behavior: url(x.htc); b\\65 havior: url(y.htc); }",
      ".esc-url { background: url('\\6a avascript:alert(4)'); border-image: u\\72 l(  \"javascript:alert(5)\" ); }",
      ".data-img { background-image: url('data:image/svg+xml;utf8,<svg></svg>'); }",
      ".valid-data { background-image: url('data:image/png;base64,iVBORw0KGgo='); }",
      ".unclosed { background: url('javascript:alert(6)",
      "</style><script>alert(3)</script>",
    ].join("\n");

    const clean = sanitizeCssText(rawCss);
    expect(clean).toContain(".safe { color: #111; font-size: 14px;");
    expect(clean).toContain('url("https://example.com/bg.png")');
    expect(clean).toContain('url("data:image/png;base64,iVBORw0KGgo=")');
    expect(clean).not.toContain("@import");
    expect(clean).not.toContain("evil.example");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("expression(");
    expect(clean).not.toContain("alert(");
    expect(clean).not.toContain("-moz-binding");
    expect(clean).not.toContain("behavior:");
    expect(clean).not.toContain("data:image/svg+xml");
    expect(clean).not.toContain("</style");
    expect(clean).not.toContain("<script");
  });

  it("CSS 未闭合注释截断防后续注入逃逸", () => {
    const clean = sanitizeCssText(".ok{color:#000;} /* unclosed </style><script>alert(1)</script>");
    expect(clean).toContain(".ok{color:#000;}");
    expect(clean).not.toContain("alert(1)");
    expect(clean).not.toContain("</style");
  });

  it("封堵终审 P1 绕过向量并保留合法 HTTPS 查询串中的 &", () => {
    const importNewline = sanitizeCssText('@import\nurl("https://evil.com/a.css");');
    expect(importNewline).not.toMatch(/import/i);
    expect(importNewline).not.toContain("evil.com");

    const assembled1 = sanitizeCssText('@behavior:x;import url("https://evil.com/a.css");');
    expect(assembled1).not.toMatch(/import/i);
    expect(assembled1).not.toContain("evil.com");

    const assembled2 = sanitizeCssText('@-moz-binding:x;import url("https://evil.com/a.css");');
    expect(assembled2).not.toMatch(/import/i);
    expect(assembled2).not.toContain("evil.com");

    for (const badUrl of [
      "url(/\\evil.com/bg.png)",
      "url(/&#x5c;evil.com/bg.png)",
      "url(\\/evil.com/bg.png)",
      'url("\\2f \\5c evil.com/bg.png")',
      "url(/\\41 evil.com/bg.png)",
      "u/**/rl(javascript:alert(1))",
    ]) {
      const cleaned = sanitizeCssText(badUrl);
      expect(cleaned).not.toContain("evil.com");
      expect(cleaned).not.toContain("vil.com");
      expect(cleaned).not.toContain("javascript:");
      expect(cleaned).toBe("none");
    }

    const quoteBreak1 = sanitizeCssText('a { content: "\\""; } .x { background: url(javascript:alert(1)); }');
    expect(quoteBreak1).not.toContain("javascript:");
    expect(quoteBreak1).not.toContain("alert(1)");
    expect(quoteBreak1).toContain("background: none;");

    const quoteBreak2 = sanitizeCssText('a { content: "hello \\" world"; background: url(javascript:alert(1)); }');
    expect(quoteBreak2).not.toContain("javascript:");
    expect(quoteBreak2).not.toContain("alert(1)");
    expect(quoteBreak2).toContain("background: none;");

    const escapedStyleClose = sanitizeCssText(".ok{color:red} \\00003c/style><script>alert(1)</script>");
    expect(escapedStyleClose).toContain(".ok{color:red}");
    expect(escapedStyleClose).not.toContain("script");
    expect(escapedStyleClose).not.toContain("alert(1)");

    const queryUrl = sanitizeCssText('a { background: url("https://example.com/bg.png?a=1&b=2"); }');
    expect(queryUrl).toContain('url("https://example.com/bg.png?a=1&b=2")');
    expect(queryUrl).not.toContain("&amp;");
  });

  it("封堵非十六进制简单标识符转义绕过，并保持 avif/bmp 白名单与引号内字面量完整", () => {
    const escapeVectors = [
      '@\\import url("https://evil.com/a.css");',
      '@i\\mport url("https://evil.com/a.css");',
      '@\\import "https://evil.com/a.css";',
      "a { background: u\\rl(javascript:alert(1)); }",
      'a { background: u\\rl("\\6a avascript:alert(1)"); }',
      "a { width: ex\\pression(alert(1)); }",
      "a { be\\havior: url(https://evil.com/x.htc); }",
      "a { -moz-bindin\\g: url(https://evil.com/x.xml); }",
      "a { background: u\\72\\l(javascript:alert(1)); }",
    ];
    for (const vec of escapeVectors) {
      const cleaned = sanitizeCssText(vec);
      expect(cleaned).not.toMatch(/import/i);
      expect(cleaned).not.toContain("evil.com");
      expect(cleaned).not.toContain("javascript:");
      expect(cleaned).not.toContain("alert(");
      expect(cleaned).not.toMatch(/behavior\s*:/i);
      expect(cleaned).not.toMatch(/-moz-binding\s*:/i);
    }

    expect(sanitizeCssText('a { background: url("data:image/avif;base64,AAAA"); }')).toContain(
      'url("data:image/avif;base64,AAAA")'
    );
    expect(sanitizeCssText('a { background: url("data:image/bmp;base64,AAAA"); }')).toContain(
      'url("data:image/bmp;base64,AAAA")'
    );
    expect(sanitizeCssText('a { content: "behavior: ok"; color: red; }')).toBe(
      'a { content: "behavior: ok"; color: red; }'
    );
  });

  it("按 CSS §4.3.5 拦截全部 <bad-string-token> 绕过并保真合法续行与 scroll-behavior", () => {
    const badStringPayloads = [
      'a { content: "bad\nstring"; background: url(javascript:alert(1)); }',
      'a { content: "bad\rstring"; background: url(data:image/svg+xml;base64,PHN2Zz4=); }',
      'a { content: "bad\fstring"; background: url(//evil.com/a.png); }',
      "a { content: 'bad\n'; width: expression(alert(1)); }",
      'a { content: "bad\n@import url(https://evil.com/a.css);"; }',
      'a { content: "bad\n; behavior: url(https://evil.com/x.htc);"; }',
      'a { content: "bad\n; -moz-binding: url(https://evil.com/x.xml);"; }',
    ];
    for (const payload of badStringPayloads) {
      const cleaned = sanitizeCssText(payload);
      expect(cleaned).not.toContain("javascript:");
      expect(cleaned).not.toContain("svg+xml");
      expect(cleaned).not.toContain("evil.com");
      expect(cleaned).not.toContain("expression(");
      expect(cleaned).not.toMatch(/@\s*import/i);
      expect(cleaned).not.toMatch(/behavior\s*:/i);
      expect(cleaned).not.toMatch(/-moz-binding\s*:/i);
      expect(cleaned).not.toContain("url(");
    }

    // 合法反斜杠续行与 scroll-behavior 保真
    expect(sanitizeCssText('a { content: "line1\\\nline2"; color: red; }')).toBe(
      'a { content: "line1\\\nline2"; color: red; }'
    );
    expect(sanitizeCssText("a { scroll-behavior: smooth; color: red; }")).toBe(
      "a { scroll-behavior: smooth; color: red; }"
    );

    // 边界变体回归
    expect(sanitizeCssText('a { content: "a\\""; @import "https://evil.com/a.css"; }')).not.toContain("evil.com");
    expect(sanitizeCssText("a { background: u\\rl(\\2f \\2f evil.com/a.png); }")).toBe("a { background: none; }");
    expect(sanitizeCssText("a { background: u\\rl(/\\evil.com/a.png); }")).toBe("a { background: none; }");
    expect(sanitizeCssText('@import "https://evil.com/a.css" /* comment */ ; .ok { color: #333; }')).toContain(
      ".ok { color: #333; }"
    );
    expect(sanitizeCssText('@import "https://evil.com/a.css" /* comment */ ; .ok { color: #333; }')).not.toContain(
      "evil.com"
    );
    expect(sanitizeCssText('-moz-binding: url("https://evil.com/a;b.xml"); .ok { color: #222; }')).not.toContain(
      "evil.com"
    );
    expect(sanitizeCssText('-moz-binding: url("https://evil.com/a;b.xml"); .ok { color: #222; }')).toContain(
      ".ok { color: #222; }"
    );
  });

  it("拦截长空白分隔的 behavior / -moz-binding / @import / url 绕过", () => {
    const longWsVectors = [
      `a { behavior${" ".repeat(24)}: url("https://evil.com/x.htc"); }`,
      `a { -moz-binding${" ".repeat(20)}: url("https://evil.com/x.xml"); }`,
      `a { behavior${"\n".repeat(30)}: url("https://evil.com/x.htc"); }`,
      `a { -moz-binding${"\t".repeat(30)}: url("https://evil.com/x.xml"); }`,
      `@${" ".repeat(40)}import "https://evil.com/a.css";`,
      `a { background: url${" ".repeat(20)}(javascript:alert(1)); }`,
    ];
    for (const vec of longWsVectors) {
      const cleaned = sanitizeCssText(vec);
      expect(cleaned).not.toContain("evil.com");
      expect(cleaned).not.toContain("javascript:");
      expect(cleaned).not.toContain("alert(");
      expect(cleaned).not.toMatch(/behavior\s*:/i);
      expect(cleaned).not.toMatch(/-moz-binding\s*:/i);
      expect(cleaned).not.toMatch(/@\s*import\b/i);
    }
    expect(sanitizeCssText("a { scroll-behavior: smooth; color: red; }")).toBe(
      "a { scroll-behavior: smooth; color: red; }"
    );
    expect(sanitizeCssText('a { content: "behavior: ok"; }')).toBe(
      'a { content: "behavior: ok"; }'
    );
  });

  it("sanitizeHtmlDocument 安全保留 <head><style> 并严格净化正文", () => {
    const doc = sanitizeHtmlDocument(
      '<!doctype html><html><head><style>.page{color:#111;}</style></head><body><div class="page" onclick="evil()">正文<table><thead><tr><th>列</th></tr></thead><tbody><tr><td>值</td></tr></tbody></table></div></body></html>'
    );
    expect(doc.stylesCss).toContain(".page{color:#111;}");
    expect(doc.bodyHtml).toContain('<div class="page">正文<table>');
    expect(doc.bodyHtml).not.toContain("onclick=");
  });
});
