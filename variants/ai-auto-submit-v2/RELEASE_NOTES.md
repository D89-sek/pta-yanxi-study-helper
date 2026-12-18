# PTA 学习辅助 V2.0.0｜题库 + AI 回退 + 自动提交/下一题

独立发布线：`ai-auto-submit-v2`
Release 标签：`v2.0.0-ai-auto`
脚本版本：`2.0.0`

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
- 自动提交后等待并切换到下一题；最终版本实测提交到“下一题”间隔 1616 毫秒，位于 1000–2000 毫秒范围。
- 模拟提交接口 HTTP 500 时未跳题，停留当前 URL 并报告错误。
- 空题库 Token 场景可直接用 AI 连续完成两题。

## 安装

https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2/variants/ai-auto-submit-v2/pta-yanxi-study-helper.user.js

此版本可自动提交并切换题目，相关开关默认关闭。请先核对 AI 输出和当前 PTA 页面结构；Codex 选项使用 OpenAI Responses API，需要有效的 OpenAI API Key 与可用模型。
