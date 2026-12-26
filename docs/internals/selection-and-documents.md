# 划词、文档预览与浮层

选区准入、文件高亮覆盖层、工具条生命周期、右键/快捷键、宿主浮层合并、按钮可见性、Toast 与层带表。

## 打开链接

**「打开链接」为什么用 `window.open`**：宿主自己的外链处理（`dsh-client-ui-chat` 的 `openExternalLink`）在用户把「链接打开方式」设成侧边栏时，会把 http(s) 链接塞进应用内的浏览器标签——那里加载任意 URL 就是客户端被搞崩的路径。工具条的「打开链接」因此直接 `window.open(url, '_blank', 'noopener,noreferrer')`：桌面主进程的 `setWindowOpenHandler` 只认 http/https，命中就转交 `shell.openExternal`（真·系统默认浏览器），其余协议一律 deny。所以按钮**只对 http(s) 亮起**（`selection-url.ts`），`chrome-extension://` 这类点了也不会有反应——要让它们也进系统浏览器，得宿主改那个白名单，是上游的事。检测逻辑无 DOM 依赖，`verify-bundle` 直接 import 跑用例（含全角括号/尾随标点/大小写/非 http  scheme）。

## 7. 划词只在对话正文和右侧文件预览生效

工具条的唯一入口是 `readSelectionSnapshot()`（`SelectionToolbar.tsx` 的 refresh 调它）：选区的 anchor 与 focus 必须落在**同一类**可选区——对话消息的 `[data-chat-flow-key]`，或右侧栏文档预览的内容盒 `[data-textpreview-content]`（`dom/selection-surface.ts` 的 `selectionSurfaceOf()` 返回 `transcript` / `sidebarFile`）。文件树 `aside[data-files-navigator]`、预览头、设置、模型选择等仍是应用 chrome：它们要么不在内容盒里，要么被导航区排除。宿主侧确认：`ui-sidebar-documentpreview` 的 `PreviewFrame` 给内容盒写 `data-textpreview-content`，文件树是内容盒里的 `aside[data-files-navigator]`；markdown / code / 纯文本 / PDF 文本层都在内容盒内。两侧落在不同 surface（跨对话与侧栏）的选区不算引用。右键接管和快捷键桥复用同一个准入：工具条读不到的选区也打不开菜单（见机制 15）。

侧栏文件选区没有消息定位（`source` 为空），但会在原生 Range 消失前由 `dom/document-locator.ts` 捕获 `document` 来源：`[data-textpreview-url]` 是稳定文件地址；PDF/Office 取 `[data-pdf-page]` 与 `[data-document-zoom-surface]`，纯文本取 `[data-textpreview-page]` / `[data-textpreview-line]`，Markdown/code 退回 `[data-textpreview-body]`。矩形按页面或正文容器归一化，缩放后仍可还原；同时保存选中文本，重开文件时先在当前文本层里忽略空白重新查找，找不到才回退到保存的矩形。**动作清单不出现「在侧边提问」**——`selectionActions()` 按 `snapshot.surface === 'sidebarFile'` 跳过该项，浮条与右键菜单共用这一份清单，不会一边有一边没有。浮层宿主也从选区向上找滚动祖先（`floatingLayerFor()` 不再只从 flow item 起步），因此工具条随预览内容滚动、被预览面板裁剪，且不会被主对话 composer 的底边夹住。

**7.1 文件高亮是覆盖层，不改宿主文本层**

- `state/document-store.ts` 是独立 ledger：键 `dsh.select-quote.documents.v1`，每条记录含稳定 id、`DocumentSource`、评论和时间。pending 批注保存/编辑/删除会同步 ledger；发送只清 pending，不清文件高亮。同一地址 + 页码/行号 + 原文视为同一段，更新评论不会叠出两条高亮。
- `dom/document-overlay.ts` 在每个 PDF page、文本 page 或预览 body 内挂一个 `position:absolute` 的 `[data-dsq-file-overlay]`：高亮片和角标都是插件自己的节点，`pointer-events:none`，只有角标接受点击；宿主 PDF.js / React 文本节点完全不被包裹或替换。角标复用 `chipPreview.ts` 的预览、编辑和两步删除。
- 覆盖层监听预览 DOM、lazy page 挂载、缩放/尺寸变化、滚动和 ledger 变更；自己写的 overlay 子树会被观察器忽略，避免自我触发。重绘按记录 id 复用高亮与角标节点，避免指针按下后节点被替换导致点击丢失。页面虚拟化卸载后节点随宿主移除，重新渲染时再建。
- 摘要卡/历史卡的文件条目通过 `runtime.sidebarRight.openResource(address, {kind:'text'})` 打开宿主预览，并轮询到对应 page/line 后滚动和闪烁角标。`.docx` 由宿主 Office 预览转成 PDF 文本层，因此自动走同一套 PDF 留痕；插件不解析 Word，也不读取 PDF 字节。
- `pnpm run verify:mirror` 的 D1–D8 用真实 Chromium 验证文件地址/页码/矩形捕获、选区边界裁剪、覆盖层绘制、宿主文本不变、角标节点复用、评论更新和删除清理；Q1–Q9 验证原生引文节点等待宿主提交、稳定 id、用户删除同步、切换时的程序化移除不会误删 store、插入拒绝、宿主把引文恢复成 Markdown 纯文本后的精确清除、历史引文预览对宿主 tooltip 的接管，以及官方/插件引文交错和同文时的 DOM 顺序序列化。P1–P6 验证 chip/原生引文按 Host turn 解析 owner、回跳精确 mark、全文兜底不命中预览卡、同文时按来源消息+偏移消歧，以及 mark 隐藏时优先回来源消息。S17 验证模型漏 `d` 的指令变体。几何、层叠与真实 pdf.js 仍需在客户端复验；jsdom 覆盖不到。

## 13. 工具条的生命周期：跟着选区走，不跟着选区死

工具条不是「出现后常驻」的面板，存亡完全由**当前选区**决定，`refresh()` 是唯一入口（`pointerup` / `selectionchange` / `keyup` / `resize` / `scroll` 都只是触发它）：

- **出现**：拖拽结束（`pointerup`）后读一次活选区——非空、anchor/focus 同属 transcript 或 sidebarFile，且不在输入框/工具条自身里；
- **挂载**：`dom/floating-layer.ts` 从选区所在的 flow item 往上找**真正的滚动容器**：按计算样式识别 `overflowY: auto/scroll/overlay`，不依赖带 hash 的宿主类名，在容器里挂一个零尺寸的 absolute host（必要时把容器补成 `position: relative`），浮层 portal 进去。**flow item 内部的滚动容器一律跳过**（`canHostFloatingLayer`）：代码或思考块可能把正文当成嵌套 flow item 渲染在自己的滚动盒里（旧 reasoning 曾有 400px 上限与底部 mask，rc.5 已取消高度上限），宿主落进去仍可能被消息自己的裁剪或 mask 淡掉；只有离开所有 flow item 之后找到的滚动容器（转写自己的）才合格，全程找不到才退回 body 级 host。坐标是**相对滚动内容**的，所以滚动时工具条/评论泡随正文一起走，不需要逐帧重定位；容器负责裁剪——滚到容器上边缘就滑进 header 下面，和正文一致。思考块**自己**滚动时选区的内容坐标会变，由 `refresh()`（scroll 捕获监听）重读重排，工具条仍然跟着走。host 的 `z-index` 平时 **6**：低于 composer seat 的 7（不穿过输入框），高于内容里吸顶元素的 6；**评论步骤打开期间抬到 8**——摘要卡在 composer 座位里、会伸进滚动区，z 6 的评论泡会被它盖住；关闭评论立即还原，空闲工具条仍不会压输入框；
- **跟随**：滚动时仍会触发 `refresh()`（合并同一 tick 的多次事件），但选区的**内容坐标**不变，`setActive` 去重后不重渲染。真正需要重排的只有 resize / 布局变化，以及按 `toolbarPlacement` 偏好或内容顶部空间不足时改为挂在首行下方的翻转（`below`）——偏好为「下方」时反过来检查是否越过可见底边（`bounds().bottom`，已含 composer 顶边）；
- **收起**：选区真的没了、或**选中行的首行完全滚出视口**（`isFirstLineOnScreen`，没有可锚定的东西了）。滚回去会重新出现；半可见时由容器裁剪，不再用视口边缘钳位；
- **评论气泡例外**：`refresh` 只在 `idle` 相位收起工具条，`comment` 相位一律不动。评论泡与工具条共享同一套内容坐标，滚动时一起走；**垂直位置以整个选区的下边缘**（`selectionBottom`）为准，先试选区下方、放不下再放到工具条上方——不会盖住正在评论的文字。**「下方」的可用边界是 composer seat 的顶边，不是滚动容器自己的盒子**（`floating-layer.ts` 的 `bounds().bottom` 取两者较小值）：桌面布局里 composer 是 sticky、z-7 覆盖在滚动容器下半段，用容器盒子会把评论泡放到输入框底下（[data-composer-seat]，缺失时退回 [data-composer-card]；seat 从当前滚动容器沿祖先链就近解析，不取文档里第一个，避免多窗格时钳到别的输入框）。评论阶段工具条本身（「添加批注…」提示）改放到评论泡**上方、左对齐**，底边距评论泡顶边 6px；顶部空间不够时翻到评论泡下方。它和评论泡的重排都由 `placeCommentPop` 负责。评论框换行/变高时在 layout effect 里重排（滚动本身不重排），首帧不会闪位。**「批注」即保存**：批注在打开评论步骤时就已写进 store（摘要块同时出现），评论只是它的可选补充。点空白处只是关闭评论泡，已保存的批注不撤销，已输入的评论会顺手写回该条批注；Esc / 「暂不评论」显式丢弃评论文本，批注仍在。`pendingIdRef` 记录这次要编辑的批注 id，`flushComment()` 是唯一的写回口。
- **触屏不走这套**：coarse pointer 下工具条/评论泡换成了 body 级 fixed 的底部操作条与评论抽屉（见[机制 6](transcript.md) 的触屏条目），因为系统选择菜单和软键盘占据了选区锚定所需的同一块空间；`placeCommentPop` 在触屏下直接返回，评论阶段也不再抬 host 的 z-index。

## 15. 右键菜单与快捷键：只在选区上接管

- **判定是纯矩阵**（`dom/menu-trigger.ts`，verify 直接 import 跑用例）：`shouldOpenSelectionMenu()` 要求 `contextMenuEnabled`（`triggerMode` 为 `contextmenu` / `both`）、非触屏、`!event.defaultPrevented`、右键目标在可选区（`selectionSurfaceOf(target)` 非空：对话消息或右侧文件预览内容）、指针点落在选区的某一段 client rect 内（`pointInRects` 逐行判断，2px 容差）、选区非空，全部为真才接管。工具条/菜单自身和评论阶段不参与。
- **顺序**：新右键先关掉已打开的本插件菜单；`defaultPrevented` 最先检查，给别的插件让路；只有条件全过、且成功读到快照之后才同步 `preventDefault()` + `stopPropagation()`，再以**指针坐标**开菜单。任何一项不满足就完全不碰事件——选区外右键、编辑器 / 文件树右键、别人处理过的右键都保留宿主原生菜单。
- **菜单**（`SelectionMenu.tsx`）：portal 到 `document.body`，fixed、z 64；`placePopover` 以指针为锚点默认朝下，放不下时翻转/钳位。测量完成前 `visibility:hidden`，避免首帧闪在原点。**指针打开时焦点落在菜单容器本身**（`tabIndex=-1`，没有任何条目预先高亮），快捷键打开时才把焦点给第一项，Enter 可直接执行；两者都在 placement 提交后的 layout effect 里做（hidden 元素无法聚焦）。悬停条目会把焦点移到该条目，键盘与鼠标只保留一个高亮。入场只动 transform（`dsq-menu-in` / `dsq-menu-in-up`），不带 opacity；条目与工具条同源：`selection/actions.ts` 的 `selectionActions(snapshot)` 是唯一清单（打开链接按 `linkTarget` 出现，之后是复制 / 翻译 / 批注 / 在侧边提问；「批注」是分裂条目，菜单里展开成「放入 <默认会话>」与「放入会话…」两行，见[机制 18](features.md)），工具条内联渲染它、菜单纵向渲染它，两个入口不会各自维护一份。外部 pointerdown / 外部 contextmenu / 页面滚动（捕获）/ resize / window blur / Escape / Tab 关闭；菜单内部的 contextmenu 只 preventDefault，不再弹第二层。键盘支持 ↑/↓ 循环（从容器起步时 ↓ 到第一项、↑ 到最后一项）、Home/End、Enter。
- **关菜单必须同步失效 ref**：`dismissMenu()` 先把 `menuRef.current` 置空，再 `setMenu(null)`，然后调用方才能 `refresh()`。`refresh()` 在 `contextmenu` 模式里靠 `!menuRef.current` 判断该不该清掉 `active`；只调 `setMenu(null)` 的话 ref 要等下一次 render 才更新，紧跟其后的同步 refresh 会以为菜单还开着，把 `active` 留下，菜单关闭后自动工具条就冒出来（表现为空白点击后闪一下、按住 Esc 时一直悬着）。空白点击、右键改口、设置切换、选中文字变化都走同一个出口；`both` 模式下 refresh 会重新抬起工具条，这是预期。
- **快捷键桥**：工具条在非触屏时发布 `runtime.selection = { state, open, add }`。`state()` 按当前相位返回 `ready` / `busy`（评论步骤已开）/ `no-selection`。`open` 从**选区首行下边缘**（`selectionFirstLineRect()`）锚定，不用鼠标位置；`add` 读同一份选区后走 `beginComment()`，保存批注并打开评论框，与「批注」主键是同一条路径（默认留在当前会话）。`shortcut-menu.ts` 在 `shortcut` 开启时向 `ctx.shortcuts` 注册两条命令：`select-quote.openMenu` 与 `select-quote.addToTask`，都是 `regions: ['page']`、`modals: []`、label 走 i18n。默认键位按 profile 写死：桌面 macOS `⌘L` / `⇧⌘L`；桌面 Windows/Linux 的菜单是 primary+shift+L、添加是 primary+shift+Period（不用 Alt：`Ctrl+Alt+L` 在多种布局上是 AltGr 字符，且桌面壳会先于输入区判定消费快捷键）；Web macOS 是 primary+shift+L / primary+alt+L，Web Windows 同桌面；**Web Linux 只能声明宿主允许的组合**，`primary+Slash` 已被宿主的快捷键面板占用，所以菜单是 primary+shift+Comma、添加是 primary+shift+Period（声明 `KeyL` 会让 `register()` 抛错）。`resolve()` 在桥缺失或无选区时返回 `blocked` +「先在对话里选中一段文字」，评论步骤未完成时返回 `blocked` +「先完成当前批注」，否则 `handled` + `run`。注册/注销严格跟随设置，两条命令各自 try/catch；与别的插件撞键时只 warn，工具条与菜单继续可用。设置区的键位列表订阅 `ctx.shortcuts.catalog`（见[机制 14](platform.md)），改键或冲突即时反映。
- **桌面原生菜单**：Harness 的 Electron 主进程在 `webContents.on('context-menu')` 里对任何非空 selection 弹原生 Copy 菜单。渲染进程在 `contextmenu` 里同步 `preventDefault()` 会抑制它（2026-10-23 在 Harness 0.2.1-rc.2 实测：命中选区时只有本插件的菜单；点选区外时本插件不接管，原生 Copy 照常弹出）。这条依赖 Chromium 的 contextmenu 默认行为；宿主若改成异步或独立通道弹菜单，必须重新验证。
- **边界**：触屏没有右键，也不发布快捷键桥（底部操作条仍然是唯一入口）；`triggerMode` 只影响入口，「批注」之后的所有流程与原来一致。
- **键位速查**（README 只留一句指向这里；应用内「设置 → 快捷键」显示的是同一份 catalog 的**实际生效**键位，改键以那里为准）：

  | 操作 | 桌面 macOS | 桌面 Win/Linux | Web macOS | Web Windows | Web Linux |
  |---|---|---|---|---|---|
  | 打开划词菜单 | `⌘L` | `Ctrl+Shift+L` | `⇧⌘L` | `Ctrl+Shift+L` | `Ctrl+Shift+,` |
  | 批注 | `⇧⌘L` | `Ctrl+Shift+.` | `⌥⌘L` | `Ctrl+Shift+.` | `Ctrl+Shift+.` |

## 19. 并入宿主的划词浮层（`mergeHostSurface`）

- **一个 key 只有一个赢家**：`conversation.chat.text-interaction` 是 keyed slot（session scope，由 `dsh-client-ui-chat` 声明并渲染）。keyed cell 的胜者由 `priority` 决定：**数值最小者渲染**，默认 0，同 name + 同 key + 同 priority **直接抛错**。宿主的 `@deepseek-ai/dsh-message-quotes` 用 key `quote`、priority 0 占着这个 cell，所以想在它的浮层里放我们的按钮**只能遮蔽、不能并列**：同 key + `priority: -1` 夺下整个 cell 自己画。条目渲染/注入抛错会被 abdicate，cell 自动退回宿主那条——等于自带回退。
- **席位与 props**：宿主渲染该槽时只传 `{ trigger, readText, dismiss, clearSelection }`（`TextInteractionSurface` 契约），`entryKey` 是 `interactions.dispatch()` 返回的胜出 handler id，所以**必须用宿主那个 handler 的 id**（`quote`），否则 outlet 找不到条目、cell 变死格。session scope 另补 `inputActions` 与 `useSession` 等标准座，我们的按钮就靠它插入引文。原 `quote` 条目还声明了子槽 `conversation.chat.selection-actions`（kind `list`、scope `session`，owner `{readText, clearSelection, dismiss}`），官方 sidechat 的次级按钮注册在那里；但 slot 声明是**全局唯一**的（重复声明会抛 `slot "..." is already declared`，连宿主 `message-quotes` 的注册都会失败），所以遮蔽 `quote` 的条目**不能在 `children` 里重新声明它**，`HostQuoteSurface` 也不调用 `renderSlot`；合并时本插件自己的「在边提问」动作取代那颗官方次级按钮。`useSession` 不可用（会话已移除或只读子会话）时调用 `dismiss` 并返回 `null`。
- **遮蔽只随 `mergeHostSurface` 开关注册/注销**：`ctx.slots.inject('conversation.chat.text-interaction', …)` 里先用 `getConfig().mergeHostSurface` 决定是否 `register`，再订阅 `subscribeConfig` 实时同步：开启注册 `priority: -1` 的 `HostQuoteSurface`（它忠实复刻宿主「引用文本」按钮 + 我们的动作行），关闭时调用 `register` 返回的 disposer 摘掉条目。槽位注册表运行期支持增删（dispose 后 `markDirty` 重渲染）；条目摘掉后宿主 `message-quotes` 的 `quote` 条目重新成为 cell 胜者，原样画出「引用文本」和它自己的 `conversation.chat.selection-actions` 子槽——官方 sidechat 的划词次级按钮因此只在**不合并**时保留。关闭合并不丢引用功能，也不会再用替身按钮吞掉官方次级入口；我们自己的工具条重新出现，位置由 `toolbarPlacement` 决定。
- **动作单源**：浮层是宿主渲染的另一棵树，看不到协调器的状态。`selection/host-surface.ts` 是唯一过桥点：`SelectionToolbar` 用 `buildEntries(snapshot)` 同时喂自己的按钮和浮层，label / 可用性 / handoff 选项因此不会各写一份；浮层的 chevron 走同一座桥的 `destinations(snapshot, action, at)` 打开协调器那份去向菜单（浮层自己不画列表，也不持有菜单状态）。
- **材质与动画都是我们自己的**：宿主的容器（`.…_textInteraction`）只有 `z-index/visibility/width:max-content/absolute`，**没有任何 background / padding / border / radius / shadow**。所以 `.dsq_hostPill` 必须自己给 `padding: 4px`、`border-radius: 12px`，并进共享 elevation 列表（`--dsq-shadow` / `box-shadow`），否则并进去就是一颗裸按钮。**材质必须画在元素自己身上**（`background: var(--dsq-menu)` + `backdrop-filter: var(--dsq-menu-backdrop)`），**不能沿用它处那套 `::before` + `z-index: -1`**：`z-index: -1` 的子层会落进宿主聊天列自己的叠放次序里，结果是阴影在、表面没了（2026-11-09 实测如此）。`backdrop-filter` 只糊元素身后，不会糊自己的按钮，所以画在身上没有副作用。入场动画挂自己的 `animation: dsq-menu-in`（transform-only，磨砂浮层不能动 `opacity`）；**退场无法做**：宿主按手势挂载/卸载这个节点，没有离开的那一帧。**真机上看到「有阴影、没有表面」先查样式版本**：宿主容器确实没有底色（三份 bundle 里对 `.…_textInteraction` 只有那一条几何规则），pill 没有底色时看到的那片白就是页面自己——2026-11-09 那次就是旧样式表在跑（见「样式通过 `ensureToolbarStyles()` 注入」那条），不是材质写法错。
- **合并态不另起浮层**：`SelectionToolbar.refresh()` 里 `mergeHostSurface` 且相位为 `idle` 时直接 `setActive(null)`；评论 / 翻译 / 右键菜单这些相位是我们自己的，照旧。触屏不受影响（走底部操作条），该分支只在 `!touch` 生效。**这个分支必须带 `!menuRef.current` 守卫**（与 `contextmenu` 单开那条一致）：协调器在 `!active` 时会提前返回，只保留已打开的固定翻译窗、把**菜单一起卸载**，而右键那一下的 `pointerdown`/`pointerup` 各排了一次 `refresh`，所以菜单刚 `openMenu` 点亮就被同一手势的下一趟 refresh 抹掉——表现就是「两者都开时右键一闪即灭」。
- **贴不下的判定按列算，不能按宿主那层 wrapper 算**：宿主容器是 `position: absolute; width: max-content`，`clientWidth` **就等于我们那一行的宽度**，拿它当「可用宽度」再比行宽，`行宽 > 行宽 - 8` 恒成立——合并态不分列宽一律退成图标（0.4.4 的真实 bug，实测 wrapper 只比行宽多 6px，而阈值是 8px）。可用宽度取 `[data-chat-flow]` 列的 `clientWidth`，判定走 `selection/host-surface-fit.ts` 的 `shouldCompactRow()`；测到 0（隐藏面板、尚未布局）时**不收缩**，留给 `ResizeObserver` 在列真有宽度后重算——误判一次会被 `naturalWidthRef` 缓存住，永久锁死在图标态。我们自己的工具条用同一条规则，上限取滚动容器宽度。
- **`mergeHostSurface` 归「入口」不归「按钮」**：它回答的是「我们的工具条要不要另起一条」，和「浮层位置」是同一个问题；放进按钮组会让人以为它是逐按钮的选择。
- **默认开着（0.4.8 起）**：0.2.2 的宿主自带引用入口，默认关闭合并等于每个新装用户都先撞上两条浮层（[issue #10](https://github.com/latte03/dsh-select-quote/issues/10)），所以默认值翻了。三条边界要记住：①合并只对**对话正文**生效，右侧文件预览仍用我们自己的工具条（那条分支在）；②**关闭后宿主浮层原样保留**——遮蔽条目被注销，宿主 `quote` 条目自己画「引用文本 + 官方 sidechat 次级按钮」，我们自己的工具条重新出现，位置由 `toolbarPlacement` 决定；③宿主**没有可搭的浮层**时（`message-quotes` 被停用、或其 `uiConversation.interactions` 里没有任何 handler）合并态会静默失效，所以运行期探测一条：`ctx.uiConversation.interactions.getSnapshot().length > 0` 由客户端入口发布成 `runtime.hostSelectionPill`，`selection/host-pill.ts` 的 `shouldDeferToHostPill()` 在探测为假时**不**让位——工具条自己出来（宁可多一条，不能一条都没有）。设置页用同一个探测渲染 `SettingsNotice`（`settings.mergeHostSurfaceMissing`），把「开关开着但这里不生效」写清楚；探测缺失时按可用处理，避免拿不准就报警。这条探测假设 handler 在 `apply()` 就注册好（`message-quotes` 现在如此），宿主若改成按需注册，就得改成订阅 `interactions` 的快照而不是读一次。条目自身抛错时宿主会 abdicate 回它自己的条目，这条路径与开关无关。

## 20. 划词按钮开关：可见性走 `selectionActions`，至少留一个

- **开关不碰动作清单**：`showCopy` / `showTranslate` / `showAskInSide` / `showAnnotate` 只是把 `SelectionToolbar` 里那份 `visibilityFor(text)` 的 `hide*` 交进去，`selection/actions.ts` 的 `selectionActions()` 按它过滤条目。工具条、右键菜单、宿主合并浮层仍旧共用这一份清单，所以关掉一个按钮三个入口同时消失，不会各写一份判断。
- **`showAnnotate` 连箭头一起去**：「批注」是分裂条目，`destinations`（`放入 <默认会话>` / `放入会话…`）挂在同一个对象上，关掉时整条不出现，菜单里的目标行也随之消失——不要只隐藏主键，否则会留下点击没反应的箭头。
- **文字开关只能「少给」，不能「多给」**：`showButtonText`（按钮 tab 最后一行）关掉后一律图标，悬停与 `aria-label` 仍有名称；打开时也**不保证**有文字——行宽超过列宽照样收缩（机制 19 那条）。两条判定在同一个 `compact` 上，方向相反会互相抵消：所以实现里是 `!showButtonText || shouldCompactRow(...)`，而不是把它塞进 `shouldCompactRow` 内部。该开关只影响非触屏行；触屏底部操作条恒为 `stacked`、不收缩且始终显示文字。
- **图标态每格同样大，纯图标格子在有文字时也一样**：`.dsq_iconCell` 是 28×28 的正方（`width/height` + `padding: 0` + `border-radius: 8px`），给**齿轮（两种布局都套）与分裂箭头（永远套）**；`compact` 时动作格再用 `.dsq_buttonCompact` 落到同一档。不统一的话：齿轮在文字行里只有 34×**22**（它没有文字行盒，高度=14 图标+上下 padding），箭头是 20×28 且图标只有 12px——一行三种高度、两种图标尺寸。图标统一 14px。
- **配置快照要挑状态，dispose 不许写回默认值**：`attachConfigForm()` 忽略 `status === 'loading'` 的快照（那时没有 value，归一化就是默认值），并且**卸载时不回退默认**。两条都来自同一个现象——工具条先按默认值（有文字）画出来，随后真实配置到达再收缩成图标，肉眼就是"闪一下"。热重载与 configForms 重新注册都会 dispose+attach，所以第二障碍是常态而非偶发。代价是：宿主真的没了配置服务时保持最后一次取值，而不是回默认。

- **图标态靠 hover tip 补名称**：`ActionRow` 在 `compact && !stacked` 时给每个格子挂 `HoverTip`（`ui/HoverTip.tsx` + `dom/tip-placement.ts`）。要点四条：①**portal 到 body**——工具条在会话滚动容器里，画在按钮上的提示会被恰好在带的边缘裁掉，而图标态最常出现在那一行；②**原生 `title` 必须去掉**，否则平台提示会在我们之后又弹一次（更慢、样式不可控）；③动画按 Lumno 那套：显示延迟 120ms、入场 **140ms** `cubic-bezier(0.2, 0.9, 0.2, 1)`、从锚点方向移入 3px + `scale(.96)`、**不做 opacity**（磨砂面在过渡中会采到自己的背板）、离开**立即**消失；`prefers-reduced-motion` 下直接显示；④禁用项的 `disabledReason` 走同一个 tip，取代原来那条 CSS `::after`。整行只保留一个 tip 状态，避免指针扫过两格时叠两个。
- **至少留一个**：四枚全关会把工具条削到只剩齿轮、宿主浮层只剩它自己的引用格，与没装插件无法区分，而且没有按钮能点回设置。所以 `config.ts` 的 `keepOneButton()` 在归一化时兜底保留 `showAnnotate`，`ConfigRow` 的 `setSwitch()` 在提交前算一遍 `hasAnyButton()`，最后一个开关直接拒绝并就地出提示（`role="status"`）。两道闸各管一端：前者防过期快照 / 外部写入把全关的组合写进 store，后者防用户在设置页点到那个空状态。
- **测试口径**：`config.test.ts` 覆盖四关保批注与「三关留批注」，`actions.test.ts` 覆盖 `hideAnnotate` 连带 `destinations` 一并消失。

## 22. body 级瞬时提示（Toast）

- **两份提示的分工**：`.dsq_status` 在工具条/评论泡**里**（z 3），用户眼睛还在那儿时用它；`.dsq_toast` 在 body（z 1100），用于原表面已消失或根本无处可挂的反馈（角标预览、历史卡、归档目标）。判据不是“重不重要”，而是“用户是否还看着那个面”。
- **形态与宿主系统 Toast 对齐，但不是引用**：宿主把它放在 `@deepseek-ai/dsh-client-ui-primitives`，没有公开 toast 服务，该包只出现在 web boot 的模块表种子里，而本仓库硬约束是**不 require 任何 Harness Client 包**（版本无约束、asar 里没有可 pin 的 package.json）。所以 props（`text` / `icon` / `tone` / `anchor` / `holdMs` / `actions` / `onDone`）、3 秒默认停留、portal 到 body 全部自己实现；视觉与位置对齐宿主系统 Toast：顶部居中（`top: 40px`）、`width: max-content`、14px/22px、`--dsw-alias-toast-bg/label/action` 经 `--dsq-*` 别名后的深色表面与阴影。两处刻意不同：`tone` 同时决定颜色与默认图形（宿主只对 `success` 换对勾），`anchor` 会做视口钳位（宿主只取锚点中心）。
- **一个 renderer，两个入口**：组件是 `ui/toast/Toast.tsx`（React，portal 到 body），命令式入口 `ui/toast.ts` 的 `showToast()` 只是在 body 上懒建一个 `createRoot` 宿主节点再渲染同一个组件。**不要**再写一份纯 DOM 的 toast——两套实现必然漂移（旧的 `dsq-toast-in` 靠 opacity 入场、时长 0.18s，与 status 毫无关系）。宿主节点带 `data-dsq-toast-host`：模块热替换会把旧节点留下，新建前先摘掉，而不是叠第二个。
- **单实例策略**（`ui/toast/state.ts`）：一次一条，后来者替换；**每条被接受的提示都让 `seq` 自增**，组件把 `seq` 当 `noticeId` 参与计时器依赖——同一句话再来一次只**重计时**，不重挂载、不重播入场动画；不做队列（瞬时提示一旦排队就过期）。`actions` 只属于当次请求、不写进状态，避免下一条继承上一条的按钮。
- **动效**：入场 `dsq-toast-rise`（140ms，只动 transform），退场 `[data-leaving]` 用 `clip-path: inset(0 0 100% 0 round 10px)` 向上收成一条线（220ms），**全程不碰 opacity**。这层虽然是实心的（磨砂禁令管不到它），但保持“只动 transform/clip”的词表，组件将来被塞进磨砂容器也不用重学；`prefers-reduced-motion` 下入退场退化为瞬时挂载/卸载。停留时长写进 `--dsq-toast-hold`，底部进度条按同一个值线性排空——**时长只有一个真源**，`verify-bundle` 的 TOAST 闸断言 220ms 与 CSS 一致。
- **不挡划词**：容器 `pointer-events: none`（body 级块会吃掉下一次选区），只有 `.dsq_toastAction` 按钮 `auto`。两条都在 TOAST 闸里。
- **role 规则**：默认 `role="status"` + `aria-live="polite"`；只有「`tone === 'error'` **且** 带动作」才升成 `alert` / `assertive`——真正需要打断用户的错误都画在 `.dsq_status` 上，toast 升级成 alert 会打断读屏器正在念的内容。
- **语言**：组件只收已本地化文本，`t()` 在调用点；命令式 `showToast` 的文案在调用瞬间**冻结**（3 秒内切界面语言不会变），可接受但写进 limitations。

## 浮层名词与层带

改样式/层级前先认名字（z-index 一栏是**各自层叠上下文内**的值，不能横向直接比大小）：

| 名称 | 类名 | 挂载位置 | z-index | 作用 |
|---|---|---|---|---|
| 工具条 | `.dsq_toolbar` | 对话滚动容器内的 `[data-dsq-layer]` host | 2（host 6 / 评论·翻译阶段 8） | 复制 / 翻译 / 批注（分裂：主键留在本会话，chevron 选去向）/ 在侧边提问（仅对话选区）/ 打开链接；浮在首行上方或下方（`toolbarPlacement`，没空间时翻面）；评论/放入/翻译阶段缩成提示 |
| 状态提示 | `.dsq_status` | 同上 | 3 | 复制失败等瞬时提示 |
| 宿主浮层里的动作行 | `.dsq_hostPill` | 宿主 `conversation.chat.text-interaction` 容器内（随组件挂载） | 0（自成层叠上下文；材质画在元素身上） | `mergeHostSurface` 打开时注册条目接管宿主 `quote` cell：复刻的「引用文本」+ 我们的动作行，自带磨砂材质与入场动画；关闭时注销条目把 cell 还给宿主（机制 19） |
| 评论泡 | `.dsq_commentPop` | 同上 | 1 | 可选评论框 / 放入面板 / 翻译面板；放在整个选区下方，放不下时改到工具条上方；评论阶段「添加批注…」提示条在它上方左对齐、间距 6px。翻译面板为语言按钮 + 图钉 + 译文 + 复制/停止/重试；侧边提问不再有中间浮层，点击即打开官方侧栏草稿 |
| 固定翻译窗 | `.dsq_translateWindow` | `document.body`（fixed） | 58 | 浮层图钉提升的常驻翻译窗：顶栏拖动、视口钳制、图钉切换（未固定时外部点击关闭 / 固定后不关）、Esc 与关闭按钮始终可关；新选区翻译原地复用，停止保留窗口；位置与固定态存 `dsh.select-quote.translate-window.v1`。触屏不出现 |
| 触屏操作条 | `.dsq_touchBar` | `document.body`（fixed） | 60 | coarse pointer 下替代工具条：复制 / 翻译 / 批注（去向各占一行）/ 在侧边提问（仅对话选区）/ 打开链接，贴 visual viewport 底部 |
| 触屏评论抽屉 | `.dsq_touchSheet` | 同上 | 62（遮罩 61） | coarse pointer 下替代评论泡/放入/翻译浮层：选中原文预览 + 可选评论 / 放入 / 翻译 |
| 悬浮摘要 | `.dsq_summaryHover` | `document.body`（fixed） | 14 | 摘要块的悬停列表（composer 与历史消息共用） |
| 右键菜单 | `.dsq_ctxMenu` | `document.body`（fixed） | 64 | 选区上右键或快捷键打开的菜单：复制 / 翻译 / 打开链接 / 批注（展开成两行去向）/ 在侧边提问（与工具条同一份清单）；滚动、外部点击、resize 或失焦即关闭 |
| 模型菜单 | `.dsq_modelMenu` | `document.body`（fixed） | 1100 | 设置页的翻译模型选择：模型 / 推理等级两级菜单、搜索、分组标题吸顶；样式与键盘对齐宿主 composer 的模型位 |
| 语言菜单 | `.dsq_langMenu` | `document.body`（fixed） | 1100 | 翻译目标语言（浮层与设置页共用）：8 种语言、键盘 ↑/↓、`data-dsq-menu` 让划词观察者放行 |
| 摘要块 | `.dsq_summary` | composer 内（`conversation.input.overlay`）/ 历史用户气泡上方 | 13（composer）/ 1（历史） | 「N 条批注」入口；历史侧外包 `.dsq_tSummary` 右对齐。历史卡必须留在内容层，否则会盖住 6/8 的评论泡 |
| 摘要容器 | `.dsq_cardStack` | composer 卡片内 | 12 | 输入框上方的摘要容器 |
| 瞬时提示 | `.dsq_toast` | `document.body`（fixed，React portal） | 1100 | body 级、单实例、3 秒后自退；用于「原表面已经消失」的反馈（角标预览里的跳转失败、历史卡操作），面内的失败仍归 `.dsq_status`（机制 22） |

- 工具条/状态/评论泡共用一个 host：平时 host 的 6 低于 composer seat 的 7，又被滚动容器裁剪，所以既不会穿过输入框，也会随正文滑进 header 下面（机制 13）。评论步骤打开时 host 抬到 8，让评论泡盖过伸进滚动区的摘要卡；关闭即还原。三者的内部次序是 status 3 > toolbar 2 > commentPop 1。
- 摘要块/摘要容器在 composer seat（z 7，自成层叠上下文）内部，12/13 只在 composer 内比较；悬浮摘要是 body 级 fixed，14 属于页面根层叠上下文。
- 右键菜单必须留在 body：它要逃出对话滚动容器的裁剪，且**不随内容滚动**（一滚就关，避免指向已经移走的行）；64 低于宿主菜单的 100，宿主自己的菜单/弹层仍能盖住它。
