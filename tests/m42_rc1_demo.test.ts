import { SessionStorageSeqStore } from "@tidaltolabs/agent-client";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import AgentWorkbench from "../src/components/AgentWorkbench.vue";
import { useAgentWorkbench, type UseAgentWorkbenchOptions } from "../src/composables/useAgentWorkbench.js";
import { createMockAgentFetch } from "../src/mock/mockFetch.js";

/** 等待 Vue 响应式更新与异步微任务/定时器落稳。 */
async function waitForSettled(): Promise<void> {
  for (let i = 0; i < 15; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
    await flushPromises();
  }
}

/**
 * 创建仅挂载 `useAgentWorkbench` 的无头测试宿主组件，便于直接断言组合式状态与卸载行为。
 */
function mountWorkbenchComposable(options?: UseAgentWorkbenchOptions) {
  let api!: ReturnType<typeof useAgentWorkbench>;
  const Host = defineComponent({
    name: "UseAgentWorkbenchHost",
    setup() {
      api = useAgentWorkbench(options);
      return () => h("div", { "data-testid": "host" }, api.conversationUid.value ?? "null");
    },
  });
  const wrapper = mount(Host);
  return { wrapper, api };
}

describe("M42b v1.2.0-rc.1 回归与 P2-3 修复测试", () => {
  // 待 M43 发版波将 @tidaltolabs/agent-state 依赖升至 ^1.2.0-rc.1 后，
  // 可在本文件或组件中直接开启 hydratePersistedTurn / toMutableChartOption 静态导入示范。

  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it("useAgentWorkbench 卸载时显式调用 seqStore.dispose() 冲刷并清理节流尾写定时器", async () => {
    const disposeSpy = vi.spyOn(SessionStorageSeqStore.prototype, "dispose");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const { wrapper, api } = mountWorkbenchComposable({
      initialMode: "mock",
    });
    await waitForSettled();

    // 先触发一次 leading 写入与一次节流期内的 trailing 写入，构造待 flush 的 250ms 定时器
    api.client.value.seqStore.saveRunCheckpoint({
      runId: "run_dispose_test",
      conversationUid: "conv_demo_1",
      lastSeq: 1,
      updatedAt: Date.now(),
    });
    api.client.value.seqStore.saveRunCheckpoint({
      runId: "run_dispose_test",
      conversationUid: "conv_demo_1",
      lastSeq: 2,
      updatedAt: Date.now(),
    });

    const flushSpy = vi.spyOn(api.client.value.seqStore, "flush");
    wrapper.unmount();

    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(flushSpy).toHaveBeenCalledTimes(1);
    const writesAfterUnmount = setItemSpy.mock.calls.length;
    expect(window.sessionStorage.getItem("agent_web_demo:state")).toContain('"lastSeq":2');
    // 再等待超过 250ms 节流窗口，确认尾写定时器已清理且无二次残留写入
    await new Promise((r) => setTimeout(r, 300));
    expect(setItemSpy.mock.calls.length).toBe(writesAfterUnmount);
  });

  it("remote 模式未选会话时 conversationUid 为 null 且不向后端传递 conv_demo_1", async () => {
    const capturedRequests: Array<{ method: string; url: string; body: Record<string, unknown> | null }> = [];
    const baseMock = createMockAgentFetch();
    const spyFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      let body: Record<string, unknown> | null = null;
      if (typeof init?.body === "string") {
        body = JSON.parse(init.body) as Record<string, unknown>;
      }
      capturedRequests.push({ method, url, body });

      // 对 POST /runs 模拟后端返回新创建的真实会话 ID
      if (url.endsWith("/runs") && method === "POST") {
        return baseMock(
          input,
          {
            ...init,
            body: JSON.stringify({
              ...(body ?? {}),
              conversationUid: "conv_backend_real_1",
            }),
          }
        );
      }
      return baseMock(input, init);
    };

    const { wrapper, api } = mountWorkbenchComposable({
      initialMode: "remote",
      initialBaseUrl: "http://mock.remote",
      remoteFetchImpl: spyFetch,
    });
    await waitForSettled();

    // 初始未选会话：remote 模式下必须为 null，而非硬编码 conv_demo_1
    expect(api.conversationUid.value).toBeNull();

    // resumeIfActive 不应探测 conv_demo_1，也不应在 /tasks 查询中带 conv_demo_1
    const resumed = await api.resumeIfActive();
    expect(resumed).toBeNull();
    expect(capturedRequests.some((r) => r.url.includes("conv_demo_1"))).toBe(false);

    // sendMessage 发起 POST /runs 时不得携带 conversationUid: "conv_demo_1"
    await api.sendMessage("请帮我创建新会话");
    await waitForSettled();

    const runPost = capturedRequests.find((r) => r.method === "POST" && r.url.endsWith("/runs"));
    expect(runPost).toBeDefined();
    expect(runPost?.body?.conversationUid).toBeUndefined();
    expect(api.conversationUid.value).toBe("conv_backend_real_1");

    wrapper.unmount();
  });

  it("mock 模式未选会话时仍默认使用 conv_demo_1，且 AgentWorkbench remote 初始展示待创建", async () => {
    const mockHost = mountWorkbenchComposable({ initialMode: "mock" });
    await waitForSettled();
    expect(mockHost.api.conversationUid.value).toBe("conv_demo_1");
    mockHost.wrapper.unmount();

    const remoteMock = createMockAgentFetch();
    const wrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: remoteMock,
        },
      },
    });
    await waitForSettled();

    const topbarText = wrapper.get(".topbar small").text();
    expect(topbarText).toContain("Session: 待创建");
    expect(topbarText).not.toContain("conv_demo_1");
    wrapper.unmount();
  });
});
