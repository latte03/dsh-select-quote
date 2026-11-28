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
- **侧边提问在发送时 fork 主会话**：fork 会复制父会话已完成的历史；未保留的 fork 在关闭标签时归档，不在会话列表留下行；复用模式没有模型入口
- **已归档的侧栏提问会自动清理**：默认删除超过 30 天的已归档、未保留侧栏 fork 日志，设置里改成 0 可关闭。删除不可恢复；宿主归档集里可能长期留着一条没有会话的 id（不会显示成行，也不会再被清理）。只处理本插件记录过归档时间的 fork，用户手动归档的普通会话不在此列
- **瞬时提示的语言会冻结**：`showToast` 在调用瞬间取文案，3 秒内切换界面语言它不会跟着变；需要跟随语言或长时间停留的提示，用组件形态在 React 树里渲染
- **翻译只发选区**：不带会话上下文，也不写入批注；单次上限 6000 字符、超时 90 秒，失败时浮层显示错误摘要。跟随会话模型时，缓存只按会话区分，主会话切换模型后仍可能命中旧译文；可修改翻译模型设置使缓存键变化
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
- **Sidebar questions fork the conversation when sent**: the fork copies the parent's completed history; an unkept fork is archived when its tab closes and does not stay in the session list; reuse mode has no model entry
- **Archived sidebar questions are cleaned up automatically**: by default, logs of archived, unkept side forks older than 30 days are deleted; set the period to 0 in Settings to turn this off. Deletion cannot be undone. The host archive set may keep an id whose session no longer exists (it never renders as a row and is not cleaned again). Only forks this plugin recorded as archived are touched; ordinary sessions you archived yourself are left alone
- **A transient notice freezes its language**: `showToast` reads its text at call time, so switching the interface language during its three seconds does not re-translate it; a notice that must follow the language (or stay longer) belongs in the React tree as a component
- **Translation sends only the selection**: no conversation context, no annotation written; up to 6,000 characters and a 90-second timeout, with an error summary in the popover. When following the session model, the cache is keyed by session, so changing the main model may still return an old translation; changing the translation model settings changes the cache key
- **Web Linux shortcuts are limited**: the host accepts only `Ctrl+/`, `Ctrl+Shift+,` and `Ctrl+Shift+.`; this plugin uses the latter two
