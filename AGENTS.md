# AGENTS.md — agent-web-demo

本仓库属于 `TidaltoLabs/agent-kit` 生态的 **Vue 3 参考样板工程（`private: true`，不向 npm 发包）**：

1. **样板定位与版本基线**：展示前端消费 `@tidaltolabs/agent-protocol`、`@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 与 `markdown-kit`（`@tidaltolabs/markdown-stream`、`@tidaltolabs/markdown-mermaid`、`@tidaltolabs/table-export`）的标准接线方式；当前正式版依赖已对齐 **`@tidaltolabs/agent-*@^1.0.0`** 与 **`@tidaltolabs/*@^0.8.1`**。
2. **代码注释与文档规范**：所有注释与说明文档强制使用简体中文。
3. **pnpm v11 配置规范**：`overrides` 与 `allowBuilds` 一律写在 `pnpm-workspace.yaml` 顶层。
4. **校验命令**：`pnpm run check`（`vue-tsc --noEmit && vitest run && vite build`）。
