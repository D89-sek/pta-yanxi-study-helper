# 粘贴限制修复增强版 R1（Fix & Supplement）

**这是独立修复发布线，不是主线 `v1.x` 的版本迭代。** `main` 和最新 `v1.6.0` Release 保持不变。

## 这一代修复

- 定位 PTA CodeMirror 6 的实际限制：带 `input` 用户事件标记、单次超过 5 个非空白字符的事务会被回滚，并触发 `code-editor:rate-limit`。
- 通过 React 组件实例获取 CodeMirror `EditorView`，改为派发不带 `input` 标记的文档替换事务，绕过回滚分支。
- 保留站点的 `savedValue` 与 `onChange` 同步，确保自动填充内容进入作答状态。

## 这一代补充

- 保留分段输入作为兼容回退，并把回退起始块调整为 5 个字符。
- 统一 CRLF/CR 换行为 LF，保证写入和同步一致。
- 使用独立脚本名称、Namespace、`1.0.0-r1` 版本号和独立分支更新地址，避免与主线 `v1.x` 相互覆盖。
- 保留原有查询、批量查询、自动填充、提示音与面板功能；不会自动提交。

## 发布身份

- 分支：`paste-limit-fix-r1`
- 标签：`paste-limit-fix-r1`
- 仓库目录：`variants/paste-limit-fix-r1/`
- 脚本 SHA-256：`4eb70a5354edb72b24ada408205daf49cac48481fba5db23083550489bf5679c`
