<script setup lang="ts">
import type { HitlRequestPayload } from "@tidaltolabs/agent-protocol";
import { computed } from "vue";

const props = defineProps<{
  request: HitlRequestPayload;
}>();

defineEmits<{
  resolve: [optionId: string, approved: boolean];
}>();

const KIND_LABELS: Record<HitlRequestPayload["kind"], string> = {
  approval: "高风险操作审批",
  clarification: "交互澄清",
  disambiguation: "实体与指标消歧",
  form: "结构化表单确认",
};

const badgeText = computed(() => {
  const label = KIND_LABELS[props.request.kind] ?? "交互确认";
  if (props.request.kind === "disambiguation" && props.request.entityType) {
    return `${label} · ${props.request.entityType}`;
  }
  return label;
});
</script>

<template>
  <section class="hitl-card" data-testid="hitl-card">
    <div class="hitl-badge">人机协同确认（{{ badgeText }}）</div>
    <p class="hitl-prompt">{{ request.prompt }}</p>
    <div class="hitl-options">
      <button
        v-for="opt in request.options"
        :key="opt.id"
        type="button"
        class="hitl-btn"
        :data-option-id="opt.id"
        @click="$emit('resolve', opt.id, opt.id !== 'reject')"
      >
        {{ opt.label }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.hitl-card {
  border: 1px solid #f59e0b;
  background: #fffbeb;
  border-radius: 8px;
  padding: 12px;
  margin: 12px 0;
}
.hitl-badge {
  font-size: 12px;
  font-weight: 600;
  color: #b45309;
  margin-bottom: 6px;
}
.hitl-prompt {
  margin: 0 0 10px;
  font-size: 14px;
  color: #451a03;
}
.hitl-options {
  display: flex;
  gap: 8px;
}
.hitl-btn {
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid #d97706;
  background: #fff;
  color: #92400e;
  cursor: pointer;
  font-weight: 600;
}
.hitl-btn[data-option-id="approve"] {
  background: #d97706;
  color: #fff;
}
</style>
