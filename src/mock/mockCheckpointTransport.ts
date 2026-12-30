/**
 * 离线演示用 `CheckpointAdminClient` 传输适配器。
 *
 * 刻意返回非 WHATWG 的极简自定义响应对象（不构造原生 `Response`、不提供 `blob()` 与 `ok` 字段），
 * 用来示范企业宿主在 Axios / 小程序等自定义 HTTP 封装下如何一行接入 `@tidaltolabs/agent-client`
 * 的 `CheckpointAdminClient`（由 SDK 自动完成状态码推导、响应头大小写不敏感读取、`Content-Disposition`
 * 文件名解析以及 `bytes() -> Blob` 转换）。
 */
import {
  AgentClientError,
  CheckpointAdminClient,
  type CheckpointInspectionResponse,
  type CheckpointRecord,
  type CheckpointReviewRequest,
  type CheckpointReviewResponse,
  type EvolveAdminRawResponse,
  type EvolveAdminTransport,
  type EvolveRunRecord,
  type RuntimeRoutingPolicy,
} from "@tidaltolabs/agent-client";
import { buildCheckpointArchiveBlob, type CheckpointInspectionDetail } from "../types/checkpoint.js";
import {
  CHECKPOINT_INSPECTION_DETAILS,
  CHECKPOINT_INSPECTION_RESPONSES,
  INITIAL_CHECKPOINT_RECORDS,
  INITIAL_EVOLVE_RUNS,
  INITIAL_ROUTING_POLICY,
} from "./checkpointMockData.js";

/** 创建非 WHATWG 的纯对象 HTTP 响应（仅含 `status`、`headers` 与 `text`/`bytes` 方法）。 */
function createCustomRawResponse(
  status: number,
  headers: Readonly<Record<string, string>>,
  payload: string | Uint8Array
): EvolveAdminRawResponse {
  return {
    status,
    headers: {
      get: (name: string) => {
        const lower = name.toLowerCase();
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === lower) {
            return v;
          }
        }
        return null;
      },
    },
    async text(): Promise<string> {
      return typeof payload === "string" ? payload : new TextDecoder().decode(payload);
    },
    async bytes(): Promise<Uint8Array> {
      return typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
    },
  };
}

export interface MockCheckpointAdminSeed {
  readonly checkpoints?: readonly CheckpointRecord[];
  readonly runs?: readonly EvolveRunRecord[];
  readonly routingPolicy?: RuntimeRoutingPolicy;
  readonly inspections?: Readonly<Record<string, CheckpointInspectionResponse>>;
  readonly details?: Readonly<Record<string, CheckpointInspectionDetail>>;
  readonly reviewerId?: string;
  readonly reviewerName?: string;
}

/** 将离线模拟的非 2xx 响应转换为携带 `status`/`code`/`retryable` 的结构化 `AgentClientError`。 */
function createMockHttpError(status: number, rawBody: string): AgentClientError {
  let code = `HTTP_${status}`;
  let detail = rawBody;
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody) as unknown;
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        if (typeof record.code === "string" && record.code.trim()) {
          code = record.code.trim();
        }
        if (typeof record.message === "string" && record.message.trim()) {
          detail = record.message.trim();
        }
      }
    } catch {
      // 非 JSON 错误体保留原始文本。
    }
  }
  const message = detail ? `Mock HTTP ${status}: ${detail}` : `Mock HTTP ${status}`;
  return new AgentClientError(code, message, {
    status,
    retryable: status === 429 || status >= 500,
  });
}

/** 构造带独立内存状态的离线 `CheckpointAdminClient`（零网络依赖、零 WHATWG `Response` 依赖）。 */
export function createMockCheckpointAdminClient(
  seed: MockCheckpointAdminSeed = {}
): CheckpointAdminClient {
  let checkpoints: CheckpointRecord[] = (seed.checkpoints ?? INITIAL_CHECKPOINT_RECORDS).map((item) => ({
    ...item,
    evalSummary: item.evalSummary ? { ...item.evalSummary } : null,
  }));
  const runs: EvolveRunRecord[] = (seed.runs ?? INITIAL_EVOLVE_RUNS).map((item) => ({ ...item }));
  let routing: RuntimeRoutingPolicy = {
    ...(seed.routingPolicy ?? INITIAL_ROUTING_POLICY),
    canaryRules: (seed.routingPolicy ?? INITIAL_ROUTING_POLICY).canaryRules?.map((r) => ({ ...r })) ?? [],
  };
  const inspections = seed.inspections ?? CHECKPOINT_INSPECTION_RESPONSES;
  const details = seed.details ?? CHECKPOINT_INSPECTION_DETAILS;
  const defaultReviewerId = seed.reviewerId ?? "super.admin";
  const defaultReviewerName = seed.reviewerName ?? "超级管理员";

  /** 解析内存路由并执行对应离线操作。 */
  async function dispatch(path: string, init?: RequestInit): Promise<EvolveAdminRawResponse> {
    const method = (init?.method ?? "GET").toUpperCase();
    const url = new URL(path, "http://demo.local");
    const pathname = url.pathname;

    if (method === "GET" && pathname.endsWith("/checkpoints")) {
      return createCustomRawResponse(
        200,
        {
          "Content-Type": "application/json",
          "X-Total-Count": String(checkpoints.length),
          "X-Has-More": "false",
        },
        JSON.stringify(checkpoints)
      );
    }

    if (method === "GET" && pathname.endsWith("/evolve/runs")) {
      return createCustomRawResponse(
        200,
        {
          "Content-Type": "application/json",
          "X-Total-Count": String(runs.length),
          "X-Has-More": "false",
        },
        JSON.stringify(runs)
      );
    }

    if (method === "GET" && pathname.endsWith("/routing")) {
      return createCustomRawResponse(200, { "Content-Type": "application/json" }, JSON.stringify(routing));
    }

    const downloadMatch = /\/checkpoints\/([^/]+)\/download$/.exec(pathname);
    if (method === "GET" && downloadMatch?.[1]) {
      const id = decodeURIComponent(downloadMatch[1]);
      const record = checkpoints.find((item) => item.checkpointId === id);
      if (!record) {
        return createCustomRawResponse(
          404,
          { "Content-Type": "application/json" },
          JSON.stringify({ code: "CHECKPOINT_NOT_FOUND", message: `未找到 ${id}` })
        );
      }
      const { blob, filename, sha256 } = await buildCheckpointArchiveBlob(record, details[id]);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const headers: Record<string, string> = {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${filename}"`,
      };
      if (sha256) {
        headers["X-Checkpoint-Sha256"] = sha256;
      }
      return createCustomRawResponse(200, headers, bytes);
    }

    const inspectionMatch = /\/checkpoints\/([^/]+)\/inspection$/.exec(pathname);
    if (method === "GET" && inspectionMatch?.[1]) {
      const id = decodeURIComponent(inspectionMatch[1]);
      const inspection = inspections[id];
      if (!inspection) {
        return createCustomRawResponse(
          404,
          { "Content-Type": "application/json" },
          JSON.stringify({ code: "INSPECTION_NOT_FOUND", message: `未找到 ${id} 的预览信息` })
        );
      }
      return createCustomRawResponse(200, { "Content-Type": "application/json" }, JSON.stringify(inspection));
    }

    const reviewMatch = /\/checkpoints\/([^/]+)\/review$/.exec(pathname);
    if (method === "POST" && reviewMatch?.[1]) {
      const id = decodeURIComponent(reviewMatch[1]);
      const target = checkpoints.find((item) => item.checkpointId === id);
      if (!target) {
        return createCustomRawResponse(
          404,
          { "Content-Type": "application/json" },
          JSON.stringify({ code: "CHECKPOINT_NOT_FOUND", message: `未找到 ${id}` })
        );
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as CheckpointReviewRequest;
      const nowIso = new Date().toISOString();
      const nextStatus: CheckpointRecord["status"] =
        body.decision === "reject" ? "rejected" : (body.targetStatus ?? "approved");
      const reviewNote =
        body.reason?.trim() ||
        `人工审批通过（${target.checkpointId}），目标状态：${nextStatus}。`;
      const reviewerId = body.reviewedBy ?? defaultReviewerId;
      const reviewerName = body.reviewedByName ?? defaultReviewerName;

      if (body.decision === "approve" && nextStatus === "canary") {
        routing = {
          ...routing,
          canaryRules: [{ checkpointId: target.checkpointId, percentage: 15, allowRoles: ["super_admin"] }],
          updatedBy: reviewerId,
          updatedAt: nowIso,
        };
      } else if (body.decision === "approve" && nextStatus === "active") {
        const previousActiveId = routing.activeCheckpointId;
        checkpoints = checkpoints.map((item) =>
          item.checkpointId === previousActiveId && item.checkpointId !== target.checkpointId
            ? { ...item, status: "archived" }
            : item
        );
        routing = {
          ...routing,
          activeCheckpointId: target.checkpointId,
          canaryRules: [],
          updatedBy: reviewerId,
          updatedAt: nowIso,
        };
      }

      checkpoints = checkpoints.map((item) =>
        item.checkpointId === target.checkpointId
          ? {
              ...item,
              status: nextStatus,
              reviewNote,
              reviewedBy: reviewerId,
              reviewedByName: reviewerName,
              reviewedAt: nowIso,
            }
          : item
      );

      const response: CheckpointReviewResponse = {
        checkpointId: target.checkpointId,
        status: nextStatus,
        decision: body.decision,
        archiveSha256: target.archiveSha256 ?? null,
        reviewNote,
        reviewedBy: reviewerId,
        reviewedByName: reviewerName,
        reviewedAt: nowIso,
      };
      return createCustomRawResponse(200, { "Content-Type": "application/json" }, JSON.stringify(response));
    }

    return createCustomRawResponse(
      404,
      { "Content-Type": "application/json" },
      JSON.stringify({ code: "NOT_FOUND", message: `未实现的离线端点：${method} ${pathname}` })
    );
  }

  const transport: EvolveAdminTransport = {
    async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
      const resp = await dispatch(path, init);
      const text = await resp.text!();
      if (resp.status < 200 || resp.status >= 300) {
        throw createMockHttpError(resp.status, text);
      }
      return JSON.parse(text) as T;
    },
    async requestRaw(path: string, init?: RequestInit): Promise<EvolveAdminRawResponse> {
      return dispatch(path, init);
    },
  };

  return new CheckpointAdminClient({ transport });
}
