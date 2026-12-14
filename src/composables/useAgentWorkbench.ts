import {
  AgentClient,
  SessionStorageSeqStore,
  type ConversationSummary,
  type StreamReconnectEvent,
} from "@tidaltolabs/agent-client";
import type {
  AsyncTaskRecord,
  HitlAction,
  HitlResolution,
  ToolAuditRecord,
  TurnAuditRecord,
  TurnSnapshot,
} from "@tidaltolabs/agent-protocol";
import {
  ConversationSessionController,
  TaskBoardController,
  createInitialTurnState,
  dehydrateTurnState,
  getTurnPhaseCategory,
  getVisibleSteps,
  type SessionTurnItem,
  type TaskBoardState,
  type TurnViewState,
} from "@tidaltolabs/agent-state";
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { createMockAgentFetch } from "../mock/mockFetch.js";

/**
 * Vue 3 组合式工作台适配器（接入 v1.0.0-beta.6 无头编排范式）：
 * 复用单实例 `AgentClient` + `ConversationSessionController`（内置 `FrameBatcher` RAF 合帧）、
 * `createInitialTurnState()`、`dehydrateTurnState()`、`getTurnPhaseCategory()` 与 `getVisibleSteps()` 过滤，同步侧边任务看板与 12 态 LT 状态机遥测。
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

  const turnState = shallowRef<TurnViewState>(createInitialTurnState());
  const taskBoardState = shallowRef<TaskBoardState>(taskBoardController.getState());
  const activeReaderTask = shallowRef<AsyncTaskRecord | null>(null);
  const activeFetch = computed<typeof fetch>(() =>
    backendMode.value === "mock" ? mockFetch : globalThis.fetch.bind(globalThis)
  );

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
    taskBoardController.bindConversation(conversationUid.value);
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
    buildHitlResolution: (
      optionId: string,
      approved = true,
      payload?: Record<string, unknown>,
      extra?: { action?: HitlAction; customInput?: string | null }
    ) => getSession().turnController.buildHitlResolution(optionId, approved, payload, extra),
    buildFormHitlResolution: (
      values: Record<string, unknown>,
      selectedOptionIds?: string[],
      approved?: boolean,
      extra?: { action?: HitlAction; customInput?: string | null }
    ) => getSession().turnController.buildFormHitlResolution(values, selectedOptionIds, approved, extra),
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
  const phaseCategory = computed(() => getTurnPhaseCategory(turnState.value.phase));

  async function selectConversation(targetCid: string): Promise<void> {
    const epoch = runtimeEpoch;
    resumeAbortController?.abort();
    conversationUid.value = targetCid;
    taskBoardController.bindConversation(targetCid);
    const session = getSession();
    await session.selectConversation(targetCid);
    if (epoch !== runtimeEpoch) return;
    const snap = session.getState();
    historyTurns.value = snap.turns;
    const latestAssistantTurn = [...snap.turns]
      .reverse()
      .find((t) => t.role === "assistant" && t.view.status !== "idle");
    if (latestAssistantTurn && !snap.activeRunId) {
      const dehydrated = dehydrateTurnState(latestAssistantTurn.view);
      session.turnController.hydrate({
        ...dehydrated,
        conversationUid: dehydrated.conversationUid || targetCid,
      });
    } else if (!snap.activeRunId) {
      session.turnController.reset();
    }
    await taskBoardController.refresh(getClient(), targetCid).catch(() => undefined);
    appendLog(`切换会话 ${targetCid} -> 水合 ${historyTurns.value.length} 条历史消息`);
  }

  async function sendMessage(
    message: string,
    hitlResolution?: HitlResolution,
  ): Promise<void> {
    const epoch = runtimeEpoch;
    resumeAbortController?.abort();
    reconnectEvents.value = [];
    taskBoardController.bindConversation(conversationUid.value);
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
    taskBoardController.bindConversation(conversationUid.value);
    await Promise.all([
      taskBoardController.refresh(client, conversationUid.value).catch(() => undefined),
      loadConversations().catch(() => undefined),
      refreshAudits().catch(() => undefined),
    ]);
  }

  async function submitHitlForm(
    values: Record<string, unknown>,
    action: HitlAction = "confirm",
    customInput?: string
  ): Promise<void> {
    const resolution = turnController.buildFormHitlResolution(
      values,
      action === "cancel" ? undefined : [action],
      action !== "cancel",
      { action, customInput }
    );
    if (!resolution) return;
    const label =
      action === "cancel" ? "取消表单操作" : action === "revise" ? `调整方案: ${customInput || "表单修订"}` : "提交结构化表单配置";
    await sendMessage(label, resolution);
  }

  async function resumeIfActive(): Promise<string | null> {
    const epoch = runtimeEpoch;
    resumeAbortController?.abort();
    const ac = new AbortController();
    resumeAbortController = ac;
    const client = getClient();
    const session = getSession();
    taskBoardController.bindConversation(conversationUid.value);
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
      const boardTasks = taskBoardController.getState().tasks;
      if (resumedRunId === null && !boardTasks.some((t) => t.status === "queued" || t.status === "running")) {
        taskBoardController.stopAutoRefresh();
      }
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

  function openReportReader(task: AsyncTaskRecord): void {
    activeReaderTask.value = task;
  }

  function closeReportReader(): void {
    activeReaderTask.value = null;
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
    phaseCategory,
    taskBoardState,
    activeReaderTask,
    activeFetch,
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
    openReportReader,
    closeReportReader,
  };
}
