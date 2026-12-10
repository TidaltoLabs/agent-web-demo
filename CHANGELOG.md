# Changelog

所有重要变更都将记录在本文件中。格式遵循 Keep a Changelog。

## [0.1.0] - 2026-12-10

### Added
- 搭建 Vue 3 + Vite + TypeScript 交互样板工程，集成 `@tidaltolabs/agent-client`、`@tidaltolabs/agent-state` 与 `@tidaltolabs/markdown-stream`。
- 内置 `mockFetch` 本地 SSE 模拟器及 4 套一键交互演示剧本（工具+Subagent+图表/表、第 3 帧断流自动 `afterSeq` 续流、HITL 审批暂停恢复、异步专项报告交付看板），支持切换对接真实服务端 BaseURL。
