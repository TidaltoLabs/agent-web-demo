import {
  AgentClientError,
  type CanaryRoutingRule,
  type CheckpointDetailResponse,
  type CheckpointInspectionResponse,
  type CheckpointRecord,
  type CheckpointReviewRequest,
  type CheckpointReviewResponse,
  type CheckpointStatus,
} from "@tidaltolabs/agent-client";
import {
  DEFAULT_OVERFIT_GAP_THRESHOLD,
  buildConvergenceSeriesLines,
  detectOverfitWarnings,
  flattenThreeSetDiagnostics,
  formatShortSha,
  normalizeCheckpointSeriesState,
  parseEvalReportDiagnostics,
  parseEvolveReplayStats,
  parseEvolveRunDiagnostics,
  parseEvolveTokenBreakdown,
  toNullableFiniteScore,
} from "@tidaltolabs/agent-state";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import AgentWorkbench from "../src/components/AgentWorkbench.vue";
import CheckpointObservabilityView from "../src/components/CheckpointObservabilityView.vue";
import ConvergenceLineChart from "../src/components/ConvergenceLineChart.vue";
import { CHECKPOINT_INSPECTION_RESPONSES, INITIAL_CHECKPOINT_RECORDS, INITIAL_EVOLVE_RUNS } from "../src/mock/checkpointMockData.js";
import { createMockCheckpointAdminClient } from "../src/mock/mockCheckpointTransport.js";
import { buildSegmentedSvgPaths, formatScoreLabel } from "../src/types/checkpoint.js";

describe("M49 演进可观测与 Checkpoint 管理参考样板测试", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("纯函数严格保留 null 未评分断点，禁止将缺失值伪造为 0", () => {
    expect(toNullableFiniteScore(null)).toBeNull();
    expect(toNullableFiniteScore(undefined)).toBeNull();
    expect(toNullableFiniteScore("")).toBeNull();
    expect(toNullableFiniteScore("   ")).toBeNull();
    expect(toNullableFiniteScore(Number.NaN)).toBeNull();
    expect(toNullableFiniteScore(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toNullableFiniteScore(0)).toBe(0);
    expect(toNullableFiniteScore("0.8500")).toBe(0.85);
    expect(formatScoreLabel(null)).toBe("未评分");
    expect(formatScoreLabel(0)).toBe("0.000");

    const series = normalizeCheckpointSeriesState(INITIAL_EVOLVE_RUNS);
    expect(series.points).toHaveLength(5);
    expect(series.points[2]?.evolveRunId).toBe("evolve_run_003");
    expect(series.points[2]?.regressionScore).toBeNull();
    expect(series.points[2]?.holdoutScore).toBeNull();
    expect(series.summary.holdoutScore.count).toBe(4);
    expect(series.summary.regressionScore.count).toBe(4);

    const lines = buildConvergenceSeriesLines(series);
    expect(lines.holdoutScore).toEqual([0.76, 0.81, null, 0.87, 0.72]);
    expect(lines.gradedCounts).toEqual({
      diagScore: 5,
      regressionScore: 4,
      holdoutScore: 4,
      toolErrorRate: 5,
      avgSteps: 5,
      promptChars: 5,
    });

    // 验证 SVG 路径在 index=2 的 null 断点处被拆分为两段，且未落点到 y=200（对应分值 0）
    const segmented = buildSegmentedSvgPaths(
      lines.holdoutScore,
      (i) => i * 100,
      (v) => (1 - v) * 200
    );
    expect(segmented.segments).toHaveLength(2);
    expect(segmented.nullIndices).toEqual([2]);
    expect(segmented.validPoints).toHaveLength(4);
    expect(segmented.pathD.match(/\bM\b/g)).toHaveLength(2);
    expect(segmented.validPoints.some((p) => p.index === 2)).toBe(false);

    // 验证过拟合默认阈值对齐 agent-web-core（0.15），边界差值 0.10 不应误报、0.24 应告警
    expect(DEFAULT_OVERFIT_GAP_THRESHOLD).toBe(0.15);
    const borderlineSeries = normalizeCheckpointSeriesState([
      {
        evolveRunId: "evolve_borderline",
        runtimeKey: "sales_analyst_rt",
        appVersion: "1.3.0",
        stage: "eval_gating",
        diagScore: 0.9,
        holdoutScore: 0.8,
        startedAt: "2026-12-29T08:00:00Z",
      },
    ]);
    expect(detectOverfitWarnings(borderlineSeries)).toHaveLength(0);

    // 验证过拟合检测识别出 evolve_run_005（diag=0.96, holdout=0.72, gap=0.24）
    const warnings = detectOverfitWarnings(series);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.evolveRunId).toBe("evolve_run_005");
    expect(warnings[0]?.gap).toBeCloseTo(0.24, 5);

    // 验证对齐 @tidaltolabs/agent-state 的 CheckpointConvergencePoint 携带 triggerSource 与短指纹工具
    expect(series.points[0]?.triggerSource).toBe("manual_baseline");
    expect(formatShortSha("sha256:a3f9c21d48e67a9b", 8)).toBe("a3f9c21d");

    // 验证 CanaryRoutingRule 包含 superadminOnly? 与 allowAttributes? 等对齐字段
    const rule: CanaryRoutingRule = {
      checkpointId: "ckpt-2026-12-003",
      percentage: 15,
      allowUsers: ["alice"],
      allowRoles: ["super_admin"],
      allowAttributes: { region: ["cn-east"], tier: ["enterprise"] },
      superadminOnly: true,
    };
    expect(rule.superadminOnly).toBe(true);
    expect(rule.allowAttributes?.region).toEqual(["cn-east"]);

    // 验证 v1.4.1 7 态 CheckpointStatus 及审阅/记录扩展字段类型契约
    const statuses: readonly CheckpointStatus[] = [
      "draft",
      "eval_passed",
      "approved",
      "canary",
      "active",
      "rejected",
      "archived",
    ];
    expect(statuses).toHaveLength(7);

    const req: CheckpointReviewRequest = {
      decision: "approve",
      reason: "人工覆写放行",
      targetStatus: "approved",
      forceOverride: true,
      reviewedBy: "super.admin",
      reviewedByName: "超级管理员",
    };
    const res: CheckpointReviewResponse = {
      checkpointId: "ckpt-2026-12-004",
      status: "approved",
      decision: "approve",
      archiveSha256: "deadbeef",
      reviewedBy: "super.admin",
      reviewedByName: "超级管理员",
    };
    const rec: Partial<CheckpointRecord> = {
      reviewedByName: res.reviewedByName,
      archiveSha256: res.archiveSha256,
    };
    const detailSample: CheckpointDetailResponse = {
      record: {
        runtimeKey: "sales_analyst_rt",
        checkpointId: "ckpt-2026-12-004",
        appVersion: "1.3.0",
        appBaseCommit: "084dde84",
        contentSha256: "f14c99a0",
        status: "eval_passed",
        origin: "harness2_evolve",
      },
      archiveAvailable: true,
      archiveSha256: "deadbeef",
      surfaceFileCount: 2,
      patchCount: 1,
    };
    const inspectionSample: CheckpointInspectionResponse = {
      checkpointId: "ckpt-2026-12-004",
      runtimeKey: "sales_analyst_rt",
      patches: [
        {
          path: "patches/example.patch",
          content: "+ line",
          size: 6,
          truncated: false,
        },
      ],
      surfaceFiles: [
        {
          path: "prompts/system.md",
          content: "hello",
          size: 5,
        },
      ],
      surfaceDiff: {
        hasParent: true,
        added: [],
        removed: [],
        changed: ["prompts/system.md"],
        unifiedDiff: "@@ -1 +1 @@\n-old\n+new",
      },
      truncated: true,
    };
    expect(req.forceOverride).toBe(true);
    expect(res.status).toBe("approved");
    expect(rec.archiveSha256).toBe("deadbeef");
    expect(detailSample.record.checkpointId).toBe("ckpt-2026-12-004");
    expect(detailSample.archiveAvailable).toBe(true);
    expect(detailSample.surfaceFileCount).toBe(2);
    expect(detailSample.patchCount).toBe(1);
    expect(inspectionSample.truncated).toBe(true);
    expect(inspectionSample.surfaceDiff?.unifiedDiff).toContain("+new");
  });

  it("ConvergenceLineChart 正确渲染 null 断点断开的 SVG 路径与过拟合警示", async () => {
    const series = normalizeCheckpointSeriesState(INITIAL_EVOLVE_RUNS);
    const wrapper = mount(ConvergenceLineChart, {
      props: { series },
    });

    // holdout 与 regression 均在 index=2 为 null，因此各自的 pathD 必须包含 2 个 M 命令（断开成 2 段）
    const holdoutPath = wrapper.get('[data-testid="series-path-holdout"]').attributes("d") ?? "";
    const regPath = wrapper.get('[data-testid="series-path-regression"]').attributes("d") ?? "";
    expect(holdoutPath.match(/\bM\b/g)).toHaveLength(2);
    expect(regPath.match(/\bM\b/g)).toHaveLength(2);

    // 有效圆点数量严格等于非 null 样本数（绝不在 null 处画 y=0 假点）
    expect(wrapper.findAll('[data-testid="point-diag"]')).toHaveLength(5);
    expect(wrapper.findAll('[data-testid="point-regression"]')).toHaveLength(4);
    expect(wrapper.findAll('[data-testid="point-holdout"]')).toHaveLength(4);

    // null 断点警示带与读数条显式展示 "未评分"
    expect(wrapper.findAll('[data-testid="null-gap-marker"]')).toHaveLength(1);
    await wrapper.get('[data-testid="chart-point-btn-evolve_run_003"]').trigger("click");
    const readout = wrapper.get('[data-testid="chart-inspect-readout"]').text();
    expect(readout).toContain("holdout：未评分");
    expect(readout).toContain("regression：未评分");

    // 过拟合警示横幅与高亮标记存在
    expect(wrapper.get('[data-testid="overfit-warning-banner"]').text()).toContain("过拟合");
    expect(wrapper.findAll('[data-testid="overfit-point-marker"]')).toHaveLength(1);
  });

  it("Reject 裁决强制校验必填理由，提交后更新状态与模拟跨代经验库 R 提示", async () => {
    const wrapper = mount(CheckpointObservabilityView);

    // 默认选中待裁决且疑似过拟合的 ckpt-2026-12-004，默认动作 reject
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-004"]').text()).toContain("评测通过待审");

    // 空理由或纯空白提交均应被拦截
    await wrapper.get('[data-testid="review-reason-input"]').setValue("   ");
    await wrapper.get("form.review-form").trigger("submit.prevent");
    expect(wrapper.get('[data-testid="review-validation-error"]').text()).toContain("必须填写驳回理由");
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-004"]').text()).toContain("评测通过待审");
    expect(wrapper.find('[data-testid="experience-bank-notice"]').exists()).toBe(false);

    // 填写理由后提交成功，状态变为已驳回并写入模拟跨代经验库 R
    await wrapper.get('[data-testid="review-reason-input"]').setValue("诊断集字面过拟合，留出集骤降 0.15");
    await wrapper.get("form.review-form").trigger("submit.prevent");
    await flushPromises();
    expect(wrapper.find('[data-testid="review-validation-error"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-004"]').text()).toContain("已驳回");
    expect(wrapper.get('[data-testid="experience-bank-notice"]').text()).toContain("模拟跨代经验库 R");
    expect(wrapper.get('[data-testid="experience-bank-notice"]').text()).toContain("共 2 条");

    // Approve 路径：选中 canary 版本 ckpt-2026-12-003 批准晋升为 active
    await wrapper.get('[data-testid="lineage-item-ckpt-2026-12-003"]').trigger("click");
    await wrapper.get('[data-testid="review-radio-approve"]').setValue(true);
    await wrapper.get("form.review-form").trigger("submit.prevent");
    await flushPromises();
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-003"]').text()).toContain("生产 active");
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-002"]').text()).toContain("已归档");
    expect(wrapper.get('[data-testid="experience-bank-notice"]').text()).toContain("共 3 条");
  });

  it("超管调试栏切换 active / canary 联动当前指纹与 AgentWorkbench 顶栏徽章", async () => {
    const wrapper = mount(AgentWorkbench);

    // 默认处于既有聊天/HITL 视图，徽章显示 active 槽位与短指纹
    expect(wrapper.get('[data-testid="workbench-pinned-checkpoint-badge"]').text()).toContain("active");
    expect(wrapper.get('[data-testid="workbench-pinned-checkpoint-badge"]').text()).toContain("a3f9c21d");
    expect(wrapper.get('[data-testid="tab-chat-workbench"]').attributes("aria-selected")).toBe("true");

    // 切换至演进可观测视图
    await wrapper.get('[data-testid="tab-evolve-observability"]').trigger("click");
    expect(wrapper.get('[data-testid="tab-evolve-observability"]').attributes("aria-selected")).toBe("true");
    expect(wrapper.get('[data-testid="debug-active-sha"]').text()).toBe("a3f9c21d");
    expect(wrapper.get('[data-testid="debug-canary-sha"]').text()).toBe("d82b71e4");
    expect(wrapper.get('[data-testid="debug-switch-active"]').attributes("aria-pressed")).toBe("true");

    // 切换至 canary 实测版本，验证调试栏、KPI 卡片与工作台徽章全链路联动
    await wrapper.get('[data-testid="debug-switch-canary"]').trigger("click");
    expect(wrapper.get('[data-testid="debug-switch-canary"]').attributes("aria-pressed")).toBe("true");
    expect(wrapper.get('[data-testid="debug-current-target"]').text()).toContain("canary");
    expect(wrapper.get('[data-testid="debug-current-target"]').text()).toContain("d82b71e4");
    expect(wrapper.get('[data-testid="kpi-target-sha"]').text()).toContain("canary · d82b71e4");
    expect(wrapper.get('[data-testid="workbench-pinned-checkpoint-badge"]').text()).toContain("canary");
    expect(wrapper.get('[data-testid="workbench-pinned-checkpoint-badge"]').text()).toContain("d82b71e4");

    // 切回聊天视图仍保留已切换的实测徽章与全部 7 大剧本入口
    await wrapper.get('[data-testid="tab-chat-workbench"]').trigger("click");
    expect(wrapper.findAll(".scenario-btn").length).toBeGreaterThanOrEqual(7);
    expect(wrapper.get('[data-testid="workbench-pinned-checkpoint-badge"]').text()).toContain("canary");
  });

  it("一键下载 .tar.gz 归档包生成真实 Blob 并触发浏览器下载语义", async () => {
    // 保留真实 setTimeout 引用以等待异步 CompressionStream 线程池完成，同时由 fake timers 确定性验证 1000ms 后 revokeObjectURL
    const realSetTimeout = globalThis.setTimeout;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let capturedBlob: Blob | null = null;
    let capturedFilename = "";
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return "blob:http://demo.local/ckpt-archive-1";
    });
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      capturedFilename = this.download;
    });

    const wrapper = mount(CheckpointObservabilityView);
    await wrapper.get('[data-testid="lineage-item-ckpt-2026-12-003"]').trigger("click");
    await wrapper.get('[data-testid="download-checkpoint-archive-btn"]').trigger("click");
    await flushPromises();

    // 以真实墙钟短间隔等待异步 CompressionStream 完成（上限 3s），避免 fake timer 空转导致 CI 抖动
    const deadline = Date.now() + 3000;
    while (createUrlSpy.mock.calls.length === 0 && Date.now() < deadline) {
      await new Promise<void>((resolve) => realSetTimeout(resolve, 10));
      await flushPromises();
    }

    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(capturedFilename).toBe("ckpt-2026-12-003-d82b71e4.tar.gz");
    expect(capturedBlob).toBeInstanceOf(Blob);
    expect(capturedBlob!.type).toBe("application/gzip");
    expect(capturedBlob!.size).toBeGreaterThan(0);

    expect(wrapper.get('[data-testid="archive-download-status"]').text()).toContain(
      "已触发下载：ckpt-2026-12-003-d82b71e4.tar.gz"
    );
    expect(wrapper.get('[data-testid="archive-download-filename"]').text()).toBe(
      "ckpt-2026-12-003-d82b71e4.tar.gz"
    );
    expect(wrapper.get('[data-testid="archive-download-sha256"]').text()).toMatch(/^[0-9a-f]{64}$/);

    vi.advanceTimersByTime(1000);
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:http://demo.local/ckpt-archive-1");
  });

  it("时间线按 evolveRunId 反查 triggerSource，且 gatePassed=false 版本展示警示并拦截误批", async () => {
    const wrapper = mount(CheckpointObservabilityView);

    // 视图侧仍通过 evolveRunId 反查原始演进记录展示 triggerSource 与 tenantScope
    expect(wrapper.get('[data-testid="run-item-evolve_run_001"]').text()).toContain("触发源：manual_baseline");
    expect(wrapper.get('[data-testid="run-item-evolve_run_005"]').text()).toContain("触发源：manual_repro");
    expect(wrapper.get('[data-testid="run-item-evolve_run_005"]').text()).toContain("租户域：default");

    // ckpt-2026-12-004 未通过三集合门禁，血缘徽章、overfitSuspected 与审阅警示条均可见
    expect(wrapper.get('[data-testid="lineage-gate-failed-ckpt-2026-12-004"]').text()).toContain("门禁未通过");
    expect(wrapper.get('[data-testid="lineage-overfit-ckpt-2026-12-004"]').text()).toContain("疑似过拟合");
    expect(wrapper.find('[data-testid="lineage-gate-failed-ckpt-2026-12-003"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="gate-failed-warning"]').text()).toContain("未通过三集合门禁");
    expect(wrapper.get('[data-testid="selected-tenant-scope"]').text()).toBe("default");
    expect(wrapper.get('[data-testid="selected-trigger-source"]').text()).toBe("manual_repro");
    expect(wrapper.get('[data-testid="selected-overfit-badge"]').text()).toContain("overfitSuspected");

    // 在线只读预览面板对齐 CheckpointInspectionResponse 并显示截断警示
    expect(wrapper.get('[data-testid="inspection-manifest"]').text()).toContain("evolve_run_005");
    expect(wrapper.get('[data-testid="inspection-eval-report"]').text()).toContain("overfitSuspected");
    expect(wrapper.get('[data-testid="inspection-evidence-md"]').text()).toContain("留出集骤降至");
    expect(wrapper.findAll('[data-testid="inspection-patch-item"]')).toHaveLength(1);
    expect(wrapper.get('[data-testid="inspection-patch-item"]').text()).toContain(
      "patches/q4-diag-few-shots.patch"
    );
    expect(wrapper.findAll('[data-testid="inspection-surface-file-item"]')).toHaveLength(2);
    expect(wrapper.get('[data-testid="inspection-surface-diff-meta"]').text()).toContain("vs parent");
    const surfaceDiffText = wrapper.get('[data-testid="inspection-surface-diff"]').text();
    expect(surfaceDiffText).toContain("截断预览");
    expect(surfaceDiffText).not.toContain("[object Object]");
    expect(wrapper.get('[data-testid="inspection-truncated-warning"]').text()).toContain("truncated = true");

    // 切换为 Approve 后应出现高风险确认勾选框、targetStatus 下拉框与警示提交按钮，且未确认/未填理由时禁止误批
    await wrapper.get('[data-testid="review-radio-approve"]').setValue(true);
    expect(wrapper.find('[data-testid="review-target-status-wrap"]').exists()).toBe(true);
    expect(
      (wrapper.get('[data-testid="review-target-status-select"]').element as HTMLSelectElement).value
    ).toBe("approved");
    expect(wrapper.find('[data-testid="review-gate-override-wrap"]').exists()).toBe(true);
    expect(wrapper.get('[data-testid="review-submit-btn"]').text()).toContain("强制批准（门禁未通过）");
    expect(wrapper.get('[data-testid="review-submit-btn"]').attributes("aria-disabled")).toBe("true");

    await wrapper.get("form.review-form").trigger("submit.prevent");
    expect(wrapper.get('[data-testid="review-validation-error"]').text()).toContain("为防误批");
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-004"]').text()).toContain("评测通过待审");

    // 仅勾选确认但未填理由仍应被拦截
    await wrapper.get('[data-testid="review-gate-override-checkbox"]').setValue(true);
    expect(wrapper.get('[data-testid="review-submit-btn"]').attributes("aria-disabled")).toBeUndefined();
    await wrapper.get("form.review-form").trigger("submit.prevent");
    expect(wrapper.get('[data-testid="review-validation-error"]').text()).toContain("填写强制批准理由");
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-004"]').text()).toContain("评测通过待审");

    // 勾选确认并填写覆写理由后默认流转至 approved（待激活/冷更新，不改写线上 active），并回传 forceOverride=true
    await wrapper.get('[data-testid="review-reason-input"]').setValue("经负责人特批先标为已审阅待冷更新");
    await wrapper.get("form.review-form").trigger("submit.prevent");
    await flushPromises();
    expect(wrapper.find('[data-testid="review-validation-error"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-004"]').text()).toContain("已审阅通过（待激活）");
    expect(wrapper.get('[data-testid="lineage-status-ckpt-2026-12-002"]').text()).toContain("生产 active");
    expect(wrapper.get('[data-testid="selected-reviewed-by-name"]').text()).toBe("超级管理员");
    const payload = JSON.parse(
      wrapper.get('[data-testid="last-review-payload"] pre').text()
    ) as { request: CheckpointReviewRequest; response: CheckpointReviewResponse };
    expect(payload.request.forceOverride).toBe(true);
    expect(payload.request.targetStatus).toBe("approved");
    expect(payload.request.reason).toBe("经负责人特批先标为已审阅待冷更新");
    expect(payload.request.reviewedByName).toBe("超级管理员");
    expect(payload.response.status).toBe("approved");
    expect(payload.response.archiveSha256).toBeTruthy();

    // 验证状态筛选可精准筛出 approved 版本
    await wrapper.get('[data-testid="status-filter-approved"]').trigger("click");
    expect(wrapper.findAll(".lineage-item")).toHaveLength(1);
    expect(wrapper.find('[data-testid="lineage-item-ckpt-2026-12-004"]').exists()).toBe(true);
    await wrapper.get('[data-testid="status-filter-all"]').trigger("click");

    // 验证 SDK 演进诊断摘要面板（5 个 @tidaltolabs/agent-state 解析器）正确渲染
    expect(wrapper.find('[data-testid="sdk-diagnostics-panel"]').exists()).toBe(true);
    expect(wrapper.get('[data-testid="sdk-token-breakdown"]').text()).toContain("32,400");
    expect(wrapper.get('[data-testid="sdk-token-breakdown"]').text()).toContain("reasoningTokens: 未记录");
    expect(wrapper.get('[data-testid="sdk-replay-stats"]').text()).toContain("38/40");
    expect(wrapper.get('[data-testid="sdk-replay-stats"]').text()).toContain("95.0%");
    expect(wrapper.get('[data-testid="sdk-three-set-rows"]').text()).toContain("overfit_literal");
    expect(wrapper.get('[data-testid="sdk-three-set-rows"]').text()).toContain("holdout-017");

    // 切到已过门禁的 ckpt-2026-12-003，不应再出现门禁/过拟合/截断警示
    await wrapper.get('[data-testid="lineage-item-ckpt-2026-12-003"]').trigger("click");
    expect(wrapper.find('[data-testid="gate-failed-warning"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="review-gate-override-wrap"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="inspection-truncated-warning"]').exists()).toBe(false);
  });

  it("CheckpointAdminClient 适配非 WHATWG 自定义响应对象并与 5 个诊断解析器契约一致", async () => {
    const client = createMockCheckpointAdminClient();
    const page = await client.listCheckpointsPage();
    expect(page.items).toHaveLength(4);
    expect(page.totalCount).toBe(4);
    expect(page.hasMore).toBe(false);

    const archived = await client.downloadCheckpointArchiveWithMeta("ckpt-2026-12-003");
    expect(archived.filename).toBe("ckpt-2026-12-003-d82b71e4.tar.gz");
    expect(archived.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(archived.blob.size).toBeGreaterThan(0);

    const runs = await client.listEvolveRuns();
    const run5 = runs.find((item) => item.evolveRunId === "evolve_run_005");
    expect(run5).toBeTruthy();

    const runDiag = parseEvolveRunDiagnostics(run5);
    expect(runDiag.overfitSuspected).toBe(true);
    expect(runDiag.tokenBreakdown.promptTokens).toBe(32400);
    expect(runDiag.tokenBreakdown.reasoningTokens).toBeNull();

    const tokens = parseEvolveTokenBreakdown(run5);
    expect(tokens.completionTokens).toBe(10200);
    expect(tokens.cachedTokens).toBe(4300);

    const inspection = await client.getCheckpointInspection("ckpt-2026-12-004");
    const evalDiag = parseEvalReportDiagnostics(inspection.evalReport);
    expect(evalDiag.gatePassed).toBe(false);
    expect(parseEvolveReplayStats(inspection.evalReport?.replayStats)?.hitRate).toBe(0.95);

    const rows = flattenThreeSetDiagnostics(evalDiag);
    expect(rows.some((row) => row.kind === "failure_breakdown" && row.code === "overfit_literal")).toBe(true);
    expect(rows.some((row) => row.kind === "sample_note" && row.caseId === "holdout-017")).toBe(true);
  });

  it("P1-6 回归：replayStats 全 null 或部分缺失时不伪造 0，仅在 hits/misses 均有效时求和", async () => {
    const baseCkpt = INITIAL_CHECKPOINT_RECORDS.find((item) => item.checkpointId === "ckpt-2026-12-004")!;
    const makeRecord = (id: string, replayStats: Record<string, unknown>): CheckpointRecord => ({
      ...baseCkpt,
      checkpointId: id,
      evolveRunId: null,
      evalSummary: {
        diagScore: 0.9,
        regressionScore: 0.85,
        holdoutScore: 0.8,
        gatePassed: true,
        replayStats,
      },
    });
    const mutableInspections = CHECKPOINT_INSPECTION_RESPONSES as Record<string, CheckpointInspectionResponse>;
    const tempIds = ["ckpt-replay-null", "ckpt-replay-offline-only", "ckpt-replay-partial", "ckpt-replay-zero"];
    const syntheticInspections: Record<string, CheckpointInspectionResponse> = {
      "ckpt-replay-null": {
        checkpointId: "ckpt-replay-null",
        runtimeKey: baseCkpt.runtimeKey,
        evalReport: { replayStats: { hits: null, misses: null, totalCalls: null } },
      },
      "ckpt-replay-offline-only": {
        checkpointId: "ckpt-replay-offline-only",
        runtimeKey: baseCkpt.runtimeKey,
        evalReport: { replayStats: { hits: null, misses: null, totalCalls: null, offlineOnly: true } },
      },
      "ckpt-replay-partial": {
        checkpointId: "ckpt-replay-partial",
        runtimeKey: baseCkpt.runtimeKey,
        evalReport: { replayStats: { hits: 5, misses: null, totalCalls: null } },
      },
      "ckpt-replay-zero": {
        checkpointId: "ckpt-replay-zero",
        runtimeKey: baseCkpt.runtimeKey,
        evalReport: { replayStats: { hits: 0, misses: 0, totalCalls: null } },
      },
    };
    try {
      Object.assign(mutableInspections, syntheticInspections);
      const wrapper = mount(CheckpointObservabilityView, {
        props: {
          initialCheckpoints: [
            makeRecord("ckpt-replay-null", { hits: null, misses: null, totalCalls: null }),
            makeRecord("ckpt-replay-offline-only", {
              hits: null,
              misses: null,
              totalCalls: null,
              offlineOnly: true,
            }),
            makeRecord("ckpt-replay-partial", { hits: 5, misses: null, totalCalls: null }),
            makeRecord("ckpt-replay-zero", { hits: 0, misses: 0, totalCalls: null }),
          ],
        },
      });

      // v1.4.1 起 parseEvolveReplayStats 对全 null 字段对象严格返回 null，视图不渲染回放统计块
      await wrapper.get('[data-testid="lineage-item-ckpt-replay-null"]').trigger("click");
      expect(wrapper.find('[data-testid="sdk-replay-stats"]').exists()).toBe(false);

      // 仅存在其他有效字段（如 offlineOnly）而 hits/misses/totalCalls 为 null 时，不得伪造 0
      await wrapper.get('[data-testid="lineage-item-ckpt-replay-offline-only"]').trigger("click");
      expect(wrapper.get('[data-testid="sdk-replay-stats"]').text()).toContain("回放命中: 未记录/未记录");
      expect(wrapper.get('[data-testid="sdk-replay-stats"]').text()).not.toContain("未记录/0");

      await wrapper.get('[data-testid="lineage-item-ckpt-replay-partial"]').trigger("click");
      expect(wrapper.get('[data-testid="sdk-replay-stats"]').text()).toContain("回放命中: 5/未记录");

      await wrapper.get('[data-testid="lineage-item-ckpt-replay-zero"]').trigger("click");
      expect(wrapper.get('[data-testid="sdk-replay-stats"]').text()).toContain("回放命中: 0/0");
    } finally {
      for (const id of tempIds) {
        delete mutableInspections[id];
      }
    }
  });

  it("P2-7 回归：selectedLinkedRun 缺 reasoningTokens 时回落 evalReport 细项，且 mock 非 2xx 抛出带 status 的 AgentClientError", async () => {
    const baseCkpt = INITIAL_CHECKPOINT_RECORDS.find((item) => item.checkpointId === "ckpt-2026-12-004")!;
    const baseRun = INITIAL_EVOLVE_RUNS.find((item) => item.evolveRunId === "evolve_run_005")!;
    const tempId = "ckpt-reasoning-fallback";
    const mutableInspections = CHECKPOINT_INSPECTION_RESPONSES as Record<string, CheckpointInspectionResponse>;
    try {
      mutableInspections[tempId] = {
        checkpointId: tempId,
        runtimeKey: baseCkpt.runtimeKey,
        evalReport: {
          tokenBreakdown: {
            reasoningTokens: 789,
          },
        },
      };
      const wrapper = mount(CheckpointObservabilityView, {
        props: {
          initialCheckpoints: [{ ...baseCkpt, checkpointId: tempId, evolveRunId: baseRun.evolveRunId }],
          initialRuns: [{ ...baseRun, reasoningTokens: null }],
        },
      });
      await wrapper.get(`[data-testid="lineage-item-${tempId}"]`).trigger("click");
      const tokenText = wrapper.get('[data-testid="sdk-token-breakdown"]').text();
      expect(tokenText).toContain("promptTokens: 32,400");
      expect(tokenText).toContain("reasoningTokens: 789");
    } finally {
      delete mutableInspections[tempId];
    }

    const client = createMockCheckpointAdminClient();
    let caught: unknown = null;
    try {
      await client.getCheckpointInspection("missing-id");
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AgentClientError);
    const structuredErr = caught as AgentClientError;
    expect(structuredErr.status).toBe(404);
    expect(structuredErr.code).toBe("INSPECTION_NOT_FOUND");
    expect(structuredErr.retryable).toBe(false);
    expect(structuredErr.message).toContain("Mock HTTP 404");
  });
});
