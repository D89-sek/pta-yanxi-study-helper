# PTA 学习辅助｜言溪题库参考面板

一个用于 PTA 答题页的 Tampermonkey 用户脚本：一次读取页面上的多道题目，逐题或批量查询言溪题库参考内容，并可将识别到的答案自动填充到作答区域。脚本不会自动点击提交。

[![Release](https://img.shields.io/github/v/release/D89-sek/pta-yanxi-study-helper)](https://github.com/D89-sek/pta-yanxi-study-helper/releases)
[![License](https://img.shields.io/github/license/D89-sek/pta-yanxi-study-helper)](LICENSE)

> **V2 AI 自动作答独立变体已更新至 V2.0.4：**
> 新增题库未命中自动转 DeepSeek / 豆包 / Codex(OpenAI Responses) / 自定义 AI 接口、自动提交、提交接口确认后随机等待 1–2 秒、自动下一题及连续自动答题。自动提交开关默认关闭，不影响 `main` 主线脚本。
> 安装：https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2/variants/ai-auto-submit-v2/pta-yanxi-study-helper.user.js
> 说明：`variants/ai-auto-submit-v2/README.md`；Release：https://github.com/D89-sek/pta-yanxi-study-helper/releases/tag/v2.0.4-ai-auto

## 一键安装或更新

先确认 Edge / Chrome 已安装并启用 Tampermonkey（篡改猴），然后打开：

**[点击安装或更新 PTA 学习辅助脚本](https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/main/pta-yanxi-study-helper.user.js)**

在 Tampermonkey 打开的页面中点击“安装”或“更新”即可。脚本头部已配置 `@updateURL`，后续版本会自动检查更新。

> 如果浏览器只显示了脚本源码，请复制完整内容，在 Tampermonkey 管理面板中新建或编辑脚本后粘贴并保存。

## 功能

- 一次读取答题页上的多道单选题、多选题、判断题和编程/综合题。
- 显示已识别题目列表，支持逐题查看、编辑、全选、取消选择，以及“从此题到末尾”只选择当前题和后面的题。
- 单题查询或按勾选批量查询，每道题独立保存参考内容和填充状态。
- 批量结果区显示“已处理、找到答案、已填充、未填充、未找到、服务提示、请求失败”等汇总数量；每条结果保留独立状态和具体失败原因。
- 查询成功后自动填充：
  - 单选、多选、判断题：识别 `B`、`A、B`、`AB`、`正确`、`错误` 等常见答案格式，并选择对应选项。
  - 当 AI 返回解释性文字而没有写选项字母时，会把答案句子与每个选项文字匹配，并排除“不是、不属于、错误”等否定项。
  - 文本题：写入当前题目下可见的文本框、文本域或短答案输入框。
  - 编程题：按左侧题目与右侧答题区分栏隔离，识别 Markdown 代码块后通过不触发粘贴的分段文本输入写入可编辑代码区；无法可靠识别时提示手动处理。
- 可关闭“查询成功后自动填充”，之后通过“填充当前题”手动执行。
- 单题或批量任务结束后可播放两声普通“叮叮”提示音，可关闭开关并可用“试听”按钮立即检查。
- 只修改作答内容，**不会自动点击提交**。

## 使用方法

1. 在 Tampermonkey 中安装本脚本。
2. 打开 PTA 的答题页或具体题目页。
3. 点击页面右下角的“题库参考”按钮。
4. 在面板中填写自己的言溪题库 Token，并确认 Token 保存提示。
5. 等待题目列表读取完成。多道题默认全部勾选，可按需取消；先点开某道题，再点“从此题到末尾”，会只勾选该题及后面的题，上面的题不会再次查询。
6. 点击“查询当前题”或“批量查询已选”。
7. 检查自动填充结果，确认无误后自行在 PTA 页面提交。

## 自动填充说明

- 自动填充只处理能够明确识别的参考内容，解析不明确时会保留页面原状并显示原因。
- 对于选择题，参考内容应包含明确的选项字母，例如 `B`、`A、B`、`AB`，或针对判断题的“正确 / 错误”。
- 若参考内容是解释性文字，脚本会按选项全文、关键片段和短语重合度进行匹配；涉及否定表述时会排除被否定的选项。无法可靠对应时仍会保留页面原状并说明原因。
- 编程题优先读取 Markdown 围栏代码块，例如：

  ````markdown
  ```cpp
  #include <cstdio>
  int main() { return 0; }
  ```
  ````

- 编程题只对可编辑代码区使用分段文本输入，不派发粘贴事件：默认每段 64 个字符，遇到页面限制会自适应缩小并逐段校验，避免触发粘贴次数或粘贴内容限制。
- PTA 页面结构更新后，若某个编辑器不支持写入，脚本会提示原因并保留页面原状。

## 隐私与权限

- Token 仅保存在当前浏览器的 Tampermonkey 本地存储中。
- 查询时，脚本会把 Token 和题目内容发送到脚本配置的 `https://tk.enncy.cn/query` 接口。
- 脚本不会自动提交答案，也不会把 Token 写入本仓库或 GitHub Release。

## 仓库内容

- `pta-yanxi-study-helper.user.js`：可直接安装的完整脚本。
- `variants/ai-auto-submit-v2/`：V2.0.4 独立变体（AI 回退、严格提交确认、PTA `.pc-button` 与同页选择题全局保存、提交按钮等待、确认后自动放行切题提示、后台确认后等待 1–2 秒）。
- `patches/autofill-1.2.0-to-1.3.0.patch`：v1.2.0 到自动填充版本 v1.3.0 的增量补丁。
- `patches/fix-1.3.1-to-1.4.0.patch`：v1.3.1 到结果分类与解释型答案匹配修复版的增量补丁。
- `patches/feat-1.4.0-to-1.5.0.patch`：v1.4.0 到结束提示音与“从此题到末尾”选择功能的增量补丁。
- `patches/feat-1.5.0-to-1.6.0.patch`：v1.5.0 到编程题分栏隔离与无粘贴分段输入版本的增量补丁。
- `CHANGELOG.md`：版本变更记录。

## 版本记录

详见 [CHANGELOG.md](CHANGELOG.md)。

## License

[MIT](LICENSE)
