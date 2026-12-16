# 粘贴限制修复增强版 R1.1（无围栏代码提取修复）

**这是独立修复发布线 `paste-limit-fix-r1` 的补丁版，不替代主线 `v1.x` 或原 R1 Release。**

## 修复内容

- 修复部分 AI 搜题回复不带 Markdown 代码围栏时无法自动填充的问题。
- 本次失败的回复以“以下是实现该功能的Python代码”开头，随后是 `a = int(input())`、`print(...)` 等普通 Python 语句。R1 的 `looksLikeCode()` 不识别这些语句，因此在调用 CodeMirror 写入前提前失败。
- R1.1 逐行区分说明文字与代码，只将代码区交给现有 CodeMirror 文档事务；不会把开场白或结尾说明写入编辑器。
- 增强 Markdown 围栏解析，支持反引号/波浪线围栏、CRLF/CR 换行和缩进。
- 保留 R1 的 CodeMirror 事务写入、从 5 个字符开始的分段回退及 `savedValue`/`onChange` 同步；不会自动提交。

## 发布身份

- 分支：`paste-limit-fix-r1`
- 标签：`paste-limit-fix-r1.1`
- 版本：`1.0.1-r1.1`
- 仓库目录：`variants/paste-limit-fix-r1/`
- 脚本 SHA-256：`5c518c6763b93e528aebba1211315f45295b5b0b3f38465ada63d26919895c4f`
- Raw 安装：https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/paste-limit-fix-r1/variants/paste-limit-fix-r1/pta-yanxi-study-helper.user.js

## 验证

- JavaScript 语法检查通过。
- 代码提取回归测试 7 项通过。
- 填充链路回归测试 2 项通过；确认截图中的回复会准确写入四条 Python 代码，不包含说明文字。
