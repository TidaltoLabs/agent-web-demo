<script setup lang="ts">
import { ref } from "vue";
import { useAgentWorkbench } from "../composables/useAgentWorkbench.js";
import { DEMO_SCENARIOS, type DemoScenarioMeta } from "../mock/mockFetch.js";
import AsyncTaskPanel from "./AsyncTaskPanel.vue";
import HitlPromptCard from "./HitlPromptCard.vue";
import StepTimeline from "./StepTimeline.vue";
import StreamingMarkdownView from "./StreamingMarkdownView.vue";
import ThinkingCard from "./ThinkingCard.vue";

const {
  backendMode,
  remoteBaseUrl,
  conversationUid,
  logs,
  reconnectEvents,
  turnState,
  taskBoardState,
  isStreaming,
  turnController,
  sendMessage,
  resumeIfActive,
  cancelCurrentRun,
  cancelTask,
} = useAgentWorkbench();

const promptInput = ref<string>(DEMO_SCENARIOS[0]?.defaultPrompt ?? "");

async function runScenario(sc: DemoScenarioMeta): Promise<void> {
  promptInput.value = sc.defaultPrompt;
  await sendMessage(sc.defaultPrompt);
}

async function handleSend(): Promise<void> {
  const text = promptInput.value.trim();
  if (!text) return;
  await sendMessage(text);
}

async function handleHitlResolve(optionId: string, approved: boolean): Promise<void> {
  const req = turnState.value.pendingHitl;
  if (!req) return;
  await sendMessage(`审批响应: ${optionId}`, {
    requestId: req.requestId,
    selectedOptionId: optionId,
    approved,
  });
}
</script>

<template>
  <div class="workbench-shell">
    <header class="topbar">
      <div>
        <h1>TidaltoLabs Agent Kit · Vue 3 样板控制台</h1>
        <small>Session: {{ conversationUid }} ｜ 状态: {{ turnState.status }} ｜ lastSeq: {{ turnState.lastSeq }}</small>
      </div>
      <div class="mode-switch">
        <label>
          <input v-model="backendMode" type="radio" value="mock" /> 本地 Mock 演示
        </label>
        <label>
          <input v-model="backendMode" type="radio" value="remote" /> 真实服务端
        </label>
        <input v-if="backendMode === 'remote'" v-model="remoteBaseUrl" class="url-input" placeholder="http://127.0.0.1:8000" />
        <button type="button" class="action-btn" @click="resumeIfActive">探测续流</button>
      </div>
    </header>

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
        <ThinkingCard
          :thinking="turnState.thinking"
          @toggle="turnController.toggleThinking()"
        />

        <StepTimeline
          :steps="turnState.steps"
          @toggle-step="(id) => turnController.toggleStep(id)"
          @expand-all="(exp) => turnController.setAllStepsExpanded(exp)"
        />

        <HitlPromptCard
          v-if="turnState.pendingHitl && turnState.status === 'awaiting_hitl'"
          :request="turnState.pendingHitl"
          @resolve="handleHitlResolve"
        />

        <StreamingMarkdownView
          :content="turnState.status === 'completed' ? turnState.cleanContent : turnState.content"
          :is-streaming="isStreaming"
          :charts-by-id="turnState.chartsById"
          :evidence-tables="turnState.evidenceTables"
        />

        <div v-if="turnState.error" class="error-box">
          错误 {{ turnState.error.errorCode }}：{{ turnState.error.message }}
        </div>

        <form class="composer" @submit.prevent="handleSend">
          <input v-model="promptInput" class="prompt-input" placeholder="输入问题或选择上方演示剧本..." />
          <button v-if="isStreaming" type="button" class="stop-btn" @click="cancelCurrentRun">停止</button>
          <button v-else type="submit" class="send-btn">发送</button>
        </form>
      </section>

      <aside class="side-col">
        <AsyncTaskPanel :board="taskBoardState" @cancel-task="cancelTask" />

        <div class="log-box">
          <div class="log-title">续流与网络日志（重连 {{ reconnectEvents.length }} 次）</div>
          <div v-for="(line, idx) in logs" :key="idx" class="log-line">{{ line }}</div>
        </div>
      </aside>
    </main>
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
  margin-bottom: 14px;
}
.topbar h1 {
  margin: 0 0 4px;
  font-size: 18px;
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
