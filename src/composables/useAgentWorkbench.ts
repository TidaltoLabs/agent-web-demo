import {
  AgentClient,
  SessionStorageSeqStore,
  type StreamReconnectEvent,
} from "@tidaltolabs/agent-client";
import {
  TaskBoardController,
  TurnController,
  type TaskBoardState,
  type TurnViewState,
} from "@tidaltolabs/agent-state";
import { computed, onUnmounted, ref, shallowRef } from "vue";
import { createMockAgentFetch } from "../mock/mockFetch.js";

/**
 * Vue 3 组合式工作台适配器（仅几十行胶水代码即完成断流续流、事件归约与任务看板对接）。
 * 其他前端框架（React / Svelte / Solid）可直接照此模式封装 hooks/stores。
 */
export function useAgentWorkbench() {
  const backendMode = ref<"mock" | "remote">("mock");
  const remoteBaseUrl = ref<string>("http://127.0.0.1:8000");
  const conversationUid = ref<string>("conv_demo_1");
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

  onUnmounted(() => {
    unsubTurn();
    unsubTasks();
    abortCtrl?.abort();
    taskBoardController.stopAutoRefresh();
  });

  const isStreaming = computed(() => turnState.value.status === "streaming");

  async function sendMessage(
    message: string,
    hitlResolution?: { requestId: string; selectedOptionId: string; approved?: boolean }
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
    await taskBoardController.refresh(client, cid).catch(() => undefined);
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
    logs,
    reconnectEvents,
    turnState,
    taskBoardState,
    isStreaming,
    turnController,
    taskBoardController,
    sendMessage,
    resumeIfActive,
    cancelCurrentRun,
    cancelTask,
  };
}
