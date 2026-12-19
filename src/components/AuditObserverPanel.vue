<script setup lang="ts">
import type { ToolAuditRecord, TransitionRecord, TurnAuditRecord, TurnPhase } from "@tidaltolabs/agent-protocol";
import { ref } from "vue";

defineProps<{
  turnAudits: readonly TurnAuditRecord[];
  toolAudits: readonly ToolAuditRecord[];
  currentPhase?: TurnPhase | null;
  transitions?: readonly TransitionRecord[];
}>();

defineEmits<{
  refresh: [];
}>();

const activeTab = ref<"turns" | "tools" | "lt">("turns");
</script>

<template>
  <section class="audit-panel" data-testid="audit-observer-panel">
    <div class="audit-header">
      <strong>可观测双审计台账</strong>
      <button type="button" class="mini-btn" @click="$emit('refresh')">刷新</button>
    </div>

    <div class="audit-tabs">
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'turns' }"
        data-testid="audit-tab-turns"
        @click="activeTab = 'turns'"
      >
        轮次遥测 ({{ turnAudits.length }})
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'tools' }"
        data-testid="audit-tab-tools"
        @click="activeTab = 'tools'"
      >
        工具/越权 ({{ toolAudits.length }})
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'lt' }"
        data-testid="audit-tab-lt"
        @click="activeTab = 'lt'"
      >
        LT 跃迁轨 ({{ transitions?.length ?? 0 }})
      </button>
    </div>

    <div v-if="activeTab === 'turns'" class="audit-list">
      <div v-if="turnAudits.length === 0" class="audit-empty">暂无轮次审计记录</div>
      <div v-for="item in turnAudits" :key="item.runId" class="audit-row">
        <div class="row-top">
          <span class="mono">{{ item.runId }}</span>
          <span class="status-tag" :data-status="item.status">{{ item.status }}</span>
        </div>
        <div class="row-meta">
          {{ item.latencyMs }}ms · {{ item.totalTokens }} tok<span v-if="item.reasoningTokens && item.reasoningTokens > 0"> (推理 {{ item.reasoningTokens }})</span> · Guard: {{ item.guardVerdict || "n/a" }}
        </div>
      </div>
    </div>

    <div v-else-if="activeTab === 'tools'" class="audit-list">
      <div v-if="toolAudits.length === 0" class="audit-empty">暂无工具调用审计</div>
      <div v-for="item in toolAudits" :key="item.auditUid" class="audit-row">
        <div class="row-top">
          <span class="mono">{{ item.toolName }}</span>
          <span class="status-tag" :data-status="item.status">{{ item.status }}</span>
        </div>
        <div class="row-meta">
          risk={{ item.riskLevel }} · {{ item.latencyMs }}ms
          <span v-if="item.rejectReason"> · {{ item.rejectReason }}</span>
        </div>
      </div>
    </div>

    <div v-else class="audit-list" data-testid="lt-transition-list">
      <div class="lt-current-phase">
        当前 12 态阶段：
        <span class="status-tag lt-phase-pill" data-testid="lt-current-phase">{{ currentPhase ?? "idle" }}</span>
      </div>
      <div v-if="!transitions || transitions.length === 0" class="audit-empty">暂无状态机跃迁记录</div>
      <div v-for="(tr, idx) in transitions" :key="`${idx}-${tr.fromPhase}-${tr.toPhase}`" class="audit-row">
        <div class="row-top">
          <span class="mono">{{ tr.fromPhase }} -> {{ tr.toPhase }}</span>
          <span class="status-tag">step {{ tr.step }}</span>
        </div>
        <div class="row-meta">
          {{ tr.reason || "transition" }}
          <span v-if="tr.timestampMs !== undefined && tr.timestampMs !== null"> · {{ tr.timestampMs }}ms</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.audit-panel {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 10px 12px;
  background: #fff;
  font-size: 12px;
}
.audit-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.mini-btn {
  padding: 2px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  background: #f8fafc;
  cursor: pointer;
  font-size: 11px;
}
.audit-tabs {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.tab-btn {
  flex: 1;
  padding: 4px 6px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
  cursor: pointer;
  font-size: 11px;
}
.tab-btn.active {
  background: #eff6ff;
  border-color: #3b82f6;
  color: #1d4ed8;
  font-weight: 600;
}
.audit-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}
.audit-empty {
  color: #94a3b8;
  text-align: center;
  padding: 8px 0;
}
.audit-row {
  border: 1px solid #f1f5f9;
  background: #f8fafc;
  border-radius: 6px;
  padding: 6px 8px;
}
.row-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 2px;
}
.mono {
  font-family: monospace;
  font-weight: 600;
}
.status-tag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  background: #e2e8f0;
  color: #334155;
}
.status-tag[data-status="blocked"],
.status-tag[data-status="failed"] {
  background: #fee2e2;
  color: #b91c1c;
}
.status-tag[data-status="succeeded"],
.status-tag[data-status="ok"] {
  background: #dcfce7;
  color: #166534;
}
.row-meta {
  color: #64748b;
  font-size: 11px;
}
.lt-current-phase {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  border-radius: 6px;
  background: #eff6ff;
  color: #1e3a8a;
  font-weight: 600;
}
.lt-phase-pill {
  background: #2563eb;
  color: #fff;
}
</style>
