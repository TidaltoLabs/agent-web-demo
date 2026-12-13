import {
  AgentClient,
  SessionStorageSeqStore,
  type ConversationSummary,
  type HitlResolution,
  type StreamReconnectEvent,
} from "@tidaltolabs/agent-client";
import type {
  ToolAuditRecord,
  TurnAuditRecord,
  TurnSnapshot,
} from "@tidaltolabs/agent-protocol";
import {
  ConversationSessionController,
  TaskBoardController,
  TurnController,
  getVisibleSteps,
  type SessionTurnItem,
  type TaskBoardState,
  type TurnViewState,
} from "@tidaltolabs/agent-state";
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { createMockAgentFetch } from "../mock/mockFetch.js";

/**
 * Vue 3 组合式工作台适配器（接入 v1.0.0-beta.2 官方无头编排范式）：
 * 复用单实例 `AgentClient` + `ConversationSessionController`（内置 `FrameBatcher` RAF 合帧）
 * 与 `getVisibleSteps()` 过滤，零伪造帧同步侧边任务看板与 12 态 LT 状态机遥测。
 */
export function useAgentWorkbench() {
  const backendMode = ref<"mock" | "remote">("mock");
  const remoteBaseUrl = ref<string>("http://127.0.0.1:8000");
  const conversationUid = ref<string>("conv_demo_1");
  const conversations = ref<ConversationSummary[]>([]);
  const historyTurns = ref<SessionTurnItem[]>([]);
  const turnAudits = ref<TurnAuditRecord[]>([]);
  const toolAudits = ref<ToolAuditRecord[]>([]);
  const logs = ref<string[]>([]);
  const reconnectEvents = ref<StreamReconnectEvent[]>([]);

  const taskBoardController = new TaskBoardController();
  const seqStore = new SessionStorageSeqStore("agent_web_demo:");

  const appendLog = (line: string) => {
    logs.value = [...logs.value.slice(-49), line];
  };

  const mockFetch = createMockAgentFetch({ onRequestLog: appendLog });

  let clientInstance: AgentClient | null = null;
  let sessionInstance: ConversationSessionController | null = null;
  let unsubTurn: (() => void) | null = null;
  let unsubSession: (() => void) | null = null;
  let runtimeEpoch = 0;
  let resumeAbortController: AbortController | null = null;

  /**
   * 将 `TurnViewState` 还原为 `TurnSnapshot`，供 `TurnController.hydrate()` 复用已加载轮次而无需重复请求服务端。
   */
  function viewStateToTurnSnapshot(view: TurnViewState, fallbackCid: string): TurnSnapshot {
    return {
      runId: view.runId ?? "",
      conversationUid: view.conversationUid ?? fallbackCid,
      mode: view.mode ?? "assistant",
      status: view.status,
      finishReason: view.finishReason ?? null,
      reasonDetail: view.finishReasonDetail ?? null,
      thinkingText: view.thinking.text,
      thinkingElapsedMs: view.thinking.elapsedMs ?? 0,
      content: view.content,
      cleanContent: view.cleanContent,
      steps: view.steps.map(({ expanded: _expanded, ...rest }) => rest),
      charts: Object.values(view.chartsById).map((ch) => ({ ...ch })),
      customArtifacts: view.customArtifacts.map((art) => ({ ...art })),
      evidenceTables: view.evidenceTables.map((tbl) => ({ ...tbl })),
      citations: [...view.citations],
      sqlTrace: view.sqlTrace ?? null,
      evidenceMeta: { ...view.evidenceMeta },
      contextCompacted: view.contextCompacted ? { ...view.contextCompacted } : null,
      pendingHitl: view.pendingHitl ?? null,
      tasks: Object.values(view.tasks),
      usage: { ...view.usage },
      telemetry: view.telemetry ? { ...view.telemetry } : null,
      totalMs: view.totalMs ?? null,
      totalSteps: view.totalSteps ?? null,
      error: view.error ? { ...view.error } : null,
      phase: view.phase ?? null,
      transitions: view.transitions.map((tr) => ({ ...tr })),
    };
  }

  const turnState = shallowRef<TurnViewState>(new TurnController().getState());
  const taskBoardState = shallowRef<TaskBoardState>(taskBoardController.getState());

  const handleReconnect = (ev: StreamReconnectEvent) => {
    reconnectEvents.value = [...reconnectEvents.value, ev];
    appendLog(`客户端自动重连 #${ev.attempt} (携带 ?afterSeq=${ev.afterSeq})`);
  };

  function buildRuntime(): void {
    runtimeEpoch += 1;
    resumeAbortController?.abort();
    resumeAbortController = null;
    unsubTurn?.();
    unsubSession?.();
    sessionInstance?.dispose();
    taskBoardController.stopAutoRefresh();
    conversations.value = [];
    historyTurns.value = [];
    turnAudits.value = [];
    toolAudits.value = [];
    reconnectEvents.value = [];

    clientInstance = new AgentClient({
      baseUrl: backendMode.value === "mock" ? "" : remoteBaseUrl.value,
      fetchImpl: backendMode.value === "mock" ? mockFetch : globalThis.fetch.bind(globalThis),
      seqStore,
      maxRetries: 3,
      initialBackoffMs: 30,
    });

    sessionInstance = new ConversationSessionController({
      client: clientInstance,
      defaultMode: "assistant",
      taskBoard: taskBoardController,
      batchFrames: true,
      onReconnect: handleReconnect,
    });

    turnState.value = sessionInstance.turnController.getState();
    unsubTurn = sessionInstance.turnController.subscribe((snap) => {
      turnState.value = snap;
    });
    unsubSession = sessionInstance.subscribe((sSnap) => {
      if (sSnap.conversations.length > 0) {
        conversations.value = sSnap.conversations;
      }
      historyTurns.value = sSnap.turns;
      if (sSnap.currentConversationUid) {
        conversationUid.value = sSnap.currentConversationUid;
      }
    });
  }

  buildRuntime();

  watch([backendMode, remoteBaseUrl], () => {
    buildRuntime();
    void loadConversations().catch(() => undefined);
    void refreshAudits().catch(() => undefined);
  });

  function getClient(): AgentClient {
    if (!clientInstance) buildRuntime();
    return clientInstance!;
  }

  function getSession(): ConversationSessionController {
    if (!sessionInstance) buildRuntime();
    return sessionInstance!;
  }

  const unsubTasks = taskBoardController.subscribe((snap) => {
    taskBoardState.value = snap;
  });

  // 稳定代理对象：即使切换 mock/remote 重建 session，组件模板持有的 turnController 引用仍始终有效
  const turnController = {
    getState: () => getSession().turnController.getState(),
    reset: () => getSession().turnController.reset(),
    hydrate: (snapshot: TurnSnapshot) => getSession().turnController.hydrate(snapshot),
    toggleThinking: (collapsed?: boolean) => getSession().turnController.toggleThinking(collapsed),
    toggleStep: (stepId: string, expanded?: boolean) => getSession().turnController.toggleStep(stepId, expanded),
    setAllStepsExpanded: (expanded: boolean) => getSession().turnController.setAllStepsExpanded(expanded),
    buildHitlResolution: (optionId: string, approved = true) =>
      getSession().turnController.buildHitlResolution(optionId, approved),
    buildFormHitlResolution: (values: Record<string, unknown>, selectedOptionIds?: string[], approved?: boolean) =>
      getSession().turnController.buildFormHitlResolution(values, selectedOptionIds, approved),
  };

  async function loadConversations(): Promise<void> {
    const epoch = runtimeEpoch;
    const loaded = await getSession().loadConversations();
    if (epoch !== runtimeEpoch) return;
    conversations.value = loaded;
  }

  async function refreshAudits(): Promise<void> {
    const epoch = runtimeEpoch;
    const client = getClient();
    const [turns, tools] = await Promise.all([client.listTurnAudits(), client.listToolAudits()]);
    if (epoch !== runtimeEpoch) return;
    turnAudits.value = turns;
    toolAudits.value = tools;
  }

  onMounted(() => {
    void loadConversations().catch(() => undefined);
    void refreshAudits().catch(() => undefined);
  });

  onUnmounted(() => {
    runtimeEpoch += 1;
    resumeAbortController?.abort();
    resumeAbortController = null;
    unsubTurn?.();
    unsubSession?.();
    unsubTasks();
    sessionInstance?.dispose();
    taskBoardController.stopAutoRefresh();
  });

  const isStreaming = computed(() => turnState.value.status === "streaming");
  const visibleSteps = computed(() => getVisibleSteps(turnState.value));

  async function selectConversation(targetCid: string): Promise<void> {
    const epoch = runtimeEpoch;
    resumeAbortController?.abort();
    conversationUid.value = targetCid;
    const session = getSession();
    await session.selectConversation(targetCid);
    if (epoch !== runtimeEpoch) return;
    const snap = session.getState();
    historyTurns.value = snap.turns;
    const latestAssistantTurn = [...snap.turns]
      .reverse()
      .find((t) => t.role === "assistant" && t.view.status !== "idle");
    if (latestAssistantTurn && !snap.activeRunId) {
      session.turnController.hydrate(viewStateToTurnSnapshot(latestAssistantTurn.view, targetCid));
    }
    appendLog(`切换会话 ${targetCid} -> 水合 ${historyTurns.value.length} 条历史消息`);
  }

  async function sendMessage(
    message: string,
    hitlResolution?: HitlResolution,
  ): Promise<void> {
    const epoch = runtimeEpoch;
    resumeAbortController?.abort();
    reconnectEvents.value = [];
    const session = getSession();
    const client = getClient();
    const resolvedCid = await session.sendMessage(message, {
      mode: "assistant",
      conversationUid: conversationUid.value,
      hitlResolution,
    });
    if (epoch !== runtimeEpoch) {
      return;
    }
    conversationUid.value = resolvedCid || conversationUid.value;
    await Promise.all([
      taskBoardController.refresh(client, conversationUid.value).catch(() => undefined),
      loadConversations().catch(() => undefined),
      refreshAudits().catch(() => undefined),
    ]);
  }

  async function submitHitlForm(values: Record<string, unknown>): Promise<void> {
    const resolution = turnController.buildFormHitlResolution(values);
    if (!resolution) return;
    await sendMessage("提交结构化表单配置", resolution);
  }

  async function resumeIfActive(): Promise<string | null> {
    const epoch = runtimeEpoch;
    resumeAbortController?.abort();
    const ac = new AbortController();
    resumeAbortController = ac;
    const client = getClient();
    const session = getSession();
    taskBoardController.startAutoRefresh(client, { conversationUid: conversationUid.value, intervalMs: 1500 });
    try {
      const resumedRunId = await session.turnController.resumeIfActive(client, conversationUid.value, {
        signal: ac.signal,
        onReconnect: handleReconnect,
      });
      if (ac.signal.aborted || epoch !== runtimeEpoch) {
        return resumedRunId;
      }
      await Promise.all([
        taskBoardController.refresh(client, conversationUid.value).catch(() => undefined),
        loadConversations().catch(() => undefined),
        refreshAudits().catch(() => undefined),
      ]);
      return resumedRunId;
    } finally {
      if (resumeAbortController === ac) {
        resumeAbortController = null;
      }
    }
  }

  async function cancelCurrentRun(): Promise<void> {
    resumeAbortController?.abort();
    await getSession().cancelActiveRun().catch(() => undefined);
  }

  async function cancelTask(taskUid: string): Promise<void> {
    await taskBoardController.cancelTask(getClient(), taskUid);
  }

  return {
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
    visibleSteps,
    taskBoardState,
    isStreaming,
    turnController,
    taskBoardController,
    loadConversations,
    selectConversation,
    refreshAudits,
    sendMessage,
    submitHitlForm,
    resumeIfActive,
    cancelCurrentRun,
    cancelTask,
  };
}
