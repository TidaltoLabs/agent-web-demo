/**
 * Demo 专属 Checkpoint 视图模型、分数展示与离线归档打包辅助工具。
 *
 * 协议类型（`CheckpointRecord`、`CheckpointStatus`、`RuntimeRoutingPolicy`、`EvolveRunRecord` 等）
 * 已切换为直接从 `@tidaltolabs/agent-client` 导入；序列归一化、过拟合检测与短指纹工具
 * 已切换为直接从 `@tidaltolabs/agent-state` 导入，避免在样板仓维护重复副本。
 */
import type { CheckpointArchiveDownloadResult, CheckpointRecord } from "@tidaltolabs/agent-client";
import { formatShortSha } from "@tidaltolabs/agent-state";

/** 超管调试栏实测目标选项。 */
export type SuperAdminTargetSlot = "active" | "canary";

/** 供顶部调试栏与工作台徽章共享的当前实测版本摘要（包含 `checkpointSha` 短指纹）。 */
export interface ActiveCheckpointTargetSummary {
  readonly slot: SuperAdminTargetSlot;
  readonly runtimeKey: string;
  readonly checkpointId: string;
  readonly checkpointSha: string;
  readonly status: CheckpointRecord["status"];
}

/** Checkpoint 血缘审查附属信息（Diff 摘要与因果证据条目，演示视图模型）。 */
export interface CheckpointInspectionDetail {
  readonly checkpointId: string;
  readonly title: string;
  readonly diffSummary: string;
  readonly changedFiles: readonly string[];
  readonly causalEvidence: readonly string[];
}

/** 模拟跨代经验库 R 条目。 */
export interface ExperienceBankEntry {
  readonly id: string;
  readonly checkpointId: string;
  readonly decision: "approve" | "reject";
  readonly note: string;
  readonly recordedAt: string;
  readonly recordedBy: string;
}

/** SVG 分段折线结果（在 `null` 断点处强制断开，绝不补 `0`）。 */
export interface SegmentedSvgSeriesResult {
  readonly pathD: string;
  readonly segments: ReadonlyArray<ReadonlyArray<{ index: number; value: number; x: number; y: number }>>;
  readonly validPoints: ReadonlyArray<{ index: number; value: number; x: number; y: number }>;
  readonly nullIndices: readonly number[];
}

/**
 * 格式化分数显示文本：`null` 显式输出 `"未评分"`，其余保留指定小数位。
 */
export function formatScoreLabel(score: number | null | undefined, digits = 3): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return "未评分";
  }
  return score.toFixed(digits);
}

/**
 * 将包含 `null` 断点的指标序列构建为多段 SVG `path`：
 * 遇到 `null` 时立即断开当前线段，绝不连线伪造也不映射为 `0`。
 */
export function buildSegmentedSvgPaths(
  values: readonly (number | null)[],
  getX: (index: number) => number,
  getY: (value: number) => number
): SegmentedSvgSeriesResult {
  const segments: Array<Array<{ index: number; value: number; x: number; y: number }>> = [];
  const validPoints: Array<{ index: number; value: number; x: number; y: number }> = [];
  const nullIndices: number[] = [];
  let current: Array<{ index: number; value: number; x: number; y: number }> = [];

  for (let i = 0; i < values.length; i += 1) {
    const val = values[i];
    if (val === null || val === undefined || !Number.isFinite(val)) {
      nullIndices.push(i);
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    const pt = { index: i, value: val, x: getX(i), y: getY(val) };
    current.push(pt);
    validPoints.push(pt);
  }

  if (current.length > 0) {
    segments.push(current);
  }

  // 仅对连续 >= 2 个有效点生成线段路径；孤立单点由 SVG circle 圆点标记
  const pathParts = segments
    .filter((seg) => seg.length >= 2)
    .map((seg) =>
      seg
        .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
        .join(" ")
    );

  return {
    pathD: pathParts.join(" "),
    segments,
    validPoints,
    nullIndices,
  };
}

/** 将 UTF-8 字符串编码为字节数组。 */
function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** 写入 ASCII 字符串至 tar 头部指定偏移。 */
function writeTarString(target: Uint8Array, offset: number, length: number, value: string): void {
  const encoded = encodeUtf8(value);
  const copyLen = Math.min(encoded.length, length);
  for (let i = 0; i < copyLen; i += 1) {
    target[offset + i] = encoded[i] ?? 0;
  }
}

/** 写入八进制数值至 tar 头部指定偏移。 */
function writeTarOctal(target: Uint8Array, offset: number, length: number, value: number): void {
  const oct = Math.max(0, Math.floor(value)).toString(8);
  writeTarString(target, offset, length, oct.padStart(length - 1, "0") + "\0");
}

/**
 * 构建最小合规 POSIX ustar tar 归档字节流（零外部依赖，仅用于离线演示下载）。
 */
function buildUstarTarBytes(files: ReadonlyArray<{ name: string; content: string }>): Uint8Array {
  const blocks: Uint8Array[] = [];

  for (const file of files) {
    const data = encodeUtf8(file.content);
    const header = new Uint8Array(512);
    writeTarString(header, 0, 100, file.name);
    writeTarOctal(header, 100, 8, 0o644);
    writeTarOctal(header, 108, 8, 0);
    writeTarOctal(header, 116, 8, 0);
    writeTarOctal(header, 124, 12, data.length);
    writeTarOctal(header, 136, 12, Math.floor(Date.now() / 1000));
    writeTarString(header, 148, 8, "        ");
    header[156] = 0x30; // '0' 普通文件
    writeTarString(header, 257, 6, "ustar\0");
    writeTarString(header, 263, 2, "00");

    let checksum = 0;
    for (let i = 0; i < header.length; i += 1) {
      checksum += header[i] ?? 0;
    }
    writeTarString(header, 148, 8, checksum.toString(8).padStart(6, "0") + "\0 ");

    blocks.push(header, data);
    const remainder = data.length % 512;
    if (remainder !== 0) {
      blocks.push(new Uint8Array(512 - remainder));
    }
  }

  // tar 规范结束标志：两个 512 字节全零块
  blocks.push(new Uint8Array(1024));
  const out = new Uint8Array(blocks.reduce((acc, chunk) => acc + chunk.length, 0));
  let cursor = 0;
  for (const chunk of blocks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

/** 计算字节数组的 SHA-256 十六进制摘要（优先使用 Web Crypto `subtle.digest`）。 */
async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof globalThis.crypto?.subtle?.digest !== "function") {
    return null;
  }
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

/**
 * 为指定 Checkpoint 生成离线演示 `.tar.gz` 归档包，并返回对齐
 * `@tidaltolabs/agent-client` `CheckpointArchiveDownloadResult` 的元数据。
 */
export async function buildCheckpointArchiveBlob(
  record: CheckpointRecord,
  detail: CheckpointInspectionDetail | undefined
): Promise<CheckpointArchiveDownloadResult & { filename: string; compressed: boolean }> {
  const shortSha = formatShortSha(record.contentSha256, 8);
  const filename = `${record.checkpointId}-${shortSha}.tar.gz`;
  const manifest = {
    schemaVersion: "1.3.2-demo",
    runtimeKey: record.runtimeKey,
    tenantScope: record.tenantScope ?? "default",
    checkpointId: record.checkpointId,
    parentId: record.parentId ?? null,
    appVersion: record.appVersion,
    appBaseCommit: record.appBaseCommit,
    checkpointSha: shortSha,
    contentSha256: record.contentSha256,
    status: record.status,
    origin: record.origin,
    evolveRunId: record.evolveRunId ?? null,
    exportedAt: new Date().toISOString(),
  };

  const tarBytes = buildUstarTarBytes([
    { name: `${record.checkpointId}/manifest.json`, content: JSON.stringify(manifest, null, 2) + "\n" },
    { name: `${record.checkpointId}/eval_summary.json`, content: JSON.stringify(record.evalSummary ?? {}, null, 2) + "\n" },
    { name: `${record.checkpointId}/diff_summary.txt`, content: `${detail?.title ?? record.checkpointId}\n\n${detail?.diffSummary ?? "暂无 Diff 摘要"}\n` },
    { name: `${record.checkpointId}/causal_evidence.json`, content: JSON.stringify(detail?.causalEvidence ?? [], null, 2) + "\n" },
  ]);

  if (typeof CompressionStream === "function") {
    try {
      const cs = new CompressionStream("gzip");
      const writer = cs.writable.getWriter();
      const copy = new Uint8Array(tarBytes.byteLength);
      copy.set(tarBytes);
      await writer.write(copy);
      await writer.close();
      const compressedBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      const sha256 = (await computeSha256Hex(compressedBytes)) ?? record.archiveSha256 ?? null;
      return {
        blob: new Blob([compressedBytes], { type: "application/gzip" }),
        filename,
        sha256,
        compressed: true,
      };
    } catch {
      // 环境受限时降级返回原始 tar 字节
    }
  }

  const rawBytes = tarBytes.slice();
  const sha256 = (await computeSha256Hex(rawBytes)) ?? record.archiveSha256 ?? null;
  return {
    blob: new Blob([rawBytes], { type: "application/gzip" }),
    filename,
    sha256,
    compressed: false,
  };
}
