<script setup lang="ts">
import type {
  CheckpointAdminClient,
  CheckpointInspectionResponse,
  CheckpointRecord,
  CheckpointReviewDecision,
  CheckpointReviewRequest,
  CheckpointReviewResponse,
  CheckpointStatus,
  EvolveRunRecord,
  RuntimeRoutingPolicy,
} from "@tidaltolabs/agent-client";
import {
  DEFAULT_OVERFIT_GAP_THRESHOLD,
  detectOverfitWarnings,
  flattenThreeSetDiagnostics,
  formatShortSha,
  normalizeCheckpointSeriesState,
  parseEvalReportDiagnostics,
  parseEvolveReplayStats,
  parseEvolveRunDiagnostics,
  parseEvolveTokenBreakdown,
} from "@tidaltolabs/agent-state";
import {
  CHECKPOINT_INSPECTION_DETAILS,
  CHECKPOINT_INSPECTION_RESPONSES,
  DEMO_APP_VERSION,
  DEMO_RUNTIME_KEY,
  INITIAL_CHECKPOINT_RECORDS,
  INITIAL_EVOLVE_RUNS,
  INITIAL_EXPERIENCE_BANK,
  INITIAL_ROUTING_POLICY,
} from "../mock/checkpointMockData.js";
import { createMockCheckpointAdminClient } from "../mock/mockCheckpointTransport.js";
import {
  type ActiveCheckpointTargetSummary,
  type ExperienceBankEntry,
  type SuperAdminTargetSlot,
  formatScoreLabel,
} from "../types/checkpoint.js";
import { triggerBlobDownload } from "../utils/blobDownload.js";
import { computed, ref, watch } from "vue";
import CheckpointDebugBar from "./CheckpointDebugBar.vue";
import ConvergenceLineChart from "./ConvergenceLineChart.vue";

const props = withDefaults(
  defineProps<{
    selectedTarget?: SuperAdminTargetSlot;
    initialCheckpoints?: readonly CheckpointRecord[];
    initialRuns?: readonly EvolveRunRecord[];
    initialRoutingPolicy?: RuntimeRoutingPolicy;
    /** 可选外部注入的 `CheckpointAdminClient`；默认构造基于非 WHATWG 传输适配器的离线演示客户端。 */
    adminClient?: CheckpointAdminClient;
  }>(),
  {
    selectedTarget: "active",
  }
);

const emit = defineEmits<{
  "update:selectedTarget": [slot: SuperAdminTargetSlot];
  targetSummaryChange: [summary: ActiveCheckpointTargetSummary];
}>();

/** 深拷贝辅助，防止本地交互状态污染常量种子。 */
function cloneRecords(list: readonly CheckpointRecord[]): CheckpointRecord[] {
  return list.map((item) => ({
    ...item,
    evalSummary: item.evalSummary ? { ...item.evalSummary } : null,
  }));
}

function clonePolicy(policy: RuntimeRoutingPolicy): RuntimeRoutingPolicy {
  return {
    ...policy,
    canaryRules: policy.canaryRules ? policy.canaryRules.map((r) => ({ ...r })) : [],
  };
}

const routingPolicy = ref<RuntimeRoutingPolicy>(
  clonePolicy(props.initialRoutingPolicy ?? INITIAL_ROUTING_POLICY)
);
const checkpoints = ref<CheckpointRecord[]>(
  cloneRecords(props.initialCheckpoints ?? INITIAL_CHECKPOINT_RECORDS)
);
const evolveRuns = ref<EvolveRunRecord[]>(
  (props.initialRuns ?? INITIAL_EVOLVE_RUNS).map((r) => ({ ...r }))
);
const experienceBank = ref<ExperienceBankEntry[]>(
  INITIAL_EXPERIENCE_BANK.map((e) => ({ ...e }))
);

const localTarget = ref<SuperAdminTargetSlot>(props.selectedTarget);
watch(
  () => props.selectedTarget,
  (next) => {
    localTarget.value = next;
  }
);

const selectedCheckpointId = ref<string>("ckpt-2026-12-004");
const statusFilter = ref<CheckpointStatus | "all">("all");
const selectedRunId = ref<string | null>(null);
const reviewDecision = ref<CheckpointReviewDecision>("reject");
const approveTargetStatus = ref<"approved" | "canary" | "active">("approved");
const reviewReason = ref<string>("");
const reviewError = ref<string | null>(null);
const overrideGateConfirm = ref<boolean>(false);
const experienceNotice = ref<string | null>(null);
const lastReviewRequest = ref<CheckpointReviewRequest | null>(null);
const lastReviewResponse = ref<CheckpointReviewResponse | null>(null);
const archiveDownloading = ref<boolean>(false);
const archiveStatus = ref<string | null>(null);
const archiveMeta = ref<{ filename: string; sha256: string | null } | null>(null);
const archiveError = ref<string | null>(null);

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ value: CheckpointStatus | "all"; label: string }> = [
  { value: "all", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "eval_passed", label: "评测通过待审" },
  { value: "approved", label: "已审阅通过（待激活）" },
  { value: "canary", label: "灰度中" },
  { value: "active", label: "生产 active" },
  { value: "rejected", label: "已驳回" },
  { value: "archived", label: "已归档" },
];

const DEMO_REVIEWER_ID = "super.admin";
const DEMO_REVIEWER_NAME = "超级管理员";

/** 复用 `@tidaltolabs/agent-client` `CheckpointAdminClient`（默认注入离线非 WHATWG 自定义响应适配器）。 */
const adminClient =
  props.adminClient ??
  createMockCheckpointAdminClient({
    checkpoints: props.initialCheckpoints,
    runs: props.initialRuns,
    routingPolicy: props.initialRoutingPolicy,
    reviewerId: DEMO_REVIEWER_ID,
    reviewerName: DEMO_REVIEWER_NAME,
  });

/** 按 `evolveRunId` 建立演进记录索引，用于视图侧反查 `triggerSource`、`tenantScope` 与诊断视图。 */
const evolveRunById = computed<ReadonlyMap<string, EvolveRunRecord>>(() => {
  const map = new Map<string, EvolveRunRecord>();
  for (const run of evolveRuns.value) {
    map.set(run.evolveRunId, run);
  }
  return map;
});

/** 复用 `@tidaltolabs/agent-state` `parseEvolveRunDiagnostics` 预构建各任务诊断视图索引。 */
const runDiagnosticsById = computed(() => {
  const map = new Map<string, ReturnType<typeof parseEvolveRunDiagnostics>>();
  for (const run of evolveRuns.value) {
    map.set(run.evolveRunId, parseEvolveRunDiagnostics(run));
  }
  return map;
});

/** 从原始演进记录反查触发源。 */
function getRunTriggerSource(evolveRunId: string): string {
  return evolveRunById.value.get(evolveRunId)?.triggerSource ?? "unknown";
}

/** 从原始演进记录反查租户作用域。 */
function getRunTenantScope(evolveRunId: string): string {
  return evolveRunById.value.get(evolveRunId)?.tenantScope ?? routingPolicy.value.tenantScope ?? "default";
}

/** 判断指定 Checkpoint 是否显式未通过三集合门禁（`gatePassed === false`）。 */
function isGateFailed(record: CheckpointRecord | null | undefined): boolean {
  return record?.evalSummary?.gatePassed === false;
}

const filteredCheckpoints = computed<CheckpointRecord[]>(() => {
  if (statusFilter.value === "all") {
    return checkpoints.value;
  }
  return checkpoints.value.filter((item) => item.status === statusFilter.value);
});

const seriesState = computed(() =>
  normalizeCheckpointSeriesState(evolveRuns.value, {
    runtimeKey: DEMO_RUNTIME_KEY,
    appVersion: DEMO_APP_VERSION,
  })
);

/** 复用 `@tidaltolabs/agent-state` `detectOverfitWarnings` 提取逐点过拟合风险告警。 */
const overfitWarningRunIds = computed<ReadonlySet<string>>(
  () => new Set(detectOverfitWarnings(seriesState.value, DEFAULT_OVERFIT_GAP_THRESHOLD).map((w) => w.evolveRunId))
);

/** 判断指定 Checkpoint 是否存在过拟合嫌疑（综合显式标记、SDK 诊断视图与逐点阈值检测）。 */
function isOverfitSuspected(record: CheckpointRecord | null | undefined): boolean {
  if (!record) return false;
  const summary = record.evalSummary;
  if (summary?.overfitSuspected === true) return true;
  if (record.evolveRunId) {
    if (overfitWarningRunIds.value.has(record.evolveRunId)) return true;
    if (runDiagnosticsById.value.get(record.evolveRunId)?.overfitSuspected === true) return true;
  }
  if (
    summary &&
    typeof summary.diagScore === "number" &&
    typeof summary.holdoutScore === "number" &&
    Number.isFinite(summary.diagScore) &&
    Number.isFinite(summary.holdoutScore)
  ) {
    return summary.diagScore - summary.holdoutScore >= DEFAULT_OVERFIT_GAP_THRESHOLD;
  }
  return false;
}

const activeCheckpoint = computed<CheckpointRecord | null>(() =>
  checkpoints.value.find((c) => c.checkpointId === routingPolicy.value.activeCheckpointId) ?? null
);

const canaryCheckpoint = computed<CheckpointRecord | null>(() => {
  const canaryId = routingPolicy.value.canaryRules?.[0]?.checkpointId;
  if (!canaryId) return null;
  return checkpoints.value.find((c) => c.checkpointId === canaryId) ?? null;
});

const currentTargetSummary = computed<ActiveCheckpointTargetSummary>(() => {
  const slot: SuperAdminTargetSlot =
    localTarget.value === "canary" && canaryCheckpoint.value ? "canary" : "active";
  const record = slot === "canary" ? canaryCheckpoint.value : activeCheckpoint.value;
  return {
    slot,
    runtimeKey: routingPolicy.value.runtimeKey,
    checkpointId: record?.checkpointId ?? routingPolicy.value.activeCheckpointId,
    checkpointSha: formatShortSha(record?.contentSha256, 8),
    status: record?.status ?? "active",
  };
});

watch(
  currentTargetSummary,
  (summary) => {
    emit("targetSummaryChange", summary);
  },
  { immediate: true }
);

const selectedCheckpoint = computed<CheckpointRecord | null>(() =>
  checkpoints.value.find((c) => c.checkpointId === selectedCheckpointId.value) ?? checkpoints.value[0] ?? null
);

const selectedGateFailed = computed<boolean>(() => isGateFailed(selectedCheckpoint.value));
const selectedOverfitSuspected = computed<boolean>(() => isOverfitSuspected(selectedCheckpoint.value));
const selectedTriggerSource = computed<string | null>(() => {
  const runId = selectedCheckpoint.value?.evolveRunId;
  if (!runId) return null;
  return getRunTriggerSource(runId);
});

const requiresReason = computed<boolean>(
  () => reviewDecision.value === "reject" || (reviewDecision.value === "approve" && selectedGateFailed.value)
);

/** 根据当前 Checkpoint 生命周期阶段推断默认批准目标状态。 */
function defaultTargetStatusFor(record: CheckpointRecord | null | undefined): "approved" | "canary" | "active" {
  if (!record) return "approved";
  if (record.status === "canary" || record.status === "approved") {
    return "active";
  }
  return "approved";
}

watch(
  selectedCheckpointId,
  () => {
    approveTargetStatus.value = defaultTargetStatusFor(selectedCheckpoint.value);
    overrideGateConfirm.value = false;
    reviewError.value = null;
  },
  { immediate: true }
);

watch(reviewDecision, () => {
  overrideGateConfirm.value = false;
  reviewError.value = null;
});

const selectedDetail = computed(() => {
  const id = selectedCheckpoint.value?.checkpointId;
  if (!id) return undefined;
  return CHECKPOINT_INSPECTION_DETAILS[id];
});

const selectedInspection = computed<CheckpointInspectionResponse | null>(() => {
  const id = selectedCheckpoint.value?.checkpointId;
  if (!id) return null;
  return CHECKPOINT_INSPECTION_RESPONSES[id] ?? null;
});

const selectedManifestJson = computed<string>(() =>
  selectedInspection.value?.manifest ? JSON.stringify(selectedInspection.value.manifest, null, 2) : "null"
);

const selectedEvalReportJson = computed<string>(() =>
  selectedInspection.value?.evalReport ? JSON.stringify(selectedInspection.value.evalReport, null, 2) : "null"
);

const selectedLinkedRun = computed<EvolveRunRecord | null>(() => {
  const runId = selectedCheckpoint.value?.evolveRunId;
  return runId ? (evolveRunById.value.get(runId) ?? null) : null;
});

/** 复用 `@tidaltolabs/agent-state` 全部 5 个演进诊断纯函数解析器。 */
const selectedRunDiagnostics = computed(() =>
  selectedLinkedRun.value ? (runDiagnosticsById.value.get(selectedLinkedRun.value.evolveRunId) ?? null) : null
);

const selectedEvalDiagnostics = computed(() => {
  const raw = selectedInspection.value?.evalReport ?? selectedCheckpoint.value?.evalSummary ?? null;
  return raw ? parseEvalReportDiagnostics(raw) : null;
});

/** 汇总演进任务、在线预览 `evalReport` 与 `evalSummary` 的 Token 细项（缺失项逐级回落，严格保留真实 `0` 与 `null`）。 */
const selectedTokenBreakdown = computed(() => {
  const runTokens = selectedLinkedRun.value ? parseEvolveTokenBreakdown(selectedLinkedRun.value) : null;
  const evalTokens = selectedInspection.value?.evalReport
    ? parseEvolveTokenBreakdown(selectedInspection.value.evalReport)
    : null;
  const summaryTokens = selectedCheckpoint.value?.evalSummary
    ? parseEvolveTokenBreakdown(selectedCheckpoint.value.evalSummary)
    : null;
  return {
    promptTokens: runTokens?.promptTokens ?? evalTokens?.promptTokens ?? summaryTokens?.promptTokens ?? null,
    completionTokens:
      runTokens?.completionTokens ?? evalTokens?.completionTokens ?? summaryTokens?.completionTokens ?? null,
    cachedTokens: runTokens?.cachedTokens ?? evalTokens?.cachedTokens ?? summaryTokens?.cachedTokens ?? null,
    reasoningTokens:
      runTokens?.reasoningTokens ?? evalTokens?.reasoningTokens ?? summaryTokens?.reasoningTokens ?? null,
  };
});

const selectedReplayStats = computed(() => {
  const report = selectedInspection.value?.evalReport;
  const summary = selectedCheckpoint.value?.evalSummary;
  const rawReplay =
    report?.replayStats ?? report?.replay_stats ?? summary?.replayStats ?? summary?.replay_stats ?? null;
  return parseEvolveReplayStats(rawReplay);
});

/** 计算回放总调用数：优先取 `totalCalls`，缺失时仅在 `hits` 与 `misses` 均为有效数值时求和，否则返回 `null` 防伪造 `0`。 */
const selectedReplayTotalCalls = computed<number | null>(() => {
  const stats = selectedReplayStats.value;
  if (!stats) return null;
  if (stats.totalCalls !== null) return stats.totalCalls;
  if (stats.hits !== null && stats.misses !== null) {
    return stats.hits + stats.misses;
  }
  return null;
});

const selectedThreeSetRows = computed(() => flattenThreeSetDiagnostics(selectedEvalDiagnostics.value));

/** 格式化可选 Token 计数（严格区分 `null` 未记录与真实 `0`）。 */
function formatTokenCount(val: number | null): string {
  return val === null ? "未记录" : val.toLocaleString("en-US");
}

/** 格式化可选百分比（严格区分 `null` 未记录与真实 `0%`）。 */
function formatRateLabel(val: number | null): string {
  return val === null ? "未记录" : `${(val * 100).toFixed(1)}%`;
}

const ungradedHoldoutCount = computed(
  () => seriesState.value.points.length - seriesState.value.summary.holdoutScore.count
);

const totalTokensLabel = computed(() => seriesState.value.summary.totalTokensUsed.toLocaleString("en-US"));
const totalCostLabel = computed(() => `$${seriesState.value.summary.totalCostUsd.toFixed(2)}`);

/** 切换超管调试栏的实测版本槽位，并通知父工作台更新实时徽章。 */
function handleSelectTarget(slot: SuperAdminTargetSlot): void {
  localTarget.value = slot;
  emit("update:selectedTarget", slot);
  const next = slot === "canary" ? canaryCheckpoint.value : activeCheckpoint.value;
  if (next) {
    selectedCheckpointId.value = next.checkpointId;
  }
}

/** 选中演进任务并联动高亮对应产出 Checkpoint（若存在）。 */
function handleSelectRun(evolveRunId: string): void {
  selectedRunId.value = evolveRunId;
  const run = evolveRuns.value.find((r) => r.evolveRunId === evolveRunId);
  if (run?.resultCheckpointId) {
    selectedCheckpointId.value = run.resultCheckpointId;
  }
}

/** 选中血缘列表中的 Checkpoint。 */
function handleSelectCheckpoint(checkpointId: string): void {
  selectedCheckpointId.value = checkpointId;
  overrideGateConfirm.value = false;
  reviewError.value = null;
  archiveStatus.value = null;
  archiveMeta.value = null;
  archiveError.value = null;
}

/** 状态中文标签映射（区分 `approved` 已审阅待激活与 `active` 线上激活）。 */
function statusLabel(status: CheckpointRecord["status"]): string {
  const map: Record<CheckpointRecord["status"], string> = {
    draft: "草稿",
    eval_passed: "评测通过待审",
    approved: "已审阅通过（待激活）",
    canary: "灰度中",
    active: "生产 active",
    rejected: "已驳回",
    archived: "已归档",
  };
  return map[status];
}

/** 来源中文标签映射。 */
function originLabel(origin: CheckpointRecord["origin"]): string {
  return origin === "harness2_evolve" ? "Harness² 自动演进" : "人工创建";
}

/**
 * 通过 `CheckpointAdminClient.reviewCheckpoint` 提交 Approve / Reject 人工裁决：
 * - 当选择 `reject` 时，强制要求填写非空驳回理由；
 * - 当 `evalSummary.gatePassed === false` 且选择 `approve` 时，强制勾选风险确认并传递 `forceOverride: true` 与非空 `reason`；
 * - 由 SDK 客户端与传输层执行校验、序列化与响应解包后同步刷新视图状态。
 */
async function handleSubmitReview(): Promise<void> {
  const target = selectedCheckpoint.value;
  if (!target) return;

  const trimmedReason = reviewReason.value.trim();
  const isGateOverride = reviewDecision.value === "approve" && isGateFailed(target);
  if (reviewDecision.value === "reject" && !trimmedReason) {
    reviewError.value = "驳回（Reject）必须填写驳回理由，以便沉淀至跨代经验库 R。";
    return;
  }
  if (isGateOverride) {
    if (!overrideGateConfirm.value || !trimmedReason) {
      reviewError.value =
        "该版本未通过三集合门禁（gatePassed = false）：为防误批，请先勾选风险确认并填写强制批准理由。";
      return;
    }
  }

  reviewError.value = null;
  const fallbackNote =
    trimmedReason ||
    `人工审批通过（${target.checkpointId}），目标状态：${approveTargetStatus.value}。`;

  const requestPayload: CheckpointReviewRequest = {
    decision: reviewDecision.value,
    reason: fallbackNote,
    runtimeKey: target.runtimeKey,
    tenantScope: target.tenantScope ?? routingPolicy.value.tenantScope,
    ...(reviewDecision.value === "approve" ? { targetStatus: approveTargetStatus.value } : {}),
    ...(isGateOverride ? { forceOverride: true } : {}),
    reviewedBy: DEMO_REVIEWER_ID,
    reviewedByName: DEMO_REVIEWER_NAME,
  };

  let responsePayload: CheckpointReviewResponse;
  try {
    responsePayload = await adminClient.reviewCheckpoint(target.checkpointId, requestPayload);
  } catch (err) {
    reviewError.value = `提交审阅失败：${err instanceof Error ? err.message : String(err)}`;
    return;
  }

  lastReviewRequest.value = requestPayload;
  lastReviewResponse.value = responsePayload;

  const nextStatus = responsePayload.status;
  const nowIso = responsePayload.reviewedAt ?? new Date().toISOString();
  if (reviewDecision.value === "approve") {
    if (nextStatus === "canary") {
      routingPolicy.value = {
        ...routingPolicy.value,
        canaryRules: [
          {
            checkpointId: target.checkpointId,
            percentage: 15,
            allowRoles: ["super_admin"],
          },
        ],
        updatedBy: responsePayload.reviewedBy ?? DEMO_REVIEWER_ID,
        updatedAt: nowIso,
      };
    } else if (nextStatus === "active") {
      const previousActiveId = routingPolicy.value.activeCheckpointId;
      checkpoints.value = checkpoints.value.map((item) => {
        if (item.checkpointId === previousActiveId && item.checkpointId !== target.checkpointId) {
          return { ...item, status: "archived" };
        }
        return item;
      });
      routingPolicy.value = {
        ...routingPolicy.value,
        activeCheckpointId: target.checkpointId,
        canaryRules: [],
        updatedBy: responsePayload.reviewedBy ?? DEMO_REVIEWER_ID,
        updatedAt: nowIso,
      };
      localTarget.value = "active";
      emit("update:selectedTarget", "active");
    }
  }

  checkpoints.value = checkpoints.value.map((item) =>
    item.checkpointId === target.checkpointId
      ? {
          ...item,
          status: responsePayload.status,
          archiveSha256: responsePayload.archiveSha256 ?? item.archiveSha256,
          reviewNote: responsePayload.reviewNote,
          reviewedBy: responsePayload.reviewedBy,
          reviewedByName: responsePayload.reviewedByName,
          reviewedAt: responsePayload.reviewedAt,
        }
      : item
  );

  const entry: ExperienceBankEntry = {
    id: `exp_${Date.now()}`,
    checkpointId: target.checkpointId,
    decision: reviewDecision.value,
    note: responsePayload.reviewNote ?? fallbackNote,
    recordedAt: nowIso,
    recordedBy: responsePayload.reviewedByName ?? DEMO_REVIEWER_NAME,
  };
  experienceBank.value = [entry, ...experienceBank.value];
  const overrideTag = requestPayload.forceOverride ? " · forceOverride=true" : "";
  experienceNotice.value =
    reviewDecision.value === "reject"
      ? `已驳回 ${target.checkpointId}：驳回理由已写入模拟跨代经验库 R（共 ${experienceBank.value.length} 条）。`
      : `已批准 ${target.checkpointId}（状态更新为 ${nextStatus}${overrideTag}）：裁决记录已同步至模拟跨代经验库 R（共 ${experienceBank.value.length} 条）。`;
  reviewReason.value = "";
  overrideGateConfirm.value = false;
  approveTargetStatus.value = defaultTargetStatusFor({ ...target, status: nextStatus });
}

/** 通过 `CheckpointAdminClient.downloadCheckpointArchiveWithMeta` 下载 `.tar.gz` 归档包并解析响应头元数据。 */
async function handleDownloadArchive(): Promise<void> {
  const target = selectedCheckpoint.value;
  if (!target || archiveDownloading.value) return;

  archiveDownloading.value = true;
  archiveError.value = null;
  archiveStatus.value = null;
  archiveMeta.value = null;
  try {
    const { blob, filename, sha256 } = await adminClient.downloadCheckpointArchiveWithMeta(
      target.checkpointId,
      {
        runtimeKey: target.runtimeKey,
        tenantScope: target.tenantScope ?? routingPolicy.value.tenantScope,
      }
    );
    const resolvedFilename =
      filename ?? `${target.checkpointId}-${formatShortSha(target.contentSha256, 8)}.tar.gz`;
    triggerBlobDownload(blob, resolvedFilename);
    archiveMeta.value = { filename: resolvedFilename, sha256 };
    archiveStatus.value = `已触发下载：${resolvedFilename}（${blob.size} B · CheckpointAdminClient）`;
  } catch (err) {
    archiveError.value = `生成归档包失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    archiveDownloading.value = false;
  }
}
</script>

<template>
  <div class="observability-root" data-testid="checkpoint-observability-view">
    <CheckpointDebugBar
      :routing-policy="routingPolicy"
      :active-checkpoint="activeCheckpoint"
      :canary-checkpoint="canaryCheckpoint"
      :selected-target="localTarget"
      @select-target="handleSelectTarget"
    />

    <!-- 关键遥测摘要卡片 -->
    <section class="kpi-strip" aria-label="演进任务关键指标汇总">
      <div class="kpi-card">
        <span class="kpi-label">演进任务总数</span>
        <strong class="kpi-value">{{ seriesState.points.length }}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">累计 Tokens</span>
        <strong class="kpi-value">{{ totalTokensLabel }}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">累计成本 (costUsd)</span>
        <strong class="kpi-value">{{ totalCostLabel }}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">未评分留出集点</span>
        <strong class="kpi-value">{{ ungradedHoldoutCount }}</strong>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">当前实测指纹</span>
        <strong class="kpi-value mono" data-testid="kpi-target-sha">
          {{ currentTargetSummary.slot }} · {{ currentTargetSummary.checkpointSha }}
        </strong>
      </div>
    </section>

    <div class="dashboard-grid">
      <!-- 左侧：三线收敛曲线 + Run Timeline -->
      <div class="dashboard-col">
        <ConvergenceLineChart
          :series="seriesState"
          :selected-run-id="selectedRunId"
          @select-run="handleSelectRun"
        />

        <section class="panel-card" aria-label="演进任务时间线" data-testid="evolve-run-timeline">
          <div class="panel-header">
            <h3>Run Timeline（演进任务阶段与成本）</h3>
            <span class="panel-note">点击任意任务可联动右侧 Checkpoint</span>
          </div>
          <ol class="timeline-list">
            <li
              v-for="pt in seriesState.points"
              :key="pt.evolveRunId"
              class="timeline-item"
              :class="{ selected: selectedRunId === pt.evolveRunId }"
            >
              <button
                type="button"
                class="timeline-btn"
                :aria-current="selectedRunId === pt.evolveRunId ? 'true' : undefined"
                :data-testid="`run-item-${pt.evolveRunId}`"
                @click="handleSelectRun(pt.evolveRunId)"
              >
                <div class="timeline-top">
                  <strong class="mono">{{ pt.evolveRunId }}</strong>
                  <span class="stage-pill" :data-stage="pt.stage">{{ pt.stage }}</span>
                </div>
                <div class="timeline-meta">
                  <span>租户域：<code>{{ getRunTenantScope(pt.evolveRunId) }}</code></span>
                  <span>触发源：{{ getRunTriggerSource(pt.evolveRunId) }}</span>
                  <span>Tokens：{{ pt.tokensUsed.toLocaleString("en-US") }}</span>
                  <span>成本：${{ pt.costUsd.toFixed(2) }}</span>
                </div>
                <div class="timeline-scores">
                  <span>diag: <code>{{ formatScoreLabel(pt.diagScore) }}</code></span>
                  <span>reg: <code>{{ formatScoreLabel(pt.regressionScore) }}</code></span>
                  <span>holdout: <code>{{ formatScoreLabel(pt.holdoutScore) }}</code></span>
                  <span v-if="pt.resultCheckpointId" class="mono">→ {{ pt.resultCheckpointId }}</span>
                </div>
              </button>
            </li>
          </ol>
        </section>
      </div>

      <!-- 右侧：Checkpoint 血缘列表 + Diff/因果审查 + Approve/Reject 裁决 + 归档下载 -->
      <div class="dashboard-col">
        <section class="panel-card" aria-label="Checkpoint 血缘列表" data-testid="checkpoint-lineage-panel">
          <div class="panel-header">
            <h3>Checkpoint 血缘列表</h3>
            <span class="panel-note">共 {{ filteredCheckpoints.length }} / {{ checkpoints.length }} 个不可变快照</span>
          </div>
          <div class="status-filter-row" role="group" aria-label="按状态筛选 Checkpoint">
            <button
              v-for="opt in STATUS_FILTER_OPTIONS"
              :key="opt.value"
              type="button"
              class="filter-chip"
              :class="{ active: statusFilter === opt.value }"
              :aria-pressed="statusFilter === opt.value"
              :data-testid="`status-filter-${opt.value}`"
              @click="statusFilter = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
          <ul v-if="filteredCheckpoints.length" class="lineage-list">
            <li v-for="item in filteredCheckpoints" :key="item.checkpointId" class="lineage-item">
              <button
                type="button"
                class="lineage-btn"
                :class="{ selected: selectedCheckpoint?.checkpointId === item.checkpointId }"
                :aria-pressed="selectedCheckpoint?.checkpointId === item.checkpointId"
                :data-testid="`lineage-item-${item.checkpointId}`"
                @click="handleSelectCheckpoint(item.checkpointId)"
              >
                <div class="lineage-top">
                  <strong class="mono">{{ item.checkpointId }}</strong>
                  <span class="lineage-badges">
                    <span
                      v-if="isOverfitSuspected(item)"
                      class="overfit-pill"
                      :data-testid="`lineage-overfit-${item.checkpointId}`"
                    >
                      疑似过拟合
                    </span>
                    <span
                      v-if="isGateFailed(item)"
                      class="gate-pill-failed"
                      :data-testid="`lineage-gate-failed-${item.checkpointId}`"
                    >
                      门禁未通过
                    </span>
                    <span
                      class="status-pill"
                      :data-status="item.status"
                      :data-testid="`lineage-status-${item.checkpointId}`"
                    >
                      {{ statusLabel(item.status) }}
                    </span>
                  </span>
                </div>
                <div class="lineage-meta">
                  <span>tenantScope: <code>{{ item.tenantScope ?? "default" }}</code></span>
                  <span>parentId: <code>{{ item.parentId ?? "root" }}</code></span>
                  <span>origin: {{ originLabel(item.origin) }}</span>
                  <span>sha: <code>{{ formatShortSha(item.contentSha256, 8) }}</code></span>
                </div>
              </button>
            </li>
          </ul>
          <p v-else class="panel-note empty-filter-note" data-testid="lineage-filter-empty">
            当前筛选状态（{{ statusFilter }}）下暂无匹配的 Checkpoint。
          </p>
        </section>

        <section
          v-if="selectedCheckpoint"
          class="panel-card"
          aria-label="Checkpoint Diff 与因果审查及人工裁决"
          data-testid="checkpoint-review-panel"
        >
          <div class="panel-header">
            <h3 class="mono">{{ selectedCheckpoint.checkpointId }}</h3>
            <button
              type="button"
              class="download-btn"
              :disabled="archiveDownloading"
              data-testid="download-checkpoint-archive-btn"
              @click="handleDownloadArchive"
            >
              {{ archiveDownloading ? "打包中..." : "下载 .tar.gz 归档包" }}
            </button>
          </div>

          <div class="record-meta-strip" data-testid="selected-checkpoint-meta">
            <span>tenantScope: <code data-testid="selected-tenant-scope">{{ selectedCheckpoint.tenantScope ?? "default" }}</code></span>
            <span v-if="selectedTriggerSource">
              triggerSource: <code data-testid="selected-trigger-source">{{ selectedTriggerSource }}</code>
            </span>
            <span v-if="selectedOverfitSuspected" class="overfit-pill" data-testid="selected-overfit-badge">
              overfitSuspected
            </span>
            <span v-if="selectedCheckpoint.reviewedByName">
              审阅人：<code data-testid="selected-reviewed-by-name">{{ selectedCheckpoint.reviewedByName }}</code>
            </span>
            <span v-if="selectedCheckpoint.archiveSha256">
              archiveSha: <code>{{ formatShortSha(selectedCheckpoint.archiveSha256, 8) }}</code>
            </span>
          </div>

          <div v-if="archiveStatus" class="status-note" role="status" data-testid="archive-download-status">
            <div>{{ archiveStatus }}</div>
            <div v-if="archiveMeta" class="archive-meta-row">
              <span>filename: <code data-testid="archive-download-filename">{{ archiveMeta.filename }}</code></span>
              <span>
                sha256: <code data-testid="archive-download-sha256">{{ archiveMeta.sha256 ?? "unavailable" }}</code>
              </span>
            </div>
          </div>
          <p v-if="archiveError" class="error-note" role="alert" data-testid="archive-download-error">
            {{ archiveError }}
          </p>

          <div
            v-if="selectedGateFailed"
            class="gate-failed-banner"
            role="alert"
            data-testid="gate-failed-warning"
          >
            <strong>未通过三集合门禁（gatePassed = false）：</strong>
            当前记录虽位于待人工裁决队列（<code>status: {{ selectedCheckpoint.status }}</code>），但未通过三集合门禁；
            建议优先驳回（Reject）。如需强制批准，须勾选风险确认并填写覆写理由。
          </div>

          <div class="detail-block">
            <div class="detail-title">{{ selectedDetail?.title ?? "快照详情" }}</div>
            <p class="diff-summary">{{ selectedDetail?.diffSummary ?? "暂无 Diff 摘要说明。" }}</p>
            <div v-if="selectedDetail?.changedFiles?.length" class="file-tags">
              <code v-for="file in selectedDetail.changedFiles" :key="file" class="file-tag">{{ file }}</code>
            </div>
            <div class="evidence-title">因果证据摘要</div>
            <ul class="evidence-list">
              <li v-for="(ev, idx) in selectedDetail?.causalEvidence ?? []" :key="idx">{{ ev }}</li>
            </ul>
            <div v-if="selectedCheckpoint.reviewNote" class="existing-review-note">
              <strong>已有审阅备注：</strong>{{ selectedCheckpoint.reviewNote }}
            </div>
          </div>

          <div v-if="selectedInspection" class="inspection-preview-block" data-testid="inspection-preview-panel">
            <div class="evidence-title">
              在线只读预览（CheckpointInspectionResponse）
              <span v-if="selectedInspection.integritySha256" class="panel-note mono">
                · integrity: {{ formatShortSha(selectedInspection.integritySha256, 8) }}
              </span>
            </div>
            <div
              v-if="selectedInspection.truncated"
              class="truncated-banner"
              role="alert"
              data-testid="inspection-truncated-warning"
            >
              <strong>预览内容已截断（truncated = true）：</strong>
              <span>{{ (selectedInspection.truncationReasons ?? []).join("；") || "超出在线预览上限，请下载归档包查看完整内容。" }}</span>
            </div>
            <div class="inspection-grid">
              <div class="inspection-section">
                <div class="inspection-label">manifest</div>
                <pre class="inspection-pre" data-testid="inspection-manifest">{{ selectedManifestJson }}</pre>
              </div>
              <div class="inspection-section">
                <div class="inspection-label">evalReport</div>
                <pre class="inspection-pre" data-testid="inspection-eval-report">{{ selectedEvalReportJson }}</pre>
              </div>
            </div>
            <div v-if="selectedRunDiagnostics || selectedEvalDiagnostics" class="sdk-diagnostics-box" data-testid="sdk-diagnostics-panel">
              <div class="inspection-label">演进诊断摘要（@tidaltolabs/agent-state 解析器）</div>
              <div class="diagnostics-kv" data-testid="sdk-token-breakdown">
                <span>promptTokens: <code>{{ formatTokenCount(selectedTokenBreakdown.promptTokens) }}</code></span>
                <span>completionTokens: <code>{{ formatTokenCount(selectedTokenBreakdown.completionTokens) }}</code></span>
                <span>cachedTokens: <code>{{ formatTokenCount(selectedTokenBreakdown.cachedTokens) }}</code></span>
                <span>reasoningTokens: <code>{{ formatTokenCount(selectedTokenBreakdown.reasoningTokens) }}</code></span>
              </div>
              <div v-if="selectedReplayStats" class="diagnostics-kv" data-testid="sdk-replay-stats">
                <span>回放命中: <code>{{ formatTokenCount(selectedReplayStats.hits) }}/{{ formatTokenCount(selectedReplayTotalCalls) }}</code></span>
                <span>hitRate: <code>{{ formatRateLabel(selectedReplayStats.hitRate) }}</code></span>
                <span>offlineOnly: <code>{{ String(selectedReplayStats.offlineOnly ?? "unknown") }}</code></span>
                <span v-if="selectedReplayStats.fixtureSha256">fixtureSha: <code>{{ formatShortSha(selectedReplayStats.fixtureSha256, 8) }}</code></span>
              </div>
              <div v-if="selectedRunDiagnostics && selectedRunDiagnostics.failures.length > 0" class="diagnostics-kv">
                <span>聚合失败码: <code>{{ selectedRunDiagnostics.failures.map((f) => `${f.code}×${f.count}`).join(", ") }}</code></span>
              </div>
              <ul v-if="selectedThreeSetRows.length > 0" class="diag-row-list" data-testid="sdk-three-set-rows">
                <li v-for="(row, idx) in selectedThreeSetRows" :key="`${row.kind}-${row.setName}-${idx}`" class="diag-row-item">
                  <span class="mono">[{{ row.setName }}]</span>
                  <template v-if="row.kind === 'failure_breakdown'">
                    <code>{{ row.code }}</code> × {{ row.count }}
                  </template>
                  <template v-else>
                    <code>{{ row.caseId ?? "unknown" }}</code>
                    <span>({{ row.passed === false ? "未通过" : row.passed === true ? "通过" : "未评分" }})</span>
                    <span v-if="row.reason">{{ row.reason }}</span>
                  </template>
                </li>
              </ul>
            </div>
            <div v-if="selectedInspection.evidenceMarkdown" class="inspection-section">
              <div class="inspection-label">evidenceMarkdown</div>
              <pre class="inspection-pre" data-testid="inspection-evidence-md">{{ selectedInspection.evidenceMarkdown }}</pre>
            </div>
            <div v-if="selectedInspection.patches?.length" class="inspection-section">
              <div class="inspection-label">patches（{{ selectedInspection.patches.length }}）</div>
              <div
                v-for="patch in selectedInspection.patches"
                :key="patch.path"
                class="patch-card"
                data-testid="inspection-patch-item"
              >
                <div class="patch-head mono">
                  <strong>{{ patch.path }}</strong>
                  <span v-if="typeof patch.size === 'number'" class="panel-note">{{ patch.size }} B</span>
                  <span v-if="patch.truncated" class="panel-note">已截断</span>
                </div>
                <pre class="inspection-pre">{{ patch.content }}</pre>
              </div>
            </div>
            <div v-if="selectedInspection.surfaceFiles?.length" class="inspection-section">
              <div class="inspection-label">surfaceFiles（{{ selectedInspection.surfaceFiles.length }}）</div>
              <div
                v-for="file in selectedInspection.surfaceFiles"
                :key="file.path"
                class="patch-card"
                data-testid="inspection-surface-file-item"
              >
                <div class="patch-head mono">
                  <strong>{{ file.path }}</strong>
                  <span class="panel-note">{{ file.size }} B</span>
                </div>
                <pre class="inspection-pre">{{ file.content }}</pre>
              </div>
            </div>
            <div v-if="selectedInspection.surfaceDiff" class="inspection-section">
              <div class="inspection-label">surfaceDiff</div>
              <div class="patch-head mono" data-testid="inspection-surface-diff-meta">
                <span class="panel-note">
                  {{ selectedInspection.surfaceDiff.hasParent ? "vs parent" : "initial snapshot" }}
                </span>
                <span class="panel-note">+{{ selectedInspection.surfaceDiff.added.length }}</span>
                <span class="panel-note">-{{ selectedInspection.surfaceDiff.removed.length }}</span>
                <span class="panel-note">~{{ selectedInspection.surfaceDiff.changed.length }}</span>
              </div>
              <pre
                class="inspection-pre"
                data-testid="inspection-surface-diff"
              >{{ selectedInspection.surfaceDiff.unifiedDiff || "（无 unifiedDiff 变更）" }}</pre>
            </div>
          </div>

          <form class="review-form" novalidate @submit.prevent="handleSubmitReview">
            <fieldset class="decision-fieldset">
              <legend>人工裁决（Approve / Reject）</legend>
              <label class="radio-label" :class="{ 'radio-label-warn': selectedGateFailed }">
                <input
                  v-model="reviewDecision"
                  type="radio"
                  name="review-decision"
                  value="approve"
                  data-testid="review-radio-approve"
                />
                <span>
                  Approve（批准推进）
                  <strong v-if="selectedGateFailed" class="gate-inline-warn">（高风险：未过门禁）</strong>
                </span>
              </label>
              <label class="radio-label">
                <input
                  v-model="reviewDecision"
                  type="radio"
                  name="review-decision"
                  value="reject"
                  data-testid="review-radio-reject"
                />
                Reject（驳回并必填理由）
              </label>
            </fieldset>

            <label
              v-if="reviewDecision === 'approve'"
              class="target-status-row"
              data-testid="review-target-status-wrap"
            >
              <span>审批目标状态（<code>targetStatus</code>）：</span>
              <select
                v-model="approveTargetStatus"
                class="target-status-select"
                data-testid="review-target-status-select"
              >
                <option value="approved">approved（已审阅通过待激活/冷更新）</option>
                <option value="canary">canary（进入灰度发布）</option>
                <option value="active">active（直接线上激活）</option>
              </select>
            </label>

            <label
              v-if="reviewDecision === 'approve' && selectedGateFailed"
              class="override-confirm-box"
              data-testid="review-gate-override-wrap"
            >
              <input
                v-model="overrideGateConfirm"
                type="checkbox"
                data-testid="review-gate-override-checkbox"
              />
              <span>
                我已知晓 <code>{{ selectedCheckpoint.checkpointId }}</code> 未通过三集合门禁（gatePassed = false），仍确认强制批准放行。
              </span>
            </label>

            <label class="reason-label" for="checkpoint-review-reason">
              审阅 / 驳回理由
              <span v-if="reviewDecision === 'reject'" class="required-mark">*（驳回必填）</span>
              <span v-else-if="selectedGateFailed" class="required-mark">*（门禁覆写必填）</span>
            </label>
            <textarea
              id="checkpoint-review-reason"
              v-model="reviewReason"
              class="reason-textarea"
              rows="3"
              :aria-required="requiresReason"
              placeholder="请填写审批依据或驳回原因，提交后将回流模拟跨代经验库 R..."
              data-testid="review-reason-input"
            />

            <p v-if="reviewError" class="error-note" role="alert" data-testid="review-validation-error">
              {{ reviewError }}
            </p>

            <div class="form-actions">
              <button
                type="submit"
                class="submit-btn"
                :class="{
                  danger: reviewDecision === 'reject',
                  'warning-override': reviewDecision === 'approve' && selectedGateFailed,
                }"
                :aria-disabled="reviewDecision === 'approve' && selectedGateFailed && !overrideGateConfirm ? 'true' : undefined"
                data-testid="review-submit-btn"
              >
                {{
                  reviewDecision === "reject"
                    ? "提交驳回（写入经验库 R）"
                    : selectedGateFailed
                      ? "强制批准（门禁未通过）"
                      : "提交批准"
                }}
              </button>
            </div>
          </form>

          <div v-if="experienceNotice" class="experience-notice" role="status" data-testid="experience-bank-notice">
            {{ experienceNotice }}
          </div>

          <div
            v-if="lastReviewRequest"
            class="last-review-block"
            data-testid="last-review-payload"
          >
            <div class="evidence-title">最近提交的审阅契约载荷</div>
            <pre class="inspection-pre">{{ JSON.stringify({ request: lastReviewRequest, response: lastReviewResponse }, null, 2) }}</pre>
          </div>

          <div class="experience-list-block">
            <div class="evidence-title">模拟跨代经验库 R（{{ experienceBank.length }} 条）</div>
            <ul class="experience-list">
              <li v-for="entry in experienceBank" :key="entry.id" class="experience-item">
                <span class="exp-badge" :data-decision="entry.decision">{{ entry.decision }}</span>
                <span class="mono">{{ entry.checkpointId }}</span>
                <span class="exp-note">{{ entry.note }}</span>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>

    <footer class="compat-note">
      SDK 接入说明：本视图已直接复用 <code>@tidaltolabs/agent-client</code> 的
      <code>CheckpointAdminClient</code>（演示自定义非 WHATWG <code>EvolveAdminTransport</code> 响应适配）与
      <code>@tidaltolabs/agent-state</code> 的 <code>normalizeCheckpointSeriesState</code>、
      <code>buildConvergenceSeriesLines</code>、<code>detectOverfitWarnings</code>、<code>formatShortSha</code>
      及 5 个演进诊断解析器，已清除本地重复协议与状态副本。
    </footer>
  </div>
</template>

<style scoped>
.observability-root {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.kpi-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}
.kpi-card {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 10px 12px;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.kpi-label {
  font-size: 11px;
  color: #64748b;
}
.kpi-value {
  font-size: 16px;
  color: #0f172a;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.dashboard-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
@media (max-width: 920px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}
.dashboard-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.panel-card {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 14px;
  background: #fff;
}
.panel-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.panel-header h3 {
  margin: 0;
  font-size: 14px;
  color: #0f172a;
}
.panel-note {
  font-size: 11px;
  color: #64748b;
}
.timeline-list,
.lineage-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.timeline-btn,
.lineage-btn {
  width: 100%;
  text-align: left;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f8fafc;
  padding: 9px 10px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #0f172a;
}
.timeline-btn:focus-visible,
.lineage-btn:focus-visible,
.filter-chip:focus-visible,
.target-status-select:focus-visible,
.download-btn:focus-visible,
.submit-btn:focus-visible,
.reason-textarea:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
.timeline-item.selected .timeline-btn,
.lineage-btn.selected {
  border-color: #2563eb;
  background: #eff6ff;
}
.timeline-top,
.lineage-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.lineage-badges {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.status-filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.filter-chip {
  padding: 2px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
  font-size: 11px;
}
.filter-chip.active {
  border-color: #2563eb;
  background: #dbeafe;
  color: #1e40af;
  font-weight: 600;
}
.empty-filter-note {
  margin: 4px 0 0;
}
.overfit-pill {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: #ffedd5;
  border: 1px solid #fdba74;
  color: #c2410c;
}
.record-meta-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 11px;
  color: #334155;
}
.archive-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 4px;
  font-size: 11px;
  color: #064e3b;
}
.inspection-preview-block {
  border-top: 1px solid #e2e8f0;
  padding-top: 10px;
  margin-bottom: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.truncated-banner {
  padding: 7px 9px;
  border: 1px solid #fbbf24;
  border-radius: 8px;
  background: #fffbeb;
  color: #92400e;
  font-size: 12px;
  line-height: 1.45;
}
.inspection-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px;
}
.sdk-diagnostics-box {
  padding: 8px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.diagnostics-kv {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: #334155;
}
.diag-row-list {
  margin: 0;
  padding-left: 16px;
  font-size: 11px;
  color: #334155;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.diag-row-item {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.inspection-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.inspection-label {
  font-size: 11px;
  font-weight: 600;
  color: #475569;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.inspection-pre {
  margin: 0;
  padding: 7px 8px;
  border-radius: 6px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  font-size: 11px;
  line-height: 1.45;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: #0f172a;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 140px;
  overflow: auto;
}
.patch-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.patch-head {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: #1e293b;
}
.target-status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #1e293b;
}
.target-status-select {
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 12px;
  background: #fff;
  color: #0f172a;
}
.last-review-block {
  margin-top: 10px;
  border-top: 1px solid #e2e8f0;
  padding-top: 8px;
}
.gate-pill-failed {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: #fee2e2;
  border: 1px solid #fca5a5;
  color: #b91c1c;
}
.gate-failed-banner {
  margin: 0 0 10px;
  padding: 8px 10px;
  border: 1px solid #fca5a5;
  border-radius: 8px;
  background: #fef2f2;
  color: #991b1b;
  font-size: 12px;
  line-height: 1.5;
}
.radio-label-warn {
  color: #9a3412;
}
.gate-inline-warn {
  color: #b91c1c;
  font-size: 11px;
}
.override-confirm-box {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 7px 9px;
  border: 1px solid #fdba74;
  border-radius: 8px;
  background: #fff7ed;
  color: #9a3412;
  font-size: 12px;
  line-height: 1.45;
  cursor: pointer;
}
.timeline-meta,
.timeline-scores,
.lineage-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: #475569;
}
.stage-pill,
.status-pill,
.exp-badge {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: #e2e8f0;
  color: #334155;
}
.stage-pill[data-stage="promoted"],
.status-pill[data-status="active"],
.exp-badge[data-decision="approve"] {
  background: #dcfce7;
  color: #166534;
}
.status-pill[data-status="approved"] {
  background: #dbeafe;
  color: #1d4ed8;
}
.stage-pill[data-stage="awaiting_review"],
.status-pill[data-status="canary"],
.status-pill[data-status="eval_passed"] {
  background: #fef3c7;
  color: #92400e;
}
.stage-pill[data-stage="budget_exceeded"],
.stage-pill[data-stage="failed"],
.status-pill[data-status="rejected"],
.exp-badge[data-decision="reject"] {
  background: #fee2e2;
  color: #b91c1c;
}
.download-btn {
  padding: 5px 10px;
  border: 1px solid #059669;
  border-radius: 6px;
  background: #ecfdf5;
  color: #047857;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
}
.download-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.status-note {
  margin: 0 0 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #ecfdf5;
  color: #065f46;
  font-size: 12px;
}
.error-note {
  margin: 6px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
}
.detail-block {
  border-top: 1px solid #e2e8f0;
  padding-top: 10px;
  margin-bottom: 12px;
  font-size: 12px;
}
.detail-title {
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 4px;
}
.diff-summary {
  margin: 0 0 8px;
  color: #334155;
  line-height: 1.5;
}
.file-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.file-tag {
  padding: 2px 6px;
  border-radius: 4px;
  background: #f1f5f9;
  color: #334155;
  font-size: 11px;
}
.evidence-title {
  font-weight: 600;
  color: #1e293b;
  margin-bottom: 4px;
  font-size: 12px;
}
.evidence-list {
  margin: 0 0 8px;
  padding-left: 18px;
  color: #334155;
  line-height: 1.5;
}
.existing-review-note {
  padding: 6px 8px;
  border-radius: 6px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #334155;
}
.review-form {
  border-top: 1px solid #e2e8f0;
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.decision-fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
}
.decision-fieldset legend {
  font-size: 11px;
  font-weight: 600;
  color: #475569;
  padding: 0 4px;
}
.radio-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}
.reason-label {
  font-size: 12px;
  font-weight: 600;
  color: #1e293b;
}
.required-mark {
  color: #dc2626;
  font-weight: 600;
}
.reason-textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px 10px;
  font-family: inherit;
  font-size: 12px;
  resize: vertical;
}
.form-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 4px;
}
.submit-btn {
  padding: 7px 14px;
  border: none;
  border-radius: 8px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
}
.submit-btn.danger {
  background: #dc2626;
}
.submit-btn.warning-override {
  background: #c2410c;
  border: 1px solid #9a3412;
}
.experience-notice {
  margin-top: 10px;
  padding: 8px 10px;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
  background: #eff6ff;
  color: #1e3a8a;
  font-size: 12px;
}
.experience-list-block {
  margin-top: 10px;
  border-top: 1px solid #e2e8f0;
  padding-top: 8px;
}
.experience-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.experience-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 11px;
  color: #334155;
  padding: 5px 8px;
  border-radius: 6px;
  background: #f8fafc;
}
.exp-note {
  color: #475569;
}
.compat-note {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px dashed #cbd5e1;
  background: #f8fafc;
  color: #475569;
  font-size: 11px;
}
</style>
