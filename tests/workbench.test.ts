import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AgentWorkbench from "../src/components/AgentWorkbench.vue";

async function waitForSettled(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
    await flushPromises();
  }
}

describe("AgentWorkbench Vue 3 交互样板集成测试", () => {
  it("支持多步工具、Subagent 嵌套、图表/明细表渲染及卡片折叠展开", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await waitForSettled();

    // 思考卡片已出现且在正文吐出后自动收起；点击可手动切换展开
    const thinkingBtn = wrapper.get('[data-testid="thinking-card"] .thinking-toggle');
    expect(thinkingBtn.text()).toContain("已收起");
    await thinkingBtn.trigger("click");
    expect(thinkingBtn.text()).toContain("已展开");

    // 验证 Subagent 嵌套步骤与图表卡片、证据明细表渲染成功
    expect(wrapper.text()).toContain("指标分析子代理");
    expect(wrapper.get('[data-chart-id="sales_q4"]').text()).toContain("Q4 各产品线营收对比");
    expect(wrapper.get('[data-testid="evidence-table"]').text()).toContain("AI 平台");

    // 全部收起/展开按钮交互
    const collapseBtn = wrapper.findAll('[data-testid="step-timeline"] .mini-btn')[1];
    await collapseBtn?.trigger("click");
    expect(wrapper.get('[data-step-id="step_parent"] .step-detail').attributes("style")).toContain("display: none");
  });

  it("第 3 帧断流后自动携带 afterSeq 续接剩余增量并记录重连日志", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="disconnect_resume"]').trigger("click");
    await waitForSettled();

    expect(wrapper.text()).toContain("客户端自动重连 #1 (携带 ?afterSeq=3)");
    expect(wrapper.text()).toContain("这里是重连后无缝接续的后半段分析正文，无任何字句丢失或重复");
  });

  it("支持 HITL 高风险审批暂停与点击批准继续完成回合", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="hitl_approval"]').trigger("click");
    await waitForSettled();

    const hitlCard = wrapper.get('[data-testid="hitl-card"]');
    expect(hitlCard.text()).toContain("每小时数据健康检查");

    await hitlCard.get('[data-option-id="approve"]').trigger("click");
    await waitForSettled();

    expect(wrapper.text()).toContain("已获审批，成功创建定时任务");
  });

  it("支持异步专项报告任务进度追踪与产物卡片显示", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="async_report"]').trigger("click");
    await waitForSettled();

    const taskPanel = wrapper.get('[data-testid="async-task-panel"]');
    expect(taskPanel.text()).toContain("Q4 增长复盘专项报告");
    expect(taskPanel.text()).toContain("succeeded");
    expect(taskPanel.text()).toContain("Q4增长复盘专项报告.md");
  });
});
