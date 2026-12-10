# AGENTS.md — agent-web-demo

本仓库属于 `TidaltoLabs/agent-kit` 生态的 **Vue 3 参考样板工程（`private: true`，不向 npm 发包）**：

1. **样板定位**：展示前端消费 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 与 `@tidaltolabs/markdown-stream` 的标准接线方式（SSE 断流 `afterSeq` 续流、卡片折叠展开、Subagent 嵌套、HITL 审批与异步任务看板）。
2. **代码注释与文档规范**：所有注释与说明文档强制使用简体中文。
3. **pnpm v11 配置规范**：`overrides` 与 `allowBuilds` 一律写在 `pnpm-workspace.yaml` 顶层。
4. **校验命令**：`pnpm run check`（`vue-tsc --noEmit && vitest run && vite build`）。
