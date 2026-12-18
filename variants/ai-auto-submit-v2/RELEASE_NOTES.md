# PTA 学习辅助 V2.0.2｜题库 + AI 回退 + 自动提交/下一题

独立发布线：`ai-auto-submit-v2`
Release 标签：`v2.0.2-ai-auto`
脚本版本：`2.0.2`

## V2.0.2 修复

- 修复 PTA 的“.pc-button”组件实际渲染为可点击 `div`、导致脚本误报“未找到可见且可用的提交按钮”的问题。
- “下一题”同步兼容 `.pc-button` 可点击层，避免提交成功后无法继续切换题目。
- 识别 `.pc-button.disabled` 禁用状态，仍只允许唯一可用提交按钮，避免点到禁用或隐藏控件。

## V2.0.1 修复

- 修复确认提交弹窗或错误弹窗被误判为提交成功、随后直接跳题的关键问题。
- 提交接口确认同时检查 HTTP 状态、JSON 响应和业务错误字段；失败时停留在当前题并显示原因。
- 提前在网络请求开始前安装 PTA 提交监听，降低漏掉提交请求的风险。
- 切换下一题后等待新题干真正更新，避免页面先变 URL、仍在保留旧题时重复作答。
- 对初始异步加载的题目自动重试读取。

## 新功能

- 题库未命中时自动调用 AI，不再依赖题库个人中心是否开启 AI 搜题。
- 支持 DeepSeek Chat Completions、豆包/火山方舟 Chat Completions、Codex/OpenAI Responses API，以及自定义 Chat/Responses 接口。
- 面板新增服务商、完整 API URL、模型、API Key、接口保存和“测试接口”。
- 新增默认关闭的“自动提交”和“提交后自动下一题”开关。
- 新增“自动答题（当前到末尾）”：逐题查询题库 → AI 回退 → 填充 → 提交 → 确认真实提交接口成功 → 随机等待 1–2 秒 → 下一题。
- 提交确认监听 PTA 的 XHR/fetch 提交请求；未收到成功响应且页面也没有新提交详情时停止，不盲目跳题。
- 自动提交只接受当前页面唯一的提交按钮；多提交按钮页面会停止，避免误提交。
- 保留 R1.1 的 CodeMirror 文档事务写入、无围栏代码提取、批量查询、自动填充和提示音。

## 验证

- `node --check` 语法检查通过。
- 真实 Chromium 浏览器端到端模拟 PTA：DeepSeek、豆包、Codex 请求格式与鉴权头正确。
- 题库未命中自动转 Codex，答案 `答案：B` 正确填充选项 B；题库命中题正确填充 A。
- 自动提交后等待并切换到下一题，只有提交接口成功响应后才跳题。
- V2.0.1 中，确认弹窗保持显示且请求最终 HTTP 500、HTTP 200 业务失败时均未跳题。
- V2.0.1 中，下一题 URL 先变化但 DOM 延迟 700 毫秒更新时，脚本等待新题渲染后再作答。
- V2.0.2 中，提交按钮和下一题均为 `div.pc-button` 时，自动答题连续完成并确认两题。
- 空题库 Token 场景可直接用 AI 连续完成两题。

## 安装

https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2/variants/ai-auto-submit-v2/pta-yanxi-study-helper.user.js

此版本可自动提交并切换题目，相关开关默认关闭。请先核对 AI 输出和当前 PTA 页面结构；Codex 选项使用 OpenAI Responses API，需要有效的 OpenAI API Key 与可用模型。
