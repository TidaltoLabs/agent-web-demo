<script setup lang="ts">
import { AgentClientError, type AgentClient } from "@tidaltolabs/agent-client";
import type { AsyncTaskRecord } from "@tidaltolabs/agent-protocol";
import { computed, onUnmounted, ref, watch } from "vue";
import { getArtifactDownloadPath, triggerBlobDownload } from "../utils/blobDownload.js";
import { SANDBOX_CSP_META, escapeHtml, sanitizeHtmlDocument } from "../utils/htmlSanitizer.js";

export type ReaderPreviewMode = "continuous" | "paginated";

interface PreviewPayload {
  title?: string;
  html?: string;
  markdown?: string;
  pageCount?: number;
  theme?: string;
}

const props = withDefaults(
  defineProps<{
    open: boolean;
    task: AsyncTaskRecord | null;
    client: AgentClient;
    initialMode?: ReaderPreviewMode;
    debounceMs?: number;
  }>(),
  {
    initialMode: "continuous",
    debounceMs: 180,
  }
);

const emit = defineEmits<{
  close: [];
  exported: [filename: string, bytes: number];
}>();

const mode = ref<ReaderPreviewMode>(props.initialMode);
const zoomPct = ref<number>(100);
const selectedTheme = ref<string>("formal-report");
const loading = ref<boolean>(false);
const exporting = ref<boolean>(false);
const downloadingSource = ref<boolean>(false);
const errorMessage = ref<string | null>(null);
const fallbackNotice = ref<string>("");
const exportStatus = ref<string>("");
const pageCount = ref<number>(1);
const rawPreviewHtml = ref<string>("");

let activeReqSeq = 0;
let activeExportSeq = 0;
let activeSourceSeq = 0;
let zoomTimer: ReturnType<typeof setTimeout> | null = null;
let activeAbort: AbortController | null = null;
let exportAbort: AbortController | null = null;
let sourceAbort: AbortController | null = null;

function formatRequestError(err: unknown, prefix: string): string {
  if (err instanceof AgentClientError) {
    const codePart = err.code ? ` · ${err.code}` : "";
    const msgPart = err.message ? `：${err.message}` : "";
    return `${prefix}（HTTP ${err.status}${codePart}）${msgPart}`;
  }
  return err instanceof Error ? err.message : prefix;
}

function buildSafeSrcdoc(bodyHtml: string, currentMode: ReaderPreviewMode, zoom: number, title: string): string {
  const safeScale = (Math.max(50, Math.min(200, zoom)) / 100).toFixed(2);
  const { bodyHtml: safeBody, stylesCss } = sanitizeHtmlDocument(bodyHtml);
  const safeTitle = escapeHtml(title || "专项报告预览");
  const modeCss =
    currentMode === "paginated"
      ? ".reader-root{background:#e2e8f0;padding:18px;} .reader-page,.page{background:#fff;max-width:794px;margin:0 auto 16px;padding:28px 34px;box-shadow:0 2px 10px rgba(15,23,42,.12);border-radius:4px;}"
      : ".reader-root{background:#fff;max-width:860px;margin:0 auto;padding:24px 30px;}";
  const extraStyleBlock = stylesCss ? `<style>${stylesCss}</style>` : "";

  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    SANDBOX_CSP_META,
    `<title>${safeTitle}</title>`,
    "<style>html,body{margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;line-height:1.65;}",
    `.reader-stage{transform-origin:top center;transform:scale(${safeScale});}`,
    `${modeCss}`,
    "h1,h2,h3{color:#1e293b;margin-top:1.1em;} table{border-collapse:collapse;width:100%;margin:12px 0;} th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left;}",
    "</style>",
    extraStyleBlock,
    "</head>",
    `<body><div class="reader-root"><div class="reader-stage">${safeBody}</div></div></body></html>`,
  ].join("");
}

const renderedSrcdoc = computed(() => {
  if (!rawPreviewHtml.value) {
    return "";
  }
  return buildSafeSrcdoc(
    rawPreviewHtml.value,
    mode.value,
    zoomPct.value,
    props.task?.title || "专项报告在线阅读"
  );
});

function clearPendingAsync(): void {
  if (zoomTimer !== null) {
    clearTimeout(zoomTimer);
    zoomTimer = null;
  }
  activeAbort?.abort();
  activeAbort = null;
  activeReqSeq += 1;
  exportAbort?.abort();
  exportAbort = null;
  activeExportSeq += 1;
  exporting.value = false;
  sourceAbort?.abort();
  sourceAbort = null;
  activeSourceSeq += 1;
  downloadingSource.value = false;
}

async function loadPreview(): Promise<void> {
  if (!props.open || !props.task) {
    return;
  }
  const targetTaskUid = props.task.taskUid;
  const targetMode = mode.value;
  const targetScale = (zoomPct.value / 100).toFixed(2);
  const mySeq = ++activeReqSeq;
  activeAbort?.abort();
  const ac = new AbortController();
  activeAbort = ac;

  loading.value = true;
  errorMessage.value = null;
  fallbackNotice.value = "";

  const targetTask = props.task;
  const encodedUid = encodeURIComponent(targetTaskUid);
  const endpoint =
    targetMode === "paginated"
      ? `/tasks/${encodedUid}/report/paged-preview?scale=${targetScale}&theme=${encodeURIComponent(selectedTheme.value)}`
      : `/tasks/${encodedUid}/report/preview?scale=${targetScale}`;

  try {
    const payload = await props.client.requestJson<PreviewPayload>(endpoint, {
      method: "GET",
      signal: ac.signal,
    });
    // 二次校验序列号，严格丢弃慢请求回写的过期响应
    if (mySeq !== activeReqSeq || !props.open || props.task?.taskUid !== targetTaskUid) {
      return;
    }
    const htmlContent =
      typeof payload.html === "string" && payload.html.trim()
        ? payload.html
        : `<article><h2>${escapeHtml(payload.title || targetTask.title)}</h2><pre>${escapeHtml(payload.markdown || "")}</pre></article>`;
    rawPreviewHtml.value = htmlContent;
    pageCount.value = typeof payload.pageCount === "number" && payload.pageCount >= 1 ? payload.pageCount : 1;
  } catch (err) {
    if (mySeq !== activeReqSeq || ac.signal.aborted) {
      return;
    }
    // 对齐真 FastAPI：报告预览端点返 404 且存在 artifactUid 时，优雅降级为拉取 /artifacts/{uid} 原文预览
    if (err instanceof AgentClientError && err.status === 404 && targetTask.artifact?.artifactUid) {
      try {
        const blob = await props.client.requestBlob(getArtifactDownloadPath(targetTask), {
          method: "GET",
          signal: ac.signal,
        });
        if (mySeq !== activeReqSeq || !props.open || props.task?.taskUid !== targetTaskUid) {
          return;
        }
        const lowerName = (targetTask.artifact.filename || "").toLowerCase();
        const isPdf = blob.type.includes("pdf") || lowerName.endsWith(".pdf");
        const rawText = isPdf ? "" : await blob.text();
        // 二次校验序列号与窗口状态，防止慢 blob.text() 解码结束后覆盖新请求结果
        if (mySeq !== activeReqSeq || !props.open || props.task?.taskUid !== targetTaskUid) {
          return;
        }
        rawPreviewHtml.value = isPdf
          ? `<article><h2>${escapeHtml(targetTask.title)}</h2><p>当前服务端未提供在线报告渲染端点，且产物为 PDF 二进制文件，请点击右上角「下载原文」查看。</p></article>`
          : `<article><h2>${escapeHtml(targetTask.title)}</h2><pre>${escapeHtml(rawText)}</pre></article>`;
        pageCount.value = 1;
        fallbackNotice.value = "当前服务端未提供在线报告渲染端点，已降级为 /artifacts/{uid} 原始产物安全预览。";
        return;
      } catch (fallbackErr) {
        if (mySeq !== activeReqSeq || ac.signal.aborted) {
          return;
        }
        rawPreviewHtml.value = "";
        errorMessage.value = formatRequestError(fallbackErr, "降级拉取原文预览失败");
        return;
      }
    }
    rawPreviewHtml.value = "";
    errorMessage.value = formatRequestError(err, "预览加载失败");
  } finally {
    if (mySeq === activeReqSeq) {
      loading.value = false;
      if (activeAbort === ac) {
        activeAbort = null;
      }
    }
  }
}

function switchMode(nextMode: ReaderPreviewMode): void {
  if (zoomTimer !== null) {
    clearTimeout(zoomTimer);
    zoomTimer = null;
  }
  mode.value = nextMode;
  void loadPreview();
}

function scheduleZoom(nextZoom: number): void {
  const clamped = Math.max(50, Math.min(200, Math.round(nextZoom)));
  zoomPct.value = clamped;
  if (zoomTimer !== null) {
    clearTimeout(zoomTimer);
  }
  zoomTimer = setTimeout(() => {
    zoomTimer = null;
    void loadPreview();
  }, Math.max(0, props.debounceMs));
}

async function exportPdf(): Promise<void> {
  if (!props.open || !props.task || exporting.value) return;
  const targetTask = props.task;
  const targetTaskUid = targetTask.taskUid;
  const myExpSeq = ++activeExportSeq;
  exportAbort?.abort();
  const ac = new AbortController();
  exportAbort = ac;

  exporting.value = true;
  exportStatus.value = "";
  errorMessage.value = null;
  const encodedUid = encodeURIComponent(targetTaskUid);
  try {
    const blob = await props.client.requestBlob(`/tasks/${encodedUid}/report/pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ac.signal,
      body: JSON.stringify({
        title: targetTask.title,
        theme: selectedTheme.value,
        scale: zoomPct.value / 100,
      }),
    });
    if (myExpSeq !== activeExportSeq || !props.open || props.task?.taskUid !== targetTaskUid) {
      return;
    }
    const outName = (targetTask.artifact?.filename || targetTask.title || "report").replace(/\.md$/i, "") + ".pdf";
    triggerBlobDownload(blob, outName);
    exportStatus.value = `已导出 PDF：${outName}（${blob.size} B）`;
    emit("exported", outName, blob.size);
  } catch (err) {
    if (myExpSeq !== activeExportSeq || ac.signal.aborted) {
      return;
    }
    if (err instanceof AgentClientError && err.status === 404) {
      const lowerName = (targetTask.artifact?.filename || "").toLowerCase();
      if (targetTask.artifact?.artifactUid && (lowerName.endsWith(".pdf") || targetTask.artifact.mimeType?.includes("pdf"))) {
        try {
          const blob = await props.client.requestBlob(getArtifactDownloadPath(targetTask), {
            method: "GET",
            signal: ac.signal,
          });
          if (myExpSeq !== activeExportSeq || !props.open || props.task?.taskUid !== targetTaskUid) {
            return;
          }
          const outName = targetTask.artifact.filename || `${targetTask.title || targetTaskUid}.pdf`;
          triggerBlobDownload(blob, outName);
          exportStatus.value = `已降级下载原始 PDF：${outName}（${blob.size} B）`;
          emit("exported", outName, blob.size);
          return;
        } catch (fallbackErr) {
          if (myExpSeq !== activeExportSeq || ac.signal.aborted) {
            return;
          }
          // 仅降级下载同样返回 404 时归入温和降级提示；非 404 异常明确展示错误信息
          if (!(fallbackErr instanceof AgentClientError && fallbackErr.status === 404)) {
            errorMessage.value = formatRequestError(fallbackErr, "降级下载原始 PDF 失败");
            return;
          }
        }
      }
      fallbackNotice.value = "当前服务端暂不支持服务端 PDF 导出端点（HTTP 404），请点击「下载原文」获取产物文件。";
      return;
    }
    errorMessage.value = formatRequestError(err, "PDF 导出失败");
  } finally {
    if (myExpSeq === activeExportSeq) {
      exporting.value = false;
      if (exportAbort === ac) {
        exportAbort = null;
      }
    }
  }
}

async function downloadSource(): Promise<void> {
  if (!props.open || !props.task || downloadingSource.value) return;
  const targetTask = props.task;
  const targetTaskUid = targetTask.taskUid;
  const mySeq = ++activeSourceSeq;
  sourceAbort?.abort();
  const ac = new AbortController();
  sourceAbort = ac;

  downloadingSource.value = true;
  errorMessage.value = null;
  try {
    const blob = await props.client.requestBlob(getArtifactDownloadPath(targetTask), {
      method: "GET",
      signal: ac.signal,
    });
    if (mySeq !== activeSourceSeq || !props.open || props.task?.taskUid !== targetTaskUid) {
      return;
    }
    const outName = targetTask.artifact?.filename || `${targetTask.title || targetTaskUid}.md`;
    triggerBlobDownload(blob, outName);
    exportStatus.value = `已下载原文：${outName}（${blob.size} B）`;
  } catch (err) {
    if (mySeq !== activeSourceSeq || ac.signal.aborted) {
      return;
    }
    errorMessage.value = formatRequestError(err, "原文下载失败");
  } finally {
    if (mySeq === activeSourceSeq) {
      downloadingSource.value = false;
      if (sourceAbort === ac) {
        sourceAbort = null;
      }
    }
  }
}

watch(
  () => [props.open, props.task?.taskUid] as const,
  ([isOpen, tid]) => {
    clearPendingAsync();
    exportStatus.value = "";
    fallbackNotice.value = "";
    errorMessage.value = null;
    if (isOpen && tid) {
      mode.value = props.initialMode;
      rawPreviewHtml.value = "";
      void loadPreview();
    } else {
      loading.value = false;
    }
  },
  { immediate: true }
);

watch(selectedTheme, () => {
  if (props.open && props.task && mode.value === "paginated") {
    void loadPreview();
  }
});

onUnmounted(() => {
  clearPendingAsync();
});
</script>

<template>
  <div v-if="open && task" class="reader-backdrop" data-testid="report-reader-drawer">
    <section class="reader-drawer">
      <header class="reader-header">
        <div>
          <strong class="reader-title">{{ task.title }}</strong>
          <span class="reader-sub">
            {{ mode === "paginated" ? `分页预览（共 ${pageCount} 页）` : "连续流式阅读" }} · {{ zoomPct }}%
          </span>
        </div>
        <button
          type="button"
          class="reader-close-btn"
          data-testid="reader-close-btn"
          @click="emit('close')"
        >
          关闭
        </button>
      </header>

      <div class="reader-toolbar">
        <div class="reader-btn-group">
          <button
            type="button"
            class="tool-btn"
            :class="{ active: mode === 'continuous' }"
            data-testid="reader-mode-continuous"
            @click="switchMode('continuous')"
          >
            连续阅读
          </button>
          <button
            type="button"
            class="tool-btn"
            :class="{ active: mode === 'paginated' }"
            data-testid="reader-mode-paginated"
            @click="switchMode('paginated')"
          >
            分页预览
          </button>
        </div>

        <div class="reader-zoom-box">
          <button
            type="button"
            class="tool-btn"
            data-testid="reader-zoom-out"
            :disabled="zoomPct <= 50"
            @click="scheduleZoom(zoomPct - 10)"
          >
            -10%
          </button>
          <input
            :value="zoomPct"
            type="range"
            min="50"
            max="200"
            step="10"
            data-testid="reader-zoom-input"
            @input="scheduleZoom(Number(($event.target as HTMLInputElement).value))"
          />
          <button
            type="button"
            class="tool-btn"
            data-testid="reader-zoom-in"
            :disabled="zoomPct >= 200"
            @click="scheduleZoom(zoomPct + 10)"
          >
            +10%
          </button>
        </div>

        <div class="reader-export-box">
          <select v-model="selectedTheme" class="theme-select" data-testid="reader-theme-select">
            <option value="formal-report">正式报告主题</option>
            <option value="business-brief">商务简报主题</option>
          </select>
          <button
            type="button"
            class="tool-btn"
            data-testid="reader-download-source"
            :disabled="downloadingSource"
            @click="downloadSource"
          >
            {{ downloadingSource ? "下载中..." : "下载原文" }}
          </button>
          <button
            type="button"
            class="export-pdf-btn"
            data-testid="reader-export-pdf"
            :disabled="exporting"
            @click="exportPdf"
          >
            {{ exporting ? "导出中..." : "导出 PDF" }}
          </button>
        </div>
      </div>

      <div v-if="exportStatus" class="reader-export-banner" data-testid="reader-export-status">
        {{ exportStatus }}
      </div>
      <div v-if="fallbackNotice" class="reader-fallback-banner" data-testid="reader-fallback-banner">
        {{ fallbackNotice }}
      </div>
      <div v-if="errorMessage" class="reader-error-banner" data-testid="reader-error-banner">
        {{ errorMessage }}
      </div>

      <div class="reader-viewport">
        <div v-if="loading && !renderedSrcdoc" class="reader-loading" data-testid="reader-loading">
          正在渲染报告内容...
        </div>
        <iframe
          v-else
          sandbox=""
          :srcdoc="renderedSrcdoc"
          class="reader-iframe"
          data-testid="reader-iframe"
          title="报告在线阅读预览"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.reader-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  justify-content: flex-end;
  z-index: 60;
}
.reader-drawer {
  width: min(860px, 95vw);
  height: 100vh;
  background: #fff;
  display: flex;
  flex-direction: column;
  box-shadow: -6px 0 24px rgba(15, 23, 42, 0.2);
}
.reader-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid #e2e8f0;
}
.reader-title {
  font-size: 15px;
  color: #0f172a;
  margin-right: 10px;
}
.reader-sub {
  font-size: 12px;
  color: #64748b;
}
.reader-close-btn {
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #334155;
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
}
.reader-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: space-between;
  align-items: center;
  padding: 8px 16px;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}
.reader-btn-group,
.reader-zoom-box,
.reader-export-box {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tool-btn {
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #1e293b;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.tool-btn.active {
  background: #eff6ff;
  border-color: #2563eb;
  color: #1d4ed8;
  font-weight: 600;
}
.tool-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.theme-select {
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 12px;
  background: #fff;
}
.export-pdf-btn {
  border: none;
  background: #2563eb;
  color: #fff;
  border-radius: 6px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.export-pdf-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.reader-export-banner {
  padding: 6px 16px;
  background: #ecfdf5;
  color: #047857;
  font-size: 12px;
  border-bottom: 1px solid #a7f3d0;
}
.reader-fallback-banner {
  padding: 6px 16px;
  background: #fffbeb;
  color: #92400e;
  font-size: 12px;
  border-bottom: 1px solid #fde68a;
}
.reader-error-banner {
  padding: 6px 16px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
  border-bottom: 1px solid #fecaca;
}
.reader-viewport {
  flex: 1;
  overflow: hidden;
  display: flex;
  background: #f1f5f9;
}
.reader-loading {
  margin: auto;
  font-size: 13px;
  color: #475569;
}
.reader-iframe {
  width: 100%;
  height: 100%;
  border: none;
  background: #fff;
}
</style>
