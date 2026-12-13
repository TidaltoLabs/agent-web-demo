# TidaltoLabs Agent Web Demo (`agent-web-demo`)

> Vue 3 + Vite + TypeScript 交互参考样板工程（`private: true`，不发布包），演示如何仅用少量框架适配代码接通 `@tidaltolabs/agent-client@^1.0.0-beta.2`、`@tidaltolabs/agent-state@^1.0.0-beta.2`、`@tidaltolabs/agent-protocol@^1.0.0-beta.2` 与 `@tidaltolabs/markdown-stream@^0.2.0` 等积木包。React / Svelte / Solid 项目可直接照此模式封装 Hooks/Stores。

---

## 版本基线与 `v1.0.0-beta.2` 演进关系

- **当前依赖锁定**：本仓库 `package.json` 面向 `@tidaltolabs/agent-{protocol,client,state}@^1.0.0-beta.2` 预发布线，与 Python 侧 `tidaltolabs-agent-runtime==1.0.0b2`（SSE v1 19 类事件 + 12 态 `TurnPhase`）同源对齐。
- **核心能力增量**：全面接入第 19 类实时 `phase_changed` 状态跃迁流、`TurnPhase` 12 态与 `ALLOWED_TRANSITIONS` 合法性约束、`getVisibleSteps()` 内部元步骤过滤视图及 `ConversationSessionController` 会话级断点续流与状态水合。

---

## 内置 7 大演示场景与全功能样板

1. **多步工具 + Subagent 嵌套 + 图表与明细表**：流式 Thinking 收到首个增量正文自动折叠、Subagent 嵌套步骤卡片、`[[chart:id]]` 内联 ECharts 占位符与结构化证据表（支持 CSV / XLSX 导出）。
2. **模拟断流与 `?afterSeq=` 自动续流**：第 3 帧主动切断响应流，观察 `AgentClient` 自动携带最新检查点 `?afterSeq=` 指数退避重连且零重复帧。
3. **HITL 高风险审批交互卡**：调用创建定时任务等 `APPROVAL_REQUIRED` 工具时接收 `hitl_request`，一键提交审批回执并继续执行。
4. **异步专项报告交付看板**：`TaskBoardController.startAutoRefresh()` 智能轮询 + `async_task_created/updated` 实时融合。
5. **开放自定义交付物卡片（`custom_artifact`）**：消费 19 类 SSE v1 协议中的扩展事件并在 `parseRichStreamSegments()` 解析 `[[artifact:<type>:<id>]]` 锚点位置原位渲染业务扩展组件（内置 `kpi_grid` 示例）。
6. **结构化动态表单 HITL（`kind="form"`）**：支持渲染 `select` / `number` / `boolean` / `text` / `textarea` 表单并通过 `turnController.buildFormHitlResolution(values)` 提交回执。
7. **LT 12 态韧性跃迁与 `synthesis` 收口**：演练 `phase_changed`（含 `synthesis` / `circuit_breaker`）、`step_retry`、`masked` 敏感脱敏、`context_compacted`、`content_reset` 与 `getVisibleSteps()` 过滤（历史快照 `conv_hist_snapshot` 与双审计台账亦内置于顶部会话切换栏和右侧 `AuditObserverPanel`）。

---

## React 18/19 无头状态接入示例（`useSyncExternalStore`）

`@tidaltolabs/agent-state` 的 `TurnController`、`TaskBoardController` 与 `ConversationSessionController`（`0.4.0` 至 `1.0.0-beta.2` 签名兼容）均内置不可变引用缓存、箭头函数绑定的 `getState` / `subscribe` 以及默认 `immediate: false` 订阅语义，React 工程无需任何第三方状态库即可 15 行直接接入：

```tsx
import { useMemo, useSyncExternalStore } from "react";
import { AgentClient } from "@tidaltolabs/agent-client";
import { ConversationSessionController } from "@tidaltolabs/agent-state";

export function useAgentSession(baseUrl: string) {
  const session = useMemo(
    () => new ConversationSessionController({ client: new AgentClient({ baseUrl }) }),
    [baseUrl]
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);
  return { state, session };
}
```

---

## 对接真实 Python 后端（`agent-runtime` FastAPI 路由）

1. 在后端使用 `tidaltolabs.agent_runtime.fastapi.create_fastapi_router(service)` 挂载路由并开启本地 CORS。
2. 启动前端样板：

```bash
pnpm install
pnpm run dev
```

3. 在顶部工具栏切换为 **「真实服务端」** 并填入后端地址（如 `http://127.0.0.1:8000`），即可与 `AgentSessionService` 进行真机 SSE 断点续流、会话加载与双审计联动。

## 本地校验

```bash
pnpm run check   # vue-tsc --noEmit + vitest run + vite build
```