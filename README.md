# TidaltoLabs Agent Web Demo (`agent-web-demo`)

> Vue 3 + Vite + TypeScript 交互参考样板工程（`private: true`，不发布包），演示如何仅用少量框架适配代码接通 `@tidaltolabs/agent-client@^1.0.0-beta.8`、`@tidaltolabs/agent-state@^1.0.0-beta.8`、`@tidaltolabs/agent-protocol@^1.0.0-beta.8` 与 `markdown-kit`（`@tidaltolabs/markdown-stream`、`@tidaltolabs/markdown-mermaid@^0.1.1`、`@tidaltolabs/table-export`）。React / Svelte / Solid 项目可直接照此模式封装 Hooks/Stores。

---

## 版本基线与 `v1.0.0-beta.8` 对齐

- **当前依赖基线**：本工程依赖 `@tidaltolabs/agent-{protocol,client,state}@^1.0.0-beta.8` 预发布线，与 Python 侧 `tidaltolabs-agent-runtime==1.0.0b8`（SSE v1 19 类事件 + 12 态 `TurnPhase` 状态机）同源对齐；同时采用 `@tidaltolabs/markdown-mermaid@^0.1.1` 修复后的 Vite 生产分包加载方式。
- **核心能力示范**：全面集成第 19 类 `phase_changed` 实时跃迁遥测、`TurnPhase` 12 态轨迹与过渡卡片、`getVisibleSteps()` 内部元步骤过滤视图、`ConversationSessionController` 会话级断点续流，以及自定义扩展锚点 `[[chart:<id>]]`、`[[artifact:<type>:<id>]]` 与表格导出。

---

## 内置 7 大演示场景

| 场景 ID | 名称 | 核心演示特性 |
|---|---|---|
| `tools_subagent_chart` | 多步工具 + Subagent + 图表 | 思考流自动收起、Subagent 嵌套卡片（`Depth=1`）、`[[chart:sales_q4]]` 与 `evidence_table`（支持 `@tidaltolabs/table-export` 导出 CSV/XLSX） |
| `disconnect_resume` | 模拟第 3 帧断网自动续流 | 首次连接在 `seq=3` 主动断流，验证 `AgentClient` 自动携带 `?afterSeq=3` 指数退避续流且零重帧 |
| `hitl_approval` | HITL 高风险审批暂停 | 工具触发 `hitl_request(kind="approval")`，用户点击确认回传 `HitlResolution` 后继续执行 |
| `async_report` | 异步专项报告交付看板 | `TaskBoardController.startAutoRefresh()` 智能轮询 + `async_task_created` / `async_task_updated` 状态聚合与产物下载阅读 |
| `custom_artifact_card` | 开放自定义交付物卡片 | 演示 `custom_artifact`（`replace` + `merge` 模式）与 `parseRichStreamSegments()` 解析 `[[artifact:kpi_grid:kpi_q4]]` 原位组件渲染 |
| `hitl_form` | 结构化动态表单 HITL | `HitlRequestPayload(kind="form")` 渲染 `select` / `number` / `boolean` / `text` / `textarea` 表单并发回结构化回执 |
| `lt_resilience_synthesis` | LT 12 态韧性跃迁与 `synthesis` | 演练 `phase_changed`（含 `synthesis` / `circuit_breaker`）、`step_retry`、`masked`、`context_compacted`、`content_reset` 及双审计台账 `AuditObserverPanel` |

---

## React 18/19 无头状态接入对照（`useSyncExternalStore`）

`@tidaltolabs/agent-state` 内置不可变引用缓存与绑定好的 `subscribe` / `getState`，React 工程无需任何第三方状态库即可接入：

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

## 快速启动与真机后端对接

```bash
pnpm install
pnpm run dev
```

- 默认处于 **`mock`** 模式（内置 `createMockAgentFetch()` 拦截，零后端开箱体验全部 7 大场景 + 历史快照 `conv_hist_snapshot`）。
- 切换顶部工具栏至 **`remote`（「真实服务端」）** 并填写 `agent-runtime` FastAPI 地址（如 `http://127.0.0.1:8000`），即可与真实 Python 引擎进行 SSE 断点续流与审计联动。

## 架构文档与本地校验

- [架构设计与 7 大场景详细拆解](docs/architecture-and-scenarios.md)

```bash
pnpm run check   # vue-tsc --noEmit + vitest run + vite build
```
