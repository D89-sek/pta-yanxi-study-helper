# PTA 学习辅助｜题库 + AI 自动作答 V2.0.2

> 独立发布线：`ai-auto-submit-v2`。它基于 `paste-limit-fix-r1.1`，不覆盖 `main` 上默认“不自动提交”的主线脚本，也不复用主线更新地址。

## 发布身份

| 项目 | 值 |
| --- | --- |
| 发布线 / 分支 | `ai-auto-submit-v2` |
| Release 标签 | `v2.0.2-ai-auto` |
| 仓库目录 | `variants/ai-auto-submit-v2/` |
| 脚本名称 | `PTA 学习辅助｜题库 + AI 自动作答（V2.0.2）` |
| 版本号 | `2.0.2` |
| 脚本文件 | `pta-yanxi-study-helper.user.js` |
| SHA-256（LF） | `4194e98ee31ef75f951e67588b12b102eef11dc8e08d9a9bb281232765761122` |

## 新增能力

1. **题库优先、AI 自动回退。** 填写言溪题库 Token 时仍先查题库；题库未匹配、返回服务提示或请求失败时，直接调用当前配置的 AI 接口。不填题库 Token 也可只用 AI。
2. **多种 AI 协议。**
   - DeepSeek：`https://api.deepseek.com/chat/completions`，默认模型 `deepseek-chat`。
   - 豆包 / 火山方舟：`https://ark.cn-beijing.volces.com/api/v3/chat/completions`，模型栏可填模型名或推理接入点 ID（`ep-...`）。
   - Codex / OpenAI：`https://api.openai.com/v1/responses`，默认模型 `gpt-5-codex`，可在面板中改成账号可用的 Codex/Responses 模型。
   - 自定义 Chat Completions 或 Responses 接口：可接兼容代理、本地网关或其他 OpenAI 风格服务。
3. **接口测试。** 面板提供“测试接口”按钮，会在不修改 PTA 页面的情况下发送一条最小请求，验证地址、模型、Key 和协议。
4. **自动提交。** 默认关闭。开启后，答案成功填充到平台编辑器/选项后，脚本查找唯一的“提交本题作答 / 提交”按钮并点击；同时兼容原生按钮和 PTA 组件库渲染的 `.pc-button` 可点击层，并排除 `.disabled` 状态。
5. **后台确认与 1–2 秒等待。** 脚本从 `document-start` 开始监听 PTA 提交 XHR/fetch；只有收到 `exam-submissions` 或提交接口的 2xx 响应，且响应不是错误/业务失败，才认为后台已录入。随后随机等待 1000–2000 毫秒，再允许跳题。若平台没有可识别的网络响应，则仅在页面出现“查看上次提交”或明确的已提交/评测状态时作为后备确认；确认弹窗、答案错误或提交失败提示都不算成功。
6. **自动跳题与连续自动答题。** 同时开启“自动提交”和“提交后自动下一题”后，可点击“自动答题（当前到末尾）”：逐题执行题库 → AI 回退 → 填充 → 提交 → 后台确认 → 等待 1–2 秒 → “下一题”并等待新题完成识别，直到最后一题、用户停止或出现错误。单次循环设有 100 题上限。
7. **安全停止条件。** 未找到唯一提交按钮、平台返回非 2xx、响应为业务失败、未确认后台响应、答案填充失败、下一题未实际切换时都会停止，不会在未确认时盲目跳题。
8. **保留原 R1.1 能力。** 保留 CodeMirror 文档事务绕过 5 字符粘贴限制、无围栏代码提取、多题/批量查询、自动填充、提示音和面板拖动。

## 安装

- 直接安装（Raw）：https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2/variants/ai-auto-submit-v2/pta-yanxi-study-helper.user.js
- Release：https://github.com/D89-sek/pta-yanxi-study-helper/releases/tag/v2.0.2-ai-auto
- 更新地址：脚本头部 `@updateURL` 已指向 `ai-auto-submit-v2` 分支对应文件。

请勿在同一 PTA 页面同时启用主线版、旧 `paste-limit-fix-r1` 变体与本版本，否则可能出现多个面板。

## 使用

1. 在 Tampermonkey 中安装或更新本脚本。
2. 打开 PTA 答题页，等待题目加载完成并确认面板已识别当前题。
3. 需要题库优先时填写言溪题库 Token。
4. 在“AI 回退接口”中选择服务商，确认完整 API URL、模型和 API Key，点击“测试接口”。
5. 仅需参考和填答时，保持“自动提交”关闭，点击“查询当前题”。
6. 单题自动提交时开启“自动提交”；连续完成当前题到末尾时，同时开启“自动提交”和“提交后自动下一题”，再点击“自动答题（当前到末尾）”。
7. 自动任务中可点击“停止自动答题”。已经点击提交的当前题会先完成后台确认和等待，再从下一题前停止。

## 隐私与网络权限

- 题库 Token、AI API Key、自定义地址、模型和服务商选择仅保存在当前浏览器的 Tampermonkey 本地存储。
- API Key 不会写入脚本源码、仓库或 Release。
- 题库请求发送到 `https://tk.enncy.cn/query`；AI 请求发送到面板中配置的接口；自动提交仅调用当前 PTA 页面自身的提交按钮。
- 为支持自定义代理/本地网关，脚本声明了 `@connect *`。Tampermonkey 可能首次连接新域名时请求授权。
- Codex 选项调用 OpenAI API Key 的 Responses API，不使用 ChatGPT 网页订阅会话。

## 已知边界

- 连续自动答题要求当前页面只有一个明确可点击的提交按钮，并能通过“下一题”按钮改变题目标识/地址；多题同屏且存在多个提交按钮时，脚本会拒绝自动提交，避免误点到其他题。
- 如果 PTA 修改按钮文字、题目标识、接口路径或去掉“下一题”按钮，任务会停止并在面板显示原因。
- AI 内容可能错误。自动提交和无人值守连续答题默认关闭，请先在小范围任务上验证接口和当前 PTA 页面结构。
- 自定义接口必须符合 OpenAI Chat Completions（`choices[0].message.content`）或 Responses（`output[].content[].text` / `output_text`）响应格式。

## 验证

- JavaScript 语法检查通过。
- 使用真实浏览器 + 本地 PTA 模拟页进行端到端测试：
  - DeepSeek、豆包、Codex 三种请求地址、鉴权头、模型和协议体均按预期发送。
  - Codex Responses 文本提取成功。
  - 第 1 题题库未命中后自动转 AI，AI 返回 `答案：B` 后正确选择 B；第 2 题题库命中并选择 A。
  - 自动提交、1–2 秒等待和“下一题”顺序正确；最终版本首题提交到点击下一题的实测间隔为 1616 毫秒。
  - V2.0.1：确认弹窗保持可见并最终返回 HTTP 500 时不跳题，保持当前 URL 并显示错误。
  - V2.0.1：提交接口返回 HTTP 200 但 JSON 含业务错误（模拟“答案不能为空”）时停止，不跳题。
  - V2.0.1：“下一题”先改 URL、后延迟更新题干时，会等待新题渲染后再作答，不重复提交旧题。
  - V2.0.2：提交、确认和“下一题”均为 `div.pc-button` 时，自动答题可连续完成两题。
  - 不填题库 Token 时直接调用 AI，也能连续完成两题。
