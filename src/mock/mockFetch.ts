import { formatSseFrame, type AsyncTaskRecord } from "@tidaltolabs/agent-protocol";

export type DemoScenarioId =
  | "tools_subagent_chart"
  | "disconnect_resume"
  | "hitl_approval"
  | "async_report";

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
];

interface StoredMockRun {
  runId: string;
  conversationUid: string;
  frames: string[];
  cutAtFirstConnectSeq?: number;
  didCutOnce?: boolean;
  active: boolean;
}

/**
 * 构造纯浏览器/Node 内存模拟服务端，完整还原后端 RunStreamBroker + TaskLedger 协议契约，
 * 让开发者在无后端依赖下即可直观验证 SSE 断点续流、卡片折叠与 HITL/异步看板交互。
 */
export function createMockAgentFetch(options: { onRequestLog?: (line: string) => void } = {}): typeof fetch {
  let seqRunCounter = 0;
  const runs = new Map<string, StoredMockRun>();
  const activeConvRun = new Map<string, string>();
  const tasks = new Map<string, AsyncTaskRecord>();

  const log = (msg: string) => {
    options.onRequestLog?.(msg);
  };

  function detectScenario(message: string, hasHitlApproval: boolean): DemoScenarioId {
    if (hasHitlApproval || message.includes("定时")) return "hitl_approval";
    if (message.includes("断") || message.includes("续流")) return "disconnect_resume";
    if (message.includes("报告")) return "async_report";
    return "tools_subagent_chart";
  }

  function buildScenarioFrames(
    scenario: DemoScenarioId,
    runId: string,
    conversationUid: string,
    hitlApproved: boolean
  ): string[] {
    if (scenario === "hitl_approval" && !hitlApproved) {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("thinking_delta", { seq: 2, delta: "识别到高风险持久化定时任务写操作，需触发审批门控。" }),
        formatSseFrame("hitl_request", {
          seq: 3,
          requestId: `hitl_${runId}`,
          kind: "approval",
          prompt: "即将创建「每小时数据健康检查」定时任务，确认批准写入调度器吗？",
          options: [
            { id: "approve", label: "批准执行", description: "授权本次写入定时任务表" },
            { id: "reject", label: "拒绝取消", description: "中止本次创建请求" },
          ],
        }),
        formatSseFrame("done", { seq: 4, finishReason: "hitl_paused", usage: { promptTokens: 42, completionTokens: 18 } }),
      ];
    }

    if (scenario === "hitl_approval" && hitlApproved) {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("step_start", { seq: 2, stepId: "st_sched", toolName: "schedule_create_job", title: "写入定时调度器" }),
        formatSseFrame("step_end", { seq: 3, stepId: "st_sched", status: "ok", latencyMs: 38, summary: "job_hourly_health 已激活" }),
        formatSseFrame("content_delta", {
          seq: 4,
          delta: "已获审批，成功创建定时任务 **每小时数据健康检查**（间隔 `3600s`），将在下个整点自动无头触发巡检。",
        }),
        formatSseFrame("done", { seq: 5, finishReason: "stop", usage: { promptTokens: 60, completionTokens: 32 } }),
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
        formatSseFrame("async_task_created", {
          seq: 2,
          taskUid,
          taskType: "deep_report",
          title: "Q4 增长复盘专项报告",
          status: "queued",
        }),
        formatSseFrame("async_task_updated", {
          seq: 3,
          taskUid,
          status: "running",
          stage: "gather",
          progressPct: 45,
        }),
        formatSseFrame("content_delta", {
          seq: 4,
          delta: "已将《Q4 增长复盘专项报告》提交至后台异步交付工作台，您可继续提问，生成完毕后卡片将直接附带下载链接。",
        }),
        formatSseFrame("async_task_updated", {
          seq: 5,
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
        formatSseFrame("done", { seq: 6, finishReason: "stop", usage: { promptTokens: 35, completionTokens: 48 } }),
      ];
    }

    if (scenario === "disconnect_resume") {
      return [
        formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
        formatSseFrame("thinking_delta", { seq: 2, delta: "先确认断线重连游标（afterSeq）在多段传输间的幂等行为..." }),
        formatSseFrame("step_start", { seq: 3, stepId: "st_probe", toolName: "probe_stream", title: "探测流通道" }),
        formatSseFrame("step_end", { seq: 4, stepId: "st_probe", status: "ok", latencyMs: 65, summary: "断点续流恢复成功" }),
        formatSseFrame("content_delta", { seq: 5, delta: "前半段文本已到达，随后连接在 seq=3 主动断开并由客户端携带 **?afterSeq=3** 自动续接。\n\n" }),
        formatSseFrame("content_delta", { seq: 6, delta: "这里是重连后无缝接续的后半段分析正文，无任何字句丢失或重复！" }),
        formatSseFrame("done", { seq: 7, finishReason: "stop", usage: { promptTokens: 50, completionTokens: 64, cachedTokens: 40 } }),
      ];
    }

    // 默认演示：多步工具 + Subagent 嵌套 + 图表与明细表
    return [
      formatSseFrame("run_started", { seq: 1, runId, conversationUid, mode: "assistant" }),
      formatSseFrame("thinking_delta", { seq: 2, delta: "问题涉及多维指标归因与明细对比，先启动数据子代理并行取数并生成图表。" }),
      formatSseFrame("step_start", { seq: 3, stepId: "step_parent", toolName: "subagent_call", title: "委派 Q4 营收子代理" }),
      formatSseFrame("subagent_step", {
        seq: 4,
        parentStepId: "step_parent",
        subagentId: "sub_analytics",
        subagentTitle: "指标分析子代理",
        stepId: "sub_1",
        status: "running",
        title: "裁剪 ToolPack (metrics/tables)",
      }),
      formatSseFrame("subagent_step", {
        seq: 5,
        parentStepId: "step_parent",
        subagentId: "sub_analytics",
        subagentTitle: "指标分析子代理",
        stepId: "sub_1",
        status: "ok",
        title: "查询 Q4 季度各产品线营收",
        summary: "返回 3 个产品线明细，累计 ¥1,240 万",
      }),
      formatSseFrame("step_end", { seq: 6, stepId: "step_parent", status: "ok", latencyMs: 142, summary: "子代理已完成取数" }),
      formatSseFrame("chart", {
        seq: 7,
        chartId: "sales_q4",
        chartType: "bar",
        title: "Q4 各产品线营收对比（万元）",
        option: {
          xAxis: ["云底座", "AI 平台", "数据中枢"],
          series: [{ name: "营收", data: [520, 460, 260] }],
        },
      }),
      formatSseFrame("evidence_table", {
        seq: 8,
        tableId: "tbl_q4",
        title: "Q4 营收结构明细表",
        columns: ["产品线", "营收（万元）", "同比增长"],
        rows: [
          ["云底座", 520, "+24.5%"],
          ["AI 平台", 460, "+68.2%"],
          ["数据中枢", 260, "+19.0%"],
        ],
        totalRows: 3,
      }),
      formatSseFrame("content_delta", { seq: 9, delta: "## Q4 营收分析结论\n\n本季度累计实现营收 **1,240 万元**，其中 **AI 平台** 增速最快（+68.2%）。\n\n" }),
      formatSseFrame("content_delta", { seq: 10, delta: "[[chart:sales_q4]]\n\n上述汇总口径均已核验，可展开明细表或点击步骤查看完整取数轨迹。" }),
      formatSseFrame("done", { seq: 11, finishReason: "stop", usage: { promptTokens: 120, completionTokens: 96, cachedTokens: 92 } }),
    ];
  }

  return async (input, init) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl, "http://mock.local");
    const method = (init?.method ?? "GET").toUpperCase();

    // 1. 启动运行 POST /runs
    if (url.pathname === "/runs" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        message?: string;
        conversationUid?: string;
        hitlResolution?: { approved?: boolean; requestId?: string };
      };
      seqRunCounter += 1;
      const runId = `run_demo_${seqRunCounter}`;
      const conversationUid = body.conversationUid || `conv_demo_1`;
      const scenario = detectScenario(body.message ?? "", Boolean(body.hitlResolution));
      const frames = buildScenarioFrames(
        scenario,
        runId,
        conversationUid,
        Boolean(body.hitlResolution?.approved)
      );
      runs.set(runId, {
        runId,
        conversationUid,
        frames,
        cutAtFirstConnectSeq: scenario === "disconnect_resume" ? 3 : undefined,
        didCutOnce: false,
        active: true,
      });
      activeConvRun.set(conversationUid, runId);
      log(`POST /runs -> runId=${runId} (${scenario})`);
      return Response.json({ conversationUid, runId });
    }

    // 2. 查询活跃运行 GET /conversations/:uid/active-run
    if (url.pathname.startsWith("/conversations/") && url.pathname.endsWith("/active-run")) {
      const uid = decodeURIComponent(url.pathname.split("/")[2] ?? "");
      const rid = activeConvRun.get(uid) ?? null;
      const run = rid ? runs.get(rid) : null;
      const activeRunId = run && run.active ? rid : null;
      log(`GET active-run (${uid}) -> ${activeRunId ?? "none"}`);
      return Response.json({ activeRunId });
    }

    // 3. 订阅 / 断点续流 GET /runs/:id/stream?afterSeq=...
    const streamMatch = /^\/runs\/([^/]+)\/stream$/.exec(url.pathname);
    if (streamMatch && method === "GET") {
      const runId = decodeURIComponent(streamMatch[1]!);
      const run = runs.get(runId);
      if (!run) {
        return new Response("run not found", { status: 404 });
      }
      const afterSeq = Number(url.searchParams.get("afterSeq") ?? "0");
      log(`GET /runs/${runId}/stream?afterSeq=${afterSeq}`);

      const encoder = new TextEncoder();
      const shouldSimulateDrop = run.cutAtFirstConnectSeq !== undefined && !run.didCutOnce && afterSeq === 0;
      if (shouldSimulateDrop) {
        run.didCutOnce = true;
      }

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          for (let i = 0; i < run.frames.length; i += 1) {
            const seqNum = i + 1;
            if (seqNum <= afterSeq) {
              continue;
            }
            const rawFrame = run.frames[i]!;
            // 更新内部模拟任务台账以同步 listTasks 接口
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
            controller.enqueue(encoder.encode(rawFrame));
            await new Promise((r) => setTimeout(r, 8));

            if (shouldSimulateDrop && seqNum >= (run.cutAtFirstConnectSeq ?? 999)) {
              log(`模拟断网：在 seq=${seqNum} 主动终止响应流`);
              controller.close();
              return;
            }
          }
          run.active = false;
          controller.close();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }

    // 4. 任务列表 / 取消 / 运行取消
    if (url.pathname === "/tasks" && method === "GET") {
      return Response.json(Array.from(tasks.values()));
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
      if (r) r.active = false;
      return Response.json({ cancelled: Boolean(r) });
    }

    return new Response("Not found", { status: 404 });
  };
}
