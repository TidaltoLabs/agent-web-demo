<script setup lang="ts">
import type { AsyncTaskRecord } from "@tidaltolabs/agent-protocol";
import type { TaskBoardState } from "@tidaltolabs/agent-state";

defineProps<{
  board: TaskBoardState;
}>();

defineEmits<{
  cancelTask: [taskUid: string];
  openReader: [task: AsyncTaskRecord];
  downloadArtifact: [task: AsyncTaskRecord];
}>();

function isReadableReportTask(task: AsyncTaskRecord): boolean {
  if (task.status !== "succeeded") return false;
  if (task.taskType === "deep_report") return true;
  const fname = task.artifact?.filename?.toLowerCase() ?? "";
  return fname.endsWith(".md") || fname.endsWith(".pdf");
}
</script>

<template>
  <aside class="task-panel" data-testid="async-task-panel">
    <div class="panel-header">
      <span>异步交付看板</span>
      <span class="active-badge">进行中 {{ board.activeCount }}</span>
    </div>

    <div v-if="board.tasks.length === 0" class="empty">暂无异步后台任务</div>

    <div v-for="task in board.tasks" :key="task.taskUid" class="task-card" :data-task-uid="task.taskUid">
      <div class="task-top">
        <strong>{{ task.title }}</strong>
        <span class="task-status">{{ task.status }}</span>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" :style="{ width: `${task.progressPct}%` }" />
      </div>
      <div class="task-meta">
        <span>{{ task.stage ?? "queued" }} · {{ task.progressPct }}%</span>
        <button
          v-if="task.status === 'queued' || task.status === 'running'"
          type="button"
          class="cancel-btn"
          @click="$emit('cancelTask', task.taskUid)"
        >
          取消
        </button>
      </div>
      <div v-if="task.artifact" class="artifact-link">
        产出文件：<code>{{ task.artifact.filename }}</code> ({{ task.artifact.sizeBytes }} B)
        <button
          v-if="isReadableReportTask(task)"
          type="button"
          class="reader-btn"
          data-testid="open-reader-btn"
          :data-task-uid="task.taskUid"
          @click="$emit('openReader', task)"
        >
          在线阅读
        </button>
        <button
          type="button"
          class="download-btn"
          data-testid="download-artifact-btn"
          :data-task-uid="task.taskUid"
          @click="$emit('downloadArtifact', task)"
        >
          下载产物
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.task-panel {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 12px;
  background: #fff;
}
.panel-header {
  display: flex;
  justify-content: space-between;
  font-weight: 600;
  font-size: 14px;
  margin-bottom: 10px;
}
.active-badge {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #e0f2fe;
  color: #0369a1;
}
.empty {
  font-size: 12px;
  color: #64748b;
}
.task-card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 10px;
  margin-bottom: 8px;
  font-size: 12px;
}
.task-top {
  display: flex;
  justify-content: space-between;
  margin-bottom: 6px;
}
.progress-bar {
  height: 6px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
  margin-bottom: 6px;
}
.progress-fill {
  height: 100%;
  background: #2563eb;
  transition: width 0.2s ease;
}
.task-meta {
  display: flex;
  justify-content: space-between;
  color: #475569;
}
.cancel-btn {
  border: none;
  background: transparent;
  color: #dc2626;
  cursor: pointer;
}
.artifact-link {
  margin-top: 6px;
  color: #166534;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.reader-btn {
  border: 1px solid #2563eb;
  background: #eff6ff;
  color: #1d4ed8;
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 11px;
  cursor: pointer;
}
.download-btn {
  border: 1px solid #059669;
  background: #ecfdf5;
  color: #047857;
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 11px;
  cursor: pointer;
}
</style>
