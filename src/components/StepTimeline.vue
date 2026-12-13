<script setup lang="ts">
import type { StepCardView } from "@tidaltolabs/agent-state";

defineProps<{
  steps: StepCardView[];
}>();

defineEmits<{
  toggleStep: [stepId: string];
  expandAll: [expanded: boolean];
}>();

const statusLabelMap: Record<string, string> = {
  running: "执行中",
  ok: "成功",
  cached: "缓存命中",
  blocked: "已拦截",
  warn: "警告",
  error: "失败",
};
</script>

<template>
  <section v-if="steps.length > 0" class="steps-wrap" data-testid="step-timeline">
    <div class="steps-header">
      <span class="steps-title">执行轨迹（{{ steps.length }} 步）</span>
      <div class="steps-actions">
        <button type="button" class="mini-btn" @click="$emit('expandAll', true)">全部展开</button>
        <button type="button" class="mini-btn" @click="$emit('expandAll', false)">全部收起</button>
      </div>
    </div>

    <div v-for="step in steps" :key="step.stepId" class="step-card" :data-step-id="step.stepId">
      <button type="button" class="step-head" @click="$emit('toggleStep', step.stepId)">
        <span>
          <strong>{{ step.title }}</strong>
          <small class="tool-tag">{{ step.toolName }}</small>
        </span>
        <span class="step-meta">
          <span v-if="step.masked" class="masked-badge" data-testid="step-masked-badge">已脱敏</span>
          <span v-if="step.retries && step.retries.length > 0" class="retry-badge" data-testid="step-retry-badge">
            重试 {{ step.retries.length }} 次
          </span>
          <span class="status-pill" :data-status="step.status">{{ statusLabelMap[step.status] ?? step.status }}</span>
          <span v-if="step.latencyMs !== undefined" class="latency">{{ step.latencyMs }}ms</span>
          <span>{{ step.expanded ? "▾" : "▸" }}</span>
        </span>
      </button>

      <div v-show="step.expanded" class="step-detail">
        <p v-if="step.summary" class="step-summary">{{ step.summary }}</p>
        <div v-if="step.retries && step.retries.length > 0" class="retry-list" data-testid="step-retry-list">
          <div v-for="rt in step.retries" :key="rt.attempt" class="retry-row">
            第 {{ rt.attempt }}/{{ rt.maxAttempts }} 次重试 [{{ rt.reasonCode }}]：{{ rt.reasonText }}
            <span v-if="rt.fixHint" class="retry-hint">（{{ rt.fixHint }}）</span>
          </div>
        </div>
        <div v-if="step.subagentSteps.length > 0" class="subagent-list">
          <div class="subagent-caption">嵌套 Subagent 步骤（Depth=1）：</div>
          <div v-for="sub in step.subagentSteps" :key="sub.stepId" class="subagent-row">
            <span class="status-pill" :data-status="sub.status">{{ statusLabelMap[sub.status] ?? sub.status }}</span>
            <span class="sub-agent-name">[{{ sub.subagentTitle }}]</span>
            <span v-if="sub.toolName" class="tool-tag">{{ sub.toolName }}</span>
            <span class="sub-title">{{ sub.title }}</span>
            <span v-if="sub.latencyMs !== undefined && sub.latencyMs !== null" class="latency">{{ sub.latencyMs }}ms</span>
            <code v-if="sub.argsSummary && Object.keys(sub.argsSummary).length > 0" class="sub-args">{{ JSON.stringify(sub.argsSummary) }}</code>
            <span v-if="sub.summary" class="sub-summary">— {{ sub.summary }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.steps-wrap {
  margin-bottom: 12px;
}
.steps-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.steps-title {
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}
.steps-actions {
  display: flex;
  gap: 6px;
}
.mini-btn {
  font-size: 12px;
  padding: 2px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
}
.step-card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #fff;
  margin-bottom: 6px;
}
.step-head {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: transparent;
  border: none;
  cursor: pointer;
  font-size: 13px;
}
.tool-tag {
  margin-left: 8px;
  color: #64748b;
  font-family: monospace;
}
.step-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.status-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #0f172a;
}
.status-pill[data-status="ok"] {
  background: #dcfce7;
  color: #166534;
}
.status-pill[data-status="running"] {
  background: #dbeafe;
  color: #1d4ed8;
}
.status-pill[data-status="warn"] {
  background: #fef3c7;
  color: #92400e;
}
.masked-badge {
  padding: 1px 6px;
  border-radius: 999px;
  background: #f3e8ff;
  color: #6b21a8;
  font-size: 11px;
}
.retry-badge {
  padding: 1px 6px;
  border-radius: 999px;
  background: #ffedd5;
  color: #9a3412;
  font-size: 11px;
}
.retry-list {
  margin: 6px 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: #fff7ed;
  color: #9a3412;
}
.retry-hint {
  color: #64748b;
}
.sub-args {
  font-size: 11px;
  color: #475569;
  background: #f1f5f9;
  padding: 1px 4px;
  border-radius: 4px;
}
.step-detail {
  padding: 0 12px 10px;
  border-top: 1px dashed #e2e8f0;
  font-size: 12px;
}
.step-summary {
  margin: 8px 0 4px;
  color: #334155;
}
.subagent-list {
  margin-top: 6px;
  padding-left: 10px;
  border-left: 2px solid #93c5fd;
}
.subagent-caption {
  color: #1d4ed8;
  font-weight: 600;
  margin-bottom: 4px;
}
.subagent-row {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 2px 0;
}
</style>
