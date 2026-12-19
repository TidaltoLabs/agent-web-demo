import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AgentWorkbench from "../src/components/AgentWorkbench.vue";
import { createMockAgentFetch } from "../src/mock/mockFetch.js";

async function waitForSettled(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
    await flushPromises();
  }
}

describe("remote 模式鉴权与故障注入韧性测试", () => {
  it("remote 模式 401 后通过单飞刷新恢复全部请求", async () => {
    let token = "stale";
    let refreshes = 0;
    const mockFetch = createMockAgentFetch({
      requireAuth: true,
      validToken: () => "valid-after-refresh",
    });

    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: mockFetch,
          getHeaders: () => ({ Authorization: `Bearer ${token}` }),
          onUnauthorized: async () => {
            refreshes += 1;
            token = "valid-after-refresh";
          },
        },
      },
    });
    await waitForSettled();

    expect(refreshes).toBe(1);
    expect(wrapper.find('[data-testid="workbench-error-banner"]').exists()).toBe(false);
    expect(wrapper.find('[data-conv-id="conv_hist_snapshot"]').exists()).toBe(true);
  });

  it("POST /runs 返回 500/403/422 时回滚乐观用户消息并展示全局错误横幅", async () => {
    for (const status of [500, 403, 422] as const) {
      const mockFetch = createMockAgentFetch({
        injectFault: (pathname, method) => {
          if (pathname === "/runs" && method === "POST") {
            return new Response(
              JSON.stringify({ detail: { code: `FAULT_${status}`, message: `注入故障 ${status}` } }),
              {
                status,
                headers: { "Content-Type": "application/json", "X-Error-Code": `FAULT_${status}` },
              }
            );
          }
          return null;
        },
      });

      const wrapper = mount(AgentWorkbench, {
        props: {
          workbenchOptions: {
            initialMode: "remote",
            initialBaseUrl: "http://mock.remote",
            remoteFetchImpl: mockFetch,
          },
        },
      });
      await waitForSettled();

      await wrapper.get(".prompt-input").setValue("触发故障的请求");
      await wrapper.get(".composer").trigger("submit.prevent");
      await waitForSettled();

      expect(wrapper.findAll('[data-testid="user-message-bubble"]')).toHaveLength(0);
      expect(wrapper.get('[data-testid="workbench-error-banner"]').text()).toContain("发送消息");
    }
  });

  it("remote 模式第 3 帧断流后自动携带 ?afterSeq=3 续流恢复", async () => {
    const requestedUrls: string[] = [];
    const baseMock = createMockAgentFetch();
    const recordingFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      return baseMock(input, init);
    };

    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: recordingFetch,
        },
      },
    });
    await waitForSettled();

    await wrapper.get('[data-scenario-id="disconnect_resume"]').trigger("click");
    await waitForSettled();

    expect(requestedUrls.some((u) => u.includes("afterSeq=3"))).toBe(true);
    expect(wrapper.text()).toContain("客户端自动重连 #1 (携带 ?afterSeq=3)");
    expect(wrapper.text()).toContain("这里是重连后无缝接续的后半段分析正文，无任何字句丢失或重复");
  });

  it("在途流式响应未结束前切换会话会自动中止旧流且无脏写串台", async () => {
    const mockFetch = createMockAgentFetch();
    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: mockFetch,
        },
      },
    });
    await waitForSettled();

    await wrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await new Promise((r) => setTimeout(r, 25));
    await wrapper.get('[data-conv-id="conv_hist_snapshot"]').trigger("click");
    await waitForSettled();

    // 确认最终停留在历史快照会话，未混入 conv_demo_1 的 Q4 营收结论或图表
    expect(wrapper.get('[data-testid="evidence-table"]').text()).toContain("平台稳定性域");
    expect(wrapper.find('[data-chart-id="sales_q4"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain("Q4 营收分析结论");
  });

  it("cancelTask 失败时展示全局错误横幅且切换 mock/remote 模式彻底清空旧任务看板", async () => {
    const baseMock = createMockAgentFetch({
      injectFault: (pathname, method) => {
        if (pathname.endsWith("/cancel") && pathname.startsWith("/tasks/") && method === "POST") {
          return new Response(
            JSON.stringify({ detail: { code: "CANCEL_DENIED", message: "无权取消任务" } }),
            { status: 403, headers: { "Content-Type": "application/json", "X-Error-Code": "CANCEL_DENIED" } }
          );
        }
        return null;
      },
    });
    const customMock: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/tasks") && (init?.method ?? "GET").toUpperCase() === "GET") {
        return Response.json([
          {
            taskUid: "tsk_running_1",
            taskType: "deep_report",
            title: "运行中旧模式任务",
            status: "running",
            stage: "gather",
            progressPct: 30,
            conversationUid: "conv_demo_1",
          },
        ]);
      }
      return baseMock(input, init);
    };

    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: customMock,
        },
      },
    });
    await waitForSettled();
    // 触发一次探测续流加载运行中任务卡片
    await wrapper.get(".action-btn").trigger("click");
    await waitForSettled();
    expect(wrapper.get('[data-testid="async-task-panel"]').text()).toContain("运行中旧模式任务");

    // 点击取消触发 403，错误写入全局错误横幅（无 unhandled rejection）
    await wrapper.get('[data-task-uid="tsk_running_1"] .cancel-btn').trigger("click");
    await waitForSettled();
    expect(wrapper.get('[data-testid="workbench-error-banner"]').text()).toContain("取消任务");

    // 切换回本地 Mock 模式，旧远程模式任务看板必须彻底清空重建
    await wrapper.get('input[type="radio"][value="mock"]').setValue(true);
    await waitForSettled();
    expect(wrapper.get('[data-testid="async-task-panel"]').text()).not.toContain("运行中旧模式任务");
    expect(wrapper.get('[data-testid="async-task-panel"]').text()).toContain("暂无异步后台任务");
  });

  it("M37-Fix: capabilities.features.conversations=false 时跳过 /conversations 并正常发消息", async () => {
    const requestedPaths: string[] = [];
    const baseMock = createMockAgentFetch();
    const statelessFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "http://mock.remote");
      requestedPaths.push(`${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`);
      if (url.pathname === "/capabilities" && (init?.method ?? "GET").toUpperCase() === "GET") {
        return Response.json({
          modes: [{ name: "assistant", description: "无表模式" }],
          features: { conversations: false },
        });
      }
      if (url.pathname.startsWith("/conversations")) {
        return new Response("no conversations table", { status: 404 });
      }
      return baseMock(input, init);
    };

    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: statelessFetch,
        },
      },
    });
    await waitForSettled();

    // 初始化阶段已探测 /capabilities 且未发起任何 /conversations 请求
    expect(requestedPaths.some((p) => p === "GET /capabilities")).toBe(true);
    expect(requestedPaths.some((p) => p.includes("/conversations"))).toBe(false);
    expect(wrapper.find('[data-testid="workbench-error-banner"]').exists()).toBe(false);

    // 正常发起消息并完成流式渲染，流结束与 syncAfterTurn 均不访问 /conversations
    await wrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await waitForSettled();
    expect(requestedPaths.some((p) => p.includes("/conversations"))).toBe(false);
    expect(wrapper.find('[data-testid="workbench-error-banner"]').exists()).toBe(false);
    expect(wrapper.get('[data-chart-id="sales_q4"]').text()).toContain("Q4 各产品线营收对比");
  });

  it("M37-Fix: /capabilities 返回 404 时回退默认启用会话列表且不展示错误横幅", async () => {
    const requestedPaths: string[] = [];
    const baseMock = createMockAgentFetch();
    const legacyFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "http://mock.remote");
      requestedPaths.push(`${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`);
      if (url.pathname === "/capabilities") {
        return new Response("not found", { status: 404 });
      }
      return baseMock(input, init);
    };

    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: legacyFetch,
        },
      },
    });
    await waitForSettled();

    expect(requestedPaths.some((p) => p === "GET /capabilities")).toBe(true);
    expect(requestedPaths.some((p) => p === "GET /conversations")).toBe(true);
    expect(wrapper.find('[data-testid="workbench-error-banner"]').exists()).toBe(false);
    expect(wrapper.find('[data-conv-id="conv_hist_snapshot"]').exists()).toBe(true);
  });
});
