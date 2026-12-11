import {
  AgentClient,
  SessionStorageSeqStore,
  type ConversationSummary,
  type HitlResolution,
  type StreamReconnectEvent,
} from "@tidaltolabs/agent-client";
import type { ToolAuditRecord, TurnAuditRecord } from "@tidaltolabs/agent-protocol";
import {
  TaskBoardController,
  TurnController,
  normalizeConversationTurns,
  type SessionTurnItem,
  type TaskBoardState,
  type TurnViewState,
} from "@tidaltolabs/agent-state";
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { createMockAgentFetch } from "../mock/mockFetch.js";

/**
 * Vue 3 组合式工作台适配器（仅百余行胶水代码即完成断流续流、历史快照水合、自定义交付物、动态表单 HITL、任务看板与双审计台账对接）。
 * React / Svelte / Solid 项目可直接照此模式封装 hooks/stores。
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

  const turnController = new TurnController();
  const taskBoardController = new TaskBoardController();

  const turnState = shallowRef<TurnViewState>(turnController.getState());
  const taskBoardState = shallowRef<TaskBoardState>(taskBoardController.getState());

  const appendLog = (line: string) => {
    logs.value = [...logs.value.slice(-49), line];
  };

  let abortCtrl: AbortController | null = null;

  const seqStore = new SessionStorageSeqStore("agent_web_demo:");
  const mockFetch = createMockAgentFetch({ onRequestLog: appendLog });

  function getClient(): AgentClient {
    return new AgentClient({
      baseUrl: backendMode.value === "mock" ? "" : remoteBaseUrl.value,
      fetchImpl: backendMode.value === "mock" ? mockFetch : globalThis.fetch.bind(globalThis),
      seqStore,
      maxRetries: 3,
      initialBackoffMs: 30,
    });
  }

  const unsubTurn = turnController.subscribe((snap) => {
    turnState.value = snap;
    // 将流中出现的 async_task_created / updated 自动同步到侧边任务看板
    const taskList = Object.values(snap.tasks);
    if (taskList.length > 0 && snap.lastSeq > 0) {
      for (const t of taskList) {
        taskBoardController.applyFrame({
          event: "async_task_updated",
          seq: snap.lastSeq,
          payload: {
            seq: snap.lastSeq,
            taskUid: t.taskUid,
            status: t.status,
            stage: t.stage,
            progressPct: t.progressPct,
            artifact: t.artifact,
            errorMessage: t.errorMessage,
          },
        });
      }
    }
  });

  const unsubTasks = taskBoardController.subscribe((snap) => {
    taskBoardState.value = snap;
  });

  async function loadConversations(): Promise<void> {
    const client = getClient();
    conversations.value = await client.listConversations();
  }

  async function refreshAudits(): Promise<void> {
    const client = getClient();
    const [turns, tools] = await Promise.all([client.listTurnAudits(), client.listToolAudits()]);
    turnAudits.value = turns;
    toolAudits.value = tools;
  }

  onMounted(() => {
    void loadConversations().catch(() => undefined);
    void refreshAudits().catch(() => undefined);
  });

  onUnmounted(() => {
    unsubTurn();
    unsubTasks();
    abortCtrl?.abort();
    taskBoardController.stopAutoRefresh();
  });

  const isStreaming = computed(() => turnState.value.status === "streaming");

  async function selectConversation(targetCid: string): Promise<void> {
    abortCtrl?.abort();
    abortCtrl = new AbortController();
    conversationUid.value = targetCid;
    turnController.reset();

    const client = getClient();
    const detail = await client.getConversationDetail(targetCid);
    const normalized = normalizeConversationTurns(detail.messages);
    historyTurns.value = normalized;

    // 从最近一条包含 snapshot 的助手消息直接水合工作台渲染状态
    const latestAssistantMsg = [...detail.messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.metadata?.turnSnapshot);
    const rawSnapshot = latestAssistantMsg?.metadata?.turnSnapshot as Parameters<
      TurnController["hydrate"]
    >[0] | undefined;
    if (rawSnapshot) {
      turnController.hydrate(rawSnapshot);
    }

    appendLog(`切换会话 ${targetCid} -> 水合 ${normalized.length} 条历史消息`);
    if (detail.activeRunId) {
      await turnController.resumeIfActive(client, targetCid, {
        signal: abortCtrl.signal,
        onReconnect: (ev) => {
          reconnectEvents.value = [...reconnectEvents.value, ev];
          appendLog(`会话切换恢复重连 #${ev.attempt} (afterSeq=${ev.afterSeq})`);
        },
      });
    }
  }

  async function sendMessage(
    message: string,
    hitlResolution?: HitlResolution
  ): Promise<void> {
    abortCtrl?.abort();
    abortCtrl = new AbortController();
    reconnectEvents.value = [];
    turnController.reset();

    const client = getClient();
    const { conversationUid: cid, runId } = await client.startTurn({
      message,
      mode: "assistant",
      conversationUid: conversationUid.value,
      hitlResolution,
    });
    conversationUid.value = cid;
    taskBoardController.startAutoRefresh(client, { conversationUid: cid, intervalMs: 1500 });

    await turnController.runStream(client, runId, {
      conversationUid: cid,
      signal: abortCtrl.signal,
      onReconnect: (ev) => {
        reconnectEvents.value = [...reconnectEvents.value, ev];
        appendLog(`客户端自动重连 #${ev.attempt} (携带 ?afterSeq=${ev.afterSeq})`);
      },
    });
    await Promise.all([
      taskBoardController.refresh(client, cid).catch(() => undefined),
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
    abortCtrl?.abort();
    abortCtrl = new AbortController();
    const client = getClient();
    taskBoardController.startAutoRefresh(client, { conversationUid: conversationUid.value, intervalMs: 1500 });
    return turnController.resumeIfActive(client, conversationUid.value, {
      signal: abortCtrl.signal,
      onReconnect: (ev) => {
        reconnectEvents.value = [...reconnectEvents.value, ev];
        appendLog(`刷新恢复重连 #${ev.attempt} (afterSeq=${ev.afterSeq})`);
      },
    });
  }

  async function cancelCurrentRun(): Promise<void> {
    const rid = turnState.value.runId;
    abortCtrl?.abort();
    if (rid) {
      await getClient().cancelRun(rid).catch(() => undefined);
    }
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
