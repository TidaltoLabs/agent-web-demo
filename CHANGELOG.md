# Changelog

所有重要变更都将记录在本文件中。格式遵循 Keep a Changelog。

## [1.5.1] - 2026-12-30

### 变更与对齐
- 锁步对齐 `package.json` 版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖边界至 `^1.5.1`，并刷新 `pnpm-lock.yaml`（`markdown-*` / `table-export` 维持 `^0.8.1` 不变；本仓保持 `private: true`，不发 npm 包、不打发布 Tag）。

## [1.5.0] - 2026-12-30

### 变更与对齐
- 锁步对齐 `package.json` 版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖边界至 `^1.5.0`，并刷新 `pnpm-lock.yaml`（`markdown-*` / `table-export` 维持 `^0.8.1` 不变；本仓保持 `private: true`，不发 npm 包、不打发布 Tag）。

## [1.4.1] - 2026-12-30

### 变更与对齐
- 锁步对齐 `package.json` 版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖至 `^1.4.1`，并刷新 `pnpm-lock.yaml`（本仓保持 `private: true`，不发 npm 包、不打发布 Tag）。
- 同步 `src/mock/mockFetch.ts` 示例能力清单版本号、`src/types/checkpoint.ts` 归档 `schemaVersion` 与测试注释至 `1.4.1`。
- 适配 `@tidaltolabs/agent-state@1.4.1`（F1）`parseEvolveReplayStats` 收紧契约：更新 `tests/m49_checkpoint_observability.test.ts` 中 `P1-6` 回归用例，校验全 `null` 字段对象不渲染回放统计块，同时保留仅含 `offlineOnly` 等有效字段时的 `未记录/未记录` 防伪造 `0` 断言。

## [1.4.0] - 2026-12-30

### 变更与对齐
- 精简 `src/types/checkpoint.ts`（741 行瘦身至 253 行，净删 488 行），直接复用 `@tidaltolabs/agent-client` / `@tidaltolabs/agent-state` 提供的 `CheckpointAdminClient`、5 个演进诊断解析器（`parseEvolveRunDiagnostics` / `parseEvalReportDiagnostics` / `parseEvolveTokenBreakdown` / `parseEvolveReplayStats` / `flattenThreeSetDiagnostics`）以及 `detectOverfitWarnings` / `formatShortSha`。
- 新增 `src/mock/mockCheckpointTransport.ts`，示范以非 WHATWG 自定义响应对象接入 `CheckpointAdminClient`，非 2xx 响应抛出携带 `status`/`code`/`retryable` 的结构化 `AgentClientError`。
- 锁步对齐 `package.json` 版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖至 `^1.4.0`，并刷新 `pnpm-lock.yaml`（本仓保持 `private: true`，不发 npm 包、不打发布 Tag）。

### 安全与修复
- 加固 `src/utils/htmlSanitizer.ts`：在 `.toLowerCase()` 前以白名单校验原始属性名/标签名防畸形属性名与 `U+212A` 折叠绕过（mXSS），新增 `attributionsrc` 剥离，并在 `<style>` 清洗中剔除 CSS 注释、`@import` 与非安全 `data:` 外带 `url(...)`（残留逃逸 fail-closed 清空）。
- 修复 `R12` 审查全部 P1/P2 问题：`selectedReplayTotalCalls` 缺失时不伪造 `0` 而严格返回 `null`、`selectedTokenBreakdown` 按字段逐级回落补齐并保留真实 `0` 与 `null`，同步强化对应单测与属性测试。

## [1.3.2] - 2026-12-30

### 修复与对齐
- 修复 `tests/m49_checkpoint_observability.test.ts` 中 `vi.useFakeTimers()` 阻塞异步 `CompressionStream` 导致的 Linux CI 偶发抖动（限定 `toFake: ["setTimeout", "clearTimeout"]`）。
- 锁步对齐 `@tidaltolabs/*` 依赖边界至 `^1.3.2` 及演示版本标识至 `1.3.2`。

## [1.3.1] - 2026-12-30

### Changed
- **全仓锁步对齐 `agent-kit v1.3.1`**：`package.json` 自身版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖锁步更新为 `^1.3.1` 并刷新 `pnpm-lock.yaml`；同步 `src/mock/mockFetch.ts` 示例能力清单版本号为 `1.3.1`，并将 `CheckpointObservabilityView.vue`、`src/types/checkpoint.ts` 及 `tests/m49_checkpoint_observability.test.ts` 中的当前契约说明统一更新为 `v1.3.1`；本仓保持 `private: true`，不发 npm 包、不打发布 Tag。

## [1.3.0] - 2026-12-29

### Changed
- **正式对齐 `agent-kit v1.3.0` GA**：`package.json` 自身版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖锁步切正为 `^1.3.0` 并刷新 `pnpm-lock.yaml`；同步 `src/mock/mockFetch.ts` 示例能力清单版本号为 `1.3.0`，并将 `CheckpointObservabilityView.vue`、`src/types/checkpoint.ts` 及 `tests/m49_checkpoint_observability.test.ts` 中的当前契约说明统一更新为 `v1.3.0`；本仓保持 `private: true`，不发 npm 包、不打发布 Tag。

## [1.3.0-rc.2] - 2026-12-29

### Added
- **7 态 Checkpoint 状态与审阅交互对齐**：`CheckpointStatus` 增补 `"approved"` 7 态，在状态徽章、血缘筛选与审批目标状态中区分「已审阅通过（待激活）」与线上 `active`；`CanaryRoutingRule` 增补可选 `allowAttributes`，`CheckpointRecord` / `CheckpointReviewResponse` 增补 `reviewedByName` 与 `archiveSha256`，`CheckpointReviewRequest` 增补 `targetStatus`、`forceOverride` 与 `reviewedByName`（`gatePassed=false` 强制批准时传递 `forceOverride=true` 与非空 `reason` 并回显契约载荷）。
- **在线只读检视与下载元数据对齐**：接入 `CheckpointInspectionResponse` 预览面板（`manifest`、`evalReport`、`evidenceMarkdown`、`patches`、`surfaceDiff` 及 `truncated` 截断警示），展示 `tenantScope`、`triggerSource` 与 `overfitSuspected` 标记；下载交互对齐 `CheckpointArchiveDownloadResult`（`filename`、`sha256`）。

### Fixed
- **嵌套详情与在线检视渲染对齐**：新增 `CheckpointDetailResponse` 嵌套结构（`record` / `archiveAvailable` / `archiveSha256` / `surfaceFileCount` / `patchCount`），对齐 `patches`（`{ path, content, size?, truncated? }`）、`CheckpointInspectionSurfaceFile` 与 `CheckpointInspectionSurfaceDiff`，在 `CheckpointObservabilityView` 安全渲染 `patches[].path`、`surfaceFiles` 列表及 `surfaceDiff` 元信息与 `unifiedDiff`，避免直接插值对象出现 `[object Object]`。
- **过拟合阈值同步**：将 `DEFAULT_OVERFIT_GAP_THRESHOLD` 由 `0.08` 调整为 `0.15`，与 `agent-web-core` 保持一致。

### Changed
- **全仓预发布依赖锁步对齐 `v1.3.0-rc.2`**：`package.json` 自身版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖同步更新为 `^1.3.0-rc.2` 并刷新 `pnpm-lock.yaml`；本仓保持 `private: true`，不发 npm 包、不打发布 Tag。

## [1.2.0] - 2026-12-21

### Changed
- **正式对齐 `agent-kit v1.2.0` GA**：`package.json` 版本、外部 `@tidaltolabs/agent-*` 依赖（`^1.2.0`）与 `src/mock/mockFetch.ts` 示例能力清单版本号同步切换为正式版 `1.2.0`；保持 `private: true`（不打 Tag、不发 npm 包），`markdown-kit` 相关依赖维持 `"^0.8.1"`。

## [1.2.0-rc.3] - 2026-12-21

### Changed
- **预发布版本对齐 `v1.2.0-rc.3`**：将 `package.json` 版本与 `src/mock/mockFetch.ts` 示例能力清单版本号同步更新为 `1.2.0-rc.3`；保持 `private: true`，外部 `@tidaltolabs/*` 依赖暂维持 `"^1.2.0-rc.2"`，`markdown-kit` 相关依赖维持 `"^0.8.1"`。

## [1.2.0-rc.2] - 2026-12-20

### Changed
- **预发布版本对齐 `v1.2.0-rc.2`**：将 `package.json` 版本与 `src/mock/mockFetch.ts` 示例能力清单版本号同步更新为 `1.2.0-rc.2`；本阶段 3 个 `@tidaltolabs/*` 依赖暂保持 `"^1.2.0-rc.1"`，`markdown-kit` 相关依赖维持 `"^0.8.1"`。本仓保持 `private: true`，不发 npm 包、不打发布 Tag。

## [1.2.0-rc.1] - 2026-12-20

### Fixed
- **修复 `R05` 实查 P2-3（`src/composables/useAgentWorkbench.ts`）**：
  - 在 `onUnmounted` 钩子中显式调用 `seqStore.dispose()`，防止 `SessionStorageSeqStore` 的 250ms 节流尾写定时器在组件卸载后残留。
  - 移除 `remote` 模式下硬编码的 `currentConversationUid ?? "conv_demo_1"` 兜底：仅 `mock` 模式保留默认 `"conv_demo_1"`，`remote` 模式未选会话时为 `null`（请求时传 `undefined`），交由后端创建真实会话；`AgentWorkbench.vue` 顶栏对应显示 `"待创建"`。

### Changed
- **预发布版本对齐 `v1.2.0-rc.1`**：将 `package.json` 版本与 `src/mock/mockFetch.ts` 示例能力清单版本更新为 `1.2.0-rc.1`；3 个 `@tidaltolabs/*` 依赖暂保持 `"^1.1.0"`（待发版波 `M43` 统一升至 `"^1.2.0-rc.1"` 并启用 `hydratePersistedTurn` / `toMutableChartOption` 直接导入示范）。本仓保持 `private: true`，不发 npm 包、不打发布 Tag。

### Test
- 新增 `tests/m42_rc1_demo.test.ts`，覆盖 `useAgentWorkbench` 卸载调用 `seqStore.dispose()`（并清理节流尾写定时器）、`remote` 模式未选会话时不传 `"conv_demo_1"`，以及 `mock` 模式保留默认 `"conv_demo_1"`。
- 已完成本地 `/tmp/agent-kit-1.2rc1-dist/` 3 个 `1.2.0-rc.1` npm tarball 临时覆盖联调，验证 `pnpm run check` 与 `hydratePersistedTurn` / `toMutableChartOption` / `cloneMutable` 历史 `snake_case` + 旧顶层字段容错水合 smoke 全部通过。

## [1.1.0] - 2026-12-20

### 正式版发布（GA）
- 经两大真实业务宿主联合验收签字 **`Go for v1.1.0 GA`**，将包版本、`@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖声明及 `mockFetch.ts` 示例能力清单版本号统一更新为 `1.1.0`。
- 本仓保持 `private: true`，不发 npm 包、不打发布 Tag。

## [1.1.0-rc.3] - 2026-12-20

### Changed
- **全生态 `v1.1.0-rc.3` 锁步对齐**：将包版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖声明同步更新为 `^1.1.0-rc.3`，并将 `mockFetch.ts` 示例能力清单版本号对齐至 `1.1.0-rc.3`。

## [1.1.0-rc.2] - 2026-12-20

### Changed
- **全生态 `v1.1.0-rc.2` 锁步对齐**：将包版本与 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 依赖声明同步更新为 `^1.1.0-rc.2`，并将 `mockFetch.ts` 示例能力清单版本号对齐至 `1.1.0-rc.2`。

### Test
- 收紧 `tests/sanitizer.property.test.ts` 中 `dangerousUrlArb` 属性测试断言，直接验证 `sanitizeSafeUrl` 对全部危险混淆 URL 均返回空字符串 `""`（消除 `if (sanitized !== "")` 条件跳过）。

## [1.1.0-rc.1] - 2026-12-19

### 破坏性变更
- `ReportReaderDrawer.vue` Props 由 `fetchImpl`/`baseUrl` 变更为必填 `client: AgentClient`，统一复用 `requestJson` / `requestBlob` 与 401 单飞刷新，彻底消除组件内裸 `fetch` 调用。
- `StreamingMarkdownView.vue` 对齐 M29a 契约，移除 `EvidenceTableView.scopeName` / `scopeCode` 顶层读取，改为读取 `metadata.scopeName` → `metadata.scopeCode`。
- `HitlPromptCard.vue` 移除 `locked_outline` / `topic` 字段名硬编码特判，多行文本域严格由 `field.fieldType === "textarea"` 驱动（行数读 `field.metadata?.rows`，默认 `4`）。

### Added
- 新增 `src/utils/blobDownload.ts`：`triggerBlobDownload(blob, filename)` 触发浏览器真 Blob 文件下载并在 `finally` 中移除隐藏锚点与回收对象 URL。
- 新增 `src/utils/htmlSanitizer.ts`：零第三方依赖的 `DOMParser` + 严格白名单 AST 重建序列化器，提供 `sanitizeHtmlFragment`、`sanitizeHtmlDocument`、`sanitizeSafeUrl` 与 `sanitizeCssText`。
- 新增 `src/components/TurnMessageCard.vue`：承载单轮思考/步骤/HITL/正文/错误与熔断横幅渲染，历史轮次本地独立维护折叠状态。
- `AsyncTaskPanel.vue` 新增「下载产物」按钮与 `@download-artifact` 事件；`ReportReaderDrawer.vue` 新增「下载原文」按钮。
- `mockFetch.ts` 扩充 `conv_hist_snapshot` 为 2 轮完整多轮历史，新增 `recordRunCompletion` 幂等持久化 `TurnSnapshot`，并支持 `requireAuth`、`validToken` 与 `injectFault` 故障注入钩子。
- 新增 `tests/sanitizer.test.ts`、`tests/blob-download.test.ts` 与 `tests/remote-faults.test.ts` 测试套件，并扩充 `tests/workbench.test.ts` 覆盖多轮历史闭环、切会话保真、`maxRevisions: 0`、删除会话联动与取消运行。

### Changed
- 全面瘦身 `src/composables/useAgentWorkbench.ts`（`350` 行 → `202` 行），以 `sessionState` 与 `clientRef` 为单一事实源，删除手工 `turnController` 代理壳、`dehydrateTurnState`、5 处手工 `bindConversation`、`resumeAbortController`、`activeFetch` 与全部静默吞错。
- `mockFetch.ts` 中 `lt_resilience_synthesis` 剧本的 `circuit_breaker` 终态对齐为 `phase: "failed"`、审计状态记 `"failed"`，`evidence_table` 补充 `metadata: { scopeCode: "finance.q4", scopeName: "Q4 营收核算域" }`。
- `HitlPromptCard.vue` 在 `maxRevisions === 0` 时展示「单轮确认（不可修订，请直接确认或取消）」。
- `AgentWorkbench.vue` 接入 `conversation-thread` 多轮对话流（末条活跃轮按 `runId` 去重）、全局 `workbench-error-banner` 与会话删除按钮。

### Security
- `ReportReaderDrawer.vue` 注入极简严格 CSP `<meta>`（`SANDBOX_CSP_META`）并保留 `<iframe sandbox="">` 双重隔离；`htmlSanitizer.ts` 瘦身移除 577 行手写 CSS 词法器与零调用 `sanitizeHtmlFragment`，保留 `escapeHtml`、`sanitizeSafeUrl` 与基础 `<script>` / `</style>` / 内联 `on*` 剥离。
- `StreamingMarkdownView.vue` 行内超链接增加 `sanitizeSafeUrl` 协议复核并补齐 `rel="noopener noreferrer"`。

### Fixed (M36c)
- **闭合 `P0-B`**：`useAgentWorkbench.ts` `submitHitlForm` 与 `HitlPromptCard.vue` 全部 HITL 动作统一对齐后端 `schemas.py` 与 `M35b`，仅 `action === "confirm"` 传 `approved = true`，`revise` / `cancel` 一律传 `false`；修复 `mockFetch.ts` `hitl_approval` 分支误将 `revise` + `approved: false` 判为取消的问题。
- **闭合 `P0-F`**：新增 `getArtifactDownloadPath` 优先走真 FastAPI 标准路由 `GET /artifacts/{artifactUid}`（缺失时回退 `/tasks/{taskUid}/artifact/download`）；`ReportReaderDrawer.vue` 在报告预览/分页预览/PDF 导出返 404 时优雅降级为拉取 `/artifacts/{artifactUid}` 原文安全预览并提示；`mockFetch.ts` 补齐 `GET /artifacts/{artifactUid}` 标准路由。
- **适配 `M35b` 协议/状态升级**：`AuditObserverPanel.vue` 与 `StreamingMarkdownView.vue` 适配 `readonly` / `readonly T[]` 并支持展示 `DoneUsage.reasoningTokens`；图表渲染兼容 Mermaid `diagramCode` 与 `option.code`，并保留 `echartsTheme` / `theme` 不被丢弃。

### Fixed (M37-Fix)
- **【P1 / MK-3】顶层 `chart.echartsTheme` 优先读取**：`StreamingMarkdownView.vue` 的 `getChartTheme` 调整为按 `chart.echartsTheme` → `chart.theme` → `chart.metadata?.echartsTheme` → `chart.metadata?.theme` 顺序读取非空值，对齐 `mapper.py`、`report/fences.py` 与 `agent-web-core` `ChartArtifactView`。
- **【P0-G】无表模式能力探测适配**：`useAgentWorkbench.ts` 在 `remote` 模式下先探测 `client.getCapabilities()`（404 或异常时默认启用）；当 `capabilities.features?.conversations === false` 时跳过 `/conversations` 请求并调用 `sessionInstance.setConversationsEnabled(false)`，并在重建运行时时透传 `conversationsEnabled`。
- **【P2】安全与错误处理加固**：`htmlSanitizer.ts` `DROP_ATTRS` 补齐老式外带属性 `background`；`ReportReaderDrawer.vue` 降级下载原始 PDF 遇非 404 异常时改为记录并展示具体错误横幅（仅 404 归入降级提示）。
- **适配 `readonly ConversationSummary`**：`mockFetch.ts` 中两处会话计数/更新时间原地赋值改为不可变 `conversations.set(...)` 更新，兼容新版 `agent-client` 类型约束。

## [1.0.0] - 2026-12-19

- **正式版 GA 发布**：对齐 `@tidaltolabs/agent-*` `^1.0.0` 与全部 `markdown-kit` 依赖 `^0.8.1`，`mockFetch.ts` 示例插件版本升级为 `1.0.0`。

## [1.0.0-rc.3] - 2026-12-19

- 对齐 `@tidaltolabs/agent-*` `^1.0.0-rc.3` 与 `@tidaltolabs/markdown-*` `^0.8.1`；全 8 仓锁步对齐 `v1.0.0-rc.3`。

## [1.0.0-rc.2] - 2026-12-19

- 锁步升级至 `@tidaltolabs/agent-*@^1.0.0-rc.2` 与 `markdown-kit@^0.8.0` 基线。

## [1.0.0-rc.1] - 2026-12-18

### Added & Changed
- **全生态 `v1.0.0-rc.1` 锁步对齐与 `markdown-kit@0.7.4` 依赖升级**：
  - 将 `@tidaltolabs/agent-{client,protocol,state}` 升级至 `^1.0.0-rc.1`，将 `@tidaltolabs/markdown-{mermaid,stream}` 与 `@tidaltolabs/table-export` 升级至 `^0.7.4`；
  - `mockFetch.ts` `/capabilities` 能力版本升级至 `1.0.0rc1`。

## [1.0.0-beta.12] - 2026-12-18

### Added & Changed
- **全生态 `v1.0.0-beta.12` 锁步对齐与 `markdown-kit@0.7.3` 依赖升级**：
  - 将 `@tidaltolabs/agent-{client,protocol,state}` 升级至 `^1.0.0-beta.12`，将 `@tidaltolabs/markdown-{mermaid,stream}` 与 `@tidaltolabs/table-export` 升级至 `^0.7.3`；
  - `mockFetch.ts` `/capabilities` 能力版本升级至 `1.0.0b12`。

## [1.0.0-beta.11] - 2026-12-17

### Added & Changed
- **全生态 `v1.0.0-beta.11` 锁步对齐与 `markdown-kit@0.7.2` 依赖升级**：
  - 将 `@tidaltolabs/agent-{client,protocol,state}` 升级至 `^1.0.0-beta.11`，将 `@tidaltolabs/markdown-{mermaid,stream}` 与 `@tidaltolabs/table-export` 升级至 `^0.7.2`；
  - `mockFetch.ts` `/capabilities` 能力版本升级至 `1.0.0b11`。

## [1.0.0-beta.10] - 2026-12-17

### Added & Changed
- **M28 · 全生态 `v1.0.0-beta.10` 锁步对齐与 `markdown-kit@0.7.1` 依赖升级**：
  - 将 `@tidaltolabs/agent-{client,protocol,state}` 升级至 `^1.0.0-beta.10`，将 `@tidaltolabs/markdown-{mermaid,stream}` 与 `@tidaltolabs/table-export` 升级至 `^0.7.1`；
  - `mockFetch.ts` `/capabilities` 能力版本升级至 `1.0.0b10`。

## [1.0.0-beta.9] - 2026-12-17

### Added & Changed
- **M27 · 全生态 `v1.0.0-beta.9` 锁步对齐与 `markdown-kit@0.7.0` 特性消费**：
  - 将 `@tidaltolabs/agent-{client,protocol,state}` 升级至 `^1.0.0-beta.9`，将 `@tidaltolabs/markdown-{mermaid,stream}` 与 `@tidaltolabs/table-export` 升级至 `^0.7.0`；
  - `StreamingMarkdownView.vue` 接入 `@tidaltolabs/markdown-stream@0.7.0` `parseInlineTokens` 与 `@tidaltolabs/table-export@0.7.0` `exportTableSegment`，支持流式正文表格分段直出与安全行内 Token 渲染；
  - `mockFetch.ts` 将 `/capabilities` 能力版本升级至 `1.0.0b9`。

## [1.0.0-beta.8] - 2026-12-15

### Added & Changed
- **M23 · 全 8 仓锁步 `v1.0.0-beta.8` 对齐与 Depth=0/1 子代理步骤 4 字段演示**：
  - `mockFetch.ts`：为 `tools_subagent_chart` 剧本中的 `subagent_step` 演示帧补齐 `stepIndex`、`phase`、`category`、`resultSummary` 4 字段（覆盖 Depth=0/1 同构校验），并将 `/capabilities` 能力版本升级至 `1.0.0b8`；
  - 验证零 `mermaid` / `@mermaid-js/layout-elk` 可选 peer 环境下消费 `@tidaltolabs/markdown-mermaid@0.1.1` 与 `agent-{protocol,client,state}@1.0.0-beta.8` 的 `vue-tsc` + `vitest` + `vite build` 全量打包通过。

## [1.0.0-beta.7] - 2026-12-14

### Added & Changed
- **M19 · `HitlPromptCard` 加固与 `ReportReaderDrawer` 在线报告阅读样板（`v1.0.0-beta.7`）**：
  - `HitlPromptCard.vue`：全面接入 `@tidaltolabs/agent-state` 的 `createInitialHitlFormValues`、`getHitlRevisionMeta`、`validateHitlFormValues` 与 `stripProtectedHitlKeys`，新增 `resolved`/`disabled`/`resolvedSummary` 已确认折叠态与轮次徽标，`topic`/`locked_outline` 支持多行输入，`number` 字段缺失不再误填 `0`，`revisionsExhausted` 耗尽后强制禁止确认动作退回 `revise` 消除死锁；
  - 新增纯 Vue 3 组件 `ReportReaderDrawer.vue`：支持连续阅读 / 分页预览切换、缩放防抖、请求序列号 monotonic 竞态丢弃、安全 `srcdoc` 样式注入与 PDF 导出；
  - `AsyncTaskPanel.vue`、`useAgentWorkbench.ts`、`AgentWorkbench.vue` 与 `mockFetch.ts` 接入 `/tasks/:id/report/{preview,paged-preview,pdf}` 与 `/tasks/:id/artifact/download` 四个模拟端点，补齐 M19 集成单测。

## [1.0.0-beta.6] - Unreleased

### Changed
- **契约与状态机收口对齐（`v1.0.0-beta.6`）**：
  - `mockFetch.ts` 为 `hitl_form`、`custom_artifact_card`、`hitl_approval`、`async_report` 4 个演示剧本补全标准 12 态 `phase_changed` 跃迁序列与 `allowCustomInput: true`，并将 `/capabilities` 版本更新为 `1.0.0b6`；
  - `HitlPromptCard.vue` 移除 `.hitl-btn[data-option-id="approve"]` 样式与旧选项硬编码，改用语义样式类 `.hitl-btn-primary` / `.hitl-btn-cancel` 并显式透传 `HitlAction`；
  - `useAgentWorkbench.ts` 改用 `createInitialTurnState()` 与强类型 `HitlAction`，补齐 `buildHitlResolution` 的 `payload` 参数透传并修复 `AgentWorkbench.vue` 参数错位调用。

## [1.0.0-beta.4] - 2026-12-13

### Added & Changed
- **多轮 HITL 与自定义输入出口样板**：升级 `HitlPromptCard.vue` 支持 `multiselect`、`date`、`allowCustom`、强制自定义自由文本输入出口（C17）与 `confirm`/`revise`/`cancel` 三态动作，并按 `metadata.revisionsExhausted` 动态控制修订按钮；
- **无头状态机接入升级**：`useAgentWorkbench.ts` 切换至 `@tidaltolabs/agent-state@1.0.0-beta.4` 导出的 `dehydrateTurnState()` 与 `getTurnPhaseCategory()`，新增多轮修订、自定义输入与取消演示剧本与集成测试。

## [1.0.0-beta.3] - 2026-12-13

### Added & Changed
- 依赖升级对齐 `@tidaltolabs/agent-{protocol,client,state}@^1.0.0-beta.3`（私有参考样板同步升级为 `1.0.0-beta.3`），功能与交互逻辑与 `v1.0.0-beta.2` 保持一致。

## [1.0.0-beta.2] - 2026-12-13

### Added & Changed
- 依赖升级对齐 `@tidaltolabs/agent-{protocol,client,state}@^1.0.0-beta.2`（私有参考样板同步升级为 `1.0.0-beta.2`）；
- `useAgentWorkbench.ts` 切换至官方推荐无头编排范式：单实例 `AgentClient` + `ConversationSessionController`（内置 `FrameBatcher` 合帧）+ `onReconnect` 透传，移除旧版订阅回调循环伪造 `async_task_updated` 帧的反模式；
- `AgentWorkbench.vue` 与 `StepTimeline.vue` 接入 `getVisibleSteps()` 自动过滤内部 `hidden`/`isMeta` 元工具，补全 `warn` 状态徽标、`retries` 重试明细、`masked` 已脱敏徽标与 Subagent `toolName`/`latencyMs`/`argsSummary` 渲染；
- `AuditObserverPanel.vue` 新增第 3 个页签 **LT 跃迁轨**，实时展示当前 12 态 `TurnPhase` 与全链路 `TransitionRecord` 跃迁历史；
- `mockFetch.ts` 与 `tests/workbench.test.ts` 将非法 `guardSource: "system1"` 修正为 `"decision_model"`，为历史快照及场景补全 `phase_changed` 与 `done.telemetry`，新增 `lt_resilience_synthesis` 全链路韧性场景与集成测试。

## [0.3.0] - 2026-12-11

### Added & Changed
- 依赖全面升级至 `@tidaltolabs/agent-{protocol,client,state}@^0.4.0` 与 `@tidaltolabs/markdown-stream@^0.2.0`；
- `StreamingMarkdownView.vue` 切换采用 `parseRichStreamSegments()` 并支持第 18 类事件 `custom_artifact` 与 `[[artifact:<type>:<id>]]` 开放式卡片挂载；
- `HitlPromptCard.vue` 新增 `kind="form"` 结构化动态表单渲染（覆盖 `select` / `number` / `boolean` / `text` / `textarea`）；
- 新增 `AuditObserverPanel.vue` 与会话切换栏，在 `mockFetch` 补齐 `/runs/stream`、`/conversations/*`、`turnSnapshot` 历史水合及 `/audits/{turns,tools}` 全套端点，并新增 React 18/19 `useSyncExternalStore` 接入示例。

## [0.1.0] - 2026-12-10

### Added
- 搭建 Vue 3 + Vite + TypeScript 交互样板工程，集成 `@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 与 `@tidaltolabs/markdown-stream`。
- 内置 `mockFetch` 本地 SSE 模拟器及 4 套一键交互演示剧本（工具+Subagent+图表/表、第 3 帧断流自动 `afterSeq` 续流、HITL 审批暂停恢复、异步专项报告交付看板），支持切换对接真实服务端 BaseURL。
