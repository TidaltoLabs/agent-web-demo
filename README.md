# TidaltoLabs Agent Web Demo (`agent-web-demo`)

> Vue 3 + Vite + TypeScript 交互参考样板工程（不发包，`private: true`），演示如何仅用少量适配代码接通 SSE 断点续流、事件卡片折叠与 `markdown-kit` 流式渲染。

## 演示场景

1. **多步工具 + Subagent 嵌套 + 图表与明细表**：流式 Thinking 自动收起、Subagent 嵌套步骤卡片、`[[chart:id]]` 内联图表与结构化证据表。
2. **模拟断流 & `afterSeq` 自动续流**：第 3 帧主动切断连接，观测 `AgentClient` 自动以 `?afterSeq=3` 重连补齐后续增量且零重复帧。
3. **HITL 高风险审批卡**：创建定时任务时触发 `hitl_request(kind="approval")`，点击「批准执行」继续运行。
4. **异步专项报告交付工作台**：实时进度推进、任务取消与产出物交付链接。

## 运行与校验

```bash
pnpm install
pnpm run dev      # 启动本地 Vite 交互样板
pnpm run check    # vue-tsc + vitest + vite build
```
