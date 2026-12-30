<script setup lang="ts">
import type { CheckpointRecord, RuntimeRoutingPolicy } from "@tidaltolabs/agent-client";
import { formatShortSha } from "@tidaltolabs/agent-state";
import type { SuperAdminTargetSlot } from "../types/checkpoint.js";
import { computed } from "vue";

const props = defineProps<{
  routingPolicy: RuntimeRoutingPolicy;
  activeCheckpoint: CheckpointRecord | null;
  canaryCheckpoint: CheckpointRecord | null;
  selectedTarget: SuperAdminTargetSlot;
}>();

const emit = defineEmits<{
  selectTarget: [slot: SuperAdminTargetSlot];
}>();

const activeSha = computed(() => formatShortSha(props.activeCheckpoint?.contentSha256, 8));
const canarySha = computed(() => formatShortSha(props.canaryCheckpoint?.contentSha256, 8));
const canaryPercentage = computed(() => props.routingPolicy.canaryRules?.[0]?.percentage ?? 0);

/** 切换超管当前实测的目标版本槽位（`active` 或 `canary`）。 */
function handleSelect(slot: SuperAdminTargetSlot): void {
  if (slot === "canary" && !props.canaryCheckpoint) {
    return;
  }
  emit("selectTarget", slot);
}
</script>

<template>
  <section
    class="debug-bar"
    role="region"
    aria-label="超管 Checkpoint 版本切换调试栏"
    data-testid="checkpoint-debug-bar"
  >
    <div class="debug-bar-meta">
      <span class="debug-badge">超管实测调试栏</span>
      <span class="mono-meta">
        runtimeKey: <strong>{{ routingPolicy.runtimeKey }}</strong>
      </span>
      <span class="mono-meta" data-testid="debug-current-target">
        当前实测：
        <strong>{{ selectedTarget }}</strong>
        ·
        {{
          selectedTarget === "canary" && canaryCheckpoint
            ? `${canaryCheckpoint.checkpointId} (${canarySha})`
            : `${activeCheckpoint?.checkpointId ?? routingPolicy.activeCheckpointId} (${activeSha})`
        }}
      </span>
    </div>

    <div class="debug-switch-group" role="group" aria-label="切换 active 与 canary 实测版本">
      <button
        type="button"
        class="slot-btn"
        :class="{ active: selectedTarget === 'active' }"
        :aria-pressed="selectedTarget === 'active'"
        data-testid="debug-switch-active"
        @click="handleSelect('active')"
      >
        <span class="slot-dot dot-active" aria-hidden="true" />
        <span class="slot-label">active</span>
        <span class="slot-id">{{ activeCheckpoint?.checkpointId ?? routingPolicy.activeCheckpointId }}</span>
        <code class="slot-sha" data-testid="debug-active-sha">{{ activeSha }}</code>
      </button>

      <button
        type="button"
        class="slot-btn"
        :class="{ active: selectedTarget === 'canary' }"
        :disabled="!canaryCheckpoint"
        :aria-pressed="selectedTarget === 'canary'"
        data-testid="debug-switch-canary"
        @click="handleSelect('canary')"
      >
        <span class="slot-dot dot-canary" aria-hidden="true" />
        <span class="slot-label">canary ({{ canaryPercentage }}%)</span>
        <span class="slot-id">{{ canaryCheckpoint?.checkpointId ?? "无灰度版本" }}</span>
        <code class="slot-sha" data-testid="debug-canary-sha">{{ canaryCheckpoint ? canarySha : "—" }}</code>
      </button>
    </div>
  </section>
</template>

<style scoped>
.debug-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid #bfdbfe;
  border-radius: 10px;
  background: linear-gradient(90deg, #eff6ff 0%, #f8fafc 100%);
  font-size: 12px;
}
.debug-bar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.debug-badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: #1d4ed8;
  color: #fff;
  font-weight: 600;
  font-size: 11px;
}
.mono-meta {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: #1e293b;
}
.debug-switch-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.slot-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fff;
  color: #0f172a;
  cursor: pointer;
  font-size: 12px;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.slot-btn:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
.slot-btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.slot-btn.active {
  border-color: #2563eb;
  background: #dbeafe;
  color: #1e3a8a;
  font-weight: 600;
}
.slot-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
}
.dot-active {
  background: #059669;
}
.dot-canary {
  background: #d97706;
}
.slot-label {
  text-transform: lowercase;
  font-weight: 600;
}
.slot-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.slot-sha {
  padding: 1px 5px;
  border-radius: 4px;
  background: #f1f5f9;
  color: #334155;
  font-size: 11px;
}
.slot-btn.active .slot-sha {
  background: #fff;
  color: #1d4ed8;
}
</style>
