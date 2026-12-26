# 已知限制 / Known limitations

从 [README](../README.md) 抽出来的部分：这些是行为边界，不是故障，
放在这里以免插件页的说明占满整屏。

---

## 中文

- **批注按会话持久化**：未发送的批注保留最近 20 个会话 / 7 天，刷新或重启后回来，发送即清除，分叉会话不继承
- **放入其他会话依赖宿主版本**：需要宿主提供工作区与 `openSession`，旧版本自动隐藏入口；从目标跳回源会话后会等待最多 8 秒加载原文，超时只提示、不做全文搜索
- **不接管用户气泡**：批注卡挂在 `conversation.chat.user.before` 席位，气泡、附件、时间与复制行仍归宿主；协议块由 `uiConversation.userText` 规则剥离。需要 dsh ≥ 0.2.2-rc.2
- **划词范围**：对话正文与右侧文件预览；文件树、编辑器、终端不介入。文件预览里没有「在侧边提问」，划词不会改写文件正文
- **批注定位并非绝对坐标**：优先使用消息 owner 与精确 mark；正文角标的数字仍可能进入后续字符偏移计算，文档改版或碎片化排版也可能让偏移漂移
- **文件留痕只在本机**：PDF、`.docx`、纯文本、源码与 Markdown 的高亮与评论保存在当前浏览器的 localStorage，不写回原文件、不跨设备同步；文件移动、改名或替换后可能无法重新定位
- **文件预览的文本限制**：扫描版 PDF 没有可靠文本层；PDF 碎片化文本、Office 转换后的排版差异或文档改版可能让锚点匹配失败。宿主自带的「引用文本」按钮不经过批注流程，因此不会留下文件高亮
- **默认并进官方浮层**：「并入官方浮层」默认开启，对话正文里划词不再另起一条工具条，按钮就在官方那颗引用浮层里；位置设置只对关闭合并时有效。宿主没有可用的官方浮层（引用插件被停用）时合并会静默失效，插件会自己把工具条亮回来，并在设置页给出提示——不需要手动关开关，想固定用独立工具条再关掉它
- **侧边提问内置官方实验插件**：选区入口由本插件绘制，点击后与官方划词次级按钮一样直接创建子会话、把选中原文引用进子会话草稿并打开右侧栏标签，用户在官方 composer 里继续输入、选模型和发送；fork、草稿引文、`origin:'side'` 子会话、右侧栏标签、来源会话面板「侧边对话」、未使用自动归档与助手引用回主会话都走随包内置并自动挂载的官方 `@deepseek-ai/dsh-client-ui-sidechat@0.4.0-alpha.2` 与公开草稿 API；若同一 profile 已单独启用官方 sidechat bundle，内置行会按 `profileContext.startedBundles` 跳过以避免重复挂载。宿主缺少可用的 `remote.sidechat` 或 `conversation` 服务（例如官方行被禁用或宿主版本过旧）时入口禁用并提示。fork 会复制父会话已完成的历史；子会话不在左侧会话列表显示，不提供复用旧侧会话或手动保留到列表；创建子会话或写入草稿失败时会尽力归档未使用的子会话。并入官方选区胶囊后，本插件自己的「在边提问」动作取代官方在该胶囊里的同名次级按钮
- **瞬时提示的语言会冻结**：`showToast` 在调用瞬间取文案，3 秒内切换界面语言它不会跟着变；需要跟随语言或长时间停留的提示，用组件形态在 React 树里渲染
- **翻译只发选区**：不带会话上下文，也不写入批注；单次上限 6000 字符、超时 90 秒，失败时浮层显示错误摘要。跟随会话模型时，缓存只按会话区分，主会话切换模型后仍可能命中旧译文；可修改翻译模型设置使缓存键变化。固定翻译窗仅在桌面（细指针）提供，位置与固定状态保存在当前浏览器的 localStorage；触屏继续使用底部抽屉，不提供拖动与固定
- **Web Linux 快捷键受限**：宿主只接受 `Ctrl+/`、`Ctrl+Shift+,`、`Ctrl+Shift+.`，本插件用后两个

---

## English

- **Annotations persist per session**: unsent annotations come back after a refresh (last 20 sessions / 7 days); sending clears them and forked sessions do not inherit them
- **Send-to-session depends on the host version**: it needs the host's workspace and `openSession`; older versions hide the entry. Returning from the target waits up to 8 seconds for the source passage to load; on timeout it only reports the failure and never falls back to a full-text search
- **Leaves the user bubble alone**: the card mounts on the `conversation.chat.user.before` seat, so the bubble, attachments and time/copy row stay the host's; the protocol block is stripped by a `uiConversation.userText` rule. Requires dsh ≥ 0.2.2-rc.2
- **Selection scope**: the conversation and file previews in the right Sidebar; the file tree, editors and terminals are left alone. File previews have no **Ask in sidebar**, and selecting text never changes the file
- **Annotation locations are not absolute coordinates**: message ownership and an exact mark come first, but ordinal badge text can still enter later character-offset calculations; document revisions or fragmented layouts can also shift offsets
- **File traces are local**: highlights and comments for PDF, `.docx`, plain text, source code and Markdown live in this browser's localStorage. They are not written into the file and do not sync across devices; moving, renaming or replacing the file can make them impossible to locate again
- **File-preview text limits**: scanned PDFs have no reliable text layer. Fragmented PDF text, Office conversion differences or document revisions can prevent anchor matching. The host's own **Quote text** button does not use the annotation flow, so it does not create file highlights
- **Merged into the host pill by default**: the merge switch is on, so a selection in the conversation no longer raises a second toolbar — the buttons ride in the host's own quote pill, and the placement setting only applies with the switch off. A host without a usable pill (its quote plugin disabled) makes merged mode inert: the plugin keeps its own toolbar visible and says so on the settings page, so the switch can stay on
- **Sidebar questions bundle the official experimental plugin**: this plugin draws the selection entry; clicking it, like the official selection secondary button, forks the child, quotes the selected text into the child composer draft and opens the right-Sidebar tab, where you keep typing, pick a model and send in the official composer. The fork, draft quote, the `origin:'side'` child, right-Sidebar tab, source-session "Side conversations" panel, unused auto-archive and references back to the main conversation all go through the bundled `@deepseek-ai/dsh-client-ui-sidechat@0.4.0-alpha.2` and the public draft API; if the same profile already enables the official sidechat bundle separately, the bundled row is skipped via `profileContext.startedBundles` to avoid mounting twice. Without a usable `remote.sidechat` or `conversation` service (for example the official row is disabled or the host is too old), the entry is disabled with a notice. The fork copies the parent's completed history; the child stays out of the left session list, and reusing a previous side conversation or keeping it in the list is not offered; a failure while creating the child or seeding the draft best-effort archives the unused child. In the merged host selection pill, this plugin's own "Ask in sidebar" action replaces the official secondary button of the same purpose
- **A transient notice freezes its language**: `showToast` reads its text at call time, so switching the interface language during its three seconds does not re-translate it; a notice that must follow the language (or stay longer) belongs in the React tree as a component
- **Translation sends only the selection**: no conversation context, no annotation written; up to 6,000 characters and a 90-second timeout, with an error summary in the popover. When following the session model, the cache is keyed by session, so changing the main model may still return an old translation; changing the translation model settings changes the cache key. The pinned translation window is desktop (fine-pointer) only; its position and pin state live in this browser's localStorage. Touch keeps the bottom sheet without dragging or pinning
- **Web Linux shortcuts are limited**: the host accepts only `Ctrl+/`, `Ctrl+Shift+,` and `Ctrl+Shift+.`; this plugin uses the latter two
