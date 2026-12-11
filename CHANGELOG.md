# Changelog

所有重要变更都将记录在本文件中。格式遵循 Keep a Changelog。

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
