/** 解析任务产物下载路由：优先使用真 FastAPI 标准 `/artifacts/{artifactUid}`，缺失时回退任务维度路由。 */
export function getArtifactDownloadPath(task: {
  taskUid: string;
  artifact?: { artifactUid?: string | null } | null;
}): string {
  if (task.artifact?.artifactUid) {
    return `/artifacts/${encodeURIComponent(task.artifact.artifactUid)}`;
  }
  return `/tasks/${encodeURIComponent(task.taskUid)}/artifact/download`;
}

/** 清洗下载文件名：剥离控制字符与路径分隔符，屏蔽 `.` / `..` 特殊名。 */
function sanitizeDownloadFilename(filename: string): string {
  const cleaned = filename
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/[\\/]/g, "_")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "download.bin";
  }
  return cleaned;
}

/**
 * 触发浏览器真 Blob 文件下载：
 * 同步移除隐藏锚点节点，并支持延迟释放对象 URL（默认 `1000ms` 避免慢速下载器竞态中断）。
 *
 * @param blob - 已拉取的二进制响应体
 * @param filename - 期望保存的文件名
 * @param options - 可选释放延迟毫秒数（传 `0` 可立即同步回收）
 */
export function triggerBlobDownload(
  blob: Blob,
  filename: string,
  options: { revokeDelayMs?: number } = {}
): void {
  const safeName = sanitizeDownloadFilename(filename);
  const revokeDelayMs = Math.max(0, options.revokeDelayMs ?? 1000);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = safeName;
  anchor.rel = "noopener noreferrer";
  anchor.style.display = "none";

  try {
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    if (revokeDelayMs === 0) {
      URL.revokeObjectURL(objectUrl);
    } else {
      setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, revokeDelayMs);
    }
  }
}
