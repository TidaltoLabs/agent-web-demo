<script setup lang="ts">
import type { ChartArtifactView, EvidenceTableView } from "@tidaltolabs/agent-state";
import { validateMermaidSource } from "@tidaltolabs/markdown-mermaid";
import { splitStreamingMarkdown, type StreamSegment } from "@tidaltolabs/markdown-stream";
import { exportTableData } from "@tidaltolabs/table-export";
import { computed } from "vue";

const props = defineProps<{
  content: string;
  isStreaming: boolean;
  chartsById: Record<string, ChartArtifactView>;
  evidenceTables: EvidenceTableView[];
}>();

const segments = computed<StreamSegment[]>(() => {
  if (!props.content) return [];
  return splitStreamingMarkdown(props.content, {
    isStreaming: props.isStreaming,
    extractTables: true,
    anchorMatchers: [
      {
        anchorType: "chart",
        pattern: /^\[\[chart:([A-Za-z0-9_-]+)\]\]$/,
        partialPattern: /^\[\[chart:[A-Za-z0-9_-]*$/,
        extract: (match) => ({ targetId: match[1] ?? "" }),
      },
    ],
  });
});

function getChartForSegment(seg: StreamSegment): ChartArtifactView | null {
  if (seg.type !== "anchor") return null;
  const chartId = seg.targetId;
  return chartId ? (props.chartsById[chartId] ?? null) : null;
}

function getMermaidCheck(code: string | null | undefined) {
  if (!code) return null;
  return validateMermaidSource(code);
}

function handleExportTable(tbl: EvidenceTableView, format: "csv" | "xlsx"): void {
  const rowsAsArrays = tbl.rows.map((r) => (Array.isArray(r) ? r : tbl.columns.map((c) => r[c] ?? "")));
  exportTableData({
    format,
    filename: tbl.title || tbl.tableId,
    sheetName: tbl.scopeName ?? tbl.scopeCode ?? "证据明细",
    headers: tbl.columns,
    rows: rowsAsArrays,
  });
}
</script>

<template>
  <section class="markdown-view" data-testid="streaming-markdown">
    <template v-for="seg in segments" :key="seg.key">
      <div v-if="seg.type === 'anchor'" class="chart-card" :data-chart-id="seg.targetId">
        <div class="chart-title">
          图表证据：{{ getChartForSegment(seg)?.title ?? `[[chart:${seg.targetId}]]` }}
        </div>
        <div v-if="getChartForSegment(seg)?.diagramCode" class="mermaid-preview" data-testid="mermaid-preview">
          <small>
            Mermaid 校验：{{ getMermaidCheck(getChartForSegment(seg)?.diagramCode)?.ok ? "通过" : "异常" }}
          </small>
          <pre class="chart-option">{{ getChartForSegment(seg)?.diagramCode }}</pre>
        </div>
        <pre v-else-if="getChartForSegment(seg)" class="chart-option">{{
          JSON.stringify(getChartForSegment(seg)?.option, null, 2)
        }}</pre>
      </div>
      <div v-else-if="seg.type === 'table'" class="md-block">
        <pre class="md-text">{{ seg.raw }}</pre>
      </div>
      <div v-else class="md-block">
        <div class="md-text">{{ seg.type === "markdown" ? seg.renderSource : seg.raw }}</div>
      </div>
    </template>

    <div v-for="tbl in evidenceTables" :key="tbl.tableId" class="evidence-table" data-testid="evidence-table">
      <div class="tbl-header">
        <div class="tbl-title">
          {{ tbl.title }}（共 {{ tbl.totalRows }} 行）
          <span v-if="tbl.scopeName || tbl.scopeCode" class="scope-tag">
            {{ tbl.scopeName ?? tbl.scopeCode }}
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
            <td v-for="(cell, cIdx) in row" :key="cIdx">{{ cell }}</td>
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
