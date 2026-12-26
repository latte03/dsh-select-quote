# dsh-select-quote · [English](README.en.md)

[DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/guide/quickstart) 客户端插件：划词批注与引用、就地翻译、侧边提问（基于随插件内置的官方实验 sidechat）。选中的原文连同评论随下一条消息交给模型，正文留下高亮与角标、可跳回原文。

[![开放插件市场](https://img.shields.io/endpoint?url=https%3A%2F%2Fdshopen.org%2Fbadge%2Fdsh-select-quote.json)](https://dshopen.org/zh/plugins/dsh-select-quote/)
[![awesome-dsh-plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com/)
[![npm monthly downloads](https://img.shields.io/npm/dm/dsh-select-quote)](https://www.npmjs.com/package/dsh-select-quote)
[![DSH](https://img.shields.io/badge/DSH-%3E%3D0.4.0--alpha.2-blue)](package.json)

![dsh-select-quote](https://raw.githubusercontent.com/latte03/dsh-select-quote/main/assets/hero.png)

## 功能

- **划词工具条**：对话正文与右侧文件预览都可划词；按选区与设置显示「打开链接 / 复制 / 翻译 / 批注 / 在侧边提问」，文件预览不提供「在侧边提问」。对话正文默认并进官方那颗引用浮层，不再另起一条
- **文件预览留痕**：PDF、Word（`.docx`，经宿主 Office 预览）、纯文本、源码与 Markdown 的批注会在原文上留下高亮和角标；可点开评论，重开同一文件后恢复。高亮只保存在本机，不改写原文件
- **就地翻译**：译文在选区旁流式出现，目标语言默认跟随界面语言；原文已是该语言时改翻英文，可一键复制；同原文同设置复用缓存。点击浮层右上角的图钉可把它钉成独立的常驻翻译窗：顶栏可拖动、位置与固定状态记在本机，流式翻译不中断；固定窗打开时新的划词翻译会原地更新内容，关闭后下次翻译回到临时浮层；触屏继续使用底部抽屉
- **批注与放入**：「批注 当前会话」是主键，右侧下拉送其他会话；源留箭头角标，目标显示「来自：<会话>」。目标可跳回源原文，源角标可打开目标会话
- **标记与摘要**：正文留底色与角标，输入框上方的批注卡可编辑、删除、跳回，发送后清除；只有一条批注时卡上直接显示引文与评论，两条起才数「N 条批注」；设置里可切换为 dsh 原生引文外观，每条批注作为独立引文落入输入框正文，悬停或聚焦仍可查看、编辑和删除
- **只发批注**：有批注时输入框空着也能直接发，消息不带额外输入的文字
- **侧边提问**：就某段原文一键打开官方侧边对话——点击「在侧边提问」即创建官方 sidechat 子会话，把选中原文作为引文放进子会话草稿并打开右侧栏标签，接着在草稿里输入、选模型和发送，不打断主会话；选区入口由本插件绘制，行为与官方划词次级按钮一致，fork、草稿引文、标签、标题、来源会话面板与未使用清理由随插件内置的 dsh 官方实验性侧边对话插件（`@deepseek-ai/dsh-client-ui-sidechat` 0.4.0-alpha.2）和公开 composer 草稿 API 负责，安装本插件即自动挂载；若 profile 已单独启用官方 sidechat bundle 则跳过内置行，不会重复挂载
- **八种界面语言**：简体中文 / English / 日本語 / Español / Français / Deutsch / Русский / Português

## 使用

**安装**：`dsh plugin --profile web add dsh-select-quote`，再 `dsh --profile web`。桌面版在应用内输入包名安装后重启。

**批注**：选中文字点「批注」即保存，`Enter` 或 `⌘/Ctrl + Enter` 提交、`Shift + Enter` 换行；点批注卡可编辑或跳回；下拉挑会话后「放入」或「放入并前往」。有批注时输入框空着也能直接发送，消息只带批注。

**设置**：插件页 → `dsh-select-quote`，配置分四个 tab（入口 / 按钮 / 翻译 / 快捷键），每项自带说明，记住上次那一组。「按钮」里的「批注外观」可在卡片与 dsh 原生引文之间切换。**至少留一枚按钮**——全部关掉工具条就空了，最后一个开关会拒绝关闭并给出提示。

**快捷键**见 [`docs/internals/selection-and-documents.md`](docs/internals/selection-and-documents.md) 的机制 15（应用内「设置 → 快捷键」显示的是实际生效键位）；**限制与已知问题**见 [`docs/limitations.md`](docs/limitations.md)；开发命令与内部约定总入口在 [`docs/internals.md`](docs/internals.md)。

## License

[MIT](LICENSE) © 2026 agan · 致谢 [@imallakov](https://github.com/imallakov)（多语言与跨平台构建）、[@Ladersbt](https://github.com/Ladersbt)、[@EliteOtaku](https://github.com/EliteOtaku)。
