# 粘贴限制修复增强版 R1.1（裸代码提取修复）

> **发布定位：独立修复发布线，不是主线 `v1.x` 的迭代版。**  
> 本版本不会覆盖 `main` 上的主线脚本，也不会复用主线脚本的更新地址。

## 发布身份

| 项目 | 值 |
| --- | --- |
| 发布线 / 分支 | `paste-limit-fix-r1` |
| Release 标签 | `paste-limit-fix-r1.1` |
| 仓库目录 | `variants/paste-limit-fix-r1/` |
| 脚本名称 | `PTA 学习辅助｜言溪题库参考面板（R1.1 裸代码提取修复）` |
| Namespace | `https://github.com/D89-sek/pta-yanxi-study-helper/paste-limit-fix-r1` |
| 变体版本号 | `1.0.1-r1.1` |
| 脚本文件 | `pta-yanxi-study-helper.user.js` |
| SHA-256 | `5c518c6763b93e528aebba1211315f45295b5b0b3f38465ada63d26919895c4f` |

## R1.1 修复

1. **修复无 Markdown 围栏的 AI 回复无法填充。** AI 返回“以下是实现该功能的Python代码”后直接列出赋值、`input()` 和 `print()` 时，R1 的 `looksLikeCode()` 无法识别，导致在调用 CodeMirror 写入前就返回“没有可识别的代码块”。
2. **逐行剥离说明文字并提取裸代码。** 新提取器识别常见 Python、C/C++、Java、JavaScript、SQL 等代码行，并且只把连续代码区写入编辑器，不把开场白或结尾说明一起写入。
3. **保留并增强围栏代码提取。** 兼容反引号与波浪线围栏、CRLF/CR 换行和 Markdown 缩进。
4. **沿用已验证的写入链路。** 提取成功后继续使用 CodeMirror 文档事务绕过单次输入长度回滚；无法定位 `EditorView` 时保留从 5 个字符开始的分段输入回退。
5. **保持独立更新。** 更新地址仍指向 `paste-limit-fix-r1` 分支，已安装的原 R1 可在更新检查时升级到 R1.1，不会影响 `main` 或 `v1.6.0`。

## 从 R1 继承的能力

- 通过 React 组件实例定位 CodeMirror 6 的 `EditorView`，派发不带 `input` 用户事件标记的文档替换事务，绕开超过 5 个非空白字符即回滚的限制。
- 保留站点的 `savedValue` 与 `onChange` 同步，使自动填充内容进入页面作答状态。
- 保留 Token 本地存储、多题提取、批量查询、自动填充、提示音、面板拖动和答题模式适配。
- 只匹配 `https://pintia.cn/*` 与 `https://www.pintia.cn/*`，只连接 `tk.enncy.cn`，不会自动提交。

## 安装与更新

- 直接安装（Raw）：https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/paste-limit-fix-r1/variants/paste-limit-fix-r1/pta-yanxi-study-helper.user.js
- R1.1 Release：https://github.com/D89-sek/pta-yanxi-study-helper/releases/tag/paste-limit-fix-r1.1
- Release 附件：`pta-yanxi-study-helper.paste-limit-fix-r1.1.user.js`，与仓库内脚本内容相同。

请勿在同一 PTA 页面同时启用主线版和本变体，否则会出现两个参考面板。

## 验证结果

- JavaScript 语法检查通过。
- 代码提取回归测试 7 项通过，覆盖截图中的无围栏 Python 回复、Python 函数与解包赋值、C 程序、多段代码、纯自然语言拒绝、Markdown 围栏与 CRLF。
- 填充链路回归测试 2 项通过；确认截图回复传给 `setCodeMirrorValue()` 的内容为四条 Python 代码，不包含说明文字。
- 验证未向用户的 PTA 页面注入脚本，也未执行提交。
