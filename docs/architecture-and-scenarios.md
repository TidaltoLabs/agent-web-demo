# agent-web-demo 架构设计与 7 大演练场景解析

本文档剖析 `agent-web-demo` 如何作为轻量级 UI 适配壳，组合 `@tidaltolabs/agent-*` 无头包与 `markdown-kit` 生态组件。

---

## 1. 组件层次与状态接缝

```mermaid
flowchart TB
    App["App.vue / AgentWorkbench.vue"] --> Hook["useAgentWorkbench.ts (组合式适配层)"]
    Hook --> Client["@tidaltolabs/agent-client (AgentClient + SessionStorageSeqStore)"]
    Hook --> Session["@tidaltolabs/agent-state (ConversationSessionController + TaskBoardController)"]
    Client -- "mock / remote 模式切换" --> Fetch["createMockAgentFetch() 或真实 agent-runtime FastAPI"]

    App --> Think["ThinkingCard.vue (思维流自动折叠)"]
    App --> Timeline["StepTimeline.vue (getVisibleSteps + retries + subagentSteps + masked)"]
    App --> MD["StreamingMarkdownView.vue (parseRichStreamSegments + Mermaid + TableExport)"]
    App --> Hitl["HitlPromptCard.vue (approval / clarification / form)"]
    App --> Board["AsyncTaskPanel.vue & ReportReaderDrawer.vue"]
    App --> Audit["AuditObserverPanel.vue (12 态 phase / transitions / Turn & Tool Audits)"]
```

---

## 2. 源码关键模式说明

1. **Composable 零重复状态管理（[src/composables/useAgentWorkbench.ts](../src/composables/useAgentWorkbench.ts)）**：
   - 将 `AgentClient`（传入 `SessionStorageSeqStore("agent_web_demo:")`，`maxRetries=3`）、`ConversationSessionController`（开启 `batchFrames: true` 进行 RAF 微批合并）与 `TaskBoardController` 绑定，通过 `shallowRef<TurnViewState>` 暴露给全页面组件。
   - 使用 `runtimeEpoch` 计数防止在切换 Mock/Remote 模式或快速切换会话时异步残留订阅污染当前 UI。
   - 调用 `getTurnPhaseCategory(state.phase)` 与 `getVisibleSteps(state)` 保持纯展示渲染逻辑极简。
2. **流式 Markdown + 多生态协同组件（[src/components/StreamingMarkdownView.vue](../src/components/StreamingMarkdownView.vue)）**：
   - 使用 `@tidaltolabs/markdown-stream` 的 `parseRichStreamSegments(content, { isStreaming, extractTables: true })` 把正文拆分为普通块、代码块、表格和锚点块（`[[chart:...]]` 与 `[[artifact:...]]`）。
   - 使用 `@tidaltolabs/markdown-mermaid` 的 `validateMermaidSource` 即时检验 Mermaid 代码块语法状态。
   - 对 `evidence_table` 通过 `@tidaltolabs/table-export` 的 `exportTableData` 原生提供前端一键导出 CSV/XLSX。
3. **双端完整演练 Mock 服务（[src/mock/mockFetch.ts](../src/mock/mockFetch.ts)）**：
   - 在内存中模拟了核心会话与 SSE 协议流（`POST /runs`、`POST /runs/stream`、`GET /runs/:runId/stream?afterSeq=...`、`GET /conversations/:uid/active-run`、`GET /audits/turns`、`GET /audits/tools`、`GET /tasks`），以及演示用产物下载预览路由 `GET /tasks/:uid/artifact/download` 与 `/tasks/:uid/report/{preview,paged-preview,pdf}`（切换 `remote` 模式对接真实 `agent-runtime` 时则使用标准 `GET /artifacts/:uid`）。
   - 支持第 3 帧强制断流（测试 `afterSeq=3` 续传）、历史会话水合 `conv_hist_snapshot`（还原图表 + `custom_artifact` + `TurnSnapshot`）及 HITL 暂停恢复后续流水。

---

## 3. 切换连接真实 `agent-runtime` 后端注意事项

1. 后端通过 `agent_runtime.fastapi.create_fastapi_router(service)` 挂载标准路由（若端口不同，在后端配置 FastAPI `CORSMiddleware` 允许前端开发域名）。
2. 若后端统一使用了自定义响应信封或网关认证头，只需在 [useAgentWorkbench.ts](../src/composables/useAgentWorkbench.ts) 构造 `AgentClient` 时补充 `getHeaders` / `credentials` / `unwrapResponse` 即可直接对接业务环境。
