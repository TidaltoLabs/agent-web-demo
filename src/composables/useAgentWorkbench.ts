import { AgentClient, SessionStorageSeqStore, type StreamReconnectEvent } from "@tidaltolabs/agent-client";
import type { AsyncTaskRecord, HitlAction, HitlResolution, ToolAuditRecord, TurnAuditRecord } from "@tidaltolabs/agent-protocol";
import { ConversationSessionController, TaskBoardController, getTurnPhaseCategory, getVisibleSteps, type ConversationSessionState, type TaskBoardState } from "@tidaltolabs/agent-state";
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { createMockAgentFetch } from "../mock/mockFetch.js";
import { getArtifactDownloadPath, triggerBlobDownload } from "../utils/blobDownload.js";

/** `useAgentWorkbench` 的可选运行时配置（支持测试或真实宿主注入鉴权与自定义 fetch）。 */
export interface UseAgentWorkbenchOptions {
  initialMode?: "mock" | "remote";
  initialBaseUrl?: string;
  remoteFetchImpl?: typeof fetch;
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
  onUnauthorized?: () => Promise<void> | void;
  credentials?: RequestCredentials;
}

/**
 * Vue 3 无头工作台组合式适配器：
 * 以 `sessionState` 与 `clientRef` 为单一事实源，全部视图字段纯 `computed` 派生，
 * 复用 `ConversationSessionController` 与 `TaskBoardController` 原生能力，零手工代理壳与静默吞错。
 */
export function useAgentWorkbench(options: UseAgentWorkbenchOptions = {}) {
  const backendMode = ref<"mock" | "remote">(options.initialMode ?? "mock");
  const remoteBaseUrl = ref<string>(options.initialBaseUrl ?? "http://127.0.0.1:8000");
  const turnAudits = ref<TurnAuditRecord[]>([]);
  const toolAudits = ref<ToolAuditRecord[]>([]);
  const logs = ref<string[]>([]);
  const reconnectEvents = ref<StreamReconnectEvent[]>([]);
  const localError = ref<string | null>(null);
  const activeReaderTask = shallowRef<AsyncTaskRecord | null>(null);
  let taskBoardController = new TaskBoardController();
  const seqStore = new SessionStorageSeqStore("agent_web_demo:");
  const appendLog = (line: string) => { logs.value = [...logs.value.slice(-49), line]; };
  const mockFetch = createMockAgentFetch({ onRequestLog: appendLog });
  const isAbort = (err: unknown): boolean => err instanceof Error && err.name === "AbortError";

  function recordError(err: unknown, context: string): void {
    const msg = err instanceof Error ? err.message : String(err);
    localError.value = `${context}：${msg}`;
    appendLog(`异常 [${context}] ${msg}`);
  }

  const handleReconnect = (ev: StreamReconnectEvent) => {
    reconnectEvents.value = [...reconnectEvents.value, ev];
    appendLog(`客户端自动重连 #${ev.attempt} (携带 ?afterSeq=${ev.afterSeq})`);
  };

  const buildRuntime = () => {
    const isMock = backendMode.value === "mock";
    const client = new AgentClient({
      baseUrl: isMock ? "" : remoteBaseUrl.value, fetchImpl: isMock ? mockFetch : (options.remoteFetchImpl ?? globalThis.fetch.bind(globalThis)),
      getHeaders: isMock ? undefined : options.getHeaders, onUnauthorized: isMock ? undefined : options.onUnauthorized,
      credentials: isMock ? undefined : options.credentials, seqStore, maxRetries: 3, initialBackoffMs: 30,
    });
    const session = new ConversationSessionController({
      client,
      defaultMode: "assistant",
      taskBoard: taskBoardController,
      batchFrames: true,
      conversationsEnabled: isMock ? true : conversationsEnabled,
      onReconnect: handleReconnect,
    });
    return { client, session };
  };

  let runtimeEpoch = 0;
  let conversationsEnabled = true;
  let capabilitiesPromise: Promise<boolean> | null = null;
  const seed = buildRuntime();
  let sessionInstance = seed.session;
  const clientRef = shallowRef<AgentClient>(seed.client);
  const sessionState = shallowRef<ConversationSessionState>(sessionInstance.getState());
  const taskBoardState = shallowRef<TaskBoardState>(taskBoardController.getState());
  let unsubSession = sessionInstance.subscribe((snap) => { sessionState.value = snap; });
  let unsubTasks = taskBoardController.subscribe((snap) => { taskBoardState.value = snap; });

  const resetLocalRuntimeState = () => {
    activeReaderTask.value = null;
    localError.value = null;
    turnAudits.value = [];
    toolAudits.value = [];
    reconnectEvents.value = [];
  };
  /** 切换模式或服务地址时重建运行时并彻底销毁旧会话与任务看板控制器。 */
  function rebuildRuntime(): void {
    runtimeEpoch += 1; unsubSession(); unsubTasks();
    capabilitiesPromise = null;
    sessionInstance.dispose(); taskBoardController.dispose();
    resetLocalRuntimeState();
    if (backendMode.value === "mock") conversationsEnabled = true;
    taskBoardController = new TaskBoardController();
    taskBoardState.value = taskBoardController.getState();
    unsubTasks = taskBoardController.subscribe((snap) => { taskBoardState.value = snap; });
    const next = buildRuntime();
    clientRef.value = next.client; sessionInstance = next.session;
    sessionState.value = sessionInstance.getState();
    unsubSession = sessionInstance.subscribe((snap) => { sessionState.value = snap; });
  }

  /** 统一异步守卫：按代际过滤过期异常并写入可观测错误态，杜绝静默吞错。 */
  async function runGuarded<T>(label: string, task: () => Promise<T>, fallback: T): Promise<T> {
    const epoch = runtimeEpoch;
    try {
      return await task();
    } catch (err) {
      if (epoch === runtimeEpoch && !isAbort(err)) recordError(err, label);
      return fallback;
    }
  }

  const conversations = computed(() => sessionState.value.conversations);
  const historyTurns = computed(() => sessionState.value.turns);
  const turnState = computed(() => sessionState.value.activeTurn);
  const conversationUid = computed<string | null>(
    () => sessionState.value.currentConversationUid ?? (backendMode.value === "mock" ? "conv_demo_1" : null)
  );
  const isStreaming = computed(() => sessionState.value.streaming);
  const visibleSteps = computed(() => getVisibleSteps(turnState.value));
  const phaseCategory = computed(() => getTurnPhaseCategory(turnState.value.phase));
  const errorMessage = computed(() => localError.value ?? sessionState.value.error);
  const turnController = computed(() => { void clientRef.value; return sessionInstance.turnController; });

  /** remote 模式下探测服务端特性开关，探测失败（如 404）默认启用会话端点。 */
  async function probeCapabilities(epoch: number): Promise<boolean> {
    if (backendMode.value === "mock") {
      conversationsEnabled = true;
      sessionInstance.setConversationsEnabled(true);
      return true;
    }
    try {
      const caps = await clientRef.value.getCapabilities();
      if (epoch !== runtimeEpoch) return conversationsEnabled;
      const enabled = caps?.features?.conversations !== false;
      conversationsEnabled = enabled;
      sessionInstance.setConversationsEnabled(enabled);
      if (!enabled) appendLog("服务端声明 conversations=false，已启用无表模式并跳过 /conversations 请求");
      return enabled;
    } catch (err) {
      if (epoch !== runtimeEpoch || isAbort(err)) return conversationsEnabled;
      conversationsEnabled = true;
      sessionInstance.setConversationsEnabled(true);
      appendLog(`探测 /capabilities 未成功，默认启用会话端点：${err instanceof Error ? err.message : String(err)}`);
      return true;
    }
  }

  /** 启动运行时初始拉取：remote 模式下先探测能力开关再按需加载会话列表。 */
  function bootstrapRuntime(): void {
    const epoch = runtimeEpoch;
    void refreshAudits();
    if (backendMode.value === "mock") {
      conversationsEnabled = true;
      capabilitiesPromise = null;
      sessionInstance.setConversationsEnabled(true);
      void loadConversations();
      return;
    }
    const probe = probeCapabilities(epoch);
    capabilitiesPromise = probe;
    void probe.then((enabled) => {
      if (epoch === runtimeEpoch && capabilitiesPromise === probe) capabilitiesPromise = null;
      if (epoch === runtimeEpoch && enabled) void loadConversations();
    });
  }

  const loadConversations = () => {
    if (!conversationsEnabled) return Promise.resolve(undefined);
    return runGuarded("加载会话列表", () => sessionInstance.loadConversations(), undefined);
  };
  const refreshAudits = () =>
    runGuarded("刷新审计台账", async () => {
      const epoch = runtimeEpoch;
      const [turns, tools] = await Promise.all([clientRef.value.listTurnAudits(), clientRef.value.listToolAudits()]);
      if (epoch === runtimeEpoch) { turnAudits.value = turns; toolAudits.value = tools; }
    }, undefined);
  const refreshBoard = (epoch: number, cid?: string | null) =>
    taskBoardController.refresh(clientRef.value, cid ?? undefined).catch((err) => {
      if (epoch === runtimeEpoch && !isAbort(err)) recordError(err, "刷新任务看板");
    });
  const syncAfterTurn = async (epoch: number, cid?: string | null) => {
    if (epoch !== runtimeEpoch) return;
    await Promise.all([refreshBoard(epoch, cid), loadConversations(), refreshAudits()]);
  };
  const selectConversation = (targetCid: string) => {
    localError.value = null;
    return runGuarded("切换会话", async () => {
      const epoch = runtimeEpoch;
      await sessionInstance.selectConversation(targetCid);
      if (epoch !== runtimeEpoch) return;
      await refreshBoard(epoch, targetCid);
      appendLog(`切换会话 ${targetCid} -> 水合 ${historyTurns.value.length} 条历史消息`);
    }, undefined);
  };
  const deleteConversation = (targetCid: string) =>
    runGuarded("删除会话", async () => {
      const epoch = runtimeEpoch;
      const deleted = await sessionInstance.deleteConversation(targetCid);
      if (epoch === runtimeEpoch && deleted) appendLog(`已删除会话 ${targetCid}`);
      return deleted;
    }, false);
  const sendMessage = (message: string, hitlResolution?: HitlResolution) => {
    localError.value = null;
    reconnectEvents.value = [];
    const epoch = runtimeEpoch;
    return runGuarded("发送消息", async () => {
      if (capabilitiesPromise) {
        await capabilitiesPromise;
        if (epoch !== runtimeEpoch) return;
      }
      const cid = await sessionInstance.sendMessage(message, {
        mode: "assistant",
        conversationUid: conversationUid.value ?? undefined,
        hitlResolution,
      });
      await syncAfterTurn(epoch, cid || conversationUid.value);
    }, undefined);
  };
  const submitHitlForm = async (values: Record<string, unknown>, action: HitlAction = "confirm", customInput?: string) => {
    // 与 M35b 及后端 FastAPI schemas.py 100% 对齐：仅 confirm 传 approved=true，revise/cancel 必须传 false
    const res = sessionInstance.turnController.buildFormHitlResolution(values, action === "cancel" ? undefined : [action], action === "confirm", { action, customInput });
    if (!res) return;
    const label = action === "cancel" ? "取消表单操作" : action === "revise" ? `调整方案: ${customInput || "表单修订"}` : "提交结构化表单配置";
    await sendMessage(label, res);
  };
  const resumeIfActive = () => {
    localError.value = null;
    const epoch = runtimeEpoch;
    const cid = conversationUid.value ?? undefined;
    const board = taskBoardController;
    board.startAutoRefresh(clientRef.value, { conversationUid: cid, intervalMs: 1500 });
    return runGuarded<string | null>("探测续流", async () => {
      let failed = false;
      try { const runId = await sessionInstance.resumeIfActive(cid); await syncAfterTurn(epoch, cid); return runId; }
      catch (err) { failed = true; throw err; }
      finally { if (failed || board.getState().activeCount === 0 || epoch !== runtimeEpoch) board.stopAutoRefresh(); }
    }, null);
  };
  const cancelCurrentRun = async () => {
    if (!(await sessionInstance.cancelActiveRun()) && sessionState.value.error) localError.value = `取消运行：${sessionState.value.error}`;
  };
  const cancelTask = (taskUid: string) => runGuarded("取消任务", () => taskBoardController.cancelTask(clientRef.value, taskUid), false);
  const downloadArtifact = (task: AsyncTaskRecord) =>
    runGuarded("下载产物", async () => {
      const blob = await clientRef.value.requestBlob(getArtifactDownloadPath(task));
      triggerBlobDownload(blob, task.artifact?.filename || `${task.title || task.taskUid}.bin`);
    }, undefined);
  const openReportReader = (task: AsyncTaskRecord) => { activeReaderTask.value = task; };
  const closeReportReader = () => { activeReaderTask.value = null; };
  const taskBoardRef = computed(() => { void clientRef.value; return taskBoardController; });

  watch([backendMode, remoteBaseUrl], () => { rebuildRuntime(); bootstrapRuntime(); });
  onMounted(() => { bootstrapRuntime(); });
  onUnmounted(() => {
    runtimeEpoch += 1;
    unsubSession();
    unsubTasks();
    sessionInstance.dispose();
    taskBoardController.dispose();
    // 显式销毁断点 seq 存储，清理 250ms 节流尾写定时器避免组件卸载后残留
    seqStore.dispose();
  });

  return {
    backendMode, remoteBaseUrl, conversationUid, conversations, historyTurns, turnAudits, toolAudits,
    logs, reconnectEvents, turnState, visibleSteps, phaseCategory, errorMessage, taskBoardState,
    activeReaderTask, isStreaming, client: clientRef, turnController, taskBoardController: taskBoardRef,
    loadConversations, selectConversation, deleteConversation, refreshAudits, sendMessage,
    submitHitlForm, resumeIfActive, cancelCurrentRun, cancelTask, downloadArtifact,
    openReportReader, closeReportReader,
  };
}
