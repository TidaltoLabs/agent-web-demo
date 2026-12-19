<script setup lang="ts">
import type { HitlAction } from "@tidaltolabs/agent-protocol";
import { getVisibleSteps, type StepCardView, type TurnViewState } from "@tidaltolabs/agent-state";
import { computed, reactive, ref } from "vue";
import HitlPromptCard from "./HitlPromptCard.vue";
import StepTimeline from "./StepTimeline.vue";
import StreamingMarkdownView from "./StreamingMarkdownView.vue";
import ThinkingCard from "./ThinkingCard.vue";

const props = withDefaults(
  defineProps<{
    role?: "user" | "assistant" | "system";
    view: TurnViewState;
    userText?: string;
    isActive?: boolean;
    isStreaming?: boolean;
    hitlResolved?: boolean;
    hitlResolvedSummary?: string;
  }>(),
  {
    role: "assistant",
    userText: "",
    isActive: false,
    isStreaming: false,
    hitlResolved: false,
    hitlResolvedSummary: "",
  }
);

const emit = defineEmits<{
  toggleThinking: [];
  toggleStep: [stepId: string];
  expandAllSteps: [expanded: boolean];
  hitlResolve: [optionId: string, approved: boolean, action?: HitlAction, customInput?: string];
  hitlResolveMulti: [optionIds: string[], approved: boolean, action?: HitlAction, customInput?: string];
  hitlResolveForm: [values: Record<string, unknown>, action?: HitlAction, customInput?: string];
}>();

// 历史轮次本地独立维护折叠状态，避免回写或污染会话控制器状态
const localThinkingCollapsed = ref<boolean>(true);
const localStepExpanded = reactive<Record<string, boolean>>({});

const effectiveThinking = computed(() => {
  if (props.isActive) return props.view.thinking;
  return {
    ...props.view.thinking,
    collapsed: localThinkingCollapsed.value,
  };
});

const effectiveSteps = computed<StepCardView[]>(() => {
  const baseSteps = getVisibleSteps(props.view);
  if (props.isActive) return baseSteps;
  return baseSteps.map((step) => ({
    ...step,
    expanded: localStepExpanded[step.stepId] ?? false,
  }));
});

const renderedContent = computed(() => {
  if (props.isStreaming) return props.view.content;
  return props.view.cleanContent || props.view.content;
});

const failureBannerText = computed<string | null>(() => {
  if (props.view.error) {
    return `错误 ${props.view.error.errorCode}：${props.view.error.message}`;
  }
  if (
    props.view.finishReason === "circuit_breaker" ||
    props.view.phase === "failed" ||
    props.view.status === "error"
  ) {
    const reason = props.view.finishReason ?? props.view.phase ?? "error";
    const detail = props.view.finishReasonDetail ? `：${props.view.finishReasonDetail}` : "";
    return `本轮执行熔断或失败（${reason}）${detail}`;
  }
  return null;
});

function handleToggleThinking(): void {
  if (props.isActive) {
    emit("toggleThinking");
    return;
  }
  localThinkingCollapsed.value = !localThinkingCollapsed.value;
}

function handleToggleStep(stepId: string): void {
  if (props.isActive) {
    emit("toggleStep", stepId);
    return;
  }
  localStepExpanded[stepId] = !(localStepExpanded[stepId] ?? false);
}

function handleExpandAllSteps(expanded: boolean): void {
  if (props.isActive) {
    emit("expandAllSteps", expanded);
    return;
  }
  for (const step of getVisibleSteps(props.view)) {
    localStepExpanded[step.stepId] = expanded;
  }
}
</script>

<template>
  <article
    v-if="role === 'user'"
    class="turn-user-bubble"
    data-testid="user-message-bubble"
  >
    <span class="turn-role-tag">提问</span>
    <p class="turn-user-text">{{ userText || view.content }}</p>
  </article>

  <article
    v-else
    class="turn-assistant-card"
    :class="{ 'turn-history': !isActive }"
    :data-testid="isActive ? 'active-turn-card' : 'history-turn-card'"
    :data-run-id="view.runId ?? undefined"
  >
    <header v-if="!isActive && view.runId" class="turn-meta-bar">
      <span class="turn-role-tag assistant">历史回复</span>
      <span class="turn-run-id">{{ view.runId }}</span>
      <span v-if="view.phase" class="turn-phase-tag">{{ view.phase }}</span>
    </header>

    <ThinkingCard
      :thinking="effectiveThinking"
      @toggle="handleToggleThinking"
    />

    <StepTimeline
      :steps="effectiveSteps"
      @toggle-step="handleToggleStep"
      @expand-all="handleExpandAllSteps"
    />

    <HitlPromptCard
      v-if="view.pendingHitl && (view.status === 'awaiting_hitl' || hitlResolved)"
      :request="view.pendingHitl"
      :resolved="hitlResolved || !isActive"
      :resolved-summary="hitlResolvedSummary"
      @resolve="(optId, approved, action, customInput) => emit('hitlResolve', optId, approved, action, customInput)"
      @resolve-multi="(optIds, approved, action, customInput) => emit('hitlResolveMulti', optIds, approved, action, customInput)"
      @resolve-form="(values, action, customInput) => emit('hitlResolveForm', values, action, customInput)"
    />

    <StreamingMarkdownView
      :content="renderedContent"
      :is-streaming="isStreaming"
      :charts-by-id="view.chartsById"
      :custom-artifacts-by-id="view.customArtifactsById"
      :evidence-tables="view.evidenceTables"
    />

    <div v-if="failureBannerText" class="turn-error-banner" data-testid="turn-error-banner">
      {{ failureBannerText }}
    </div>
  </article>
</template>

<style scoped>
.turn-user-bubble {
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
}
.turn-user-text {
  margin: 4px 0 0;
  font-size: 14px;
  color: #1e293b;
  white-space: pre-wrap;
}
.turn-assistant-card {
  margin-bottom: 14px;
}
.turn-history {
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}
.turn-meta-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 11px;
  color: #64748b;
}
.turn-role-tag {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  background: #dbeafe;
  color: #1d4ed8;
}
.turn-role-tag.assistant {
  background: #e2e8f0;
  color: #334155;
}
.turn-run-id {
  font-family: monospace;
}
.turn-phase-tag {
  padding: 1px 6px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
}
.turn-error-banner {
  margin-top: 8px;
  padding: 8px 12px;
  background: #fef2f2;
  color: #b91c1c;
  border: 1px solid #fecaca;
  border-radius: 6px;
  font-size: 13px;
}
</style>
