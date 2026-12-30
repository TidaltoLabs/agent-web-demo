<script setup lang="ts">
import type { HitlAction } from "@tidaltolabs/agent-protocol";
import { isHitlTurnResolved } from "@tidaltolabs/agent-state";
import { computed, ref } from "vue";
import { useAgentWorkbench, type UseAgentWorkbenchOptions } from "../composables/useAgentWorkbench.js";
import { INITIAL_CHECKPOINT_RECORDS, INITIAL_ROUTING_POLICY } from "../mock/checkpointMockData.js";
import { DEMO_SCENARIOS, type DemoScenarioMeta } from "../mock/mockFetch.js";
import { formatShortSha } from "@tidaltolabs/agent-state";
import type { ActiveCheckpointTargetSummary, SuperAdminTargetSlot } from "../types/checkpoint.js";
import AsyncTaskPanel from "./AsyncTaskPanel.vue";
import AuditObserverPanel from "./AuditObserverPanel.vue";
import CheckpointObservabilityView from "./CheckpointObservabilityView.vue";
import ReportReaderDrawer from "./ReportReaderDrawer.vue";
import TurnMessageCard from "./TurnMessageCard.vue";

const props = defineProps<{
  workbenchOptions?: UseAgentWorkbenchOptions;
}>();

const {
  backendMode,
  remoteBaseUrl,
  conversationUid,
  conversations,
  historyTurns,
  turnAudits,
  toolAudits,
  logs,
  reconnectEvents,
  turnState,
  phaseCategory,
  errorMessage,
  taskBoardState,
  activeReaderTask,
  client,
  isStreaming,
  turnController,
  selectConversation,
  deleteConversation,
  refreshAudits,
  sendMessage,
  submitHitlForm,
  resumeIfActive,
  cancelCurrentRun,
  cancelTask,
  downloadArtifact,
  openReportReader,
  closeReportReader,
} = useAgentWorkbench(props.workbenchOptions);

const promptInput = ref<string>(DEMO_SCENARIOS[0]?.defaultPrompt ?? "");

/** 顶层视图切换：默认进入既有聊天/HITL 样板，零回归。 */
const activeWorkbenchTab = ref<"chat" | "evolve">("chat");
/** 超管调试栏实测目标槽位（`active` / `canary`），跨视图同步显示徽章。 */
const superAdminTarget = ref<SuperAdminTargetSlot>("active");
const initialActiveCkpt = INITIAL_CHECKPOINT_RECORDS.find(
  (c) => c.checkpointId === INITIAL_ROUTING_POLICY.activeCheckpointId
);
const targetSummary = ref<ActiveCheckpointTargetSummary>({
  slot: "active",
  runtimeKey: INITIAL_ROUTING_POLICY.runtimeKey,
  checkpointId: initialActiveCkpt?.checkpointId ?? INITIAL_ROUTING_POLICY.activeCheckpointId,
  checkpointSha: formatShortSha(initialActiveCkpt?.contentSha256, 8),
  status: initialActiveCkpt?.status ?? "active",
});

function handleTargetSummaryChange(summary: ActiveCheckpointTargetSummary): void {
  targetSummary.value = summary;
}

/** 过滤掉与当前活跃轮次 `runId` 重合的末条助手历史记录，避免双渲染。 */
const visibleHistoryTurns = computed(() => {
  const turns = historyTurns.value;
  if (turns.length === 0) return turns;
  const activeRunId = turnState.value.runId;
  const lastIdx = turns.length - 1;
  const last = turns[lastIdx];
  if (activeRunId && last && last.role === "assistant" && last.view.runId === activeRunId) {
    return turns.slice(0, lastIdx);
  }
  return turns;
});

const hitlResolutionCheckList = computed(() =>
  historyTurns.value.map((item) => ({
    role: item.role,
    status: item.view.status,
    pendingHitl: item.view.pendingHitl,
    tasks: item.view.tasks,
    cleanContent: item.view.cleanContent,
    content: item.view.content,
  }))
);

function isHistoryHitlDone(index: number): boolean {
  return isHitlTurnResolved(hitlResolutionCheckList.value, index);
}

async function runScenario(sc: DemoScenarioMeta): Promise<void> {
  promptInput.value = sc.defaultPrompt;
  await sendMessage(sc.defaultPrompt);
}

async function handleSend(): Promise<void> {
  const text = promptInput.value.trim();
  if (!text) return;
  await sendMessage(text);
}

async function handleHitlResolve(
  optionId: string,
  approved: boolean,
  action?: HitlAction,
  customInput?: string
): Promise<void> {
  const resolution = turnController.value.buildHitlResolution(
    optionId,
    approved,
    undefined,
    { action, customInput }
  );
  if (!resolution) return;
  const suffix = customInput ? ` (${customInput})` : "";
  await sendMessage(`审批响应: ${optionId}${suffix}`, resolution);
}

async function handleHitlFormResolve(
  values: Record<string, unknown>,
  action: HitlAction = "confirm",
  customInput?: string
): Promise<void> {
  await submitHitlForm(values, action, customInput);
}

async function handleHitlMultiResolve(
  optionIds: string[],
  approved: boolean,
  action?: HitlAction,
  customInput?: string
): Promise<void> {
  const resolution = turnController.value.buildFormHitlResolution(
    {},
    optionIds,
    approved,
    { action, customInput }
  );
  if (!resolution) return;
  const label = optionIds.join(",") || customInput || "确认提交";
  await sendMessage(`多选确认: ${label}`, resolution);
}
</script>

<template>
  <div class="workbench-shell">
    <header class="topbar">
      <div>
        <h1>TidaltoLabs Agent Kit · Vue 3 样板控制台</h1>
        <small>
          Session: {{ conversationUid ?? "待创建" }} ｜ 状态: {{ turnState.status }}
          ｜ LT 阶段: <strong data-testid="topbar-lt-phase">{{ turnState.phase ?? "idle" }}</strong>
          (<span data-testid="topbar-lt-category">{{ phaseCategory }}</span>)
          ｜ lastSeq: {{ turnState.lastSeq }}
        </small>
      </div>
      <div class="mode-switch">
        <label>
          <input v-model="backendMode" type="radio" value="mock" /> 本地 Mock 演示
        </label>
        <label>
          <input v-model="backendMode" type="radio" value="remote" /> 真实服务端
        </label>
        <input v-if="backendMode === 'remote'" v-model.lazy="remoteBaseUrl" class="url-input" placeholder="http://127.0.0.1:8000" />
        <button type="button" class="action-btn" @click="resumeIfActive">探测续流</button>
      </div>
    </header>

    <nav class="view-tabs-bar" aria-label="工作台视图切换" data-testid="workbench-view-tabs">
      <div class="view-tabs-group" role="tablist" aria-label="样板视图">
        <button
          type="button"
          role="tab"
          class="view-tab-btn"
          :class="{ active: activeWorkbenchTab === 'chat' }"
          :aria-selected="activeWorkbenchTab === 'chat'"
          data-testid="tab-chat-workbench"
          @click="activeWorkbenchTab = 'chat'"
        >
          对话与 HITL 样板
        </button>
        <button
          type="button"
          role="tab"
          class="view-tab-btn"
          :class="{ active: activeWorkbenchTab === 'evolve' }"
          :aria-selected="activeWorkbenchTab === 'evolve'"
          data-testid="tab-evolve-observability"
          @click="activeWorkbenchTab = 'evolve'"
        >
          演进可观测与 Checkpoint
        </button>
      </div>
      <span
        class="pinned-target-pill"
        :data-slot="targetSummary.slot"
        data-testid="workbench-pinned-checkpoint-badge"
      >
        实测槽位：<strong>{{ targetSummary.slot }}</strong> · {{ targetSummary.checkpointId }}
        (<code>{{ targetSummary.checkpointSha }}</code>)
      </span>
    </nav>

    <div v-show="activeWorkbenchTab === 'chat'" data-testid="chat-workbench-pane">

    <section v-if="conversations.length > 0" class="conv-bar">
      <span class="conv-bar-label">会话历史/快照：</span>
      <div v-for="c in conversations" :key="c.conversationUid" class="conv-tab-group">
        <button
          type="button"
          class="conv-tab"
          :class="{ active: c.conversationUid === conversationUid }"
          data-testid="conv-tab"
          :data-conv-id="c.conversationUid"
          @click="selectConversation(c.conversationUid)"
        >
          {{ c.title }}
        </button>
        <button
          type="button"
          class="conv-delete-btn"
          data-testid="conv-delete-btn"
          :data-conv-id="c.conversationUid"
          :title="`删除会话 ${c.title}`"
          @click.stop="deleteConversation(c.conversationUid)"
        >
          ×
        </button>
      </div>
    </section>

    <div v-if="errorMessage" class="workbench-error-banner" data-testid="workbench-error-banner">
      {{ errorMessage }}
    </div>

    <section class="scenarios">
      <button
        v-for="sc in DEMO_SCENARIOS"
        :key="sc.id"
        type="button"
        class="scenario-btn"
        :data-scenario-id="sc.id"
        @click="runScenario(sc)"
      >
        <strong>{{ sc.label }}</strong>
        <span>{{ sc.description }}</span>
      </button>
    </section>

    <main class="main-grid">
      <section class="chat-col">
        <div class="conversation-thread" data-testid="conversation-thread">
          <TurnMessageCard
            v-for="(item, idx) in visibleHistoryTurns"
            :key="item.id"
            :role="item.role"
            :user-text="item.text"
            :view="item.view"
            :is-active="false"
            :is-streaming="false"
            :hitl-resolved="isHistoryHitlDone(idx)"
          />

          <TurnMessageCard
            v-if="turnState.status !== 'idle' || isStreaming"
            role="assistant"
            :view="turnState"
            :is-active="true"
            :is-streaming="isStreaming"
            @toggle-thinking="turnController.toggleThinking()"
            @toggle-step="(id) => turnController.toggleStep(id)"
            @expand-all-steps="(exp) => turnController.setAllStepsExpanded(exp)"
            @hitl-resolve="handleHitlResolve"
            @hitl-resolve-multi="handleHitlMultiResolve"
            @hitl-resolve-form="handleHitlFormResolve"
          />
        </div>

        <form class="composer" @submit.prevent="handleSend">
          <input v-model="promptInput" class="prompt-input" placeholder="输入问题或选择上方演示剧本..." />
          <button v-if="isStreaming" type="button" class="stop-btn" @click="cancelCurrentRun">停止</button>
          <button v-else type="submit" class="send-btn">发送</button>
        </form>
      </section>

      <aside class="side-col">
        <AsyncTaskPanel
          :board="taskBoardState"
          @cancel-task="cancelTask"
          @open-reader="openReportReader"
          @download-artifact="downloadArtifact"
        />

        <AuditObserverPanel
          :turn-audits="turnAudits"
          :tool-audits="toolAudits"
          :current-phase="turnState.phase"
          :transitions="turnState.transitions"
          @refresh="refreshAudits"
        />

        <div class="log-box">
          <div class="log-title">续流与网络日志（重连 {{ reconnectEvents.length }} 次）</div>
          <div v-for="(line, idx) in logs" :key="idx" class="log-line">{{ line }}</div>
        </div>
      </aside>
    </main>
    </div>

    <div v-show="activeWorkbenchTab === 'evolve'" data-testid="evolve-observability-pane">
      <CheckpointObservabilityView
        v-model:selected-target="superAdminTarget"
        @target-summary-change="handleTargetSummaryChange"
      />
    </div>

    <ReportReaderDrawer
      :open="activeReaderTask !== null"
      :task="activeReaderTask"
      :client="client"
      @close="closeReportReader"
    />
  </div>
</template>

<style scoped>
.workbench-shell {
  max-width: 1120px;
  margin: 0 auto;
  padding: 20px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #0f172a;
}
.topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid #e2e8f0;
  padding-bottom: 12px;
  margin-bottom: 12px;
}
.topbar h1 {
  margin: 0 0 4px;
  font-size: 18px;
}
.view-tabs-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.view-tabs-group {
  display: inline-flex;
  gap: 6px;
}
.view-tab-btn {
  padding: 6px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
}
.view-tab-btn:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
.view-tab-btn.active {
  border-color: #2563eb;
  background: #2563eb;
  color: #fff;
}
.pinned-target-pill {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.pinned-target-pill[data-slot="canary"] {
  border-color: #f59e0b;
  background: #fffbeb;
  color: #92400e;
}
.mode-switch {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 13px;
}
.url-input {
  padding: 4px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
}
.conv-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
  font-size: 12px;
}
.conv-bar-label {
  color: #475569;
  font-weight: 600;
}
.conv-tab-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.conv-tab {
  padding: 4px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #fff;
  cursor: pointer;
  font-size: 12px;
}
.conv-tab.active {
  background: #eff6ff;
  border-color: #2563eb;
  color: #1d4ed8;
  font-weight: 600;
}
.conv-delete-btn {
  width: 20px;
  height: 20px;
  line-height: 18px;
  padding: 0;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #fff;
  color: #64748b;
  cursor: pointer;
  font-size: 12px;
}
.conv-delete-btn:hover {
  border-color: #dc2626;
  color: #dc2626;
}
.workbench-error-banner {
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 13px;
}
.conversation-thread {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.scenarios {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px;
  margin-bottom: 16px;
}
.scenario-btn {
  text-align: left;
  padding: 10px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
.main-grid {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 16px;
}
.chat-col {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 16px;
  background: #fff;
}
.composer {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.prompt-input {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
}
.send-btn,
.action-btn {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
}
.stop-btn {
  padding: 8px 16px;
  border: none;
  border-radius: 8px;
  background: #dc2626;
  color: #fff;
  cursor: pointer;
}
.side-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.log-box {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 10px 12px;
  background: #0f172a;
  color: #e2e8f0;
  font-family: monospace;
  font-size: 11px;
}
.log-title {
  color: #93c5fd;
  margin-bottom: 6px;
}
.log-line {
  padding: 1px 0;
}
.error-box {
  margin-top: 8px;
  padding: 8px 12px;
  background: #fef2f2;
  color: #b91c1c;
  border-radius: 6px;
}
</style>
