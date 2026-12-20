import type { ConversationSummary } from "@tidaltolabs/agent-client";
import {
  formatSseFrame,
  parseSseFrame,
  type AsyncTaskRecord,
  type CanonicalMessage,
  type ToolAuditRecord,
  type TurnAuditRecord,
  type TurnSnapshot,
} from "@tidaltolabs/agent-protocol";
import { createInitialTurnState, dehydrateTurnState, reduceTurnFrame } from "@tidaltolabs/agent-state";

export type DemoScenarioId =
  | "tools_subagent_chart"
  | "disconnect_resume"
  | "hitl_approval"
  | "async_report"
  | "custom_artifact_card"
  | "hitl_form"
  | "lt_resilience_synthesis";

export interface DemoScenarioMeta {
  id: DemoScenarioId;
  label: string;
  defaultPrompt: string;
  description: string;
}

export const DEMO_SCENARIOS: DemoScenarioMeta[] = [
  {
    id: "tools_subagent_chart",
    label: "多步工具 + Subagent + 图表",
    defaultPrompt: "分析 Q4 核心产品营收并给出可视化柱状图与部门明细",
    description: "演示思考流自动收起、Subagent 嵌套步骤卡片、[[chart:sales_q4]] 内联图表与证据明细表",
  },
  {
    id: "disconnect_resume",
    label: "模拟第 3 帧断网自动续流",
    defaultPrompt: "演示 SSE 中途断线后通过 afterSeq 无缝续流",
    description: "首次流传输将在 seq=3 主动切断，观测客户端自动重连携带 ?afterSeq=3 补齐剩余帧且零重帧",
  },
  {
    id: "hitl_approval",
    label: "HITL 高风险审批暂停",
    defaultPrompt: "创建一个每小时执行的数据健康检查定时任务",
    description: "高风险写操作触发 hitl_request(approval)，点击批准按钮后回传审批凭证并继续完成",
  },
  {
    id: "async_report",
    label: "异步专项报告交付看板",
    defaultPrompt: "请生成专项报告：Q4 增长复盘与下季度建议",
    description: "提交后台异步长任务 async_task_created，并在看板实时推进进度至产物交付",
  },
  {
    id: "custom_artifact_card",
    label: "开放自定义交付物卡片",
    defaultPrompt: "生成 Q4 指标交付物卡片并支持增量 merge 合并",
    description: "演示 19 类 SSE v1 协议中的扩展事件 custom_artifact（replace + merge）与 [[artifact:kpi_grid:kpi_q4]] 锚点渲染",
  },
  {
    id: "hitl_form",
    label: "结构化动态表单 HITL",
    defaultPrompt: "打开告警阈值配置表单进行人工确认",
    description: "演示 HitlRequestPayload(kind=form) 渲染 select/number/boolean/text 动态表单并回传提交",
  },
  {
    id: "lt_resilience_synthesis",
    label: "LT 12 态韧性跃迁与 synthesis",
    defaultPrompt: "演练 12 态 phase_changed、工具重试 warn/脱敏、摘要重置与熔断进入 synthesis",
    description: "完整演示 phase_changed、step_retry、masked、context_compacted、content_reset 与 circuit_breaker -> synthesis",
  },
];

interface StoredMockRun {
  runId: string;
  conversationUid: string;
  frames: string[];
  cutAtFirstConnectSeq?: number;
  didCutOnce?: boolean;
  active: boolean;
  scenario: DemoScenarioId;
}

function buildPresetHistorySnapshot(): TurnSnapshot {
  return {
    runId: "run_hist_0",
    conversationUid: "conv_hist_snapshot",
    mode: "assistant",
    status: "completed",
    finishReason: "stop",
    thinkingText: "已检索历史台账快照，直接恢复图表、步骤与自定义指标交付物。",
    thinkingElapsedMs: 180,
    content: "## 历史巡检周报快照\n\n[[artifact:kpi_grid:kpi_hist]]\n\n[[chart:hist_latency]]",
    cleanContent: "## 历史巡检周报快照\n\n[[artifact:kpi_grid:kpi_hist]]\n\n[[chart:hist_latency]]",
    steps: [
      {
        stepId: "st_hist_1",
        toolName: "query_metrics",
        title: "拉取核心集群指标历史快照",
        status: "ok",
        latencyMs: 92,
        ok: true,
        summary: "已命中前缀缓存，P95 延迟 145ms",
      },
    ],
    charts: [
      {
        chartId: "hist_latency",
        chartType: "line",
        title: "近 7 日网关 P95 响应延迟（ms）",
        option: {
          xAxis: ["Mon", "Tue", "Wed", "Thu", "Fri"],
          series: [{ name: "P95", data: [158, 152, 149, 146, 145] }],
        },
      },
    ],
    customArtifacts: [
      {
        artifactId: "kpi_hist",
        artifactType: "kpi_grid",
        title: "系统稳定性巡检指标卡",
        schemaVersion: "1.0",
        data: {
          items: [
            { label: "接口可用率", value: "99.98%", trend: "+0.02%" },
            { label: "黄金评测通过率", value: "96.4%", trend: "+1.8%" },
          ],
        },
      },
    ],
    evidenceTables: [],
    citations: [],
    evidenceMeta: {},
    tasks: [],
    usage: { promptTokens: 88, completionTokens: 64, totalTokens: 152 },
    totalMs: 420,
    totalSteps: 1,
    phase: "done",
    transitions: [
      { fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok", timestampMs: 4 },
      { fromPhase: "route", toPhase: "reconcile", step: 0, reason: "mode_ready", timestampMs: 10 },
      { fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "budget_ok", timestampMs: 22 },
      { fromPhase: "call_llm", toPhase: "finalize", step: 1, reason: "answer_ready", timestampMs: 202 },
      { fromPhase: "finalize", toPhase: "done", step: 1, reason: "completed", timestampMs: 212 },
    ],
  };
}

function buildPresetHistoryFollowupSnapshot(): TurnSnapshot {
  return {
    runId: "run_hist_1",
    conversationUid: "conv_hist_snapshot",
    mode: "assistant",
    status: "completed",
    finishReason: "stop",
    thinkingText: "结合上轮指标快照下钻各区域 SLA 达标明细并输出证据表。",
    thinkingElapsedMs: 140,
    content: "## 历史巡检追问：各区域 SLA 明细\n\n华东与华南区均达到 99.95% 目标水位，详细分项见下方证据表。",
    cleanContent: "## 历史巡检追问：各区域 SLA 明细\n\n华东与华南区均达到 99.95% 目标水位，详细分项见下方证据表。",
    steps: [
      {
        stepId: "st_hist_2",
        toolName: "query_region_sla",
        title: "下钻区域 SLA 稳定性明细",
        status: "ok",
        latencyMs: 68,
        ok: true,
        summary: "已返回 3 个大区可用率汇总",
      },
    ],
    charts: [],
    customArtifacts: [],
    evidenceTables: [
      {
        tableId: "tbl_hist_sla",
        title: "各区域 SLA 达标明细表",
        columns: ["区域", "可用率", "P95 延迟（ms）", "状态"],
        rows: [
          ["华东区", "99.99%", 138, "达标"],
          ["华南区", "99.97%", 149, "达标"],
          ["华北区", "99.96%", 154, "达标"],
        ],
        totalRows: 3,
        truncated: false,
        metadata: { scopeCode: "ops.sla", scopeName: "平台稳定性域" },
      },
    ],
    citations: [],
    evidenceMeta: {},
    tasks: [],
    usage: { promptTokens: 104, completionTokens: 72, totalTokens: 176 },
    totalMs: 310,
    totalSteps: 1,
    phase: "done",
    transitions: [
      { fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok", timestampMs: 3 },
      { fromPhase: "route", toPhase: "reconcile", step: 0, reason: "mode_ready", timestampMs: 8 },
      { fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "budget_ok", timestampMs: 18 },
      { fromPhase: "call_llm", toPhase: "finalize", step: 1, reason: "answer_ready", timestampMs: 158 },
      { fromPhase: "finalize", toPhase: "done", step: 1, reason: "completed", timestampMs: 165 },
    ],
  };
}

/** `createMockAgentFetch` 的可选鉴权与故障注入配置。 */
export interface MockAgentFetchOptions {
  /** 请求日志回调。 */
  onRequestLog?: (line: string) => void;
  /** 是否开启 Bearer 鉴权校验（失败返回 HTTP 401）。 */
  requireAuth?: boolean;
  /** 返回当前有效访问令牌（默认 `"mock-valid-token"`）。 */
  validToken?: () => string;
  /** 请求前故障注入钩子；返回 `Response` 时直接短路响应。 */
  injectFault?: (pathname: string, method: string) => Response | null;
}

/** 从 `Request` 或 `RequestInit` 读取指定请求头（大小写无关）。 */
function readHeaderValue(input: RequestInfo | URL, init: RequestInit | undefined, key: string): string | null {
  const lowerKey = key.toLowerCase();
  if (init?.headers) {
    const h = new Headers(init.headers);
    const val = h.get(lowerKey);
    if (val !== null) return val;
  }
  if (input instanceof Request) {
    return input.headers.get(lowerKey);
  }
  return null;
}

/**
 * 构造纯浏览器/Node 内存模拟服务端，完整还原后端 FastAPI 全部端点与 SSE v1 协议契约，
 * 让开发者在无后端依赖下即可直观验证断点续流、卡片折叠、自定义交付物、动态表单 HITL 与审计看板。
 */
export function createMockAgentFetch(options: MockAgentFetchOptions = {}): typeof fetch {
  let seqRunCounter = 0;
  const nowIso = new Date().toISOString();
  const runs = new Map<string, StoredMockRun>();
  const activeConvRun = new Map<string, string>();
  const tasks = new Map<string, AsyncTaskRecord>();

  const conversations = new Map<string, ConversationSummary>([
    [
      "conv_demo_1",
      {
        conversationUid: "conv_demo_1",
        userId: "demo_user",
        mode: "assistant",
        title: "实时演练工作台",
        messageCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    [
      "conv_hist_snapshot",
      {
        conversationUid: "conv_hist_snapshot",
        userId: "demo_user",
        mode: "assistant",
        title: "历史快照水合示例（巡检周报）",
        groupName: "示范会话",
        messageCount: 4,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
  ]);

  const messagesByConv = new Map<string, CanonicalMessage[]>([
    ["conv_demo_1", []],
    [
      "conv_hist_snapshot",
      [
        {
          id: "msg_hist_u1",
          role: "user",
          blocks: [{ type: "text", text: "查看本周平台稳定性历史快照与 KPI 卡片" }],
          createdAt: nowIso,
        },
        {
          id: "msg_hist_a1",
          role: "assistant",
          blocks: [{ type: "text", text: "## 历史巡检周报快照\n\n[[artifact:kpi_grid:kpi_hist]]\n\n[[chart:hist_latency]]" }],
          metadata: {
            runId: "run_hist_0",
            turnSnapshot: buildPresetHistorySnapshot(),
          },
          createdAt: nowIso,
        },
        {
          id: "msg_hist_u2",
          role: "user",
          blocks: [{ type: "text", text: "继续展开各区域 SLA 达标明细表" }],
          createdAt: nowIso,
        },
        {
          id: "msg_hist_a2",
          role: "assistant",
          blocks: [{ type: "text", text: "## 历史巡检追问：各区域 SLA 明细\n\n华东与华南区均达到 99.95% 目标水位，详细分项见下方证据表。" }],
          metadata: {
            runId: "run_hist_1",
            turnSnapshot: buildPresetHistoryFollowupSnapshot(),
          },
          createdAt: nowIso,
        },
      ],
    ],
  ]);

  const turnAudits: TurnAuditRecord[] = [
    {
      runId: "run_hist_0",
      conversationUid: "conv_hist_snapshot",
      userId: "demo_user",
      mode: "assistant",
      status: "succeeded",
      finishReason: "stop",
      totalSteps: 1,
      toolCallCount: 1,
      subagentCount: 0,
      latencyMs: 420,
      ttftMs: 95,
      promptTokens: 88,
      completionTokens: 64,
      totalTokens: 152,
      cachedTokens: 64,
      modelSlot: "chat.main",
      providerId: "openai-compatible",
      system1Ready: true,
      guardVerdict: "allow",
      guardSource: "decision_model",
      guardLatencyMs: 28,
      compactedLayers: [],
      trippedScopes: [],
      telemetry: {},
      createdAt: nowIso,
    },
  ];

  const toolAudits: ToolAuditRecord[] = [
    {
      auditUid: "aud_blocked_seed",
      runId: "run_hist_0",
      conversationUid: "conv_hist_snapshot",
      userId: "demo_user",
      mode: "assistant",
      stepId: "st_guard_demo",
      phase: "tool",
      toolName: "drop_warehouse_table",
      pack: "admin",
      riskLevel: "write_high",
      status: "blocked",
      ok: false,
      masked: true,
      guardPassed: false,
      retryCount: 0,
      latencyMs: 3,
      errorCode: "TOOL_ACCESS_DENIED",
      rejectReason: "当前模式禁止高危删表操作，已由控制平面拦截",
      argsSummary: { table: "dwd_orders", api_key: "***" },
      resultSummary: {},
      metadata: {},
      createdAt: nowIso,
    },
  ];

  const log = (msg: string) => {
    options.onRequestLog?.(msg);
  };

  function ensureConv(conversationUid: string): ConversationSummary {
    let conv = conversations.get(conversationUid);
    if (!conv) {
      const ts = new Date().toISOString();
      conv = {
        conversationUid,
        userId: "demo_user",
        mode: "assistant",
        title: "新演示会话",
        messageCount: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      conversations.set(conversationUid, conv);
      messagesByConv.set(conversationUid, []);
    }
    return conv;
  }

  function detectScenario(
    message: string,
    hitlResolution?: {
      selectedOptionId?: string | null;
      selectedOptionIds?: string[];
      approved?: boolean | null;
      action?: "confirm" | "revise" | "cancel" | null;
      customInput?: string | null;
      payload?: Record<string, unknown>;
    }
  ): DemoScenarioId {
    if (hitlResolution?.payload && typeof hitlResolution.payload.values === "object") {
      return "hitl_form";
    }
    if (hitlResolution || message.includes("定时")) return "hitl_approval";
    if (message.includes("表单") || message.includes("阈值")) return "hitl_form";
    if (message.includes("synthesis") || message.includes("12 态") || message.includes("熔断")) {
      return "lt_resilience_synthesis";
    }
    if (message.includes("交付物") || message.includes("kpi") || message.includes("指标卡片")) {
      return "custom_artifact_card";
    }
    if (message.includes("断") || message.includes("续流")) return "disconnect_resume";
    if (message.includes("报告")) return "async_report";
    return "tools_subagent_chart";
  }

  function buildScenarioFrames(
    scenario: DemoScenarioId,
    runId: string,
    conversationUid: string,
    hitlResolution?: {
      selectedOptionId?: string | null;
      selectedOptionIds?: string[];
      approved?: boolean | null;
      action?: "confirm" | "revise" | "cancel" | null;
      customInput?: string | null;
      payload?: Record<string, unknown>;
    }
  ): string[] {
    if (scenario === "hitl_form" && !hitlResolution) {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
        formatSseFrame("thinking_delta", { seq: 5, delta: "需要操作员填写阈值、采样周期、导出列与告警通道参数。" }),
        formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("hitl_request", {
          seq: 7,
          requestId: `hitl_form_${runId}`,
          kind: "form",
          prompt: "请配置自动化健康告警策略参数（支持多轮修订与自定义意见）：",
          options: [
            { id: "confirm", label: "确认提交配置" },
            { id: "revise", label: "按意见调整" },
            { id: "cancel", label: "取消" },
          ],
          submitLabel: "确认提交配置",
          allowCustomInput: true,
          customInputLabel: "其他策略调整意见",
          customInputPlaceholder: "如：仅在工作时间触发、增加延迟 P99 指标",
          initialValues: {
            channel: "slack",
            threshold: 85,
            metrics: ["p95", "error_rate"],
            notifyOnWarn: true,
            remark: "黄金核心链路优先",
          },
          fields: [
            {
              name: "channel",
              label: "通知通道",
              fieldType: "select",
              required: true,
              options: [
                { id: "slack", label: "Slack 运维群" },
                { id: "email", label: "值班邮件组" },
              ],
            },
            {
              name: "threshold",
              label: "延迟告警阈值（ms）",
              fieldType: "number",
              required: true,
            },
            {
              name: "metrics",
              label: "监控指标（多选）",
              fieldType: "multiselect",
              options: [
                { id: "p95", label: "P95 延迟" },
                { id: "error_rate", label: "错误率" },
                { id: "qps", label: "吞吐 QPS" },
              ],
            },
            {
              name: "notifyOnWarn",
              label: "Warning 级别同步触发通知",
              fieldType: "boolean",
            },
            {
              name: "remark",
              label: "策略说明",
              fieldType: "text",
              placeholder: "可选备注信息",
            },
          ],
        }),
        formatSseFrame("phase_changed", { seq: 8, fromPhase: "act_tools", toPhase: "parked_hitl", step: 1, reason: "hitl_paused" }),
        formatSseFrame("done", { seq: 9, finishReason: "hitl_paused", usage: { promptTokens: 48, completionTokens: 20 } }),
      ];
    }

    if (scenario === "hitl_form" && hitlResolution) {
      const vals = (hitlResolution.payload?.values as Record<string, unknown> | undefined) ?? {};
      const action = hitlResolution.action ?? (hitlResolution.approved === false ? "cancel" : "confirm");
      const customNote = (hitlResolution.customInput ?? "").trim();
      if (action === "cancel") {
        return [
          formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
          formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "hitl_cancel" }),
          formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
          formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
          formatSseFrame("content_delta", {
            seq: 5,
            delta: "已取消本次告警策略配置，未保存任何变更。",
          }),
          formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "exit_gate", step: 1, reason: "exit_check" }),
          formatSseFrame("phase_changed", { seq: 7, fromPhase: "exit_gate", toPhase: "finalize", step: 1, reason: "gate_passed" }),
          formatSseFrame("phase_changed", { seq: 8, fromPhase: "finalize", toPhase: "done", step: 1, reason: "completed" }),
          formatSseFrame("done", { seq: 9, finishReason: "stop", usage: { promptTokens: 24, completionTokens: 16 } }),
        ];
      }
      if (action === "revise" || (!hitlResolution.action && customNote)) {
        return [
          formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
          formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "hitl_revise" }),
          formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
          formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
          formatSseFrame("thinking_delta", {
            seq: 5,
            delta: `收到第 1 轮自定义修订意见（${customNote || "表单调整"}），正在产出第 2 轮确认方案。`,
          }),
          formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
          formatSseFrame("hitl_request", {
            seq: 7,
            requestId: `hitl_form_r2_${runId}`,
            kind: "form",
            prompt: `已按您的意见「${customNote || "表单修改"}」更新第 2 轮方案，请最终确认：`,
            options: [
              { id: "confirm", label: "确认提交配置" },
              { id: "cancel", label: "取消" },
            ],
            submitLabel: "确认提交配置",
            allowCustomInput: true,
            customInputLabel: "其他策略调整意见",
            customInputPlaceholder: "如仍需微调请输入",
            initialValues: {
              ...vals,
              remark: customNote ? `${String(vals.remark ?? "")} | ${customNote}` : vals.remark,
            },
            fields: [
              {
                name: "channel",
                label: "通知通道",
                fieldType: "select",
                required: true,
                options: [
                  { id: "slack", label: "Slack 运维群" },
                  { id: "email", label: "值班邮件组" },
                ],
              },
              {
                name: "threshold",
                label: "延迟告警阈值（ms）",
                fieldType: "number",
                required: true,
              },
              {
                name: "metrics",
                label: "监控指标（多选）",
                fieldType: "multiselect",
                options: [
                  { id: "p95", label: "P95 延迟" },
                  { id: "error_rate", label: "错误率" },
                  { id: "qps", label: "吞吐 QPS" },
                ],
              },
              {
                name: "notifyOnWarn",
                label: "Warning 级别同步触发通知",
                fieldType: "boolean",
              },
              {
                name: "remark",
                label: "策略说明",
                fieldType: "text",
              },
            ],
            metadata: { round: 2, roundNum: 2, maxRevisions: 2, revisionsExhausted: true },
          }),
          formatSseFrame("phase_changed", { seq: 8, fromPhase: "act_tools", toPhase: "parked_hitl", step: 1, reason: "hitl_paused" }),
          formatSseFrame("done", { seq: 9, finishReason: "hitl_paused", usage: { promptTokens: 52, completionTokens: 22 } }),
        ];
      }
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "hitl_confirmed" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
        formatSseFrame("phase_changed", { seq: 5, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("step_start", { seq: 6, stepId: "st_save_cfg", toolName: "save_alert_policy", title: "保存告警策略" }),
        formatSseFrame("step_end", {
          seq: 7,
          stepId: "st_save_cfg",
          status: "ok",
          latencyMs: 42,
          summary: `通道=${String(vals.channel ?? "slack")}, 阈值=${String(vals.threshold ?? 85)}ms`,
        }),
        formatSseFrame("phase_changed", { seq: 8, fromPhase: "act_tools", toPhase: "reconcile", step: 1, reason: "step_done" }),
        formatSseFrame("phase_changed", { seq: 9, fromPhase: "reconcile", toPhase: "call_llm", step: 2, reason: "budget_ok" }),
        formatSseFrame("content_delta", {
          seq: 10,
          delta: `已完成告警策略保存：通知通道 **${String(vals.channel ?? "slack")}**，延迟阈值 **${String(vals.threshold ?? 85)} ms**，Warning 通知：**${vals.notifyOnWarn ? "开启" : "关闭"}**。`,
        }),
        formatSseFrame("phase_changed", { seq: 11, fromPhase: "call_llm", toPhase: "exit_gate", step: 2, reason: "exit_check" }),
        formatSseFrame("phase_changed", { seq: 12, fromPhase: "exit_gate", toPhase: "finalize", step: 2, reason: "gate_passed" }),
        formatSseFrame("phase_changed", { seq: 13, fromPhase: "finalize", toPhase: "done", step: 2, reason: "completed" }),
        formatSseFrame("done", { seq: 14, finishReason: "stop", usage: { promptTokens: 56, completionTokens: 34 } }),
      ];
    }

    if (scenario === "custom_artifact_card") {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
        formatSseFrame("phase_changed", { seq: 5, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("step_start", { seq: 6, stepId: "st_kpi", toolName: "collect_kpi_grid", title: "聚合 Q4 KPI 指标卡" }),
        formatSseFrame("custom_artifact", {
          seq: 7,
          artifactId: "kpi_q4",
          artifactType: "kpi_grid",
          title: "Q4 核心业务指标交付物",
          mode: "replace",
          schemaVersion: "1.0",
          data: {
            period: "2026-Q4",
            items: [
              { label: "季度总营收", value: "¥1,240 万", trend: "+34.2%" },
              { label: "AI 平台增速", value: "+68.2%", trend: "Top 1" },
            ],
          },
        }),
        formatSseFrame("custom_artifact", {
          seq: 8,
          artifactId: "kpi_q4",
          artifactType: "kpi_grid",
          title: "Q4 核心业务指标交付物",
          mode: "merge",
          data: {
            verified: true,
            items: [
              { label: "季度总营收", value: "¥1,240 万", trend: "+34.2%" },
              { label: "AI 平台增速", value: "+68.2%", trend: "Top 1" },
              { label: "网关可用率", value: "99.97%", trend: "达标" },
            ],
          },
        }),
        formatSseFrame("step_end", { seq: 9, stepId: "st_kpi", status: "ok", latencyMs: 55, summary: "已生成 3 项指标卡" }),
        formatSseFrame("phase_changed", { seq: 10, fromPhase: "act_tools", toPhase: "reconcile", step: 1, reason: "step_done" }),
        formatSseFrame("phase_changed", { seq: 11, fromPhase: "reconcile", toPhase: "call_llm", step: 2, reason: "budget_ok" }),
        formatSseFrame("content_delta", {
          seq: 12,
          delta: "## Q4 自定义交付物输出\n\n以下指标卡通过 SSE v1 标准事件 `custom_artifact` 下发并按锚点原位挂载：\n\n[[artifact:kpi_grid:kpi_q4]]\n\n支持任意宿主业务扩展自定义渲染组件。",
        }),
        formatSseFrame("phase_changed", { seq: 13, fromPhase: "call_llm", toPhase: "exit_gate", step: 2, reason: "exit_check" }),
        formatSseFrame("phase_changed", { seq: 14, fromPhase: "exit_gate", toPhase: "finalize", step: 2, reason: "gate_passed" }),
        formatSseFrame("phase_changed", { seq: 15, fromPhase: "finalize", toPhase: "done", step: 2, reason: "completed" }),
        formatSseFrame("done", { seq: 16, finishReason: "stop", usage: { promptTokens: 52, completionTokens: 48 } }),
      ];
    }

    if (scenario === "hitl_approval" && !hitlResolution) {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
        formatSseFrame("thinking_delta", { seq: 5, delta: "识别到高风险持久化定时任务写操作，需触发审批门控。" }),
        formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("hitl_request", {
          seq: 7,
          requestId: `hitl_${runId}`,
          kind: "approval",
          prompt: "即将创建「每小时数据健康检查」定时任务，确认批准写入调度器吗？",
          allowCustomInput: true,
          options: [
            { id: "approve", label: "批准执行", description: "授权本次写入定时任务表" },
            { id: "reject", label: "拒绝取消", description: "中止本次创建请求" },
          ],
        }),
        formatSseFrame("phase_changed", { seq: 8, fromPhase: "act_tools", toPhase: "parked_hitl", step: 1, reason: "hitl_paused" }),
        formatSseFrame("done", { seq: 9, finishReason: "hitl_paused", usage: { promptTokens: 42, completionTokens: 18 } }),
      ];
    }

    if (scenario === "hitl_approval" && hitlResolution) {
      const action = hitlResolution.action ?? (hitlResolution.approved === false ? "cancel" : "confirm");
      const customNote = (hitlResolution.customInput ?? "").trim();
      if (action === "cancel") {
        return [
          formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
          formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "hitl_cancel" }),
          formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
          formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
          formatSseFrame("content_delta", {
            seq: 5,
            delta: `已拒绝并取消创建定时任务${customNote ? `（原因：${customNote}）` : ""}，未写入调度器。`,
          }),
          formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "exit_gate", step: 1, reason: "exit_check" }),
          formatSseFrame("phase_changed", { seq: 7, fromPhase: "exit_gate", toPhase: "finalize", step: 1, reason: "gate_passed" }),
          formatSseFrame("phase_changed", { seq: 8, fromPhase: "finalize", toPhase: "done", step: 1, reason: "completed" }),
          formatSseFrame("done", { seq: 9, finishReason: "stop", usage: { promptTokens: 28, completionTokens: 18 } }),
        ];
      }
      if (action === "revise" || (!hitlResolution.action && customNote)) {
        return [
          formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
          formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "hitl_revise" }),
          formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
          formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
          formatSseFrame("phase_changed", { seq: 5, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
          formatSseFrame("hitl_request", {
            seq: 6,
            requestId: `hitl_r2_${runId}`,
            kind: "approval",
            prompt: `已根据自定义意见「${customNote || "调整周期"}」修订定时任务方案，确认批准执行吗？`,
            allowCustomInput: true,
            options: [
              { id: "approve", label: "批准执行", description: "按修订后方案写入定时任务表" },
              { id: "reject", label: "拒绝取消", description: "中止本次创建请求" },
            ],
          }),
          formatSseFrame("phase_changed", { seq: 7, fromPhase: "act_tools", toPhase: "parked_hitl", step: 1, reason: "hitl_paused" }),
          formatSseFrame("done", { seq: 8, finishReason: "hitl_paused", usage: { promptTokens: 46, completionTokens: 20 } }),
        ];
      }
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "hitl_confirmed" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
        formatSseFrame("phase_changed", { seq: 5, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("step_start", { seq: 6, stepId: "st_sched", toolName: "schedule_create_job", title: "写入定时调度器" }),
        formatSseFrame("step_end", { seq: 7, stepId: "st_sched", status: "ok", latencyMs: 38, summary: "job_hourly_health 已激活" }),
        formatSseFrame("phase_changed", { seq: 8, fromPhase: "act_tools", toPhase: "reconcile", step: 1, reason: "step_done" }),
        formatSseFrame("phase_changed", { seq: 9, fromPhase: "reconcile", toPhase: "call_llm", step: 2, reason: "budget_ok" }),
        formatSseFrame("content_delta", {
          seq: 10,
          delta: "已获审批，成功创建定时任务 **每小时数据健康检查**（间隔 `3600s`），将在下个整点自动无头触发巡检。",
        }),
        formatSseFrame("phase_changed", { seq: 11, fromPhase: "call_llm", toPhase: "exit_gate", step: 2, reason: "exit_check" }),
        formatSseFrame("phase_changed", { seq: 12, fromPhase: "exit_gate", toPhase: "finalize", step: 2, reason: "gate_passed" }),
        formatSseFrame("phase_changed", { seq: 13, fromPhase: "finalize", toPhase: "done", step: 2, reason: "completed" }),
        formatSseFrame("done", { seq: 14, finishReason: "stop", usage: { promptTokens: 60, completionTokens: 32 } }),
      ];
    }

    if (scenario === "async_report") {
      const taskUid = `tsk_rpt_${seqRunCounter}`;
      tasks.set(taskUid, {
        taskUid,
        taskType: "deep_report",
        title: "Q4 增长复盘专项报告",
        status: "queued",
        progressPct: 0,
        conversationUid,
      });
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
        formatSseFrame("phase_changed", { seq: 5, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("async_task_created", {
          seq: 6,
          taskUid,
          taskType: "deep_report",
          title: "Q4 增长复盘专项报告",
          status: "queued",
        }),
        formatSseFrame("async_task_updated", {
          seq: 7,
          taskUid,
          status: "running",
          stage: "gather",
          progressPct: 45,
        }),
        formatSseFrame("phase_changed", { seq: 8, fromPhase: "act_tools", toPhase: "reconcile", step: 1, reason: "task_dispatched" }),
        formatSseFrame("phase_changed", { seq: 9, fromPhase: "reconcile", toPhase: "call_llm", step: 2, reason: "budget_ok" }),
        formatSseFrame("content_delta", {
          seq: 10,
          delta: "已将《Q4 增长复盘专项报告》提交至后台异步交付工作台，您可继续提问，生成完毕后卡片将直接附带下载链接。",
        }),
        formatSseFrame("async_task_updated", {
          seq: 11,
          taskUid,
          status: "succeeded",
          stage: "done",
          progressPct: 100,
          artifact: {
            artifactUid: `art_${seqRunCounter}`,
            filename: "Q4增长复盘专项报告.md",
            mimeType: "text/markdown",
            sizeBytes: 18420,
            storageKey: `deep_report/art_${seqRunCounter}/Q4增长复盘专项报告.md`,
          },
        }),
        formatSseFrame("phase_changed", { seq: 12, fromPhase: "call_llm", toPhase: "exit_gate", step: 2, reason: "exit_check" }),
        formatSseFrame("phase_changed", { seq: 13, fromPhase: "exit_gate", toPhase: "finalize", step: 2, reason: "gate_passed" }),
        formatSseFrame("phase_changed", { seq: 14, fromPhase: "finalize", toPhase: "done", step: 2, reason: "completed" }),
        formatSseFrame("done", { seq: 15, finishReason: "stop", usage: { promptTokens: 35, completionTokens: 48 } }),
      ];
    }

    if (scenario === "lt_resilience_synthesis") {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("context_compacted", { seq: 4, layer: "L1", savedTokens: 640, beforeTokens: 3200, afterTokens: 2560 }),
        formatSseFrame("phase_changed", { seq: 5, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "budget_ok" }),
        formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("step_start", {
          seq: 7,
          stepId: "st_meta_probe",
          toolName: "internal_probe",
          title: "内部探测元工具",
          hidden: true,
          isMeta: true,
        }),
        formatSseFrame("step_end", { seq: 8, stepId: "st_meta_probe", status: "ok", latencyMs: 12 }),
        formatSseFrame("step_start", {
          seq: 9,
          stepId: "st_resilient_sql",
          toolName: "query_sensitive_ledger",
          title: "查询告警台账（含脱敏与自愈重试）",
        }),
        formatSseFrame("step_retry", {
          seq: 10,
          stepId: "st_resilient_sql",
          attempt: 1,
          maxAttempts: 2,
          reasonCode: "SCHEMA_REPAIRED",
          reasonText: "字段别名自动修正后重试成功",
          fixHint: "使用标准字段 metric_date",
        }),
        formatSseFrame("step_end", {
          seq: 11,
          stepId: "st_resilient_sql",
          status: "warn",
          masked: true,
          latencyMs: 88,
          summary: "已脱敏返回 12 条边界记录",
        }),
        formatSseFrame("content_delta", { seq: 12, delta: "旧草稿内容（将被 content_reset 清除）" }),
        formatSseFrame("content_reset", { seq: 13, reason: "exit_gate_rewrite" }),
        formatSseFrame("phase_changed", { seq: 14, fromPhase: "act_tools", toPhase: "synthesis", step: 2, reason: "breaker_open" }),
        formatSseFrame("content_delta", {
          seq: 15,
          delta: "已通过 **synthesis** 降级综合收口：重试恢复正常且敏感字段已脱敏展示。",
        }),
        formatSseFrame("phase_changed", { seq: 16, fromPhase: "synthesis", toPhase: "finalize", step: 2, reason: "synthesized" }),
        formatSseFrame("phase_changed", { seq: 17, fromPhase: "finalize", toPhase: "failed", step: 2, reason: "circuit_breaker" }),
        formatSseFrame("done", {
          seq: 18,
          finishReason: "circuit_breaker",
          usage: { promptTokens: 110, completionTokens: 68, cachedTokens: 40 },
          telemetry: { phase: "failed", breakerTrippedScopes: ["tool:query_sensitive_ledger"] },
        }),
      ];
    }

    if (scenario === "disconnect_resume") {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("thinking_delta", { seq: 2, delta: "先确认断线重连游标（afterSeq）在多段传输间的幂等行为..." }),
        formatSseFrame("phase_changed", { seq: 3, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
        formatSseFrame("phase_changed", { seq: 4, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
        formatSseFrame("phase_changed", { seq: 5, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "budget_ok" }),
        formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
        formatSseFrame("step_start", { seq: 7, stepId: "st_probe", toolName: "probe_stream", title: "探测流通道" }),
        formatSseFrame("step_end", { seq: 8, stepId: "st_probe", status: "ok", latencyMs: 65, summary: "断点续流恢复成功" }),
        formatSseFrame("phase_changed", { seq: 9, fromPhase: "act_tools", toPhase: "reconcile", step: 1, reason: "step_done" }),
        formatSseFrame("phase_changed", { seq: 10, fromPhase: "reconcile", toPhase: "call_llm", step: 2, reason: "resumed" }),
        formatSseFrame("content_delta", {
          seq: 11,
          delta: "前半段文本已到达，随后连接在 seq=3 主动断开并由客户端携带 **?afterSeq=3** 自动续接。\n\n",
        }),
        formatSseFrame("content_delta", {
          seq: 12,
          delta: "这里是重连后无缝接续的后半段分析正文，无任何字句丢失或重复！",
        }),
        formatSseFrame("phase_changed", { seq: 13, fromPhase: "call_llm", toPhase: "exit_gate", step: 2, reason: "exit_check" }),
        formatSseFrame("phase_changed", { seq: 14, fromPhase: "exit_gate", toPhase: "finalize", step: 2, reason: "gate_passed" }),
        formatSseFrame("phase_changed", { seq: 15, fromPhase: "finalize", toPhase: "done", step: 2, reason: "completed" }),
        formatSseFrame("done", {
          seq: 16,
          finishReason: "stop",
          usage: { promptTokens: 50, completionTokens: 64, cachedTokens: 40 },
          telemetry: { phase: "done" },
        }),
      ];
    }

    return [
      formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
      formatSseFrame("phase_changed", { seq: 2, fromPhase: "ingress", toPhase: "route", step: 0, reason: "ingress_ok" }),
      formatSseFrame("phase_changed", { seq: 3, fromPhase: "route", toPhase: "reconcile", step: 1, reason: "route_chat" }),
      formatSseFrame("phase_changed", { seq: 4, fromPhase: "reconcile", toPhase: "call_llm", step: 1, reason: "ready" }),
      formatSseFrame("thinking_delta", { seq: 5, delta: "问题涉及多维指标归因与明细对比，先启动数据子代理并行取数并生成图表。" }),
      formatSseFrame("phase_changed", { seq: 6, fromPhase: "call_llm", toPhase: "act_tools", step: 1, reason: "tool_calls" }),
      formatSseFrame("step_start", {
        seq: 7,
        stepId: "st_meta_hidden",
        toolName: "internal_meta_tool",
        title: "隐藏元工具探测",
        hidden: true,
        isMeta: true,
      }),
      formatSseFrame("step_end", { seq: 8, stepId: "st_meta_hidden", status: "ok", latencyMs: 5 }),
      formatSseFrame("step_start", { seq: 9, stepId: "step_parent", toolName: "subagent_call", title: "委派 Q4 营收子代理" }),
      formatSseFrame("subagent_step", {
        seq: 10,
        parentStepId: "step_parent",
        subagentId: "sub_analytics",
        subagentTitle: "指标分析子代理",
        stepId: "sub_1",
        stepIndex: 0,
        phase: "executing",
        category: "metrics",
        toolName: "query_product_revenue",
        status: "running",
        title: "裁剪 ToolPack (metrics/tables)",
        argsSummary: { quarter: "2026-Q4" },
      }),
      formatSseFrame("subagent_step", {
        seq: 11,
        parentStepId: "step_parent",
        subagentId: "sub_analytics",
        subagentTitle: "指标分析子代理",
        stepId: "sub_1",
        stepIndex: 0,
        phase: "executing",
        category: "metrics",
        toolName: "query_product_revenue",
        status: "ok",
        latencyMs: 64,
        title: "查询 Q4 季度各产品线营收",
        summary: "返回 3 个产品线明细，累计 ¥1,240 万",
        argsSummary: { quarter: "2026-Q4" },
        resultSummary: { lines: 3, totalWan: 1240 },
      }),
      formatSseFrame("step_end", { seq: 12, stepId: "step_parent", status: "ok", latencyMs: 142, summary: "子代理已完成取数" }),
      formatSseFrame("phase_changed", { seq: 13, fromPhase: "act_tools", toPhase: "reconcile", step: 1, reason: "step_done" }),
      formatSseFrame("phase_changed", { seq: 14, fromPhase: "reconcile", toPhase: "call_llm", step: 2, reason: "budget_ok" }),
      formatSseFrame("chart", {
        seq: 15,
        chartId: "sales_q4",
        chartType: "bar",
        title: "Q4 各产品线营收对比（万元）",
        option: {
          xAxis: ["云底座", "AI 平台", "数据中枢"],
          series: [{ name: "营收", data: [520, 460, 260] }],
        },
      }),
      formatSseFrame("evidence_table", {
        seq: 16,
        tableId: "tbl_q4",
        title: "Q4 营收结构明细表",
        columns: ["产品线", "营收（万元）", "同比增长"],
        rows: [
          ["云底座", 520, "+24.5%"],
          ["AI 平台", 460, "+68.2%"],
          ["数据中枢", 260, "+19.0%"],
        ],
        totalRows: 3,
        metadata: { scopeCode: "finance.q4", scopeName: "Q4 营收核算域" },
      }),
      formatSseFrame("content_delta", {
        seq: 17,
        delta: "## Q4 营收分析结论\n\n本季度累计实现营收 **1,240 万元**，其中 **AI 平台** 增速最快（+68.2%）。\n\n",
      }),
      formatSseFrame("content_delta", {
        seq: 18,
        delta: "[[chart:sales_q4]]\n\n上述汇总口径均已核验，可展开明细表或点击步骤查看完整取数轨迹。",
      }),
      formatSseFrame("phase_changed", { seq: 19, fromPhase: "call_llm", toPhase: "exit_gate", step: 2, reason: "exit_check" }),
      formatSseFrame("phase_changed", { seq: 20, fromPhase: "exit_gate", toPhase: "finalize", step: 2, reason: "gate_passed" }),
      formatSseFrame("phase_changed", { seq: 21, fromPhase: "finalize", toPhase: "done", step: 2, reason: "completed" }),
      formatSseFrame("done", { seq: 22, finishReason: "stop", usage: { promptTokens: 120, completionTokens: 96, cachedTokens: 92 }, telemetry: { phase: "done" } }),
    ];
  }

  function recordRunCompletion(run: StoredMockRun): void {
    const ts = new Date().toISOString();
    const parsedFrames = run.frames.map((raw) => parseSseFrame(raw));

    // 使用状态机归约器将完整 SSE 帧聚合为可持久化 TurnSnapshot，按 metadata.runId 幂等写入会话历史
    const conv = ensureConv(run.conversationUid);
    const convMessages = messagesByConv.get(run.conversationUid) ?? [];
    if (!convMessages.some((m) => m.metadata?.runId === run.runId)) {
      const reducedView = parsedFrames.reduce(reduceTurnFrame, createInitialTurnState());
      const snapshot = dehydrateTurnState(reducedView);
      const assistantMsg: CanonicalMessage = {
        id: `msg_a_${run.runId}`,
        role: "assistant",
        blocks: [{ type: "text", text: snapshot.cleanContent || snapshot.content }],
        metadata: { runId: run.runId, turnSnapshot: snapshot },
        createdAt: ts,
      };
      convMessages.push(assistantMsg);
      messagesByConv.set(run.conversationUid, convMessages);
      conversations.set(run.conversationUid, { ...conv, messageCount: convMessages.length, updatedAt: ts });
    }

    if (turnAudits.some((a) => a.runId === run.runId)) {
      return;
    }
    const doneFrame = [...parsedFrames].reverse().find((f) => f.event === "done");
    const donePayload = (doneFrame?.payload as Record<string, unknown> | undefined) ?? null;
    const finishReason = typeof donePayload?.finishReason === "string" ? donePayload.finishReason : "stop";
    const usage = (donePayload?.usage as Record<string, unknown> | undefined) ?? {};
    const promptTokens = Number(usage.promptTokens ?? 0);
    const completionTokens = Number(usage.completionTokens ?? 0);
    const cachedTokens = Number(usage.cachedTokens ?? 0);
    const telemetry = (donePayload?.telemetry as Record<string, unknown> | undefined) ?? {};
    const breakerScopes = Array.isArray(telemetry.breakerTrippedScopes)
      ? telemetry.breakerTrippedScopes.map(String)
      : [];
    const compactedLayers = parsedFrames
      .filter((f) => f.event === "context_compacted")
      .map((f) => String((f.payload as Record<string, unknown>).layer ?? "L1"));

    const stepEndById = new Map<string, Record<string, unknown>>();
    const retryByStepId = new Map<string, number>();
    const stepStarts: Array<Record<string, unknown>> = [];
    let subagentCount = 0;

    for (const frame of parsedFrames) {
      const payload = frame.payload as Record<string, unknown>;
      if (frame.event === "step_start") {
        stepStarts.push(payload);
      } else if (frame.event === "step_end") {
        const stepId = typeof payload.stepId === "string" ? payload.stepId : "";
        if (stepId) stepEndById.set(stepId, payload);
      } else if (frame.event === "step_retry") {
        const sid = typeof payload.stepId === "string" ? payload.stepId : "";
        if (sid) retryByStepId.set(sid, (retryByStepId.get(sid) ?? 0) + 1);
      } else if (frame.event === "subagent_step") {
        subagentCount += 1;
      }
    }

    const totalLatency = Array.from(stepEndById.values()).reduce(
      (sum, item) => sum + Number(item.latencyMs ?? 0),
      0
    );

    const status =
      finishReason === "hitl_paused"
        ? "hitl_paused"
        : finishReason === "error" || finishReason === "circuit_breaker"
          ? "failed"
          : finishReason === "cancelled"
            ? "cancelled"
            : "succeeded";

    turnAudits.unshift({
      runId: run.runId,
      conversationUid: run.conversationUid,
      userId: "demo_user",
      mode: "assistant",
      status,
      finishReason,
      totalSteps: stepStarts.length,
      toolCallCount: stepEndById.size,
      subagentCount,
      latencyMs: totalLatency > 0 ? totalLatency : 45,
      ttftMs: 45,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      cachedTokens,
      modelSlot: "chat.main",
      providerId: "mock-provider",
      system1Ready: true,
      guardVerdict: "allow",
      guardSource: "decision_model",
      guardLatencyMs: 18,
      compactedLayers,
      trippedScopes: breakerScopes,
      telemetry: { ...telemetry, scenario: run.scenario },
      createdAt: ts,
    });
    for (const p of stepStarts) {
      const stepId = typeof p.stepId === "string" ? p.stepId : "";
      const endPayload = stepId ? stepEndById.get(stepId) : undefined;
      const rawStatus = typeof endPayload?.status === "string" ? endPayload.status : "ok";
      const endStatus: ToolAuditRecord["status"] =
        rawStatus === "error" || rawStatus === "cached" || rawStatus === "blocked" || rawStatus === "warn"
          ? rawStatus
          : "ok";
      toolAudits.unshift({
        auditUid: `aud_${run.runId}_${stepId || "s"}`,
        runId: run.runId,
        conversationUid: run.conversationUid,
        userId: "demo_user",
        mode: "assistant",
        stepId,
        phase: "tool",
        toolName: typeof p.toolName === "string" ? p.toolName : "demo_tool",
        pack: "core",
        riskLevel: run.scenario === "hitl_approval" ? "write_high" : "read",
        status: endStatus,
        ok: endStatus !== "error" && endStatus !== "blocked",
        masked: Boolean(endPayload?.masked),
        retryCount: stepId ? retryByStepId.get(stepId) ?? 0 : 0,
        latencyMs: Number(endPayload?.latencyMs ?? 0),
        argsSummary: {},
        resultSummary: {},
        metadata: {},
        createdAt: ts,
      });
    }
  }

  function createSseStreamResponse(run: StoredMockRun, afterSeq: number): Response {
    const encoder = new TextEncoder();
    const shouldSimulateDrop = run.cutAtFirstConnectSeq !== undefined && !run.didCutOnce && afterSeq === 0;
    if (shouldSimulateDrop) {
      run.didCutOnce = true;
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (let i = 0; i < run.frames.length; i += 1) {
          if (!run.active) {
            controller.close();
            return;
          }
          const seqNum = i + 1;
          if (seqNum <= afterSeq) {
            continue;
          }
          const rawFrame = run.frames[i]!;
          if (rawFrame.includes("event: async_task_updated")) {
            const dataLine = rawFrame.split("\n").find((l) => l.startsWith("data: "));
            if (dataLine) {
              const parsed = JSON.parse(dataLine.slice(6)) as {
                taskUid: string;
                status: AsyncTaskRecord["status"];
                stage?: string;
                progressPct?: number;
                artifact?: AsyncTaskRecord["artifact"];
              };
              const existing = tasks.get(parsed.taskUid);
              if (existing) {
                tasks.set(parsed.taskUid, {
                  ...existing,
                  status: parsed.status,
                  stage: parsed.stage ?? existing.stage,
                  progressPct: parsed.progressPct ?? existing.progressPct,
                  artifact: parsed.artifact ?? existing.artifact,
                });
              }
            }
          }
          const willDropHere = shouldSimulateDrop && seqNum >= (run.cutAtFirstConnectSeq ?? 999);
          if (!willDropHere && seqNum === run.frames.length) {
            run.active = false;
            recordRunCompletion(run);
          }
          controller.enqueue(encoder.encode(rawFrame));
          await new Promise((r) => setTimeout(r, 8));

          if (willDropHere) {
            log(`模拟断网：在 seq=${seqNum} 主动终止响应流`);
            controller.close();
            return;
          }
        }
        if (run.active) {
          run.active = false;
          recordRunCompletion(run);
        }
        controller.close();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  }

  function startRunRecord(body: {
    message?: string;
    conversationUid?: string;
    hitlResolution?: {
      selectedOptionId?: string | null;
      selectedOptionIds?: string[];
      approved?: boolean | null;
      action?: "confirm" | "revise" | "cancel" | null;
      customInput?: string | null;
      payload?: Record<string, unknown>;
      requestId?: string;
    };
  }): StoredMockRun {
    seqRunCounter += 1;
    const runId = `run_demo_${seqRunCounter}`;
    const conversationUid = body.conversationUid || "conv_demo_1";
    const conv = ensureConv(conversationUid);
    const msgs = messagesByConv.get(conversationUid) ?? [];
    const userMsg: CanonicalMessage = {
      id: `msg_u_${seqRunCounter}`,
      role: "user",
      blocks: [{ type: "text", text: body.message ?? "" }],
      createdAt: new Date().toISOString(),
    };
    msgs.push(userMsg);
    messagesByConv.set(conversationUid, msgs);
    conversations.set(conversationUid, { ...conv, messageCount: msgs.length, updatedAt: new Date().toISOString() });

    const scenario = detectScenario(body.message ?? "", body.hitlResolution);
    const frames = buildScenarioFrames(scenario, runId, conversationUid, body.hitlResolution);
    const stored: StoredMockRun = {
      runId,
      conversationUid,
      frames,
      cutAtFirstConnectSeq: scenario === "disconnect_resume" ? 3 : undefined,
      didCutOnce: false,
      active: true,
      scenario,
    };
    runs.set(runId, stored);
    activeConvRun.set(conversationUid, runId);
    return stored;
  }

  function jsonError(status: number, code: string, message: string): Response {
    return new Response(JSON.stringify({ detail: { code, message } }), {
      status,
      headers: {
        "Content-Type": "application/json",
        "X-Error-Code": code,
      },
    });
  }

  return async (input, init) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl, "http://mock.local");
    const method = (init?.method ?? "GET").toUpperCase();

    // 0. 故障注入钩子与可选 Bearer 鉴权校验
    const faultResp = options.injectFault?.(url.pathname, method);
    if (faultResp) {
      return faultResp;
    }
    if (options.requireAuth) {
      const authHeader = readHeaderValue(input, init, "authorization") ?? "";
      const expectedToken = options.validToken?.() ?? "mock-valid-token";
      if (authHeader !== `Bearer ${expectedToken}`) {
        return jsonError(401, "UNAUTHORIZED", "访问令牌已失效或缺失，请重新刷新凭证。");
      }
    }

    // 1. 两步启动运行 POST /runs
    if (url.pathname === "/runs" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as Parameters<typeof startRunRecord>[0];
      const stored = startRunRecord(body);
      log(`POST /runs -> runId=${stored.runId} (${stored.scenario})`);
      return Response.json({ conversationUid: stored.conversationUid, runId: stored.runId });
    }

    // 1b. 一步直连流式运行 POST /runs/stream
    if (url.pathname === "/runs/stream" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as Parameters<typeof startRunRecord>[0];
      const stored = startRunRecord(body);
      log(`POST /runs/stream -> runId=${stored.runId} (${stored.scenario})`);
      return createSseStreamResponse(stored, 0);
    }

    // 2. 会话 CRUD 与 turnSnapshot 历史详情
    if (url.pathname === "/conversations" && method === "GET") {
      return Response.json(Array.from(conversations.values()));
    }
    if (url.pathname === "/conversations" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        conversationUid?: string;
        mode?: string;
        title?: string;
        groupName?: string;
      };
      const cid = body.conversationUid || `conv_${Date.now()}`;
      const ts = new Date().toISOString();
      const rec: ConversationSummary = {
        conversationUid: cid,
        userId: "demo_user",
        mode: body.mode || "assistant",
        title: body.title || "新演示会话",
        groupName: body.groupName ?? null,
        messageCount: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      conversations.set(cid, rec);
      messagesByConv.set(cid, []);
      return Response.json(rec);
    }
    if (url.pathname.startsWith("/conversations/") && url.pathname.endsWith("/active-run")) {
      const uid = decodeURIComponent(url.pathname.split("/")[2] ?? "");
      const rid = activeConvRun.get(uid) ?? null;
      const run = rid ? runs.get(rid) : null;
      const activeRunId = run && run.active ? rid : null;
      log(`GET active-run (${uid}) -> ${activeRunId ?? "none"}`);
      return Response.json({ activeRunId });
    }
    const convDetailMatch = /^\/conversations\/([^/]+)$/.exec(url.pathname);
    if (convDetailMatch) {
      const cid = decodeURIComponent(convDetailMatch[1]!);
      if (method === "GET") {
        const conv = conversations.get(cid);
        if (!conv) return jsonError(404, "CONVERSATION_NOT_FOUND", `会话 ${cid} 不存在。`);
        const rid = activeConvRun.get(cid) ?? null;
        const run = rid ? runs.get(rid) : null;
        return Response.json({
          conversation: conv,
          messages: messagesByConv.get(cid) ?? [],
          activeRunId: run && run.active ? rid : null,
        });
      }
      if (method === "PATCH") {
        const conv = conversations.get(cid);
        if (!conv) return jsonError(404, "CONVERSATION_NOT_FOUND", `会话 ${cid} 不存在。`);
        const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<ConversationSummary>;
        const updated: ConversationSummary = {
          ...conv,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.groupName !== undefined ? { groupName: patch.groupName } : {}),
          updatedAt: new Date().toISOString(),
        };
        conversations.set(cid, updated);
        return Response.json(updated);
      }
      if (method === "DELETE") {
        const existed = conversations.delete(cid);
        messagesByConv.delete(cid);
        return Response.json({ deleted: existed });
      }
    }

    // 3. 订阅 / 断点续流 GET /runs/:id/stream?afterSeq=...
    const streamMatch = /^\/runs\/([^/]+)\/stream$/.exec(url.pathname);
    if (streamMatch && method === "GET") {
      const runId = decodeURIComponent(streamMatch[1]!);
      const run = runs.get(runId);
      if (!run) {
        return jsonError(404, "RUN_NOT_FOUND", `运行 ${runId} 不存在或已过期。`);
      }
      const afterSeq = Number(url.searchParams.get("afterSeq") ?? "0");
      log(`GET /runs/${runId}/stream?afterSeq=${afterSeq}`);
      return createSseStreamResponse(run, afterSeq);
    }

    // 4. 能力清单与双审计端点
    if (url.pathname === "/capabilities" && method === "GET") {
      return Response.json({
        modes: [{ name: "assistant", description: "全能演示模式", maxSteps: 12 }],
        capabilities: [
          { name: "report", version: "1.1.0-rc.2" },
          { name: "excel", version: "1.1.0-rc.2" },
          { name: "pdf", version: "1.1.0-rc.2" },
        ],
        features: { auditEnabled: true, streamDirect: true, hitl: true, asyncJobs: true },
      });
    }
    if (url.pathname === "/audits/turns" && method === "GET") {
      return Response.json(turnAudits);
    }
    if (url.pathname === "/audits/tools" && method === "GET") {
      return Response.json(toolAudits);
    }

    // 5. 任务列表 / 取消 / 运行取消
    if (url.pathname === "/tasks" && method === "GET") {
      const cidFilter = url.searchParams.get("conversationUid");
      const allTasks = Array.from(tasks.values());
      return Response.json(cidFilter ? allTasks.filter((t) => t.conversationUid === cidFilter) : allTasks);
    }
    const cancelTaskMatch = /^\/tasks\/([^/]+)\/cancel$/.exec(url.pathname);
    if (cancelTaskMatch && method === "POST") {
      const tid = decodeURIComponent(cancelTaskMatch[1]!);
      const t = tasks.get(tid);
      if (t) {
        tasks.set(tid, { ...t, status: "cancelled" });
        return Response.json({ cancelled: true });
      }
      return Response.json({ cancelled: false });
    }
    const cancelRunMatch = /^\/runs\/([^/]+)\/cancel$/.exec(url.pathname);
    if (cancelRunMatch && method === "POST") {
      const rid = decodeURIComponent(cancelRunMatch[1]!);
      const r = runs.get(rid);
      if (r) {
        r.active = false;
        if (activeConvRun.get(r.conversationUid) === rid) {
          activeConvRun.delete(r.conversationUid);
        }
      }
      return Response.json({ cancelled: Boolean(r) });
    }

    // 6. 报告在线阅读（连续/分页预览）、PDF 导出与产物下载（M19）
    const reportPreviewMatch = /^\/tasks\/([^/]+)\/report\/preview$/.exec(url.pathname);
    if (reportPreviewMatch && method === "GET") {
      const tid = decodeURIComponent(reportPreviewMatch[1]!);
      const t = tasks.get(tid);
      if (!t) {
        return jsonError(404, "TASK_NOT_FOUND", `未找到报告任务: ${tid}`);
      }
      log(`GET /tasks/${tid}/report/preview`);
      return Response.json({
        taskUid: t.taskUid,
        title: t.title,
        markdown: `# ${t.title}\n\n## 一、核心结论\n- 华东与华南区 Q4 营收保持稳健增长。`,
        html: `<article class="report-article"><h1>${t.title}</h1><h2>一、核心结论</h2><p>连续预览模式：全量指标经过 CommonMark 严格清洗，零数据图表已过滤。</p><table><thead><tr><th>区域</th><th>营收增速</th></tr></thead><tbody><tr><td>华东区</td><td>+34.2%</td></tr><tr><td>华南区</td><td>+28.6%</td></tr></tbody></table></article>`,
      });
    }
    const reportPagedMatch = /^\/tasks\/([^/]+)\/report\/paged-preview$/.exec(url.pathname);
    if (reportPagedMatch && method === "GET") {
      const tid = decodeURIComponent(reportPagedMatch[1]!);
      const t = tasks.get(tid);
      if (!t) {
        return jsonError(404, "TASK_NOT_FOUND", `未找到报告任务: ${tid}`);
      }
      const theme = url.searchParams.get("theme") || "formal-report";
      const scale = url.searchParams.get("scale") || "1.00";
      log(`GET /tasks/${tid}/report/paged-preview?theme=${theme}&scale=${scale}`);
      return Response.json({
        taskUid: t.taskUid,
        title: t.title,
        theme,
        pageCount: 2,
        html: `<div class="reader-page" data-page="1" data-theme="${theme}"><h1>${t.title}</h1><p>第 1 页 · 排版主题 ${theme}（缩放 ${scale}）</p></div><div class="reader-page" data-page="2"><p>第 2 页 · 关键明细与行动建议。</p></div>`,
      });
    }
    const reportPdfMatch = /^\/tasks\/([^/]+)\/report\/pdf$/.exec(url.pathname);
    if (reportPdfMatch && method === "POST") {
      const tid = decodeURIComponent(reportPdfMatch[1]!);
      const t = tasks.get(tid);
      if (!t) {
        return jsonError(404, "TASK_NOT_FOUND", `未找到报告任务: ${tid}`);
      }
      log(`POST /tasks/${tid}/report/pdf`);
      return new Response("%PDF-1.4\n1 0 obj<</Type /Catalog>>endobj\n%%EOF\n", {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(t.title)}.pdf"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const artifactByUidMatch = /^\/artifacts\/([^/]+)$/.exec(url.pathname);
    if (artifactByUidMatch && method === "GET") {
      const aid = decodeURIComponent(artifactByUidMatch[1]!);
      const t = Array.from(tasks.values()).find((item) => item.artifact?.artifactUid === aid);
      if (!t || !t.artifact) {
        return jsonError(404, "ARTIFACT_NOT_FOUND", `未找到产物: ${aid}`);
      }
      log(`GET /artifacts/${aid}`);
      return new Response(`# ${t.title}\n\n（Mock 标准产物内容 · ${aid}）\n`, {
        status: 200,
        headers: {
          "Content-Type": `${t.artifact.mimeType}; charset=utf-8`,
          "Content-Disposition": `attachment; filename="${encodeURIComponent(t.artifact.filename)}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const artifactDownloadMatch = /^\/tasks\/([^/]+)\/artifact\/download$/.exec(url.pathname);
    if (artifactDownloadMatch && method === "GET") {
      const tid = decodeURIComponent(artifactDownloadMatch[1]!);
      const t = tasks.get(tid);
      if (!t || !t.artifact) {
        return jsonError(404, "ARTIFACT_NOT_FOUND", `未找到任务产物: ${tid}`);
      }
      log(`GET /tasks/${tid}/artifact/download`);
      return new Response(`# ${t.title}\n\n（Mock 产物下载内容）\n`, {
        status: 200,
        headers: {
          "Content-Type": `${t.artifact.mimeType}; charset=utf-8`,
          "Content-Disposition": `attachment; filename="${encodeURIComponent(t.artifact.filename)}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return jsonError(404, "ROUTE_NOT_FOUND", `未匹配接口: ${url.pathname}`);
  };
}
