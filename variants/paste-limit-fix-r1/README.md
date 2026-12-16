# 粘贴限制修复增强版 R1（Fix & Supplement）

> **发布定位：独立修复发布线，不是主线 `v1.x` 的迭代版。**  
> 本版本不会覆盖 `main` 上的 `v1.6.0`，也不会复用主线脚本的更新地址。

## 发布身份

| 项目 | 值 |
| --- | --- |
| 发布线 / 分支 | `paste-limit-fix-r1` |
| Release 标签 | `paste-limit-fix-r1` |
| 仓库目录 | `variants/paste-limit-fix-r1/` |
| 脚本名称 | `PTA 学习辅助｜言溪题库参考面板（粘贴限制修复增强版 R1）` |
| Namespace | `https://github.com/D89-sek/pta-yanxi-study-helper/paste-limit-fix-r1` |
| 变体版本号 | `1.0.0-r1` |
| 脚本文件 | `pta-yanxi-study-helper.user.js` |
| SHA-256 | `4eb70a5354edb72b24ada408205daf49cac48481fba5db23083550489bf5679c` |

## 这一代修复

1. **定位并绕开 PTA 的批量输入回滚触发条件。** PTA 的 CodeMirror 6 更新监听器会检查带 `input` 用户事件标记的事务；一次插入超过 5 个非空白字符时，它会回滚文档并派发 `code-editor:rate-limit`。旧版的分段 `execCommand("insertText")` 仍走这条会被回滚的管线。
2. **直接写入 CodeMirror 文档。** 本版通过 React 组件实例定位当前题目的 CodeMirror `EditorView`，派发不带 `input` 用户事件标记的替换事务。
3. **保持页面状态同步。** 站点自己的 `updateListener` 仍会更新 `savedValue` 并调用 `onChange`，所以参考代码能正常进入页面作答状态，而不会进入长度回滚分支。
4. **保留安全回退。** 无法定位 `EditorView` 时，仍回退到分段输入，并把回退块起始大小调整为 5 个字符，避免已知必然回滚的首次插入。
5. **避免主线自动更新覆盖本变体。** 本版本使用独立名称、Namespace、版本号、分支更新地址，发布文件不再指向 `main` 的分段输入版。

## 这一代补充

- 自动填充成功状态改为“已通过 CodeMirror 文档写入并同步参考代码（绕过单次输入长度限制）”，便于和主线的分段输入版区分。
- 填充方法标识为 `codemirror-transaction`，失败时提示刷新题目页后重试。
- 保留原版的 Token 本地存储、多题提取、批量查询、自动填充、提示音、“从此题到末尾”、拖动面板和答题模式适配。
- 仍然只匹配 `https://pintia.cn/*` 与 `https://www.pintia.cn/*`，只连接 `tk.enncy.cn`，不会自动提交。
- 补齐跨平台换行归一化：写入前把 CRLF/CR 转为 LF，保证文档内容与同步值一致。

## 安装

- Raw 脚本：https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/paste-limit-fix-r1/variants/paste-limit-fix-r1/pta-yanxi-study-helper.user.js
- Release 附件：`pta-yanxi-study-helper.paste-limit-fix-r1.user.js`，与仓库内脚本内容相同。

本变体具有独立脚本身份。可以保留主线脚本不删除，但不要在同一 PTA 页面同时启用主线版和本变体，否则会出现两个参考面板。

## 验证结果

- 使用与 PTA 相同的 CodeMirror 6 更新监听规则验证：普通带 `input` 标记的 6 个非空白字符输入会被回滚并触发一次限流事件。
- 使用本变体写入多行中文 CRLF SQL 后：文档内容正确、`onChange` 状态同步正确、限流事件计数没有增加。
- 变体脚本通过 JavaScript 语法检查。
