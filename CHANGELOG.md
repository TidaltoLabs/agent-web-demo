# Changelog

所有重要变更都将记录在本文件中。格式遵循 Keep a Changelog。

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
