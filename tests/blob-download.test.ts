import { AgentClient } from "@tidaltolabs/agent-client";
import type { AsyncTaskRecord } from "@tidaltolabs/agent-protocol";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import AgentWorkbench from "../src/components/AgentWorkbench.vue";
import AsyncTaskPanel from "../src/components/AsyncTaskPanel.vue";
import ReportReaderDrawer from "../src/components/ReportReaderDrawer.vue";
import { createMockAgentFetch } from "../src/mock/mockFetch.js";
import { triggerBlobDownload } from "../src/utils/blobDownload.js";

const SAMPLE_TASK: AsyncTaskRecord = {
  taskUid: "tsk_pdf_1",
  taskType: "deep_report",
  title: "Q4 真 Blob 下载验证报告",
  status: "succeeded",
  progressPct: 100,
  conversationUid: "conv_blob",
  artifact: {
    artifactUid: "art_pdf_1",
    filename: "Q4报告.md",
    mimeType: "text/markdown",
    sizeBytes: 2048,
    storageKey: "deep_report/art_pdf_1/Q4报告.md",
  },
};

describe("真 Blob 下载与 401 单飞刷新链路测试", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("真实 AgentClient 遭遇 401 单飞刷新令牌后完成真 Blob PDF 下载并延迟回收 URL", async () => {
    vi.useFakeTimers();
    let token = "expired-token";
    let refreshCount = 0;
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://mock.local/pdf-1");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const auth = new Headers(init?.headers).get("authorization");
      if (url.includes("/report/preview")) {
        return Response.json({ title: SAMPLE_TASK.title, html: "<article>预览正文</article>" });
      }
      if (url.includes("/report/pdf")) {
        if (auth !== "Bearer fresh-token") {
          return new Response(JSON.stringify({ detail: { code: "UNAUTHORIZED", message: "token expired" } }), {
            status: 401,
            headers: { "Content-Type": "application/json", "X-Error-Code": "UNAUTHORIZED" },
          });
        }
        return new Response("%PDF-1.4\n%blob-verified\n%%EOF\n", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        });
      }
      return new Response("not found", { status: 404 });
    };

    const client = new AgentClient({
      baseUrl: "http://mock.local",
      fetchImpl: mockFetch,
      getHeaders: () => ({ Authorization: `Bearer ${token}` }),
      onUnauthorized: async () => {
        refreshCount += 1;
        token = "fresh-token";
      },
    });

    const wrapper = mount(ReportReaderDrawer, {
      props: { open: true, task: SAMPLE_TASK, client },
    });
    await flushPromises();

    await wrapper.get('[data-testid="reader-export-pdf"]').trigger("click");
    await flushPromises();

    expect(refreshCount).toBe(1);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:http://mock.local/pdf-1");
    expect(wrapper.get('[data-testid="reader-export-status"]').text()).toContain("已导出 PDF：Q4报告.pdf");
    expect(wrapper.emitted("exported")?.[0]?.[0]).toBe("Q4报告.pdf");
  });

  it("ReportReaderDrawer 下载原文与 triggerBlobDownload 文件名清洗及即时回收", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://mock.local/src-1");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const downloadNames: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloadNames.push(this.download);
    });

    const dlFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/report/preview")) {
        return Response.json({ title: SAMPLE_TASK.title, html: "<article>原文</article>" });
      }
      if (url.includes("/artifacts/art_pdf_1")) {
        return new Response("# 原文 Markdown", {
          status: 200,
          headers: { "Content-Type": "text/markdown", "X-Content-Type-Options": "nosniff" },
        });
      }
      return new Response("not found", { status: 404 });
    };

    const client = new AgentClient({ baseUrl: "http://mock.local", fetchImpl: dlFetch });
    const wrapper = mount(ReportReaderDrawer, {
      props: { open: true, task: SAMPLE_TASK, client },
    });
    await flushPromises();
    await wrapper.get('[data-testid="reader-download-source"]').trigger("click");
    await flushPromises();
    expect(wrapper.get('[data-testid="reader-export-status"]').text()).toContain("已下载原文：Q4报告.md");
    expect(downloadNames).toContain("Q4报告.md");

    // 验证控制字符、路径分隔符与 `.`/`..` 文件名清洗及 revokeDelayMs=0 同步回收
    const blob = new Blob(["ok"], { type: "text/plain" });
    triggerBlobDownload(blob, "../../evil\u0000name.pdf", { revokeDelayMs: 0 });
    triggerBlobDownload(blob, ".", { revokeDelayMs: 0 });
    triggerBlobDownload(blob, "..", { revokeDelayMs: 0 });
    expect(downloadNames.slice(-3)).toEqual([".._.._evilname.pdf", "download.bin", "download.bin"]);
    expect(createUrlSpy).toHaveBeenCalledTimes(4);
    expect(revokeUrlSpy).toHaveBeenCalledTimes(3);
  });

  it("AgentWorkbench 接线 AsyncTaskPanel 下载产物端到端触发真 Blob 下载", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://mock.local/art-1");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const baseMock = createMockAgentFetch();
    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: baseMock,
        },
      },
    });
    await wrapper.get('[data-scenario-id="async_report"]').trigger("click");
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 15));
      await flushPromises();
    }
    await wrapper.get('[data-testid="download-artifact-btn"]').trigger("click");
    await flushPromises();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-testid="workbench-error-banner"]').exists()).toBe(false);
  });

  it("导出返回 500 或 403 时展示错误横幅并解除 loading/disabled 态", async () => {
    for (const status of [500, 403] as const) {
      const faultFetch: typeof fetch = async (input) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/report/preview")) {
          return Response.json({ title: SAMPLE_TASK.title, html: "<article>ok</article>" });
        }
        return new Response(JSON.stringify({ detail: { code: "EXPORT_ERR", message: "export failed" } }), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      };
      const client = new AgentClient({ baseUrl: "http://mock.local", fetchImpl: faultFetch });
      const wrapper = mount(ReportReaderDrawer, {
        props: { open: true, task: SAMPLE_TASK, client },
      });
      await flushPromises();

      const btn = wrapper.get('[data-testid="reader-export-pdf"]');
      await btn.trigger("click");
      await flushPromises();

      const bannerText = wrapper.get('[data-testid="reader-error-banner"]').text();
      expect(bannerText).toContain(`HTTP ${status}`);
      expect(bannerText).toContain("EXPORT_ERR");
      expect(bannerText).toContain("export failed");
      expect((btn.element as HTMLButtonElement).disabled).toBe(false);
    }

    // 预览后续请求失败时清空旧的 rawPreviewHtml（避免继续展示过期内容）
    let previewShouldFail = false;
    const toggleFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/report/")) {
        if (previewShouldFail) {
          return new Response(
            JSON.stringify({ detail: { code: "PREVIEW_ERR", message: "preview failed" } }),
            { status: 500, headers: { "Content-Type": "application/json", "X-Error-Code": "PREVIEW_ERR" } }
          );
        }
        return Response.json({ title: SAMPLE_TASK.title, html: "<article>旧预览内容</article>" });
      }
      return new Response("not found", { status: 404 });
    };
    const client = new AgentClient({ baseUrl: "http://mock.local", fetchImpl: toggleFetch });
    const wrapper = mount(ReportReaderDrawer, {
      props: { open: true, task: SAMPLE_TASK, client },
    });
    await flushPromises();
    expect(wrapper.get('[data-testid="reader-iframe"]').attributes("srcdoc")).toContain("旧预览内容");

    previewShouldFail = true;
    await wrapper.get('[data-testid="reader-mode-paginated"]').trigger("click");
    await flushPromises();
    const errText = wrapper.get('[data-testid="reader-error-banner"]').text();
    expect(errText).toContain("HTTP 500");
    expect(errText).toContain("PREVIEW_ERR");
    expect(errText).toContain("preview failed");
    expect(wrapper.get('[data-testid="reader-iframe"]').attributes("srcdoc") ?? "").toBe("");
  });

  it("AsyncTaskPanel 渲染下载产物按钮并触发 downloadArtifact 事件", async () => {
    const wrapper = mount(AsyncTaskPanel, {
      props: {
        board: {
          tasks: [SAMPLE_TASK],
          filteredTasks: [SAMPLE_TASK],
          pagedTasks: [SAMPLE_TASK],
          total: 1,
          page: 1,
          pageSize: 20,
          filter: {},
          activeCount: 0,
          loading: false,
          error: null,
        },
      },
    });

    await wrapper.get('[data-testid="download-artifact-btn"]').trigger("click");
    expect(wrapper.emitted("downloadArtifact")?.[0]?.[0]).toEqual(SAMPLE_TASK);
  });

  it("M37-Fix: PDF 导出 404 后降级下载原始 PDF 遇 500 展示错误横幅，遇 404 才归入降级提示", async () => {
    const pdfTask: AsyncTaskRecord = {
      ...SAMPLE_TASK,
      taskUid: "tsk_pdf_raw",
      artifact: {
        artifactUid: "art_pdf_raw",
        filename: "Q4报告.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        storageKey: "deep_report/art_pdf_raw/Q4报告.pdf",
      },
    };

    const serverErrFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/report/preview")) {
        return Response.json({ title: pdfTask.title, html: "<article>ok</article>" });
      }
      if (url.includes("/report/pdf")) {
        return new Response("not found", { status: 404 });
      }
      if (url.includes("/artifacts/art_pdf_raw")) {
        return new Response(
          JSON.stringify({ detail: { code: "STORAGE_DOWN", message: "object storage failed" } }),
          { status: 500, headers: { "Content-Type": "application/json", "X-Error-Code": "STORAGE_DOWN" } }
        );
      }
      return new Response("not found", { status: 404 });
    };

    const errWrapper = mount(ReportReaderDrawer, {
      props: {
        open: true,
        task: pdfTask,
        client: new AgentClient({ baseUrl: "http://mock.local", fetchImpl: serverErrFetch }),
      },
    });
    await flushPromises();
    await errWrapper.get('[data-testid="reader-export-pdf"]').trigger("click");
    await flushPromises();

    const errBanner = errWrapper.get('[data-testid="reader-error-banner"]').text();
    expect(errBanner).toContain("降级下载原始 PDF 失败");
    expect(errBanner).toContain("HTTP 500");
    expect(errBanner).toContain("STORAGE_DOWN");
    expect(errBanner).toContain("object storage failed");
    expect(errWrapper.find('[data-testid="reader-fallback-banner"]').exists()).toBe(false);

    const notFoundFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/report/preview")) {
        return Response.json({ title: pdfTask.title, html: "<article>ok</article>" });
      }
      return new Response("not found", { status: 404 });
    };

    const nfWrapper = mount(ReportReaderDrawer, {
      props: {
        open: true,
        task: pdfTask,
        client: new AgentClient({ baseUrl: "http://mock.local", fetchImpl: notFoundFetch }),
      },
    });
    await flushPromises();
    await nfWrapper.get('[data-testid="reader-export-pdf"]').trigger("click");
    await flushPromises();

    expect(nfWrapper.find('[data-testid="reader-error-banner"]').exists()).toBe(false);
    expect(nfWrapper.get('[data-testid="reader-fallback-banner"]').text()).toContain("HTTP 404");
  });
});
