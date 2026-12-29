<script setup lang="ts">
import type { CheckpointSeriesState } from "../types/checkpoint.js";
import {
  DEFAULT_OVERFIT_GAP_THRESHOLD,
  buildConvergenceSeriesLines,
  buildSegmentedSvgPaths,
  detectOverfitWarnings,
  formatScoreLabel,
} from "../types/checkpoint.js";
import { computed, ref } from "vue";

const props = withDefaults(
  defineProps<{
    series: CheckpointSeriesState;
    overfitThreshold?: number;
    selectedRunId?: string | null;
  }>(),
  {
    overfitThreshold: DEFAULT_OVERFIT_GAP_THRESHOLD,
    selectedRunId: null,
  }
);

const emit = defineEmits<{
  selectRun: [evolveRunId: string];
}>();

const SVG_WIDTH = 680;
const SVG_HEIGHT = 260;
const PADDING = { top: 24, right: 28, bottom: 48, left: 48 };
const PLOT_W = SVG_WIDTH - PADDING.left - PADDING.right;
const PLOT_H = SVG_HEIGHT - PADDING.top - PADDING.bottom;
const Y_TICKS = [0, 0.25, 0.5, 0.75, 1.0];

const hoveredIndex = ref<number | null>(null);
const localSelectedRunId = ref<string | null>(props.selectedRunId);

function handlePointClick(evolveRunId: string): void {
  localSelectedRunId.value = evolveRunId;
  emit("selectRun", evolveRunId);
}

const lines = computed(() => buildConvergenceSeriesLines(props.series));
const overfitWarnings = computed(() => detectOverfitWarnings(props.series, props.overfitThreshold));
const overfitIndexSet = computed(() => new Set(overfitWarnings.value.map((w) => w.index)));

/** 计算第 `i` 个演进点在 SVG 中的横坐标。 */
function getX(index: number): number {
  const total = props.series.points.length;
  if (total <= 1) {
    return PADDING.left + PLOT_W / 2;
  }
  return PADDING.left + (index / (total - 1)) * PLOT_W;
}

/** 计算归一化分数（0~1）在 SVG 中的纵坐标。 */
function getY(score: number): number {
  const clamped = Math.max(0, Math.min(1, score));
  return PADDING.top + (1 - clamped) * PLOT_H;
}

const diagSvg = computed(() => buildSegmentedSvgPaths(lines.value.diagScore, getX, getY));
const regressionSvg = computed(() => buildSegmentedSvgPaths(lines.value.regressionScore, getX, getY));
const holdoutSvg = computed(() => buildSegmentedSvgPaths(lines.value.holdoutScore, getX, getY));

/** 任一核心线存在 `null` 的索引集合，用于渲染“未评分断点”警示带。 */
const nullGapIndices = computed(() => {
  const indices = new Set<number>([
    ...diagSvg.value.nullIndices,
    ...regressionSvg.value.nullIndices,
    ...holdoutSvg.value.nullIndices,
  ]);
  return Array.from(indices).sort((a, b) => a - b);
});

const activeInspectIndex = computed<number | null>(() => {
  if (hoveredIndex.value !== null) {
    return hoveredIndex.value;
  }
  const effectiveRunId = props.selectedRunId ?? localSelectedRunId.value;
  if (effectiveRunId) {
    const idx = props.series.points.findIndex((p) => p.evolveRunId === effectiveRunId);
    return idx >= 0 ? idx : null;
  }
  return props.series.points.length > 0 ? props.series.points.length - 1 : null;
});

const activeInspectPoint = computed(() => {
  if (activeInspectIndex.value === null) return null;
  return props.series.points[activeInspectIndex.value] ?? null;
});
</script>

<template>
  <section class="chart-card" aria-label="三线收敛曲线" data-testid="convergence-chart-card">
    <div class="chart-header">
      <div>
        <h3>三线收敛曲线（严格区分 null 未评分断点）</h3>
        <small class="chart-subtitle">
          诊断集已评 {{ lines.gradedCounts.diagScore }}/{{ series.points.length }}
          · 回归集已评 {{ lines.gradedCounts.regressionScore }}/{{ series.points.length }}
          · 留出集已评 {{ lines.gradedCounts.holdoutScore }}/{{ series.points.length }}
        </small>
      </div>
      <div class="legend" role="list" aria-label="曲线图例">
        <span class="legend-item" role="listitem">
          <i class="swatch swatch-diag" aria-hidden="true" />diagScore 诊断集
        </span>
        <span class="legend-item" role="listitem">
          <i class="swatch swatch-reg" aria-hidden="true" />regressionScore 回归集
        </span>
        <span class="legend-item" role="listitem">
          <i class="swatch swatch-holdout" aria-hidden="true" />holdoutScore 留出集
        </span>
        <span class="legend-item" role="listitem">
          <i class="swatch swatch-null" aria-hidden="true" />null 未评分断点
        </span>
      </div>
    </div>

    <div
      v-if="overfitWarnings.length > 0"
      class="overfit-banner"
      role="alert"
      data-testid="overfit-warning-banner"
    >
      <strong>过拟合警示（阈值 ≥ +{{ overfitThreshold.toFixed(2) }}）：</strong>
      <span v-for="warn in overfitWarnings" :key="warn.evolveRunId" class="overfit-item">
        [{{ warn.label }}] {{ warn.reason }}
      </span>
    </div>

    <div class="svg-wrap">
      <svg
        :viewBox="`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`"
        class="convergence-svg"
        role="img"
        aria-label="诊断集、全量回归集与隐藏留出集三线收敛折线图，未评分点以断点留空呈现"
        data-testid="convergence-svg"
      >
        <title>三线收敛曲线</title>
        <desc>展示演进任务诊断集、全量回归集、隐藏留出集得分走势，null 未评分处严格断开不伪造为 0，并高亮过拟合点。</desc>

        <!-- Y 轴网格线与刻度 -->
        <g v-for="tick in Y_TICKS" :key="tick">
          <line
            :x1="PADDING.left"
            :x2="SVG_WIDTH - PADDING.right"
            :y1="getY(tick)"
            :y2="getY(tick)"
            class="grid-line"
          />
          <text
            :x="PADDING.left - 8"
            :y="getY(tick) + 4"
            text-anchor="end"
            class="axis-text"
          >
            {{ tick.toFixed(2) }}
          </text>
        </g>

        <!-- null 未评分断点垂向警示带（绝不落点至 y=0） -->
        <g v-for="gapIdx in nullGapIndices" :key="`gap-${gapIdx}`" data-testid="null-gap-marker">
          <rect
            :x="getX(gapIdx) - 10"
            :y="PADDING.top"
            width="20"
            :height="PLOT_H"
            class="null-gap-band"
          />
          <line
            :x1="getX(gapIdx)"
            :x2="getX(gapIdx)"
            :y1="PADDING.top"
            :y2="PADDING.top + PLOT_H"
            class="null-gap-line"
          />
          <text
            :x="getX(gapIdx)"
            :y="PADDING.top + 14"
            text-anchor="middle"
            class="null-gap-label"
          >
            未评分
          </text>
        </g>

        <!-- 三条分段折线（遇到 null 严格断开） -->
        <path
          v-if="diagSvg.pathD"
          :d="diagSvg.pathD"
          class="series-path path-diag"
          data-testid="series-path-diag"
        />
        <path
          v-if="regressionSvg.pathD"
          :d="regressionSvg.pathD"
          class="series-path path-reg"
          data-testid="series-path-regression"
        />
        <path
          v-if="holdoutSvg.pathD"
          :d="holdoutSvg.pathD"
          class="series-path path-holdout"
          data-testid="series-path-holdout"
        />

        <!-- 过拟合竖线高亮 -->
        <g v-for="warn in overfitWarnings" :key="`of-${warn.index}`" data-testid="overfit-point-marker">
          <line
            :x1="getX(warn.index)"
            :x2="getX(warn.index)"
            :y1="getY(warn.diagScore)"
            :y2="getY(warn.holdoutScore)"
            class="overfit-delta-line"
          />
          <circle
            :cx="getX(warn.index)"
            :cy="getY(warn.holdoutScore)"
            r="9"
            class="overfit-ring"
          />
        </g>

        <!-- 数据圆点（仅绘制非 null 有效分数） -->
        <circle
          v-for="pt in diagSvg.validPoints"
          :key="`diag-pt-${pt.index}`"
          :cx="pt.x"
          :cy="pt.y"
          r="4"
          class="point-dot dot-diag"
          data-testid="point-diag"
        />
        <circle
          v-for="pt in regressionSvg.validPoints"
          :key="`reg-pt-${pt.index}`"
          :cx="pt.x"
          :cy="pt.y"
          r="4"
          class="point-dot dot-reg"
          data-testid="point-regression"
        />
        <circle
          v-for="pt in holdoutSvg.validPoints"
          :key="`hold-pt-${pt.index}`"
          :cx="pt.x"
          :cy="pt.y"
          r="4"
          class="point-dot dot-holdout"
          data-testid="point-holdout"
        />

        <!-- X 轴标签 -->
        <g v-for="pt in series.points" :key="`xlabel-${pt.evolveRunId}`">
          <text
            :x="getX(pt.index)"
            :y="SVG_HEIGHT - 22"
            text-anchor="middle"
            class="axis-text x-label"
            :class="{ 'x-label-overfit': overfitIndexSet.has(pt.index) }"
          >
            {{ pt.label.length > 14 ? pt.label.slice(-8) : pt.label }}
          </text>
          <text
            :x="getX(pt.index)"
            :y="SVG_HEIGHT - 8"
            text-anchor="middle"
            class="axis-subtext"
          >
            #{{ pt.index + 1 }}
          </text>
        </g>
      </svg>
    </div>

    <!-- 键盘可聚焦的点位切换与精确数值读数条 -->
    <div class="point-selector-row" role="group" aria-label="选择演进运行点查看精确指标">
      <button
        v-for="pt in series.points"
        :key="pt.evolveRunId"
        type="button"
        class="point-chip"
        :class="{
          active: activeInspectIndex === pt.index,
          overfit: overfitIndexSet.has(pt.index),
        }"
        :aria-pressed="activeInspectIndex === pt.index"
        :data-testid="`chart-point-btn-${pt.evolveRunId}`"
        @mouseenter="hoveredIndex = pt.index"
        @mouseleave="hoveredIndex = null"
        @focus="hoveredIndex = pt.index"
        @blur="hoveredIndex = null"
        @click="handlePointClick(pt.evolveRunId)"
      >
        #{{ pt.index + 1 }} {{ pt.label }}
      </button>
    </div>

    <div v-if="activeInspectPoint" class="inspect-readout" data-testid="chart-inspect-readout">
      <strong>{{ activeInspectPoint.evolveRunId }}</strong>
      <span>阶段：{{ activeInspectPoint.stage }}</span>
      <span>diag：<code>{{ formatScoreLabel(activeInspectPoint.diagScore) }}</code></span>
      <span>regression：<code>{{ formatScoreLabel(activeInspectPoint.regressionScore) }}</code></span>
      <span>holdout：<code>{{ formatScoreLabel(activeInspectPoint.holdoutScore) }}</code></span>
    </div>
  </section>
</template>

<style scoped>
.chart-card {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 14px;
  background: #fff;
}
.chart-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 10px;
}
.chart-header h3 {
  margin: 0 0 2px;
  font-size: 14px;
  color: #0f172a;
}
.chart-subtitle {
  color: #64748b;
  font-size: 12px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: #334155;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.swatch {
  display: inline-block;
  width: 14px;
  height: 3px;
  border-radius: 2px;
}
.swatch-diag {
  background: #2563eb;
}
.swatch-reg {
  background: #059669;
}
.swatch-holdout {
  background: repeating-linear-gradient(90deg, #d97706 0 5px, transparent 5px 8px);
}
.swatch-null {
  height: 10px;
  width: 10px;
  border: 1px dashed #94a3b8;
  background: #f1f5f9;
}
.overfit-banner {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
  padding: 8px 10px;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
}
.overfit-item {
  font-weight: 500;
}
.svg-wrap {
  width: 100%;
  overflow-x: auto;
}
.convergence-svg {
  display: block;
  width: 100%;
  min-width: 520px;
  height: auto;
}
.grid-line {
  stroke: #e2e8f0;
  stroke-width: 1;
}
.axis-text {
  fill: #475569;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.axis-subtext {
  fill: #94a3b8;
  font-size: 10px;
}
.x-label-overfit {
  fill: #b91c1c;
  font-weight: 700;
}
.null-gap-band {
  fill: #f8fafc;
}
.null-gap-line {
  stroke: #94a3b8;
  stroke-width: 1;
  stroke-dasharray: 4 3;
}
.null-gap-label {
  fill: #64748b;
  font-size: 10px;
}
.series-path {
  fill: none;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.path-diag {
  stroke: #2563eb;
}
.path-reg {
  stroke: #059669;
}
.path-holdout {
  stroke: #d97706;
  stroke-dasharray: 6 3;
}
.point-dot {
  stroke: #fff;
  stroke-width: 1.5;
}
.dot-diag {
  fill: #2563eb;
}
.dot-reg {
  fill: #059669;
}
.dot-holdout {
  fill: #d97706;
}
.overfit-delta-line {
  stroke: #dc2626;
  stroke-width: 2;
  stroke-dasharray: 3 2;
}
.overfit-ring {
  fill: rgba(220, 38, 38, 0.12);
  stroke: #dc2626;
  stroke-width: 1.5;
}
.point-selector-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.point-chip {
  padding: 3px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.point-chip:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
.point-chip.active {
  border-color: #2563eb;
  background: #eff6ff;
  color: #1d4ed8;
  font-weight: 600;
}
.point-chip.overfit {
  border-color: #fca5a5;
  color: #b91c1c;
}
.inspect-readout {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 8px;
  padding: 7px 10px;
  border-radius: 6px;
  background: #f8fafc;
  font-size: 12px;
  color: #1e293b;
}
</style>
