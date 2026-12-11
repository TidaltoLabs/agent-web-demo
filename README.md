# TidaltoLabs Agent Web Demo (`agent-web-demo`)

> Vue 3 + Vite + TypeScript 交互参考样板工程（`private: true`，不发布包），演示如何仅用数十行框架适配代码接通 `@tidaltolabs/agent-client@^0.3.0`、`@tidaltolabs/agent-state@^0.3.0` 与 `markdown-kit`（`markdown-stream` / `markdown-mermaid` / `table-export`）流式渲染与一键导出。React / Svelte / Solid 项目可直接照抄 `src/composables/useAgentWorkbench.ts` 的订阅模型封装 Hooks/Stores。

---

## 内置 4 大演示场景

1. **多步工具 + Subagent 嵌套 + 图表与明细表**：流式 Thinking 收到首个增量正文自动折叠、Subagent 嵌套步骤卡片、`[[chart:id]]` 内联 ECharts 占位符与结构化证据表。
2. **模拟断流与 `?afterSeq=` 自动续流**：第 3 帧主动切断响应流，观察 `AgentClient` 自动携带最新检查点 `?afterSeq=` 指数退避重连且零重复帧。
3. **HITL 高风险审批交互卡**：调用创建定时任务等 `APPROVAL_REQUIRED` 工具时接收 `hitl_request`，通过 `turnController.buildHitlResolution()` 一键提交审批回执并继续执行。
4. **异步专项报告交付看板**：`TaskBoardController.startAutoRefresh()` 智能轮询 + `async_task_created/updated` 实时融合（进行中任务归零自动停表，新任务创建自动重唤醒）。

## 对接真实 Python 后端（`agent-runtime` FastAPI 路由）

1. 在后端使用 `tidaltolabs.agent_runtime.fastapi.create_fastapi_router(service)` 挂载路由并开启本地 CORS。
2. 启动前端样板：

```bash
pnpm install
pnpm run dev
```

3. 在顶部工具栏切换为 **「真实服务端」** 并填入后端地址（如 `http://127.0.0.1:8000`），即可与 `AgentSessionService` 进行真机 SSE 断点续流与异步任务联动。

## 本地校验

```bash
pnpm run check   # vue-tsc --noEmit + vitest run + vite build
```
