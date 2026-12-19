<script setup lang="ts">
import type {
  ChartArtifactView,
  CustomArtifactView,
  EvidenceTableView,
} from "@tidaltolabs/agent-state";
import { validateMermaidSource } from "@tidaltolabs/markdown-mermaid";
import {
  parseInlineTokens,
  parseRichStreamSegments,
  type InlineToken,
  type RichStreamSegment,
  type TableStreamSegment,
} from "@tidaltolabs/markdown-stream";
import { exportTableData, exportTableSegment } from "@tidaltolabs/table-export";
import { computed } from "vue";
import { sanitizeSafeUrl } from "../utils/htmlSanitizer.js";

const props = withDefaults(
  defineProps<{
    content: string;
    isStreaming: boolean;
    chartsById: Readonly<Record<string, ChartArtifactView>>;
    evidenceTables: readonly EvidenceTableView[];
    customArtifactsById?: Readonly<Record<string, CustomArtifactView>>;
  }>(),
  {
    customArtifactsById: () => ({}),
  }
);

const segments = computed<RichStreamSegment[]>(() => {
  if (!props.content) return [];
  return parseRichStreamSegments(props.content, {
    isStreaming: props.isStreaming,
    extractTables: true,
  });
});

function getChartForSegment(seg: RichStreamSegment): ChartArtifactView | null {
  if (seg.type !== "anchor" || seg.anchorKind !== "chart") return null;
  return seg.targetId ? (props.chartsById[seg.targetId] ?? null) : null;
}

function getArtifactForSegment(seg: RichStreamSegment): CustomArtifactView | null {
  if (seg.type !== "anchor" || seg.anchorKind !== "artifact") return null;
  return seg.targetId ? (props.customArtifactsById[seg.targetId] ?? null) : null;
}

function getKpiItems(art: CustomArtifactView | null): Array<Record<string, unknown>> {
  if (!art || !Array.isArray(art.data.items)) return [];
  return art.data.items.filter(
    (it): it is Record<string, unknown> => Boolean(it && typeof it === "object")
  );
}

function getMermaidCheck(code: string | null | undefined) {
  if (!code) return null;
  return validateMermaidSource(code);
}

/** 兼容读取 Mermaid 图表源码：优先 `diagramCode`，回退 `option.code`。 */
function getChartMermaidCode(chart: ChartArtifactView | null): string | null {
  if (!chart) return null;
  if (typeof chart.diagramCode === "string" && chart.diagramCode.trim()) {
    return chart.diagramCode;
  }
  if (chart.chartType === "mermaid" && typeof chart.option.code === "string" && chart.option.code.trim()) {
    return chart.option.code;
  }
  return null;
}

/** 读取图表主题标识（优先顶层 `echartsTheme`，依次回退 `theme`、`metadata.echartsTheme`、`metadata.theme`）。 */
function getChartTheme(chart: ChartArtifactView | null): string | null {
  if (!chart) return null;
  const candidates = [
    chart.echartsTheme,
    chart.theme,
    chart.metadata?.echartsTheme,
    chart.metadata?.theme,
  ];
  for (const raw of candidates) {
    if (typeof raw === "string" && raw.trim()) return raw.trim();
  }
  return null;
}

function toRowCells(tbl: EvidenceTableView, row: unknown): unknown[] {
  if (Array.isArray(row)) {
    return row;
  }
  if (row && typeof row === "object") {
    const record = row as Record<string, unknown>;
    return tbl.columns.map((col) => record[col] ?? "");
  }
  return [row];
}

/** 安全读取证据表元信息中的作用域展示名（优先 `metadata.scopeName`，回退 `metadata.scopeCode`）。 */
function getTableScopeLabel(tbl: EvidenceTableView): string | null {
  const meta = tbl.metadata;
  if (!meta) return null;
  const scopeName = typeof meta.scopeName === "string" ? meta.scopeName.trim() : "";
  if (scopeName) return scopeName;
  const scopeCode = typeof meta.scopeCode === "string" ? meta.scopeCode.trim() : "";
  return scopeCode || null;
}

/** 复核行内链接地址安全性，拒绝危险协议。 */
function isSafeHref(href: string | null | undefined): boolean {
  return Boolean(href && sanitizeSafeUrl(href, "link"));
}

function getSafeHref(href: string | null | undefined): string {
  return sanitizeSafeUrl(href ?? "", "link");
}

function handleExportTable(tbl: EvidenceTableView, format: "csv" | "xlsx"): void {
  const rowsAsArrays = tbl.rows.map((r) => toRowCells(tbl, r));
  exportTableData({
    format,
    filename: tbl.title || tbl.tableId,
    sheetName: getTableScopeLabel(tbl) ?? "证据明细",
    headers: [...tbl.columns],
    rows: rowsAsArrays,
  });
}

function handleExportStreamTable(seg: TableStreamSegment, format: "csv" | "xlsx"): void {
  exportTableSegment(
    { headers: seg.headers, rows: seg.rows },
    { format, filename: "stream-table", sheetName: "数据明细", download: true },
  );
}

function renderInlineTokens(source: string): InlineToken[] {
  return parseInlineTokens(source);
}
</script>

<template>
  <section class="markdown-view" data-testid="streaming-markdown">
    <template v-for="seg in segments" :key="seg.key">
      <div
        v-if="seg.type === 'anchor' && seg.anchorKind === 'chart'"
        class="chart-card"
        :data-chart-id="seg.targetId"
        :data-echarts-theme="getChartTheme(getChartForSegment(seg)) ?? undefined"
      >
        <div class="chart-title">
          图表证据：{{ getChartForSegment(seg)?.title ?? `[[chart:${seg.targetId}]]` }}
          <span v-if="getChartTheme(getChartForSegment(seg))" class="scope-tag" data-testid="chart-theme-badge">
            主题：{{ getChartTheme(getChartForSegment(seg)) }}
          </span>
        </div>
        <div v-if="getChartMermaidCode(getChartForSegment(seg))" class="mermaid-preview" data-testid="mermaid-preview">
          <small>
            Mermaid 校验：{{ getMermaidCheck(getChartMermaidCode(getChartForSegment(seg)))?.ok ? "通过" : "异常" }}
          </small>
          <pre class="chart-option">{{ getChartMermaidCode(getChartForSegment(seg)) }}</pre>
        </div>
        <pre v-else-if="getChartForSegment(seg)" class="chart-option">{{
          JSON.stringify(getChartForSegment(seg)?.option, null, 2)
        }}</pre>
      </div>

      <div
        v-else-if="seg.type === 'anchor' && seg.anchorKind === 'artifact'"
        class="artifact-card"
        data-testid="custom-artifact-card"
        :data-artifact-id="seg.targetId"
      >
        <div class="artifact-header">
          <span class="artifact-title">
            {{ getArtifactForSegment(seg)?.title || `自定义交付物 ${seg.targetId}` }}
          </span>
          <span class="artifact-type-badge">
            {{ getArtifactForSegment(seg)?.artifactType ?? seg.artifactType ?? "custom" }}
          </span>
        </div>
        <div v-if="getKpiItems(getArtifactForSegment(seg)).length > 0" class="kpi-grid">
          <div
            v-for="(item, kIdx) in getKpiItems(getArtifactForSegment(seg))"
            :key="kIdx"
            class="kpi-cell"
          >
            <div class="kpi-label">{{ item.label }}</div>
            <div class="kpi-value">{{ item.value }}</div>
            <small v-if="item.trend" class="kpi-trend">{{ item.trend }}</small>
          </div>
        </div>
        <pre v-else-if="getArtifactForSegment(seg)" class="chart-option">{{
          JSON.stringify(getArtifactForSegment(seg)?.data, null, 2)
        }}</pre>
      </div>

      <div v-else-if="seg.type === 'mermaid'" class="chart-card" data-testid="mermaid-preview">
        <div class="chart-title">
          Mermaid 校验：{{ getMermaidCheck(seg.code)?.ok ? "通过" : "异常" }}
        </div>
        <pre class="chart-option">{{ seg.code }}</pre>
      </div>

      <div
        v-else-if="seg.type === 'echarts'"
        class="chart-card"
        :data-echarts-theme="typeof seg.meta?.flags?.theme === 'string' ? seg.meta.flags.theme : undefined"
      >
        <div class="chart-title">
          ECharts 配置围栏
          <span v-if="typeof seg.meta?.flags?.theme === 'string'" class="scope-tag" data-testid="chart-theme-badge">
            主题：{{ seg.meta.flags.theme }}
          </span>
        </div>
        <pre class="chart-option">{{ seg.code }}</pre>
      </div>

      <div v-else-if="seg.type === 'table'" class="evidence-table">
        <div class="tbl-actions" style="margin-bottom: 6px; justify-content: flex-end">
          <button type="button" class="exp-btn" @click="handleExportStreamTable(seg, 'csv')">
            导出 CSV
          </button>
          <button type="button" class="exp-btn" @click="handleExportStreamTable(seg, 'xlsx')">
            导出 XLSX
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th v-for="(header, hIdx) in seg.headers" :key="hIdx">{{ header }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, rIdx) in seg.rows" :key="rIdx">
              <td v-for="(cell, cIdx) in row" :key="cIdx">{{ cell }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-else-if="seg.type === 'custom_fence'" class="md-block">
        <pre class="md-text">{{ seg.code }}</pre>
      </div>

      <div v-else-if="seg.type === 'markdown'" class="md-block">
        <div class="md-text">
          <template v-for="(tok, tIdx) in renderInlineTokens(seg.renderSource)" :key="tIdx">
            <strong v-if="tok.type === 'bold'">{{ tok.text }}</strong>
            <em v-else-if="tok.type === 'italic'">{{ tok.text }}</em>
            <code v-else-if="tok.type === 'code'">{{ tok.text }}</code>
            <del v-else-if="tok.type === 'strike'">{{ tok.text }}</del>
            <a
              v-else-if="tok.type === 'link' && isSafeHref(tok.href)"
              :href="getSafeHref(tok.href)"
              target="_blank"
              rel="noopener noreferrer"
            >{{ tok.text }}</a>
            <template v-else>{{ tok.text }}</template>
          </template>
        </div>
      </div>
    </template>

    <div v-for="tbl in evidenceTables" :key="tbl.tableId" class="evidence-table" data-testid="evidence-table">
      <div class="tbl-header">
        <div class="tbl-title">
          {{ tbl.title }}（共 {{ tbl.totalRows }} 行）
          <span v-if="getTableScopeLabel(tbl)" class="scope-tag">
            {{ getTableScopeLabel(tbl) }}
          </span>
        </div>
        <div class="tbl-actions">
          <button type="button" class="exp-btn" data-testid="export-csv-btn" @click="handleExportTable(tbl, 'csv')">
            导出 CSV
          </button>
          <button type="button" class="exp-btn" data-testid="export-xlsx-btn" @click="handleExportTable(tbl, 'xlsx')">
            导出 XLSX
          </button>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th v-for="col in tbl.columns" :key="col">{{ col }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rIdx) in tbl.rows" :key="rIdx">
            <td v-for="(cell, cIdx) in toRowCells(tbl, row)" :key="cIdx">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.markdown-view {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.md-text {
  white-space: pre-wrap;
  line-height: 1.65;
  font-size: 14px;
  color: #0f172a;
}
.chart-card {
  border: 1px solid #bfdbfe;
  background: #eff6ff;
  border-radius: 8px;
  padding: 10px 12px;
}
.chart-title {
  font-weight: 600;
  font-size: 13px;
  color: #1e40af;
  margin-bottom: 6px;
}
.artifact-card {
  border: 1px solid #c7d2fe;
  background: #eef2ff;
  border-radius: 8px;
  padding: 10px 12px;
}
.artifact-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.artifact-title {
  font-weight: 600;
  font-size: 13px;
  color: #3730a3;
}
.artifact-type-badge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #e0e7ff;
  color: #4338ca;
}
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 8px;
}
.kpi-cell {
  background: #fff;
  border: 1px solid #e0e7ff;
  border-radius: 6px;
  padding: 8px 10px;
}
.kpi-label {
  font-size: 11px;
  color: #64748b;
}
.kpi-value {
  font-size: 16px;
  font-weight: 700;
  color: #1e1b4b;
}
.kpi-trend {
  font-size: 11px;
  color: #059669;
}
.chart-option {
  margin: 0;
  font-size: 12px;
  color: #1e293b;
  overflow-x: auto;
}
.evidence-table {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 10px 12px;
  background: #fff;
}
.tbl-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.tbl-title {
  font-weight: 600;
  font-size: 13px;
}
.scope-tag {
  margin-left: 6px;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #e0f2fe;
  color: #0369a1;
}
.tbl-actions {
  display: flex;
  gap: 6px;
}
.exp-btn {
  padding: 3px 8px;
  font-size: 11px;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  background: #f8fafc;
  cursor: pointer;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
th,
td {
  border: 1px solid #e2e8f0;
  padding: 6px 8px;
  text-align: left;
}
th {
  background: #f8fafc;
}
</style>
