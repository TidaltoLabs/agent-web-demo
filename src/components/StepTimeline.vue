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
          <span class="status-pill" :data-status="step.status">{{ statusLabelMap[step.status] ?? step.status }}</span>
          <span v-if="step.latencyMs !== undefined" class="latency">{{ step.latencyMs }}ms</span>
          <span>{{ step.expanded ? "▾" : "▸" }}</span>
        </span>
      </button>

      <div v-show="step.expanded" class="step-detail">
        <p v-if="step.summary" class="step-summary">{{ step.summary }}</p>
        <div v-if="step.subagentSteps.length > 0" class="subagent-list">
          <div class="subagent-caption">嵌套 Subagent 步骤（Depth=1）：</div>
          <div v-for="sub in step.subagentSteps" :key="sub.stepId" class="subagent-row">
            <span class="status-pill" :data-status="sub.status">{{ statusLabelMap[sub.status] ?? sub.status }}</span>
            <span class="sub-agent-name">[{{ sub.subagentTitle }}]</span>
            <span class="sub-title">{{ sub.title }}</span>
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
