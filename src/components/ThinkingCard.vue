<script setup lang="ts">
import type { ThinkingView } from "@tidaltolabs/agent-state";

defineProps<{
  thinking: ThinkingView;
}>();

defineEmits<{
  toggle: [];
}>();
</script>

<template>
  <section v-if="thinking.text" class="thinking-card" data-testid="thinking-card">
    <button type="button" class="thinking-toggle" @click="$emit('toggle')">
      <span>深度思考过程（{{ thinking.collapsed ? "已收起 · 点击展开" : "思考中 / 已展开 · 点击收起" }}）</span>
      <span class="badge">{{ thinking.text.length }} 字符</span>
    </button>
    <pre v-show="!thinking.collapsed" class="thinking-body">{{ thinking.text }}</pre>
  </section>
</template>

<style scoped>
.thinking-card {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  margin-bottom: 12px;
}
.thinking-toggle {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: transparent;
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}
.badge {
  font-size: 12px;
  color: #64748b;
}
.thinking-body {
  margin: 0;
  padding: 0 12px 10px;
  font-size: 12px;
  line-height: 1.5;
  color: #475569;
  white-space: pre-wrap;
}
</style>
