<script setup lang="ts">
import {
  CHECKPOINT_INSPECTION_DETAILS,
  DEMO_APP_VERSION,
  DEMO_RUNTIME_KEY,
  INITIAL_CHECKPOINT_RECORDS,
  INITIAL_EVOLVE_RUNS,
  INITIAL_EXPERIENCE_BANK,
  INITIAL_ROUTING_POLICY,
} from "../mock/checkpointMockData.js";
import type {
  ActiveCheckpointTargetSummary,
  CheckpointRecord,
  CheckpointReviewDecision,
  EvolveRunRecord,
  ExperienceBankEntry,
  RuntimeRoutingPolicy,
  SuperAdminTargetSlot,
} from "../types/checkpoint.js";
import {
  buildCheckpointArchiveBlob,
  formatScoreLabel,
  formatShortSha,
  normalizeCheckpointSeriesState,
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
const selectedRunId = ref<string | null>(null);
const reviewDecision = ref<CheckpointReviewDecision>("reject");
const reviewReason = ref<string>("");
const reviewError = ref<string | null>(null);
const overrideGateConfirm = ref<boolean>(false);
const experienceNotice = ref<string | null>(null);
const archiveDownloading = ref<boolean>(false);
const archiveStatus = ref<string | null>(null);
const archiveError = ref<string | null>(null);

/** 按 `evolveRunId` 建立演进记录索引，用于视图侧反查 `triggerSource`。 */
const evolveRunById = computed<ReadonlyMap<string, EvolveRunRecord>>(() => {
  const map = new Map<string, EvolveRunRecord>();
  for (const run of evolveRuns.value) {
    map.set(run.evolveRunId, run);
  }
  return map;
});

/** 从原始演进记录反查触发源，避免在 `CheckpointConvergencePoint` 中冗余携带该字段。 */
function getRunTriggerSource(evolveRunId: string): string {
  return evolveRunById.value.get(evolveRunId)?.triggerSource ?? "unknown";
}

/** 判断指定 Checkpoint 是否显式未通过三集合门禁（`gatePassed === false`）。 */
function isGateFailed(record: CheckpointRecord | null | undefined): boolean {
  return record?.evalSummary?.gatePassed === false;
}

const seriesState = computed(() =>
  normalizeCheckpointSeriesState(evolveRuns.value, {
    runtimeKey: DEMO_RUNTIME_KEY,
    appVersion: DEMO_APP_VERSION,
  })
);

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

const requiresReason = computed<boolean>(
  () => reviewDecision.value === "reject" || (reviewDecision.value === "approve" && selectedGateFailed.value)
);

watch([selectedCheckpointId, reviewDecision], () => {
  overrideGateConfirm.value = false;
  reviewError.value = null;
});

const selectedDetail = computed(() => {
  const id = selectedCheckpoint.value?.checkpointId;
  if (!id) return undefined;
  return CHECKPOINT_INSPECTION_DETAILS[id];
});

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
  archiveError.value = null;
}

/** 状态中文标签映射。 */
function statusLabel(status: CheckpointRecord["status"]): string {
  const map: Record<CheckpointRecord["status"], string> = {
    draft: "草稿",
    eval_passed: "评测通过待审",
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
 * 提交 Approve / Reject 人工裁决表单：
 * - 当选择 `reject` 时，强制要求填写非空驳回理由；
 * - 成功后原地更新模拟 Checkpoint 状态与路由指针，并写入模拟跨代经验库 R 提示。
 */
function handleSubmitReview(): void {
  const target = selectedCheckpoint.value;
  if (!target) return;

  const trimmedReason = reviewReason.value.trim();
  if (reviewDecision.value === "reject" && !trimmedReason) {
    reviewError.value = "驳回（Reject）必须填写驳回理由，以便沉淀至跨代经验库 R。";
    return;
  }
  if (reviewDecision.value === "approve" && isGateFailed(target)) {
    if (!overrideGateConfirm.value || !trimmedReason) {
      reviewError.value =
        "该版本未通过三集合门禁（gatePassed = false）：为防误批，请先勾选风险确认并填写强制批准理由。";
      return;
    }
  }

  reviewError.value = null;
  const nowIso = new Date().toISOString();
  const nextNote =
    trimmedReason ||
    `人工审批通过（${target.checkpointId}），允许进入下一发布阶段。`;

  let nextStatus: CheckpointRecord["status"] = target.status;
  if (reviewDecision.value === "reject") {
    nextStatus = "rejected";
  } else if (target.status === "eval_passed" || target.status === "draft") {
    nextStatus = "canary";
    routingPolicy.value = {
      ...routingPolicy.value,
      canaryRules: [
        {
          checkpointId: target.checkpointId,
          percentage: 15,
          allowRoles: ["super_admin"],
        },
      ],
      updatedBy: "super.admin",
      updatedAt: nowIso,
    };
  } else if (target.status === "canary") {
    nextStatus = "active";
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
      updatedBy: "super.admin",
      updatedAt: nowIso,
    };
    localTarget.value = "active";
    emit("update:selectedTarget", "active");
  }

  checkpoints.value = checkpoints.value.map((item) =>
    item.checkpointId === target.checkpointId
      ? {
          ...item,
          status: nextStatus,
          reviewNote: nextNote,
          reviewedBy: "super.admin",
          reviewedAt: nowIso,
        }
      : item
  );

  const entry: ExperienceBankEntry = {
    id: `exp_${Date.now()}`,
    checkpointId: target.checkpointId,
    decision: reviewDecision.value,
    note: nextNote,
    recordedAt: nowIso,
    recordedBy: "super.admin",
  };
  experienceBank.value = [entry, ...experienceBank.value];
  experienceNotice.value =
    reviewDecision.value === "reject"
      ? `已驳回 ${target.checkpointId}：驳回理由已写入模拟跨代经验库 R（共 ${experienceBank.value.length} 条）。`
      : `已批准 ${target.checkpointId}（状态更新为 ${nextStatus}）：裁决记录已同步至模拟跨代经验库 R（共 ${experienceBank.value.length} 条）。`;
  reviewReason.value = "";
  overrideGateConfirm.value = false;
}

/** 一键打包并触发浏览器真 Blob 下载（`.tar.gz` 归档示范）。 */
async function handleDownloadArchive(): Promise<void> {
  const target = selectedCheckpoint.value;
  if (!target || archiveDownloading.value) return;

  archiveDownloading.value = true;
  archiveError.value = null;
  archiveStatus.value = null;
  try {
    const { blob, filename, compressed } = await buildCheckpointArchiveBlob(
      target,
      CHECKPOINT_INSPECTION_DETAILS[target.checkpointId]
    );
    triggerBlobDownload(blob, filename);
    const modeLabel = compressed ? "gzip 压缩" : "ustar tar 回退";
    archiveStatus.value = `已触发下载：${filename}（${blob.size} B · ${modeLabel}）`;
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
            <span class="panel-note">共 {{ checkpoints.length }} 个不可变快照</span>
          </div>
          <ul class="lineage-list">
            <li v-for="item in checkpoints" :key="item.checkpointId" class="lineage-item">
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
                  <span>parentId: <code>{{ item.parentId ?? "root" }}</code></span>
                  <span>origin: {{ originLabel(item.origin) }}</span>
                  <span>sha: <code>{{ formatShortSha(item.contentSha256, 8) }}</code></span>
                </div>
              </button>
            </li>
          </ul>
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

          <p v-if="archiveStatus" class="status-note" role="status" data-testid="archive-download-status">
            {{ archiveStatus }}
          </p>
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
      契约说明：当前视图使用薄类型接口对齐 <code>agent-web-core</code> <code>M46b</code> 精确字段名
      （<code>CheckpointSeriesState</code>、<code>CheckpointRecord</code>、<code>EvolveRunRecord</code>、<code>RuntimeRoutingPolicy</code>），
      零新增重型图表或后台依赖；待 <code>v1.3.0</code> 发版后可直接切换为从 <code>@tidaltolabs/agent-client</code> /
      <code>@tidaltolabs/agent-state</code> 直引。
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
  align-items: center;
  gap: 6px;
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
