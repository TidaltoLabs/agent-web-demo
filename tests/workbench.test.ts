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

  it("支持 4 类 HITL 消歧卡、Mermaid 校验预览与证据表 CSV/XLSX 导出按钮", async () => {
    const HitlPromptCard = (await import("../src/components/HitlPromptCard.vue")).default;
    const StreamingMarkdownView = (await import("../src/components/StreamingMarkdownView.vue")).default;

    const hitlW = mount(HitlPromptCard, {
      props: {
        request: {
          requestId: "req_dis",
          kind: "disambiguation",
          entityType: "组织机构",
          prompt: "请选择厂区",
          options: [{ id: "o1", label: "第一采油厂" }],
        },
      },
    });
    expect(hitlW.text()).toContain("实体与指标消歧 · 组织机构");

    const mdW = mount(StreamingMarkdownView, {
      props: {
        content: "流程如下：\n[[chart:m1]]",
        isStreaming: false,
        chartsById: {
          m1: {
            chartId: "m1",
            chartType: "mermaid",
            title: "调度架构图",
            option: {},
            diagramCode: "flowchart LR\n  A[接入] --> B[落库]",
          },
        },
        evidenceTables: [
          {
            tableId: "t1",
            title: "厂区明细",
            scopeCode: "org.oil1",
            scopeName: "第一采油厂域",
            columns: ["厂区", "产量"],
            rows: [["一厂", 100]],
            totalRows: 1,
            truncated: false,
          },
        ],
      },
    });
    expect(mdW.get('[data-testid="mermaid-preview"]').text()).toContain("Mermaid 校验：通过");
    expect(mdW.get('[data-testid="evidence-table"]').text()).toContain("第一采油厂域");
    expect(mdW.find('[data-testid="export-csv-btn"]').exists()).toBe(true);
    expect(mdW.find('[data-testid="export-xlsx-btn"]').exists()).toBe(true);
  });

  it("支持第 18 类 custom_artifact（replace + merge）及 [[artifact:...]] 原位卡片渲染", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="custom_artifact_card"]').trigger("click");
    await waitForSettled();

    const card = wrapper.get('[data-testid="custom-artifact-card"][data-artifact-id="kpi_q4"]');
    expect(card.text()).toContain("Q4 核心业务指标交付物");
    expect(card.text()).toContain("¥1,240 万");
    expect(card.text()).toContain("网关可用率");
  });

  it("支持 HitlRequestPayload(kind=form) 动态表单填写与提交回执", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="hitl_form"]').trigger("click");
    await waitForSettled();

    const form = wrapper.get('[data-testid="hitl-form"]');
    await form.get('[data-field-name="channel"]').setValue("email");
    await form.get('[data-field-name="threshold"]').setValue("120");
    await form.trigger("submit.prevent");
    await waitForSettled();

    expect(wrapper.text()).toContain("已完成告警策略保存");
    expect(wrapper.text()).toContain("email");
    expect(wrapper.text()).toContain("120");
  });

  it("支持切换历史会话并无损水合 TurnSnapshot 与查看双审计台账", async () => {
    const wrapper = mount(AgentWorkbench);
    await waitForSettled();

    // 验证 AuditObserverPanel 默认已加载种子轮次与拦截审计
    const auditPanel = wrapper.get('[data-testid="audit-observer-panel"]');
    expect(auditPanel.text()).toContain("run_hist_0");
    await auditPanel.get('[data-testid="audit-tab-tools"]').trigger("click");
    expect(auditPanel.text()).toContain("drop_warehouse_table");
    expect(auditPanel.text()).toContain("blocked");

    // 切换至历史快照示例会话，验证图表与自定义交付物一键水合恢复
    await wrapper.get('[data-conv-id="conv_hist_snapshot"]').trigger("click");
    await waitForSettled();

    expect(wrapper.get('[data-testid="custom-artifact-card"][data-artifact-id="kpi_hist"]').text()).toContain("99.98%");
    expect(wrapper.get('[data-chart-id="hist_latency"]').text()).toContain("近 7 日网关 P95 响应延迟");
  });
});
