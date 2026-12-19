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
    const activeHitlCard = wrapper.get('[data-testid="active-turn-card"] [data-testid="hitl-card"]');
    expect(activeHitlCard.text()).toContain("改为每 2 小时执行");

    // 批准执行
    await activeHitlCard.get('[data-option-id="approve"]').trigger("click");
    await waitForSettled();
    expect(wrapper.text()).toContain("已获审批，成功创建定时任务");

    // 再次发起并点击「拒绝取消」验证不会误创建任务
    await wrapper.get('[data-scenario-id="hitl_approval"]').trigger("click");
    await waitForSettled();
    await wrapper.get('[data-testid="active-turn-card"] [data-testid="hitl-card"] [data-option-id="reject"]').trigger("click");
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
            columns: ["厂区", "产量"],
            rows: [["一厂", 100]],
            totalRows: 1,
            truncated: false,
            metadata: {
              scopeCode: "org.oil1",
              scopeName: "第一采油厂域",
            },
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

    const activeHitl2 = wrapper.get('[data-testid="active-turn-card"] [data-testid="hitl-card"]');
    expect(activeHitl2.text()).toContain("仅工作时间告警");
    // 第 2 轮已达修订上限（revisionsExhausted=true），隐藏「按意见调整」按钮
    expect(activeHitl2.find('[data-testid="hitl-form-revise"]').exists()).toBe(false);

    // 第 2 轮直接确认提交，执行策略保存且保留第 1 轮 notifyOnWarn=true 状态
    const form2 = activeHitl2.get('[data-testid="hitl-form"]');
    await form2.trigger("submit.prevent");
    await waitForSettled();

    expect(wrapper.text()).toContain("已完成告警策略保存");
    expect(wrapper.text()).toContain("email");
    expect(wrapper.text()).toContain("120");
    expect(wrapper.text()).toContain("Warning 通知：开启");
    expect(wrapper.html()).toMatch(/<strong\b[^>]*>开启<\/strong>/u);

    // 再次打开表单并点击「取消」，验证安全中止
    await wrapper.get('[data-scenario-id="hitl_form"]').trigger("click");
    await waitForSettled();
    await wrapper.get('[data-testid="active-turn-card"] [data-testid="hitl-form-cancel"]').trigger("click");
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

    // 切换至历史快照示例会话，验证 2 轮历史快照无损渲染（首轮 KPI/图表 + 次轮追问与证据表）
    await wrapper.get('[data-conv-id="conv_hist_snapshot"]').trigger("click");
    await waitForSettled();

    expect(wrapper.get('[data-testid="custom-artifact-card"][data-artifact-id="kpi_hist"]').text()).toContain("99.98%");
    expect(wrapper.get('[data-chart-id="hist_latency"]').text()).toContain("近 7 日网关 P95 响应延迟");
    expect(wrapper.get('[data-testid="evidence-table"]').text()).toContain("平台稳定性域");
    expect(wrapper.findAll('[data-testid="user-message-bubble"]')).toHaveLength(2);
    expect(wrapper.findAll('[data-testid="history-turn-card"]').length).toBeGreaterThanOrEqual(1);
  });

  it("自动过滤隐藏元工具，支持 LT 12 态实时跃迁轨及 synthesis/重试/脱敏/重置/熔断 failed 展示", async () => {
    const wrapper = mount(AgentWorkbench);

    // 验证 hidden/isMeta 探测步已被 getVisibleSteps 过滤、Subagent 明细及证据表 metadata 完整
    await wrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await waitForSettled();
    expect(wrapper.find('[data-step-id="st_meta_hidden"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("query_product_revenue");
    expect(wrapper.text()).toContain("64ms");
    expect(wrapper.get('[data-testid="evidence-table"]').text()).toContain("Q4 营收核算域");

    // 演练 12 态 LT 跃迁与韧性场景（warn / retries / masked / content_reset / synthesis / circuit_breaker -> failed）
    await wrapper.get('[data-scenario-id="lt_resilience_synthesis"]').trigger("click");
    await waitForSettled();

    expect(wrapper.get('[data-testid="topbar-lt-phase"]').text()).toBe("failed");
    expect(wrapper.find('[data-step-id="st_meta_probe"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="step-masked-badge"]').text()).toContain("已脱敏");
    expect(wrapper.get('[data-testid="step-retry-badge"]').text()).toContain("重试 1 次");
    expect(wrapper.get('[data-step-id="st_resilient_sql"] .status-pill').text()).toBe("警告");
    expect(wrapper.get('[data-testid="turn-error-banner"]').text()).toContain("circuit_breaker");
    // 旧草稿已被 content_reset 清除，保留降级 synthesis 结论
    expect(wrapper.text()).not.toContain("旧草稿内容");
    expect(wrapper.text()).toContain("降级综合收口");

    // 切换至 LT 跃迁轨页签，核验 synthesis 与 failed 状态跃迁记录完整落盘展示
    await wrapper.get('[data-testid="audit-tab-lt"]').trigger("click");
    const ltPanelText = wrapper.get('[data-testid="lt-transition-list"]').text();
    expect(ltPanelText).toContain("act_tools -> synthesis");
    expect(ltPanelText).toContain("synthesis -> finalize");
    expect(ltPanelText).toContain("finalize -> failed");

    // 核验 mock 真实解析了 done/step_end 写入轮次与工具双审计台账（circuit_breaker 记 failed）
    await wrapper.get('[data-testid="audit-tab-turns"]').trigger("click");
    const turnsPanel = wrapper.get('[data-testid="audit-observer-panel"]');
    expect(turnsPanel.text()).toContain("100ms · 178 tok");
    expect(turnsPanel.text()).toContain("failed");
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
      let sawSubagentEndFourFields = false;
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
          if (eventName === "subagent_step" && sc.id === "tools_subagent_chart") {
            expect(payload.stepIndex).toBe(0);
            expect(payload.phase).toBe("executing");
            expect(payload.category).toBe("metrics");
            if (payload.status === "ok") {
              expect(payload.resultSummary).toEqual({ lines: 3, totalWan: 1240 });
              sawSubagentEndFourFields = true;
            }
          }
          if (eventName === "done") {
            sawDone = true;
          }
        }
      }
      expect(sawDone).toBe(true);
      expect(phaseChangedCount).toBeGreaterThan(0);
      expect(seenSeqs.length).toBeGreaterThan(0);
      if (sc.id === "tools_subagent_chart") {
        expect(sawSubagentEndFourFields).toBe(true);
      }

      if (sc.id === "lt_resilience_synthesis") {
        const turnsRes = await scenarioFetch("http://mock.local/audits/turns");
        const turnsData = (await turnsRes.json()) as Array<Record<string, unknown>>;
        const latestTurn = turnsData[0]!;
        expect(latestTurn.finishReason).toBe("circuit_breaker");
        expect(latestTurn.status).toBe("failed");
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
    const streamCancelledResp = await mFetch(`http://mock.local/runs/${runStart.runId}/stream?afterSeq=0`);
    await streamCancelledResp.text();
    const activeAfterCancel = await (
      await mFetch("http://mock.local/conversations/conv_cancel_test/active-run")
    ).json();
    expect(activeAfterCancel.activeRunId).toBeNull();
    const auditsAfterCancel = (await (await mFetch("http://mock.local/audits/turns")).json()) as Array<{
      runId: string;
      status: string;
    }>;
    const cancelledTurnAudit = auditsAfterCancel.find((a) => a.runId === runStart.runId);
    expect(cancelledTurnAudit?.status).not.toBe("succeeded");
  });

  it("M19: 支持 HitlPromptCard 已解决折叠态/修订上限防死锁/数值消毒与 ReportReaderDrawer 在线阅读与竞态丢弃", async () => {
    const ReportReaderDrawer = (await import("../src/components/ReportReaderDrawer.vue")).default;

    // 1. HitlPromptCard 已解决折叠态与展开禁用查看
    const resolvedWrapper = mount(HitlPromptCard, {
      props: {
        resolved: true,
        resolvedSummary: "已于 第 2 轮 确认执行",
        request: {
          requestId: "req_done_1",
          kind: "form",
          prompt: "确认导出配置",
          options: [{ id: "confirm", label: "确认" }],
          fields: [
            { name: "locked_outline", label: "大纲", fieldType: "textarea", required: true },
            { name: "limitRows", label: "行数", fieldType: "number", required: true },
          ],
          initialValues: { locked_outline: "1. A\n2. B", draftId: "injected_evil" },
          metadata: { roundNum: 2, maxRevisions: 2, revisionsExhausted: true },
        },
      },
    });
    expect(resolvedWrapper.get('[data-testid="hitl-resolved-bar"]').text()).toContain("已于 第 2 轮 确认执行");
    await resolvedWrapper.get('[data-testid="hitl-resolved-toggle"]').trigger("click");
    const outlineInput = resolvedWrapper.get('[data-field-name="locked_outline"]');
    expect(outlineInput.element.tagName.toLowerCase()).toBe("textarea");
    expect((outlineInput.element as HTMLTextAreaElement).disabled).toBe(true);
    // 缺失 initialValue 的 number 字段不再误填 0
    expect((resolvedWrapper.get('[data-field-name="limitRows"]').element as HTMLInputElement).value).toBe("");

    // 2. 非锁定态：必填 number 为空时拦截确认，填写后提交并剥离受保护键且 revisionsExhausted 不死锁
    const activeWrapper = mount(HitlPromptCard, {
      props: {
        request: {
          requestId: "req_form_m19",
          kind: "form",
          prompt: "填写数值后提交",
          allowCustomInput: true,
          options: [
            { id: "confirm", label: "确认提交" },
            { id: "revise", label: "修订" },
            { id: "cancel", label: "取消" },
          ],
          fields: [
            { name: "topic", label: "分析主题", fieldType: "textarea", required: true },
            { name: "limitRows", label: "最大行数", fieldType: "number", required: true },
          ],
          initialValues: { topic: "华东经营复盘", roundNum: 99, draftId: "bad_draft" },
          metadata: { roundNum: 2, maxRevisions: 2, revisionsExhausted: true },
        },
      },
    });
    expect(activeWrapper.get('[data-field-name="topic"]').element.tagName.toLowerCase()).toBe("textarea");
    expect(activeWrapper.get('[data-testid="hitl-round-badge"]').text()).toContain("第 2 / 2 轮");
    expect(activeWrapper.find('[data-testid="hitl-form-revise"]').exists()).toBe(false);

    // 未填 limitRows 点击确认触发字段校验阻止提交
    await activeWrapper.get('[data-testid="hitl-form"]').trigger("submit.prevent");
    expect(activeWrapper.get('[data-field-error="limitRows"]').text()).toContain("请输入");
    expect(activeWrapper.emitted("resolveForm")).toBeFalsy();

    // 填写有效数值后提交：action 固定为 confirm 且 stripped 掉 roundNum/draftId
    await activeWrapper.get('[data-field-name="limitRows"]').setValue("500");
    await activeWrapper.get('[data-testid="hitl-form"]').trigger("submit.prevent");
    const emittedForm = activeWrapper.emitted("resolveForm");
    expect(emittedForm).toBeTruthy();
    expect(emittedForm![0]![0]).toEqual({ topic: "华东经营复盘", limitRows: 500 });
    expect(emittedForm![0]![1]).toBe("confirm");
    expect(emittedForm![0]![2]).toBeUndefined();

    // 3. ReportReaderDrawer：连续/分页切换、缩放防抖、慢响应竞态丢弃与 PDF 导出
    const fetchUrls: string[] = [];
    const slowGate: { release: (() => void) | null } = { release: null };
    const raceFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      fetchUrls.push(url);
      if (url.includes("/report/paged-preview")) {
        return new Response(
          JSON.stringify({
            title: "竞态新响应",
            pageCount: 2,
            html: '<!doctype html><html><head><style>.page{color:#111;}</style><script>window.evil=1</script></head><body><div class="reader-page" onclick="hack()">最新分页响应内容</div></body></html>',
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/report/preview")) {
        await new Promise<void>((resolve) => {
          slowGate.release = resolve;
        });
        return new Response(
          JSON.stringify({
            title: "过期慢响应",
            html: "<article>过期慢响应不应覆盖分页</article>",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/report/pdf") && (init?.method ?? "GET").toUpperCase() === "POST") {
        return new Response("%PDF-1.4\n%%EOF\n", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        });
      }
      return new Response("not found", { status: 404 });
    };

    const raceClient = new AgentClient({ baseUrl: "", fetchImpl: raceFetch });
    const drawerWrapper = mount(ReportReaderDrawer, {
      props: {
        open: true,
        debounceMs: 25,
        client: raceClient,
        task: {
          taskUid: "tsk_race_1",
          taskType: "deep_report",
          title: "Q4 竞态测试报告",
          status: "succeeded",
          progressPct: 100,
          conversationUid: "conv_1",
          artifact: {
            artifactUid: "art_1",
            filename: "Q4竞态测试报告.md",
            mimeType: "text/markdown",
            sizeBytes: 1024,
            storageKey: "deep_report/art_1/report.md",
          },
        },
      },
    });
    await flushPromises();
    // 连续预览仍在挂起，立即切换至分页预览（即时返回）
    await drawerWrapper.get('[data-testid="reader-mode-paginated"]').trigger("click");
    await flushPromises();
    const iframeEl = drawerWrapper.get('[data-testid="reader-iframe"]');
    expect(iframeEl.attributes("sandbox")).toBe("");
    const iframeBefore = iframeEl.attributes("srcdoc") ?? "";
    expect(iframeBefore).toContain("Content-Security-Policy");
    expect(iframeBefore).toContain("最新分页响应内容");
    // 完整保留 <head><style> 且禁止破坏性 <\/style> 转义，同时剥离脚本与内联事件
    expect(iframeBefore).toContain("<style>.page{color:#111;}</style>");
    expect(iframeBefore).not.toContain("<\\/style>");
    expect(iframeBefore).not.toContain("<script");
    expect(iframeBefore).not.toContain("onclick=");

    // 此时释放早期较慢的连续预览响应，应被序列号守卫直接丢弃
    slowGate.release?.();
    await flushPromises();
    const iframeAfter = drawerWrapper.get('[data-testid="reader-iframe"]').attributes("srcdoc") ?? "";
    expect(iframeAfter).toContain("最新分页响应内容");
    expect(iframeAfter).not.toContain("过期慢响应不应覆盖分页");

    // 连续快速点击放大 2 次，防抖合并为仅发起 1 次 scale=1.20 请求
    const countBeforeZoom = fetchUrls.length;
    await drawerWrapper.get('[data-testid="reader-zoom-in"]').trigger("click");
    await drawerWrapper.get('[data-testid="reader-zoom-in"]').trigger("click");
    await new Promise((r) => setTimeout(r, 60));
    await flushPromises();
    expect(fetchUrls.length - countBeforeZoom).toBe(1);
    expect(fetchUrls[fetchUrls.length - 1]).toContain("scale=1.20");

    // 点击导出 PDF
    await drawerWrapper.get('[data-testid="reader-export-pdf"]').trigger("click");
    await flushPromises();
    expect(drawerWrapper.get('[data-testid="reader-export-status"]').text()).toContain("已导出 PDF：Q4竞态测试报告.pdf");

    // 4. 工作台 async_report 集成打开在线阅读器 + mockFetch download 端点验证
    const wbWrapper = mount(AgentWorkbench);
    await wbWrapper.get('[data-scenario-id="async_report"]').trigger("click");
    await waitForSettled();
    await wbWrapper.get('[data-testid="open-reader-btn"]').trigger("click");
    await waitForSettled();
    const wbDrawer = wbWrapper.get('[data-testid="report-reader-drawer"]');
    expect(wbDrawer.get('[data-testid="reader-iframe"]').attributes("srcdoc")).toContain("连续预览模式");

    const dlFetch = createMockAgentFetch();
    const createRunResp = await dlFetch("http://mock.local/runs/stream", {
      method: "POST",
      body: JSON.stringify({ conversationUid: "conv_dl", message: "生成报告" }),
    });
    await createRunResp.text();
    const listedTasks = (await (await dlFetch("http://mock.local/tasks?conversationUid=conv_dl")).json()) as Array<{
      taskUid: string;
      artifact?: { artifactUid: string };
    }>;
    const dlResp = await dlFetch(`http://mock.local/tasks/${listedTasks[0]!.taskUid}/artifact/download`);
    expect(dlResp.status).toBe(200);
    expect(await dlResp.text()).toContain("Mock 产物下载内容");

    const stdArtResp = await dlFetch(`http://mock.local/artifacts/${listedTasks[0]!.artifact!.artifactUid}`);
    expect(stdArtResp.status).toBe(200);
    expect(await stdArtResp.text()).toContain("Mock 标准产物内容");
  });

  it("M36c: P0-B HITL revise 必传 approved=false、P0-F 404 优雅降级预览原文、Mermaid option.code 与 echartsTheme 保真", async () => {
    const ReportReaderDrawer = (await import("../src/components/ReportReaderDrawer.vue")).default;
    const StreamingMarkdownView = (await import("../src/components/StreamingMarkdownView.vue")).default;

    // 1. P0-B: hitl_form 点击 revise 时，POST /runs 载荷必须满足 action="revise" && approved=false
    const baseMock = createMockAgentFetch();
    const sentHitlResolutions: Array<Record<string, unknown>> = [];
    const spyFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/runs") && (init?.method ?? "GET").toUpperCase() === "POST" && init?.body) {
        const parsed = JSON.parse(String(init.body)) as { hitlResolution?: Record<string, unknown> };
        if (parsed.hitlResolution) sentHitlResolutions.push(parsed.hitlResolution);
      }
      return baseMock(input, init);
    };
    const wb = mount(AgentWorkbench, {
      props: {
        workbenchOptions: { initialMode: "remote", initialBaseUrl: "http://mock.remote", remoteFetchImpl: spyFetch },
      },
    });
    await waitForSettled();
    await wb.get('[data-scenario-id="hitl_form"]').trigger("click");
    await waitForSettled();
    await wb.get('[data-testid="hitl-custom-input"]').setValue("改为仅工作日告警");
    await wb.get('[data-testid="hitl-form-revise"]').trigger("click");
    await waitForSettled();
    expect(sentHitlResolutions[0]?.action).toBe("revise");
    expect(sentHitlResolutions[0]?.approved).toBe(false);

    // 2. P0-F: 真 FastAPI 无报告渲染/PDF 端点（返 404）时，降级拉取 /artifacts/{artifactUid} 安全预览
    const requestedPaths: string[] = [];
    const fastapiLikeFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "http://api.local");
      requestedPaths.push(url.pathname);
      if (url.pathname === "/artifacts/art_fastapi_1") {
        return new Response("# 真 FastAPI 报告原文\n\n<script>alert(1)</script>纯文本内容", {
          status: 200,
          headers: { "Content-Type": "text/markdown; charset=utf-8" },
        });
      }
      return new Response(JSON.stringify({ detail: { code: "NOT_FOUND", message: "无此路由" } }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    };
    const drawer = mount(ReportReaderDrawer, {
      props: {
        open: true,
        client: new AgentClient({ baseUrl: "http://api.local", fetchImpl: fastapiLikeFetch }),
        task: {
          taskUid: "tsk_fa_1",
          taskType: "deep_report",
          title: "真后端报告",
          status: "succeeded",
          progressPct: 100,
          conversationUid: "conv_1",
          artifact: {
            artifactUid: "art_fastapi_1",
            filename: "report.md",
            mimeType: "text/markdown",
            sizeBytes: 128,
            storageKey: "reports/art_fastapi_1.md",
          },
        },
      },
    });
    await flushPromises();
    expect(requestedPaths).toContain("/tasks/tsk_fa_1/report/preview");
    expect(requestedPaths).toContain("/artifacts/art_fastapi_1");
    expect(drawer.find('[data-testid="reader-error-banner"]').exists()).toBe(false);
    expect(drawer.get('[data-testid="reader-fallback-banner"]').text()).toContain("降级为 /artifacts/{uid}");
    const fallbackSrcdoc = drawer.get('[data-testid="reader-iframe"]').attributes("srcdoc") ?? "";
    expect(fallbackSrcdoc).toContain("真 FastAPI 报告原文");
    expect(fallbackSrcdoc).not.toContain("<script>alert(1)</script>");

    // 点击 PDF 导出返 404 时同样优雅提示，不出现红字炸裂错误
    await drawer.get('[data-testid="reader-export-pdf"]').trigger("click");
    await flushPromises();
    expect(drawer.find('[data-testid="reader-error-banner"]').exists()).toBe(false);
    expect(drawer.get('[data-testid="reader-fallback-banner"]').text()).toContain("HTTP 404");

    // 3. Mermaid option.code 回退与 echartsTheme 保留
    const mdW = mount(StreamingMarkdownView, {
      props: {
        content: "[[chart:m_opt]]\n[[chart:e_theme]]",
        isStreaming: false,
        chartsById: {
          m_opt: {
            chartId: "m_opt",
            chartType: "mermaid",
            title: "回退 option.code 流程图",
            option: { code: "flowchart TD\n  S[开始] --> E[结束]" },
          },
          e_theme: {
            chartId: "e_theme",
            chartType: "echarts",
            title: "营收趋势",
            option: { xAxis: { type: "category" } },
            metadata: { echartsTheme: "tidalto-dark" },
          },
        },
        evidenceTables: [],
      },
    });
    expect(mdW.get('[data-chart-id="m_opt"] [data-testid="mermaid-preview"]').text()).toContain("Mermaid 校验：通过");
    expect(mdW.get('[data-chart-id="e_theme"]').attributes("data-echarts-theme")).toBe("tidalto-dark");
    expect(mdW.get('[data-chart-id="e_theme"] [data-testid="chart-theme-badge"]').text()).toContain("tidalto-dark");

    // 4. P1-4 回归：404 降级分支慢 blob.text() 结束后若已被新请求取代，不得回写旧内容或降级横幅
    const slowTextGate: { release: ((text: string) => void) | null } = { release: null };
    const raceBlobFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url, "http://api.local");
      if (url.pathname === "/artifacts/art_slow") {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "Content-Type": "text/markdown" }),
          blob: async () =>
            ({
              type: "text/markdown",
              size: 10,
              text: () => new Promise<string>((resolve) => { slowTextGate.release = resolve; }),
            }) as Blob,
        } as Response;
      }
      if (url.pathname.endsWith("/report/paged-preview")) {
        return Response.json({ title: "新分页响应", pageCount: 2, html: "<article>最新分页内容</article>" });
      }
      return new Response(JSON.stringify({ detail: { code: "NOT_FOUND", message: "无" } }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    };
    const raceDrawer = mount(ReportReaderDrawer, {
      props: {
        open: true,
        client: new AgentClient({ baseUrl: "http://api.local", fetchImpl: raceBlobFetch }),
        task: {
          taskUid: "tsk_slow_blob",
          taskType: "deep_report",
          title: "慢降级测试",
          status: "succeeded",
          progressPct: 100,
          conversationUid: "conv_1",
          artifact: {
            artifactUid: "art_slow",
            filename: "slow.md",
            mimeType: "text/markdown",
            sizeBytes: 10,
            storageKey: "reports/slow.md",
          },
        },
      },
    });
    await flushPromises();
    await raceDrawer.get('[data-testid="reader-mode-paginated"]').trigger("click");
    await flushPromises();
    slowTextGate.release?.("过期的降级文本内容");
    await flushPromises();
    expect(raceDrawer.find('[data-testid="reader-fallback-banner"]').exists()).toBe(false);
    expect(raceDrawer.get('[data-testid="reader-iframe"]').attributes("srcdoc")).toContain("最新分页内容");
    expect(raceDrawer.get('[data-testid="reader-iframe"]').attributes("srcdoc")).not.toContain("过期的降级文本内容");

    // 5. P2-1 回归：mockFetch 接收显式 { action: "confirm", approved: true, customInput: "附注" } 时不得误判为 revise
    const confirmMock = createMockAgentFetch();
    for (const msg of ["创建定时健康检查任务", "配置告警策略表单"]) {
      const startRes = await confirmMock("http://mock.local/runs", {
        method: "POST",
        body: JSON.stringify({
          conversationUid: "conv_confirm_note",
          message: msg,
          hitlResolution: {
            requestId: "req_c1",
            selectedOptionId: "confirm",
            approved: true,
            action: "confirm",
            customInput: "附注：按标准执行",
            payload: msg.includes("表单") ? { values: { channel: "email", threshold: 80 } } : undefined,
          },
        }),
      });
      const { runId } = (await startRes.json()) as { runId: string };
      const sseText = await (await confirmMock(`http://mock.local/runs/${runId}/stream?afterSeq=0`)).text();
      expect(sseText).not.toContain('"reason":"hitl_revise"');
      expect(sseText).not.toContain("第 2 轮");
    }
  });

  it("M32b: 多轮历史持久化回显、切会话保真、maxRevisions=0 禁修订、删除会话联动与取消运行", async () => {
    // 1. maxRevisions=0 单轮确认徽标与禁修订验证
    const oneShot = mount(HitlPromptCard, {
      props: {
        request: {
          requestId: "req_once",
          kind: "form",
          prompt: "单轮最终确认",
          allowCustomInput: true,
          options: [
            { id: "confirm", label: "确认" },
            { id: "revise", label: "修订" },
            { id: "cancel", label: "取消" },
          ],
          fields: [
            { name: "notes", label: "备注", fieldType: "textarea" },
          ],
          metadata: { roundNum: 1, maxRevisions: 0 },
        },
      },
    });
    expect(oneShot.get('[data-testid="hitl-round-badge"]').text()).toContain("单轮确认（不可修订，请直接确认或取消）");
    expect(oneShot.find('[data-testid="hitl-form-revise"]').exists()).toBe(false);
    expect(oneShot.get('[data-field-name="notes"]').attributes("rows")).toBe("4");

    // 2. 多轮对话执行后切换至其他会话再切回，完整回显全部历史轮次且无双渲染
    const wrapper = mount(AgentWorkbench);
    await waitForSettled();
    await wrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await waitForSettled();
    await wrapper.get('[data-scenario-id="custom_artifact_card"]').trigger("click");
    await waitForSettled();

    // 实时会话包含 2 轮提问 + 2 轮回复（历史 1 轮 + 当前活跃 1 轮）
    expect(wrapper.findAll('[data-testid="user-message-bubble"]')).toHaveLength(2);
    expect(wrapper.findAll('[data-testid="history-turn-card"]')).toHaveLength(1);
    expect(wrapper.findAll('[data-testid="active-turn-card"]')).toHaveLength(1);

    // 切换到历史快照会话再切回实时会话，多轮快照 100% 保真恢复
    await wrapper.get('[data-conv-id="conv_hist_snapshot"]').trigger("click");
    await waitForSettled();
    expect(wrapper.get('[data-testid="evidence-table"]').text()).toContain("平台稳定性域");
    await wrapper.get('[data-conv-id="conv_demo_1"]').trigger("click");
    await waitForSettled();
    expect(wrapper.findAll('[data-testid="user-message-bubble"]')).toHaveLength(2);
    expect(wrapper.get('[data-chart-id="sales_q4"]').text()).toContain("Q4 各产品线营收对比");
    expect(wrapper.get('[data-testid="custom-artifact-card"][data-artifact-id="kpi_q4"]').text()).toContain("¥1,240 万");

    // 3. 删除当前激活会话联动清理标签、消息线程与视图状态
    await wrapper.get('[data-testid="conv-delete-btn"][data-conv-id="conv_demo_1"]').trigger("click");
    await waitForSettled();
    expect(wrapper.find('[data-conv-id="conv_demo_1"]').exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="user-message-bubble"]')).toHaveLength(0);
    expect(wrapper.get('[data-testid="topbar-lt-phase"]').text()).toBe("idle");

    // 4. 在途流式运行中点击「停止」按钮可中止运行（确定性门控，严禁静默跳过）
    const baseCancelMock = createMockAgentFetch();
    const cancelledRunIds: string[] = [];
    const gatedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      const cancelMatch = /\/runs\/([^/]+)\/cancel$/.exec(url);
      if (cancelMatch && method === "POST") {
        cancelledRunIds.push(decodeURIComponent(cancelMatch[1]!));
        return baseCancelMock(input, init);
      }
      if (/\/runs\/[^/]+\/stream/.test(url) && method === "GET") {
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'event: run_started\ndata: {"seq":1,"runId":"run_cancel_gate","conversationUid":"conv_demo_1","mode":"assistant"}\n\n'
              )
            );
            const signal = init?.signal;
            if (signal) {
              signal.addEventListener("abort", () => {
                controller.close();
              });
            }
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }
      return baseCancelMock(input, init);
    };

    const cancelWrapper = mount(AgentWorkbench, {
      props: {
        workbenchOptions: {
          initialMode: "remote",
          initialBaseUrl: "http://mock.remote",
          remoteFetchImpl: gatedFetch,
        },
      },
    });
    await waitForSettled();
    void cancelWrapper.get('[data-scenario-id="tools_subagent_chart"]').trigger("click");
    await new Promise((r) => setTimeout(r, 40));
    await flushPromises();
    const stopBtn = cancelWrapper.find(".stop-btn");
    expect(stopBtn.exists()).toBe(true);
    await stopBtn.trigger("click");
    await waitForSettled();
    expect(cancelWrapper.find(".send-btn").exists()).toBe(true);
    expect(cancelledRunIds.length).toBeGreaterThanOrEqual(1);
  });

  it("M37-Fix: 优先渲染顶层 chart.echartsTheme 并在空白时按顺序回退", async () => {
    const StreamingMarkdownView = (await import("../src/components/StreamingMarkdownView.vue")).default;
    const mdW = mount(StreamingMarkdownView, {
      props: {
        content: "[[chart:top_theme]]\n[[chart:blank_top]]",
        isStreaming: false,
        chartsById: {
          top_theme: {
            chartId: "top_theme",
            chartType: "echarts",
            title: "顶层主题优先",
            option: { series: [] },
            echartsTheme: "tidalto-top",
            theme: "fallback-theme",
            metadata: { echartsTheme: "meta-echarts-theme", theme: "meta-theme" },
          },
          blank_top: {
            chartId: "blank_top",
            chartType: "echarts",
            title: "空白回退",
            option: { series: [] },
            echartsTheme: "   ",
            theme: "fallback-theme",
            metadata: { echartsTheme: "meta-echarts-theme" },
          },
        },
        evidenceTables: [],
      },
    });
    expect(mdW.get('[data-chart-id="top_theme"]').attributes("data-echarts-theme")).toBe("tidalto-top");
    expect(mdW.get('[data-chart-id="top_theme"] [data-testid="chart-theme-badge"]').text()).toContain("tidalto-top");
    expect(mdW.get('[data-chart-id="blank_top"]').attributes("data-echarts-theme")).toBe("fallback-theme");
    expect(mdW.get('[data-chart-id="blank_top"] [data-testid="chart-theme-badge"]').text()).toContain("fallback-theme");
  });
});
