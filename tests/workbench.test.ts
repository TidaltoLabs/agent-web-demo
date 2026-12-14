import { AgentClient, AgentClientError } from "@tidaltolabs/agent-client";
import { isAllowedTransition } from "@tidaltolabs/agent-protocol";
import { TaskBoardController, TurnController } from "@tidaltolabs/agent-state";
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AgentWorkbench from "../src/components/AgentWorkbench.vue";
import HitlPromptCard from "../src/components/HitlPromptCard.vue";
import { DEMO_SCENARIOS, createMockAgentFetch } from "../src/mock/mockFetch.js";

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

  it("支持 HITL 高风险审批暂停、自定义意见修订、批准与拒绝取消", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="hitl_approval"]').trigger("click");
    await waitForSettled();

    const hitlCard = wrapper.get('[data-testid="hitl-card"]');
    expect(hitlCard.text()).toContain("每小时数据健康检查");

    // 输入自定义意见并提交（验证顶层 action="revise" 与 customInput 准确送达，无参数错位）
    await hitlCard.get('[data-testid="hitl-custom-input"]').setValue("改为每 2 小时执行");
    await hitlCard.get('[data-testid="hitl-custom-submit"]').trigger("click");
    await waitForSettled();
    expect(wrapper.get('[data-testid="hitl-card"]').text()).toContain("改为每 2 小时执行");

    // 批准执行
    await wrapper.get('[data-testid="hitl-card"] [data-option-id="approve"]').trigger("click");
    await waitForSettled();
    expect(wrapper.text()).toContain("已获审批，成功创建定时任务");

    // 再次发起并点击「拒绝取消」验证不会误创建任务
    await wrapper.get('[data-scenario-id="hitl_approval"]').trigger("click");
    await waitForSettled();
    await wrapper.get('[data-testid="hitl-card"] [data-option-id="reject"]').trigger("click");
    await waitForSettled();
    expect(wrapper.text()).toContain("已拒绝并取消创建定时任务");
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

  it("支持扩展事件 custom_artifact（replace + merge）及 [[artifact:...]] 原位卡片渲染", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="custom_artifact_card"]').trigger("click");
    await waitForSettled();

    const card = wrapper.get('[data-testid="custom-artifact-card"][data-artifact-id="kpi_q4"]');
    expect(card.text()).toContain("Q4 核心业务指标交付物");
    expect(card.text()).toContain("¥1,240 万");
    expect(card.text()).toContain("网关可用率");
  });

  it("支持 HitlRequestPayload(kind=form) 动态表单 multiselect、自定义意见多轮修订与最终提交/取消", async () => {
    const wrapper = mount(AgentWorkbench);

    await wrapper.get('[data-scenario-id="hitl_form"]').trigger("click");
    await waitForSettled();

    const form = wrapper.get('[data-testid="hitl-form"]');
    // 验证 multiselect 与强制自定义输入出口存在
    expect(form.find('[data-field-name="metrics"]').exists()).toBe(true);
    expect(form.find('[data-testid="hitl-custom-input"]').exists()).toBe(true);

    // 第 1 轮填写自定义修改意见并点击「按意见调整」进入第 2 轮确认
    await form.get('[data-field-name="channel"]').setValue("email");
    await form.get('[data-field-name="threshold"]').setValue("120");
    await form.get('[data-testid="hitl-custom-input"]').setValue("仅工作时间告警");
    await form.get('[data-testid="hitl-form-revise"]').trigger("click");
    await waitForSettled();

    expect(wrapper.get('[data-testid="hitl-card"]').text()).toContain("仅工作时间告警");
    // 第 2 轮已达修订上限（revisionsExhausted=true），隐藏「按意见调整」按钮
    expect(wrapper.find('[data-testid="hitl-form-revise"]').exists()).toBe(false);

    // 第 2 轮直接确认提交，执行策略保存且保留第 1 轮 notifyOnWarn=true 状态
    const form2 = wrapper.get('[data-testid="hitl-form"]');
    await form2.trigger("submit.prevent");
    await waitForSettled();

    expect(wrapper.text()).toContain("已完成告警策略保存");
    expect(wrapper.text()).toContain("email");
    expect(wrapper.text()).toContain("120");
    expect(wrapper.text()).toContain("Warning 通知：**开启**");

    // 再次打开表单并点击「取消」，验证安全中止
    await wrapper.get('[data-scenario-id="hitl_form"]').trigger("click");
    await waitForSettled();
    await wrapper.get('[data-testid="hitl-form-cancel"]').trigger("click");
    await waitForSettled();
    expect(wrapper.text()).toContain("已取消本次告警策略配置");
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

  it("自动过滤隐藏元工具，支持 LT 12 态实时跃迁轨及 synthesis/重试/脱敏/重置展示", async () => {
    const wrapper = mount(AgentWorkbench);

    // 验证 hidden/isMeta 探测步已被 getVisibleSteps 过滤且 Subagent 明细完整
    await wrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await waitForSettled();
    expect(wrapper.find('[data-step-id="st_meta_hidden"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("query_product_revenue");
    expect(wrapper.text()).toContain("64ms");

    // 演练 12 态 LT 跃迁与韧性场景（warn / retries / masked / content_reset / synthesis）
    await wrapper.get('[data-scenario-id="lt_resilience_synthesis"]').trigger("click");
    await waitForSettled();

    expect(wrapper.get('[data-testid="topbar-lt-phase"]').text()).toBe("done");
    expect(wrapper.find('[data-step-id="st_meta_probe"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="step-masked-badge"]').text()).toContain("已脱敏");
    expect(wrapper.get('[data-testid="step-retry-badge"]').text()).toContain("重试 1 次");
    expect(wrapper.get('[data-step-id="st_resilient_sql"] .status-pill').text()).toBe("警告");
    // 旧草稿已被 content_reset 清除，保留降级 synthesis 结论
    expect(wrapper.text()).not.toContain("旧草稿内容");
    expect(wrapper.text()).toContain("降级综合收口");

    // 切换至 LT 跃迁轨页签，核验 synthesis 状态跃迁记录完整落盘展示
    await wrapper.get('[data-testid="audit-tab-lt"]').trigger("click");
    const ltPanelText = wrapper.get('[data-testid="lt-transition-list"]').text();
    expect(ltPanelText).toContain("act_tools -> synthesis");
    expect(ltPanelText).toContain("synthesis -> finalize");
    expect(ltPanelText).toContain("finalize -> done");

    // 核验 mock 真实解析了 done/step_end 写入轮次与工具双审计台账（非零 token/耗时 + masked + retryCount）
    await wrapper.get('[data-testid="audit-tab-turns"]').trigger("click");
    expect(wrapper.get('[data-testid="audit-observer-panel"]').text()).toContain("100ms · 178 tok");
    await wrapper.get('[data-testid="audit-tab-tools"]').trigger("click");
    expect(wrapper.get('[data-testid="audit-observer-panel"]').text()).toContain("query_sensitive_ledger");
  });

  it("支持 F5 冷启动恢复且全场景 phase_changed 严格遵循 LT 12 态合法跃迁与 seq 单调递增", async () => {
    // 1. 验证初始 UI LT 阶段为空闲 "idle"
    const mounted = mount(AgentWorkbench);
    expect(mounted.get('[data-testid="topbar-lt-phase"]').text()).toBe("idle");

    // 2. 验证 F5 冷启动恢复：服务端已有未读活跃运行，空白 TurnController(lastSeq=0) 调用 resumeIfActive 补齐全部增量
    const mockFetch = createMockAgentFetch();
    const startRes = await mockFetch("http://mock.local/runs", {
      method: "POST",
      body: JSON.stringify({
        conversationUid: "conv_demo_1",
        message: "分析 Q4 核心产品营收",
      }),
    });
    expect(startRes.ok).toBe(true);

    const client = new AgentClient({ baseUrl: "", fetchImpl: mockFetch });
    const coldController = new TurnController();
    const resumedRunId = await coldController.resumeIfActive(client, "conv_demo_1");
    expect(resumedRunId).toBeTruthy();
    const resumedState = coldController.getState();
    expect(resumedState.status).toBe("completed");
    expect(resumedState.phase).toBe("done");
    expect(resumedState.cleanContent).toContain("Q4 营收分析结论");

    // 3. 遍历全量剧本，验证每帧 seq 单调递增且所有 phase_changed 均满足 isAllowedTransition
    const decoder = new TextDecoder();
    for (const sc of DEMO_SCENARIOS) {
      const scenarioFetch = createMockAgentFetch();
      const postRes = await scenarioFetch("http://mock.local/runs", {
        method: "POST",
        body: JSON.stringify({ conversationUid: "conv_demo_1", message: sc.defaultPrompt }),
      });
      const { runId } = (await postRes.json()) as { runId: string };
      let afterSeq = 0;
      let sawDone = false;
      let phaseChangedCount = 0;
      const seenSeqs: number[] = [];

      while (!sawDone) {
        const streamRes = await scenarioFetch(
          `http://mock.local/runs/${encodeURIComponent(runId)}/stream?afterSeq=${afterSeq}`
        );
        const rawText = decoder.decode(await streamRes.arrayBuffer());
        const chunks = rawText.split("\n\n").filter((c) => c.trim().length > 0);
        expect(chunks.length).toBeGreaterThan(0);

        for (const chunk of chunks) {
          const eventLine = chunk.split("\n").find((l) => l.startsWith("event: "));
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
          expect(eventLine).toBeTruthy();
          expect(dataLine).toBeTruthy();
          const eventName = eventLine!.slice(7).trim();
          const payload = JSON.parse(dataLine!.slice(6)) as Record<string, unknown>;
          const seq = Number(payload.seq);
          expect(seq).toBe(afterSeq + 1);
          seenSeqs.push(seq);
          afterSeq = seq;

          if (eventName === "phase_changed") {
            phaseChangedCount += 1;
            const fromPhase = String(payload.fromPhase);
            const toPhase = String(payload.toPhase);
            expect(isAllowedTransition(fromPhase, toPhase)).toBe(true);
          }
          if (eventName === "done") {
            sawDone = true;
          }
        }
      }
      expect(sawDone).toBe(true);
      expect(phaseChangedCount).toBeGreaterThan(0);
      expect(seenSeqs.length).toBeGreaterThan(0);

      if (sc.id === "lt_resilience_synthesis") {
        const turnsRes = await scenarioFetch("http://mock.local/audits/turns");
        const turnsData = (await turnsRes.json()) as Array<Record<string, unknown>>;
        const latestTurn = turnsData[0]!;
        expect(latestTurn.finishReason).toBe("circuit_breaker");
        expect(latestTurn.promptTokens).toBe(110);
        expect(latestTurn.completionTokens).toBe(68);
        expect(latestTurn.totalTokens).toBe(178);
        expect(latestTurn.totalSteps).toBe(2);
        expect(latestTurn.compactedLayers).toEqual(["L1"]);
        expect(latestTurn.trippedScopes).toEqual(["tool:query_sensitive_ledger"]);

        const toolsRes = await scenarioFetch("http://mock.local/audits/tools");
        const toolsData = (await toolsRes.json()) as Array<Record<string, unknown>>;
        const maskedTool = toolsData.find((t) => t.toolName === "query_sensitive_ledger");
        expect(maskedTool).toBeDefined();
        expect(maskedTool!.masked).toBe(true);
        expect(maskedTool!.retryCount).toBe(1);
        expect(maskedTool!.status).toBe("warn");
      }
    }
  });

  it("支持 HitlPromptCard 多选选项、404 结构化错误码与 TaskBoardController 会话隔离", async () => {
    const reqPayload = {
      requestId: "req_multi_b6",
      kind: "clarification" as const,
      prompt: "请选择需要导出的模块",
      multiSelect: true,
      options: [
        { id: "opt_a", label: "指标总览" },
        { id: "opt_b", label: "审计明细" },
        { id: "opt_c", label: "异常趋势" },
      ],
    };

    // 1. HitlPromptCard multiSelect 选项提交 resolveMulti 与 TurnController.buildFormHitlResolution
    const hitlWrapper = mount(HitlPromptCard, {
      props: { request: reqPayload },
    });
    await hitlWrapper.get('[data-option-checkbox="opt_a"]').setValue(true);
    await hitlWrapper.get('[data-option-checkbox="opt_b"]').setValue(true);
    await hitlWrapper.get('[data-testid="hitl-multi-submit"]').trigger("click");

    const emitted = hitlWrapper.emitted("resolveMulti");
    expect(emitted).toBeTruthy();
    expect(emitted![0]).toEqual([["opt_a", "opt_b"], true, "confirm", undefined]);

    const ctrl = new TurnController();
    ctrl.applyFrame({
      seq: 1,
      event: "hitl_request",
      payload: { seq: 1, ...reqPayload },
    });
    const built = ctrl.buildFormHitlResolution({}, ["opt_a", "opt_b"], true, { action: "confirm" });
    expect(built?.selectedOptionIds).toEqual(["opt_a", "opt_b"]);

    // 2. AgentClient 对 mockFetch 404 响应能提取 CONVERSATION_NOT_FOUND + X-Error-Code 且不可重试
    const client = new AgentClient({
      baseUrl: "http://mock.local",
      fetchImpl: createMockAgentFetch(),
    });
    let caught: unknown;
    try {
      await client.getConversationDetail("nonexistent_conv");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AgentClientError);
    const errObj = caught as AgentClientError;
    expect(errObj.status).toBe(404);
    expect(errObj.code).toBe("CONVERSATION_NOT_FOUND");
    expect(errObj.retryable).toBe(false);

    // 3. TaskBoardController 绑定 conv_demo_1 后忽略其他会话的 async_task_created 帧
    const board = new TaskBoardController();
    board.bindConversation("conv_demo_1");
    board.applyFrame({
      seq: 1,
      event: "async_task_created",
      payload: {
        seq: 1,
        taskUid: "task_other",
        taskType: "pdf_export",
        title: "其他会话导出",
        status: "queued",
        conversationUid: "conv_other",
      } as never,
    });
    expect(board.getState().tasks).toHaveLength(0);

    board.applyFrame({
      seq: 2,
      event: "async_task_created",
      payload: {
        seq: 2,
        taskUid: "task_mine",
        taskType: "pdf_export",
        title: "当前会话导出",
        status: "queued",
        conversationUid: "conv_demo_1",
      } as never,
    });
    expect(board.getState().tasks.map((t) => t.taskUid)).toEqual(["task_mine"]);

    // 4. multiSelect 面板支持取消按钮并触发 resolve("cancel", false, "cancel")
    await hitlWrapper.get('[data-testid="hitl-multi-cancel"]').trigger("click");
    const cancelEmitted = hitlWrapper.emitted("resolve");
    expect(cancelEmitted).toBeTruthy();
    expect(cancelEmitted![0]).toEqual(["cancel", false, "cancel", undefined]);

    // 5. mockFetch 规范审计字段与 /tasks?conversationUid & /runs/:id/cancel 隔离
    const mFetch = createMockAgentFetch();
    const auditResp = await mFetch("http://mock.local/audits/turns");
    const audits = (await auditResp.json()) as Array<{ guardSource: string }>;
    expect(audits[0]?.guardSource).toBe("decision_model");

    const tasksOther = await (await mFetch("http://mock.local/tasks?conversationUid=conv_empty")).json();
    expect(tasksOther).toEqual([]);
    const runStart = await (
      await mFetch("http://mock.local/runs", {
        method: "POST",
        body: JSON.stringify({ conversationUid: "conv_cancel_test", message: "hello" }),
      })
    ).json();
    await mFetch(`http://mock.local/runs/${runStart.runId}/cancel`, { method: "POST" });
    const activeAfterCancel = await (
      await mFetch("http://mock.local/conversations/conv_cancel_test/active-run")
    ).json();
    expect(activeAfterCancel.activeRunId).toBeNull();
  });
});
