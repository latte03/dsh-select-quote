# dsh-select-quote 实现说明（维护者向）

面向用户的介绍与安装在 [README](../README.md)。这里只记**现存**的协议、槽位与机制；历史调查在 [`archive/`](archive/)，只供溯源。

## 先读哪篇

| 要改什么 | 主题文档 |
|---|---|
| 槽位、构建、热更新、源码地图 | [architecture.md](internals/architecture.md) |
| 批注协议、发送折叠、U+200B、原生引文 | [protocol-and-composer.md](internals/protocol-and-composer.md) |
| 历史卡片、正文 mark、chip 预览/回跳、流式镜像 | [transcript.md](internals/transcript.md) |
| 划词、文件高亮、工具条、右键/快捷键、浮层层级 | [selection-and-documents.md](internals/selection-and-documents.md) |
| 侧边提问、翻译、跨会话批注 | [features.md](internals/features.md) |
| 样式主题、i18n、持久化、包元信息、设置页 | [platform.md](internals/platform.md) |
| 升级 dsh 前逐条复核的宿主契约 | [host-contracts.md](internals/host-contracts.md) |
| 按现象排查故障 | [troubleshooting.md](internals/troubleshooting.md) |

## 通用约束

- **绝不覆写 `conversation.chat.node`**；批注卡挂 `conversation.chat.user.before`，协议块交给 `uiConversation.userText`。
- 磨砂卡片及其 `::before` 采样祖先**不动 `opacity`**，正文列表可单独淡入淡出；共享浮层的 `box-shadow` 与描边覆写落在实际选择器上，宿主 pill 的材质直接画在元素本身。
- 颜色只走 `--dsq-*` 别名；CSS 顺序固定为 `tokens → atoms → components → host`。
- 不写宿主语言偏好，**不 `require` 任何 Harness Client 包**。
- i18n 八份词典同步改、键集合一致；界面文字一律 `t()`。
- `sync:*` 必须先删后写，避免 pnpm 硬链接改到其它 profile 或 store。
- 几何、CSS 层叠、Lexical 与宿主 DOM 契约必须真机验；不要引入 jsdom / `@testing-library`。

## 常用命令

| 命令 | 用途 |
|---|---|
| `pnpm run check` | typecheck + test + build + verify + verify:mirror，代码改动提交前必跑；纯文档改动不需要 |
| `pnpm run build` / `watch` | 产出 `lib/`（不入库；发布由 prepublishOnly 自动构建） |
| `pnpm run verify` | 无头校验贡献注册、八语言词典、配置链路与包元信息 |
| `pnpm run verify:mirror` | 真实 React + headless Chrome 验流式镜像、文档覆盖层、原生引文与回跳契约 |
| `pnpm run sync:desktop` / `sync:web` | 把 `lib/` 推到已安装副本（换版本仍需重启） |
| `pnpm run release` | check → CHANGELOG → 版本 + tag |

完整命令、本地 patch 与 HMR 原理见 [architecture.md](internals/architecture.md#开发命令)。
