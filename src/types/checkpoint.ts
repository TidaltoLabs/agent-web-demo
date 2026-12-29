/**
 * Checkpoint 与演进可观测薄类型定义与轻量纯函数工具。
 *
 * 说明：
 * - 本文件字段名与语义严格对齐 `agent-web-core` `v1.3.0-rc.2`（`checkpoint-types.ts`、`checkpoint-series.ts`）
 *   以及 `M44a` 溯源字段（`runtimeKey`、`checkpointId`、`checkpointSha`）；
 * - 待依赖升级对齐后，可直接切换为从 `@tidaltolabs/agent-client` 与 `@tidaltolabs/agent-state`
 *   导入对应类型与 `normalizeCheckpointSeriesState` / `buildConvergenceSeriesLines`。
 */

/** Checkpoint 版本生命周期状态（对齐 A12 §四参考模型，7 态）。 */
export type CheckpointStatus =
  | "draft"
  | "eval_passed"
  | "approved"
  | "canary"
  | "active"
  | "rejected"
  | "archived";

/** Checkpoint 版本来源：人工创建或 Harness² 离线演进产出。 */
export type CheckpointOrigin = "manual" | "harness2_evolve";

/** 三集评测得分摘要（未评分项严格保持 `null`，禁止伪造为 `0`）。 */
export interface CheckpointEvalSummary {
  readonly diagScore?: number | null;
  readonly regressionScore?: number | null;
  readonly holdoutScore?: number | null;
  readonly toolErrorRate?: number | null;
  readonly avgSteps?: number | null;
  readonly promptChars?: number | null;
  readonly gatePassed?: boolean | null;
  readonly [key: string]: unknown;
}

/** 不可变 Checkpoint 版本记录（字段名对齐 `agent-web-core` `CheckpointRecord`）。 */
export interface CheckpointRecord {
  readonly runtimeKey: string;
  readonly tenantScope?: string;
  readonly checkpointId: string;
  readonly parentId?: string | null;
  readonly appVersion: string;
  readonly appBaseCommit: string;
  readonly minCodeVersion?: string | null;
  readonly contentSha256: string;
  readonly status: CheckpointStatus;
  readonly origin: CheckpointOrigin;
  readonly evolveRunId?: string | null;
  readonly evalSummary?: CheckpointEvalSummary | null;
  readonly archiveUri?: string | null;
  readonly archiveSha256?: string | null;
  readonly reviewNote?: string | null;
  readonly reviewedBy?: string | null;
  readonly reviewedByName?: string | null;
  readonly reviewedAt?: string | null;
  readonly createdAt?: string | null;
  readonly [key: string]: unknown;
}

/** 单个 Checkpoint 详情响应体（严格对齐 FastAPI `CheckpointDetailResponse` 嵌套结构）。 */
export interface CheckpointDetailResponse {
  readonly record: CheckpointRecord;
  readonly archiveAvailable: boolean;
  readonly archiveSha256?: string | null;
  readonly surfaceFileCount: number;
  readonly patchCount: number;
  readonly [key: string]: unknown;
}

/** Checkpoint 检查接口返回的补丁条目（对齐 FastAPI `evolve_admin_handlers`）。 */
export interface CheckpointInspectionPatch {
  readonly path: string;
  readonly content: string;
  readonly size?: number;
  readonly truncated?: boolean;
  readonly [key: string]: unknown;
}

/** Checkpoint 检查接口返回的表面文件条目（对齐 FastAPI `evolve_admin_handlers`）。 */
export interface CheckpointInspectionSurfaceFile {
  readonly path: string;
  readonly content: string;
  readonly size: number;
  readonly [key: string]: unknown;
}

/** Checkpoint 检查接口返回的表面差异对象（对齐 FastAPI `_build_surface_diff`）。 */
export interface CheckpointInspectionSurfaceDiff {
  readonly hasParent: boolean;
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly string[];
  readonly unifiedDiff: string;
  readonly [key: string]: unknown;
}

/** Checkpoint 内容审阅检查响应体（脱敏预览，含截断标记与完整性摘要）。 */
export interface CheckpointInspectionResponse {
  readonly checkpointId: string;
  readonly runtimeKey: string;
  readonly manifest?: Readonly<Record<string, unknown>> | null;
  readonly evalReport?: Readonly<Record<string, unknown>> | null;
  readonly evidenceMarkdown?: string | null;
  readonly patches?: readonly CheckpointInspectionPatch[];
  readonly surfaceFiles?: readonly CheckpointInspectionSurfaceFile[];
  readonly surfaceDiff?: CheckpointInspectionSurfaceDiff | null;
  readonly truncated?: boolean;
  readonly truncationReasons?: readonly string[];
  readonly integritySha256?: string | null;
  readonly [key: string]: unknown;
}

/** Checkpoint 归档包下载元信息结果（含解析后的文件名与 SHA-256 校验头）。 */
export interface CheckpointArchiveDownloadResult {
  readonly blob: Blob;
  readonly filename: string | null;
  readonly sha256: string | null;
}

/** Checkpoint 人工审阅决策动作。 */
export type CheckpointReviewDecision = "approve" | "reject";

/** Checkpoint 人工审阅提交请求体（字段名对齐 `agent-web-core` `CheckpointReviewRequest`）。 */
export interface CheckpointReviewRequest {
  readonly decision: CheckpointReviewDecision;
  /** 审批或驳回说明；驳回时本样板强制校验非空，门禁覆写时亦需填写原因以便回流跨代经验库 R。 */
  readonly reason?: string;
  readonly runtimeKey?: string;
  readonly tenantScope?: string;
  /** 审批通过后的目标状态（默认由后端置为 `"approved"`）。 */
  readonly targetStatus?: "approved" | "canary" | "active";
  /** 当评测门禁未通过时是否显式人工覆写放行（须配合 `reason` 与管理权限）。 */
  readonly forceOverride?: boolean;
  readonly reviewedBy?: string;
  readonly reviewedByName?: string;
}

/** Checkpoint 人工审阅响应体（字段名对齐 `agent-web-core` `CheckpointReviewResponse`）。 */
export interface CheckpointReviewResponse {
  readonly checkpointId: string;
  readonly status: CheckpointStatus;
  readonly decision: CheckpointReviewDecision;
  readonly archiveSha256?: string | null;
  readonly reviewNote?: string | null;
  readonly reviewedBy?: string | null;
  readonly reviewedByName?: string | null;
  readonly reviewedAt?: string | null;
  readonly [key: string]: unknown;
}

/** 灰度路由规则项（与 `agent-web-core` `CanaryRoutingRule` 及后端 Pydantic 模型 1:1 对齐）。 */
export interface CanaryRoutingRule {
  readonly checkpointId: string;
  readonly percentage?: number;
  readonly allowUsers?: readonly string[];
  readonly allowRoles?: readonly string[];
  /** 按扩展上下文属性键值对匹配灰度流量（任一键值命中允许列表即匹配）。 */
  readonly allowAttributes?: Readonly<Record<string, readonly string[]>>;
  readonly superadminOnly?: boolean;
  readonly [key: string]: unknown;
}

/** 运行时 Checkpoint 路由与灰度指针策略（字段名对齐 M46b `RuntimeRoutingPolicy`）。 */
export interface RuntimeRoutingPolicy {
  readonly runtimeKey: string;
  readonly tenantScope?: string;
  readonly activeCheckpointId: string;
  readonly canaryRules?: readonly CanaryRoutingRule[];
  readonly updatedBy?: string | null;
  readonly updatedAt?: string | null;
}

/** Harness² 演进任务生命周期阶段（对齐 A12 §四与 M46b）。 */
export type EvolveRunStage =
  | "collecting"
  | "diagnosing"
  | "probing"
  | "composing"
  | "eval_gating"
  | "awaiting_review"
  | "promoted"
  | "rejected"
  | "budget_exceeded"
  | "failed";

/** Harness² 演进任务可观测记录（未评分项严格保持 `null`）。 */
export interface EvolveRunRecord {
  readonly evolveRunId: string;
  readonly runtimeKey: string;
  readonly tenantScope?: string;
  readonly appVersion: string;
  readonly appBaseCommit?: string | null;
  readonly triggerSource?: string | null;
  readonly stage: EvolveRunStage;
  readonly baseCheckpointId?: string | null;
  readonly resultCheckpointId?: string | null;
  readonly datasetSha256?: string | null;
  readonly diagScore?: number | null;
  readonly regressionScore?: number | null;
  readonly holdoutScore?: number | null;
  readonly toolErrorRate?: number | null;
  readonly avgSteps?: number | null;
  readonly promptChars?: number | null;
  readonly tokensUsed?: number;
  readonly costUsd?: number;
  readonly errorMessage?: string | null;
  readonly startedAt?: string | null;
  readonly finishedAt?: string | null;
}

/** 单个演进运行点在三线收敛曲线中的归一化表示（严格对齐 `agent-web-core` `checkpoint-series.ts`）。 */
export interface CheckpointConvergencePoint {
  readonly index: number;
  readonly evolveRunId: string;
  readonly label: string;
  readonly stage: EvolveRunStage | string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly baseCheckpointId: string | null;
  readonly resultCheckpointId: string | null;
  readonly diagScore: number | null;
  readonly regressionScore: number | null;
  readonly holdoutScore: number | null;
  readonly toolErrorRate: number | null;
  readonly avgSteps: number | null;
  readonly promptChars: number | null;
  readonly tokensUsed: number;
  readonly costUsd: number;
}

/** 单个数值指标在演进序列上的统计摘要（仅基于非 `null` 有效样本计算）。 */
export interface ConvergenceMetricSummary {
  readonly count: number;
  readonly latest: number | null;
  readonly min: number | null;
  readonly max: number | null;
  readonly delta: number | null;
}

/** Checkpoint 演进序列与三线收敛摘要状态（字段名对齐 M46b `CheckpointSeriesState`）。 */
export interface CheckpointSeriesState {
  readonly runtimeKey: string | null;
  readonly appVersion: string | null;
  readonly points: readonly CheckpointConvergencePoint[];
  readonly summary: {
    readonly diagScore: ConvergenceMetricSummary;
    readonly regressionScore: ConvergenceMetricSummary;
    readonly holdoutScore: ConvergenceMetricSummary;
    readonly toolErrorRate: ConvergenceMetricSummary;
    readonly avgSteps: ConvergenceMetricSummary;
    readonly promptChars: ConvergenceMetricSummary;
    readonly totalTokensUsed: number;
    readonly totalCostUsd: number;
  };
}

/** 供图表层直接消费的三线折线数据（严格保留 `null` 断点）。 */
export interface ConvergenceSeriesLines {
  readonly labels: readonly string[];
  readonly diagScore: readonly (number | null)[];
  readonly regressionScore: readonly (number | null)[];
  readonly holdoutScore: readonly (number | null)[];
  readonly gradedCounts: {
    readonly diagScore: number;
    readonly regressionScore: number;
    readonly holdoutScore: number;
  };
}

/** 超管调试栏实测目标选项。 */
export type SuperAdminTargetSlot = "active" | "canary";

/** 供顶部调试栏与工作台徽章共享的当前实测版本摘要（包含 `checkpointSha` 短指纹）。 */
export interface ActiveCheckpointTargetSummary {
  readonly slot: SuperAdminTargetSlot;
  readonly runtimeKey: string;
  readonly checkpointId: string;
  readonly checkpointSha: string;
  readonly status: CheckpointStatus;
}

/** Checkpoint 血缘审查附属信息（Diff 摘要与因果证据条目，演示视图模型）。 */
export interface CheckpointInspectionDetail {
  readonly checkpointId: string;
  readonly title: string;
  readonly diffSummary: string;
  readonly changedFiles: readonly string[];
  readonly causalEvidence: readonly string[];
}

/** 模拟跨代经验库 R 条目。 */
export interface ExperienceBankEntry {
  readonly id: string;
  readonly checkpointId: string;
  readonly decision: CheckpointReviewDecision;
  readonly note: string;
  readonly recordedAt: string;
  readonly recordedBy: string;
}

/** 单点过拟合风险告警结果。 */
export interface OverfitWarningItem {
  readonly index: number;
  readonly label: string;
  readonly evolveRunId: string;
  readonly diagScore: number;
  readonly holdoutScore: number;
  readonly gap: number;
  readonly reason: string;
}

/** SVG 分段折线结果（在 `null` 断点处强制断开，绝不补 `0`）。 */
export interface SegmentedSvgSeriesResult {
  readonly pathD: string;
  readonly segments: ReadonlyArray<ReadonlyArray<{ index: number; value: number; x: number; y: number }>>;
  readonly validPoints: ReadonlyArray<{ index: number; value: number; x: number; y: number }>;
  readonly nullIndices: readonly number[];
}

/** 默认过拟合判定阈值：`diagScore - holdoutScore >= 0.15` 时高亮警示（对齐 `agent-web-core` `checkpoint-series.ts`）。 */
export const DEFAULT_OVERFIT_GAP_THRESHOLD = 0.15;

/**
 * 严格将候选值转换为有限数字或 `null`：
 * - `null`、`undefined`、空字符串、`NaN`、`Infinity` 一律返回 `null`，绝不伪造为 `0`；
 * - 合法数字 `0` 或十进制数字字符串（如 `"0.8500"`）精确还原。
 */
export function toNullableFiniteScore(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * 提取 `checkpointSha` / `contentSha256` 短指纹（默认 8 位小写十六进制）。
 */
export function formatShortSha(sha: string | null | undefined, length = 8): string {
  if (!sha) return "unknown";
  const cleaned = sha.trim().replace(/^sha256:/i, "");
  if (!cleaned) return "unknown";
  return cleaned.slice(0, Math.max(4, length));
}

/**
 * 格式化分数显示文本：`null` 显式输出 `"未评分"`，其余保留指定小数位。
 */
export function formatScoreLabel(score: number | null | undefined, digits = 3): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return "未评分";
  }
  return score.toFixed(digits);
}

/**
 * 计算单条指标序列的非 `null` 统计摘要。
 */
function summarizeMetric(values: readonly (number | null)[]): ConvergenceMetricSummary {
  let count = 0;
  let first: number | null = null;
  let latest: number | null = null;
  let min: number | null = null;
  let max: number | null = null;

  for (const val of values) {
    if (val === null || !Number.isFinite(val)) {
      continue;
    }
    count += 1;
    if (first === null) first = val;
    latest = val;
    if (min === null || val < min) min = val;
    if (max === null || val > max) max = val;
  }

  return {
    count,
    latest,
    min,
    max,
    delta: count >= 2 && first !== null && latest !== null ? latest - first : null,
  };
}

function toTimestampMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * 纯函数：将 `EvolveRunRecord[]` 归一化为 `CheckpointSeriesState`。
 * 严格保留未评分项为 `null`，默认按 `startedAt` 升序排列。
 */
export function normalizeCheckpointSeriesState(
  runs: readonly EvolveRunRecord[],
  options: { runtimeKey?: string; appVersion?: string; sortByTime?: boolean } = {}
): CheckpointSeriesState {
  const sortByTime = options.sortByTime ?? true;
  const filtered = runs
    .map((run, originIndex) => ({ run, originIndex, ts: toTimestampMs(run.startedAt) }))
    .filter(({ run }) => {
      if (options.runtimeKey && run.runtimeKey !== options.runtimeKey) return false;
      if (options.appVersion && run.appVersion !== options.appVersion) return false;
      return true;
    });

  if (sortByTime) {
    filtered.sort((a, b) => {
      if (a.ts !== null && b.ts !== null && a.ts !== b.ts) return a.ts - b.ts;
      if (a.ts !== null && b.ts === null) return -1;
      if (a.ts === null && b.ts !== null) return 1;
      return a.originIndex - b.originIndex;
    });
  }

  const points: CheckpointConvergencePoint[] = filtered.map(({ run }, index) => {
    const promptChars = toNullableFiniteScore(run.promptChars);
    const tokensRaw = toNullableFiniteScore(run.tokensUsed);
    const costRaw = toNullableFiniteScore(run.costUsd);
    return {
      index,
      evolveRunId: run.evolveRunId,
      label: run.resultCheckpointId || run.evolveRunId || `#${index + 1}`,
      stage: run.stage,
      startedAt: run.startedAt ?? null,
      finishedAt: run.finishedAt ?? null,
      baseCheckpointId: run.baseCheckpointId ?? null,
      resultCheckpointId: run.resultCheckpointId ?? null,
      diagScore: toNullableFiniteScore(run.diagScore),
      regressionScore: toNullableFiniteScore(run.regressionScore),
      holdoutScore: toNullableFiniteScore(run.holdoutScore),
      toolErrorRate: toNullableFiniteScore(run.toolErrorRate),
      avgSteps: toNullableFiniteScore(run.avgSteps),
      promptChars: promptChars !== null ? Math.round(promptChars) : null,
      tokensUsed: tokensRaw !== null && tokensRaw >= 0 ? Math.round(tokensRaw) : 0,
      costUsd: costRaw !== null && costRaw >= 0 ? costRaw : 0,
    };
  });

  const diagSummary = summarizeMetric(points.map((p) => p.diagScore));
  const regSummary = summarizeMetric(points.map((p) => p.regressionScore));
  const holdoutSummary = summarizeMetric(points.map((p) => p.holdoutScore));
  const toolErrSummary = summarizeMetric(points.map((p) => p.toolErrorRate));
  const avgStepsSummary = summarizeMetric(points.map((p) => p.avgSteps));
  const promptCharsSummary = summarizeMetric(points.map((p) => p.promptChars));

  let totalTokensUsed = 0;
  let totalCostUsd = 0;
  for (const pt of points) {
    totalTokensUsed += pt.tokensUsed;
    totalCostUsd += pt.costUsd;
  }

  return {
    runtimeKey: options.runtimeKey ?? filtered[0]?.run.runtimeKey ?? null,
    appVersion: options.appVersion ?? filtered[0]?.run.appVersion ?? null,
    points,
    summary: {
      diagScore: diagSummary,
      regressionScore: regSummary,
      holdoutScore: holdoutSummary,
      toolErrorRate: toolErrSummary,
      avgSteps: avgStepsSummary,
      promptChars: promptCharsSummary,
      totalTokensUsed,
      totalCostUsd,
    },
  };
}

/**
 * 提取供轻量 SVG 三线图渲染的折线序列（严格保留 `null` 断点）。
 */
export function buildConvergenceSeriesLines(series: CheckpointSeriesState): ConvergenceSeriesLines {
  return {
    labels: series.points.map((p) => p.label),
    diagScore: series.points.map((p) => p.diagScore),
    regressionScore: series.points.map((p) => p.regressionScore),
    holdoutScore: series.points.map((p) => p.holdoutScore),
    gradedCounts: {
      diagScore: series.summary.diagScore.count,
      regressionScore: series.summary.regressionScore.count,
      holdoutScore: series.summary.holdoutScore.count,
    },
  };
}

/**
 * 将包含 `null` 断点的指标序列构建为多段 SVG `path`：
 * 遇到 `null` 时立即断开当前线段，绝不连线伪造也不映射为 `0`。
 */
export function buildSegmentedSvgPaths(
  values: readonly (number | null)[],
  getX: (index: number) => number,
  getY: (value: number) => number
): SegmentedSvgSeriesResult {
  const segments: Array<Array<{ index: number; value: number; x: number; y: number }>> = [];
  const validPoints: Array<{ index: number; value: number; x: number; y: number }> = [];
  const nullIndices: number[] = [];
  let current: Array<{ index: number; value: number; x: number; y: number }> = [];

  for (let i = 0; i < values.length; i += 1) {
    const val = values[i];
    if (val === null || val === undefined || !Number.isFinite(val)) {
      nullIndices.push(i);
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    const pt = { index: i, value: val, x: getX(i), y: getY(val) };
    current.push(pt);
    validPoints.push(pt);
  }

  if (current.length > 0) {
    segments.push(current);
  }

  // 仅对连续 >= 2 个有效点生成线段路径；孤立单点由 SVG circle 圆点标记
  const pathParts = segments
    .filter((seg) => seg.length >= 2)
    .map((seg) =>
      seg
        .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
        .join(" ")
    );

  return {
    pathD: pathParts.join(" "),
    segments,
    validPoints,
    nullIndices,
  };
}

/**
 * 检测三线收敛序列中的过拟合警示点：
 * - 当 `diagScore` 与 `holdoutScore` 均已评分且 `diagScore - holdoutScore >= threshold` 时触发告警。
 */
export function detectOverfitWarnings(
  series: CheckpointSeriesState,
  threshold = DEFAULT_OVERFIT_GAP_THRESHOLD
): OverfitWarningItem[] {
  const warnings: OverfitWarningItem[] = [];
  for (const pt of series.points) {
    if (pt.diagScore === null || pt.holdoutScore === null) {
      continue;
    }
    const gap = pt.diagScore - pt.holdoutScore;
    if (gap >= threshold) {
      warnings.push({
        index: pt.index,
        label: pt.label,
        evolveRunId: pt.evolveRunId,
        diagScore: pt.diagScore,
        holdoutScore: pt.holdoutScore,
        gap,
        reason: `诊断集 (${pt.diagScore.toFixed(3)}) 高出留出集 (${pt.holdoutScore.toFixed(3)}) 达 +${gap.toFixed(3)}，疑似过拟合`,
      });
    }
  }
  return warnings;
}

/** 将 UTF-8 字符串编码为字节数组。 */
function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** 写入 ASCII 字符串至 tar 头部指定偏移。 */
function writeTarString(target: Uint8Array, offset: number, length: number, value: string): void {
  const encoded = encodeUtf8(value);
  const copyLen = Math.min(encoded.length, length);
  for (let i = 0; i < copyLen; i += 1) {
    target[offset + i] = encoded[i] ?? 0;
  }
}

/** 写入八进制数值至 tar 头部指定偏移。 */
function writeTarOctal(target: Uint8Array, offset: number, length: number, value: number): void {
  const oct = Math.max(0, Math.floor(value)).toString(8);
  const padded = oct.padStart(length - 1, "0") + "\0";
  writeTarString(target, offset, length, padded);
}

/**
 * 构建最小合规 POSIX ustar tar 归档字节流（零外部依赖）。
 */
function buildUstarTarBytes(files: ReadonlyArray<{ name: string; content: string }>): Uint8Array {
  const blocks: Uint8Array[] = [];

  for (const file of files) {
    const data = encodeUtf8(file.content);
    const header = new Uint8Array(512);
    writeTarString(header, 0, 100, file.name);
    writeTarOctal(header, 100, 8, 0o644);
    writeTarOctal(header, 108, 8, 0);
    writeTarOctal(header, 116, 8, 0);
    writeTarOctal(header, 124, 12, data.length);
    writeTarOctal(header, 136, 12, Math.floor(Date.now() / 1000));
    // checksum 字段在计算期间填 8 个空格
    writeTarString(header, 148, 8, "        ");
    header[156] = 0x30; // '0' 普通文件
    writeTarString(header, 257, 6, "ustar\0");
    writeTarString(header, 263, 2, "00");

    let checksum = 0;
    for (let i = 0; i < header.length; i += 1) {
      checksum += header[i] ?? 0;
    }
    const chksumStr = checksum.toString(8).padStart(6, "0") + "\0 ";
    writeTarString(header, 148, 8, chksumStr);

    blocks.push(header);
    blocks.push(data);
    const remainder = data.length % 512;
    if (remainder !== 0) {
      blocks.push(new Uint8Array(512 - remainder));
    }
  }

  // tar 规范结束标志：两个 512 字节全零块
  blocks.push(new Uint8Array(1024));

  const totalSize = blocks.reduce((acc, chunk) => acc + chunk.length, 0);
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const chunk of blocks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

/**
 * 计算字节数组的 SHA-256 十六进制摘要（优先使用 Web Crypto `subtle.digest`）。
 */
async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 为指定 Checkpoint 生成真实可下载的 `.tar.gz` 归档包，并返回对齐
 * `CheckpointArchiveDownloadResult` 的元数据（`blob`、`filename`、`sha256`）。
 * 优先使用浏览器/Node 22 原生 `CompressionStream("gzip")` 输出标准 gzip 流；
 * 若运行环境不支持该 API，则回退为 ustar tar 字节并保持 `application/gzip` 类型以便交互验证。
 */
export async function buildCheckpointArchiveBlob(
  record: CheckpointRecord,
  detail: CheckpointInspectionDetail | undefined
): Promise<CheckpointArchiveDownloadResult & { filename: string; compressed: boolean }> {
  const shortSha = formatShortSha(record.contentSha256, 8);
  const filename = `${record.checkpointId}-${shortSha}.tar.gz`;
  const manifest = {
    schemaVersion: "1.3.0-demo",
    runtimeKey: record.runtimeKey,
    tenantScope: record.tenantScope ?? "default",
    checkpointId: record.checkpointId,
    parentId: record.parentId ?? null,
    appVersion: record.appVersion,
    appBaseCommit: record.appBaseCommit,
    checkpointSha: shortSha,
    contentSha256: record.contentSha256,
    status: record.status,
    origin: record.origin,
    evolveRunId: record.evolveRunId ?? null,
    exportedAt: new Date().toISOString(),
  };

  const tarBytes = buildUstarTarBytes([
    {
      name: `${record.checkpointId}/manifest.json`,
      content: JSON.stringify(manifest, null, 2) + "\n",
    },
    {
      name: `${record.checkpointId}/eval_summary.json`,
      content: JSON.stringify(record.evalSummary ?? {}, null, 2) + "\n",
    },
    {
      name: `${record.checkpointId}/diff_summary.txt`,
      content: `${detail?.title ?? record.checkpointId}\n\n${detail?.diffSummary ?? "暂无 Diff 摘要"}\n`,
    },
    {
      name: `${record.checkpointId}/causal_evidence.json`,
      content: JSON.stringify(detail?.causalEvidence ?? [], null, 2) + "\n",
    },
  ]);

  if (typeof CompressionStream === "function") {
    try {
      const cs = new CompressionStream("gzip");
      const writer = cs.writable.getWriter();
      const copy = new Uint8Array(tarBytes.byteLength);
      copy.set(tarBytes);
      await writer.write(copy);
      await writer.close();
      const compressedBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      const sha256 = (await computeSha256Hex(compressedBytes)) ?? record.archiveSha256 ?? null;
      return {
        blob: new Blob([compressedBytes], { type: "application/gzip" }),
        filename,
        sha256,
        compressed: true,
      };
    } catch {
      // 环境受限时降级返回原始 tar 字节
    }
  }

  const rawBytes = tarBytes.slice();
  const sha256 = (await computeSha256Hex(rawBytes)) ?? record.archiveSha256 ?? null;
  return {
    blob: new Blob([rawBytes], { type: "application/gzip" }),
    filename,
    sha256,
    compressed: false,
  };
}
