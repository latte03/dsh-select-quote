# 协议、发送折叠与输入框

批注 wire 格式、撤回回填、发送瞬间注入、U+200B 标记、摘要布局和宿主原生引文。对话记录里的 chip/mark 渲染见 [transcript.md](transcript.md)。

## 数据契约

### 现行：批注 JSON 块

待发批注在发送瞬间被折成一段带指令头的 JSON 块，跟在用户正文前面（`composeAnnotatedMessage`）：

```
# Response annotations:
Each item contains text selected from an earlier message ...

<response-annotations>
[{"text":"…","annotation":"…","source":{…}}]
</response-annotations>

用户自己输入的问题
```

- 读取：`scanAnnotatedMessage()` 剥掉整块，气泡只剩用户正文。展示层只认完整的开闭标记对：JSON 非法或不是数组时不产出批注，但块照样剥掉，协议原文永不出现在对话里；
- 回填：`readComposedDraft()` 是 `composeAnnotatedMessage()` 的逆。dsh-rewind 撤回时把它读到的持久文本原样写回输入框（`messageTextAt` → `setComposerText`），协议块也会跟着进编辑器；`AnnotationPanel` 检测到完整块后把批注重新挂回待发摘要、草稿还原成用户正文（见关键机制 1）。回填比展示保守：只认完整、JSON 合法且非空数组的块，被截断或手改过的块不碰；

- **改格式要一起改**：`composeAnnotatedMessage()`（写）、`scanAnnotatedMessage()`（读）、`readComposedDraft()`（撤回回填）、`ANNOTATION_DIRECTIVE_RE`（chip）、`scripts/verify-bundle.mjs`。
- **文件来源随 wire 保留**：侧栏选区在 `source.document` 里带 `address`（`dsh-resource://file/session/...`）、`kind`、文件名、页码/行号和页面归一化矩形；`id` 也会随待发批注写入 wire，撤回时沿用同一 id。旧消息没有这些字段照常读取；非法 `document` 元数据只丢弃定位，不丢弃引文。文件高亮另存于 `dsh.select-quote.documents.v1`，不随会话 pending 的 20 会话 / 7 天策略清理，发送后仍保留。

回指 chip、预览与回跳的完整契约见 [transcript.md](transcript.md#回指-chip预览与回跳)。

### 遗留：`> [选中文本]` 引用块

旧版把引用写成 Markdown 引用块。现行发送路径**不再写入**这种协议块，但 `quote-protocol.ts` 仍保留旧格式的解析与剥离（`parseQuoteMessage()` / `displayTextWithoutQuote()`）、`formatQuoteBlock()` 与 `composeSubmission()`；后两者是没有生产调用方的遗留写入口，不要在新增流程里复用。历史消息仍可读取与显示，新消息一律走上面的 JSON 块。

## 1. 批注不进草稿，只在发送瞬间注入

摘要块不是草稿的"可视化"，而是唯一的表示。草稿始终保持用户真正输入的内容，JSON 块在**发送动作的捕获阶段**才折进去：`document` 上的 `keydown`（宿主会提交的 Enter 手势：Enter / Ctrl+Enter / Cmd+Enter；Shift+Enter 换行，Alt、AltGraph 与 IME 合成不提交，判定见 `composer-host.ts` 的 `isSubmitKey`）或 `click`（composer 卡片内 DOM 顺序上的最后一个 `button`，且不是停止按钮——停止按钮渲染的是 `svg rect`）。捕获阶段早于 composer 自己的处理器，因此它读到的草稿已经包含批注块。见 `src/client/composer/useSendIntercept.ts`。

反向路径只有一个入口：**检测到完整协议块**。dsh-rewind 撤回时直接读持久消息的 `data.content` 并把文本写回 composer（不经过本插件），协议块也会跟着进编辑器。`AnnotationPanel` 的 layout effect 用 `readComposedDraft()` 把块拆回批注与正文：批注带 `source` 定位重新挂回待发摘要（`restoreAnnotations()`，同 text+comment 去重），编辑器里只留用户自己写的字。触发条件是**完整且 JSON 合法**的块；发送手势刚折进去的那份由 `foldingRef` 排除，普通地提到 `<response-annotations>` 的草稿不会被改写，IME 合成期间也一律跳过。展示层（`scanAnnotatedMessage()` 与回显剥离）的分工不同：只要开闭标记完整就剥掉，不要求 JSON 可读。写入时 JSON 里的 `<` 会转义成 `\u003c`（选中文本或评论自带闭合标记也不会提前截断）；读旧消息时按候选闭合位置逐个试解析，兼容没有转义的历史块。

## 2. 不可见字符 U+200B 让发送按钮保持可用

草稿为空时 composer 会把发送按钮置灰（`empty = draft.trim() === "" && attachments.length === 0`），而 U+200B 不是 JS 的 WhiteSpace，`trim()` 不会去掉它，于是"只有批注、没打字"也能直接发送。对账只有一处：`useDraftMarker.ts` 的 `reconcileDraftMarker(draft, pending)`——有批注且草稿只剩空白就补标记，批注清空就剥掉，有真实文字就一个字节都不写；返回 `null` 表示当前草稿已经对了，写入只由 `AnnotationPanel` 那一个 effect 做。发送前由 `composeAnnotatedMessage()` / `composeInlineAnnotatedMessage()` 在折叠协议块时经 `stripDraftMarker()` 剔除，绝不进消息；附带产生的空气泡由 `annotations.ts` 的 `[data-message-bubble]:has(…)` 规则藏掉。

对账之上还有一层状态门：`planDraftMarker(draft, pending, { nativeQuotes, folding })`，两种状态都禁止整篇重写，因为宿主的 `setDraft` 会清掉文档里的每一个 QuoteNode。

- **原生引文模式（`nativeQuotes`）**：引文节点本身就让草稿非空，所以不补标记；从卡片样式带来的标记由 `removeDraftMarkerText()` 原地删除——借 DOM 选区一个 tick，走 `captureInsertion()` + `insertText('')`，完成后放回读者原来的选区。
- **折叠进行中（`folding`，即 `foldingRef`）**：协议块已经进了编辑器，这份草稿就是正在序列化的消息，宿主发送后会自己清掉或原样保留，标记一个字节都不写。

> **补写标记必须走原地动词**：`setDraft()` 是 `root.clear()` + 逐行重建 + 光标移到末尾，早年"草稿一变就补写"因此造成「删除失效」和「输入法被打断」（事故现场见 [`archive/investigations.md`](../archive/investigations.md)）。现在这条写入统一走 `composer/draft-write.ts` 的 `writeDraft()`：`captureInsertion()` 的跨度覆盖整篇时才用 `insertText()` 原地插入（空草稿恒满足），否则退回 `setDraft()`。IME 合成期间一律不写（`composing` 守卫）。标记本身是删不掉的——Backspace 会把它原地补回，这是设计不是 bug。

## 3. 输入框摘要布局

`conversation.input.overlay` 的锚点是 `height: 0; position: absolute`，摘要容器本身也是绝对定位，因此**不会挤开下面的编辑器**，默认会盖住附件栏。做法是给 `[data-composer-card]` 加一个 `.dsq_cardPad` 类，用 `ResizeObserver` 实测摘要高度写进 `--dsq-quote-pad`：

```css
.dsq_cardPad { padding-top: var(--dsq-quote-pad, 88px) !important; }
```

绝对定位子元素相对**padding box** 定位，所以摘要仍在顶部，而附件栏与编辑器一起被推到它下方——这也顺带修掉了"传图时图片被摘要盖住"。

## 宿主原生引文模式

- **批注外观（`annotationStyle`，在「按钮」tab）**：默认 `card` 保持现有摘要卡；`quote` 通过宿主公开的 `inputActions.insertQuote()` 把每条批注插入 Lexical 正文，成为真正的原子 `QuoteNode`，不再复刻 `data-composer-quote` 的 DOM/CSS。每条批注一个节点、绝不合并，长短引文与移除按钮全部沿用宿主实现。`useInlineQuotes` 统一负责插入、节点标识、悬停/聚焦预览、用户删除同步和卡片模式切回时的宿主移除；composer 检测到旧宿主没有 `insertQuote` 时会置 `unavailable` 并退回卡片。这个能力状态目前只由 composer 持有，历史消息的 `TranscriptQuoteCard` 仅按 `annotationStyle === 'quote'` 隐藏摘要，因此在缺少 `insertQuote` 的宿主上，历史区可能只显示宿主引文而不显示插件摘要。离开会话页后宿主可能把 QuoteNode 恢复成 Markdown 纯文本，重新挂载时按原文精确清除这段文本再重建节点，避免切卡后残留 `> ...`。发送时优先通过 `insertDraftTextAtSelectionStart()` 在选区起点插入协议块，不重写草稿；插入不受支持或失败时仍会经 `writeDraft()` 回退，必要时使用 `setDraft()`，并非绝不重写。宿主 `serializeDraftPrompt()` 的 QuoteNode 空行规范化属于宿主契约，升级 dsh 时需复验官方引文与插件引文交错、同文及后接正文的行为。历史消息在原生模式下不再渲染 `dsq_tSummary`，改为给宿主引文节点绑定插件预览卡。预览打开时临时隐藏宿主 `[data-quote-popover]`，评论、跳转和结构仍复用 `chipPreview`；
- **发送手势之后，编辑器归这条消息所有**：`inject()` 原地插入协议块后清空待发列表，`useInlineQuotes` 随之重跑。折叠进行中（`foldingRef`）它跳过「删除不再待发的引文」那一步——否则刚折进消息的引文会被当成残留删掉，气泡里就看不到引用；标记对账在同一状态下不写草稿，原生模式下也不补标记（见[机制 2](#2-不可见字符-u200b-让发送按钮保持可用)）。这条时序只在真实按键下成立：捕获监听器返回后有一次微任务检查点，React effect 全部跑完才轮到宿主的 Enter 处理器，合成事件复现不出来。`verify:mirror` 的 N1–N9 用类 Lexical 桩守着这两种操作顺序（先写正文 / 先批注）与卡片样式切到原生后的标记清理。
