# 样式、语言、持久化与设置

主题与 CSS 层叠、i18n、待发批注存储、包展示元信息、配置链路和设置页 tab。

## 8. 样式与主题

摘要块、工具条和评论泡都复用宿主的材质/阴影 token（见下），不再有独立的文件卡片几何。

- 深色模式用产品自己的 `body[data-ds-dark-theme]`（由 `dsh-client-ui-layout` 挂在 body 上），**不是** `prefers-color-scheme`；
- **字体必须显式给，不能 `inherit`**：浮层挂在被选中的内容旁边（右侧文件预览尤其如此），继承下去会跟着文档变——代码文档把字族设成宋体时，工具条也会变宋体。所以 token 层加 `--dsq-font: var(--dsw-font-family, <UI 栈>)`，所有浮层选择器（工具条/评论泡/右键菜单/目标面板/预览卡/模型与语言菜单/宿主 pill）统一 `font-family: var(--dsq-font)`；按钮的 `font: inherit` 于是继承到的是宿主 UI 栈而不是文档字体；
- 颜色一律走产品 token，但**不直接写 token 名**：`src/client/styles/` 的分层是（`styles.ts` 只按序拼接与导出）
  1. **token 层**：本插件读取的产品 token 在 token 层包成 `--dsq-*` 别名（如 `--dsq-label`、`--dsq-line`；阴影不在 token 层别名，见下），兜底值只在这里出现一遍；别名块挂在 `body` 而不是 `:root`，因为产品在 `body[data-ds-dark-theme]` 上翻转调色板，挂在根元素会把亮色值冻结后继承进深色页；
  2. **原子层**：`.dsq_a_*`（`row` / `col` / `col-end` / `grid-mid` / `ell` / `plain` / `keep` / `grow` / `box` / `inline-row`），由 `ATOMS` 表同时生成 CSS 规则和 `A` 常量，两边不可能对不上；**只放形状，不放数字和颜色**；
  3. **组件层**：带数字的取值都留在这里，注入顺序在原子之后，所以组件规则总能盖住原子；
  4. **宿主层**：`@keyframes`、深色覆写，以及三组触及宿主 DOM 的规则：`.dsq_cardPad` 给 composer 让位、预览打开时隐藏宿主 `[data-quote-popover]`、把指定 README badge 图片改为 inline。
  JSX 里用 `cx(styles.summary, A.row)` 组合；`A.x` 和 `styles.x` 都是字面量类型，写错名字过不了 `pnpm run typecheck`；
- `annotationStyle: 'card'` 时，输入框与对话记录复用 `AnnotationSummary`（`.dsq_summary` / `.dsq_summaryHover`）；历史侧只多一层 `.dsq_tSummary` 负责右对齐与宽度上限。`annotationStyle: 'quote'` 时 composer 使用宿主 QuoteNode，历史侧只挂原生引文预览锚点，两者都不渲染摘要卡；

- **浮层的磨砂材质用官方 material 图层同款 token**：工具条、评论气泡、悬停面板、右键菜单、模型/语言菜单、目标选择器及触屏/预览浮层的底色与模糊都画在一个 `z-index:-1` 的 `::before` 图层上（`background: var(--dsq-menu)` + `backdrop-filter: var(--dsq-menu-backdrop)`，即宿主的 `--dsw-menu-surface-fill` / `--dsw-menu-backdrop-filter`，后者恒为 `blur(40px) saturate(150%)`，亮暗自动翻）。**必须画在独立图层上**：`backdrop-filter` 直接写在容器上会连容器自己的子树一起糊，而负 z 图层只取身后的页面。悬停面板为此把 `overflow-y: auto` 从面板挪到内层 `.dsq_summaryList`——绝对定位的图层留在会滚动的容器里会跟着内容跑掉，滚到底部时面板顶部就露空。老浏览器没有 `backdrop-filter` 时（`@supports not`）图层退成 `--dsq-bg-raised` 不透明底，避免半透明直接糊在文字上；
- **阴影统一用 `--dsw-elevation-prominent` 一档**：和宿主自己的菜单/弹层同档，且它自带 `0 0 0 .5px` 的描边环（`--dsw-elevation-stroke-color`）——浮层因此不画 border 也有轮廓。所有共享浮层把描边覆写成更淡的 `--dsw-alias-border-l1`（磨砂边缘自带分界，不需要再勾一道），`box-shadow` 直接引用 prominent。选择器上还声明了 `--dsq-shadow`，但当前没有 `var(--dsq-shadow)` 消费者，不应把它当作实际生效的别名；磨砂材质也不能只靠声明推测，必须看消费点。**宿主 pill 是材质层例外**：它直接在元素本身绘制 `--dsq-menu` / `--dsq-menu-backdrop`，不用 `::before`，否则负 z 子层会沉进宿主 chat column 的叠放次序；
- **磨砂的视觉验证只能在真实客户端里做**：2026-10-19 使用当时本机 headless Chrome（CLI 与 MCP 两通道）时，最小页面也不呈现 `backdrop-filter`；这是特定工具链的观察，不是所有 headless 模式的普遍保证。别把“没模糊”直接当代码缺陷，也别用那里的帧率数字下结论（见 [`archive/investigations.md`](../archive/investigations.md)）；
- **磨砂卡片入场绝不动 opacity**：规范实锤祖先 `opacity<1` 会成为 backdrop root，`::before` 采样不到身后的页面，磨砂在整段淡入里消失、结束才糊上。正文/列表层可以单独动 opacity，宿主 pill 则直接在元素本身采样。transform 不在禁止列（用户已在真实客户端验证 scale 无恙），现行入场是 `translate(-50%,-100%) translateY(4px) scale(0.96) → 归位`；工具条默认在首行上方，配置改成「下方」或内容顶部没地方放时翻到首行下方（`data-anchor="below"`），换成 `dsq-toolbar-in-below` 关键帧；
- 样式通过 `ensureToolbarStyles()` 注入一个 `<style data-plugin-css="dsh-select-quote/toolbar.css">`，**热更新时重写、不换节点**：宿主每 500ms 重载客户端模块而文档不重载，即使宿主模块替换会清理它，这个标签也可能比某一次写入它的代码活得更久。dsh 0.2.2-rc.5 的模块生命周期会按 `style[data-plugin]` 删除归该插件 id 所有的样式，不能沿用旧版“宿主从不清理”的判断。早期实现「查到同名标签就 `return`」，于是页面永远停在**第一次注入的那份 CSS**，之后每一轮 CSS 修复都到不了用户眼前（2026-11-09 的教训：并入宿主浮层后连改两轮材质，用户看到的还是第一版，表现为「阴影在、表面没了」）。现在比较 `textContent`，不同就整份重写，`pnpm run sync:desktop` 之后无需刷新页面；`src/client/styles.test.ts` 用假 document 盯住这条（旧样式必须被替换）。桌面端的版本切换仍需重启（见「[桌面客户端的热更新](architecture.md#开发命令)」）。
- **组件层模块的拼接顺序就是层叠顺序，后拼的模块赢同特异性冲突**：`components/index.ts` 的顺序是 `selection → model → annotations → documents → composer → preview → handoff → toast → a11y → settings → side`。`preview.ts` 排在 `annotations.ts` **之后**，所以特异性相同的规则由 `preview.ts` 获胜——改 `annotations.ts` 里的样式却“怎么改都没反应”，第一件事就是算特异性、查是不是被后置模块打平。解决办法是明确哪一层应该获胜，必要时加父级选择器提高特异性，不要用 `!important`。`pnpm run verify` 的 `CASCADE` 闸显式保护摘要条目与“移除全部”的两种确认布局、关键尺寸和锚点，`CLASS CSS` 闸保证每个导出的 `dsq_*` 都有规则；测试不依赖文档手算的特异性数字；
- **确认态这类“原地长出一段文字”的控件要区分布局**：摘要条目内的确认按钮必须留在 flex 流中，靠 `flex: none` / `nowrap` 保持自然宽度，编辑按钮随标签增长向左移动，行标题改为截断，避免按钮被压成几像素。只有摘要卡的“移除全部”使用 `position: absolute`、固定 80×26 的角标，从原关闭按钮位置向左生长，不改变标题布局。两套规则分别保护，不要互相套用；

## 10. 界面语言由宿主决定，插件只提供词典

文案语言来自 `@deepseek-ai/dsh-client-locale` 的服务 `ctx.locale`，插件不再自行判断：

| 调用 | 用途 |
|---|---|
| `register(ns, {zh, en})` | 一次注册两种基线语言的词典；宿主强制要求两种都在 |
| `addLanguage({id, label, fallback})` | 把宿主没有的语言包加进设置里的候选；回退链必须以 `en` 结束，否则注册即抛。0.2.2-alpha.2 起宿主自带 `ja/es/fr/de/ru/pt`，对已占用 id 调用会抛，所以先查 `getSnapshot().locales` |
| `register(ns, id, dict)` | 三参形式，给语言包补词典；与语言是否由插件添加无关，宿主不校验词典语言是否在目录里 |
| `bind(ns)` | 拿到稳定的 `t(key, params)`，每次调用都按当前 active 语言解析 |
| `subscribe(fn)` | 语言或词典变化时通知（注册本身也会推进 `revision`） |

**为什么必须由宿主说了算**：桌面版是 Electron 外壳，渲染进程带着 `--lang=en-US` 启动，`navigator.language` 因此报 en，而用户在设置里选的是中文——插件若自查 `navigator`，界面会和产品反着来。宿主自己在 Client 挂载前通过 `__DSH_LOCALE__` 拿到 Host preference 与有序 OS 语言列表，这条通道只有 `ctx.locale` 能读；偏好本身持久化在 profile 的 `cordis.patch.yml` 里（`- id: locale / config.preference`）。

**即时切换**：React 侧经 `useLocale()`（`useSyncExternalStore` 挂在 `subscribe` 与 `revision` 上）重渲染；chip 和正文 mark 是直接写 DOM 的，所以在 `apply()` 里订阅一次 `refreshDirectiveChips()` / `refreshAnnotationMarkLabels()` 重写文案。写 DOM 的订阅不会触发[第 9 节](transcript.md)那个循环——新文本不含指令字面量，`decorateTextNode()` 在入口就返回。

**复数**：宿主的词典是「键 → 单个模板字符串」，没有复数概念。带 `{count}` 的文案因此拆成 `key.one` / `key.few` / `key.many` / `key.other`，由 `i18n.ts` 按语言挑形式，挑不到就退 `key.other`。`i18n.ts` 的 `pluralForm()` 只区分两类：`ru` 走 one/few/many，`en/es/fr/de/pt` 走 one/other，`zh/ja` 及其他语言只用 `.other`。`pnpm run verify` 按复数组比对八种语言：组必须都存在，且**每组必须有 `.other`**，占位符名也不允许漂移——漏一个键会渲染出键名本身，漏一个占位符会把 `{count}` 直接印在界面上。

## 11. 待发批注的持久化

宿主**已经**按会话持久化 composer 草稿（`@deepseek-ai/dsh-client-store` 的 `defineStore({persist:'dsh.conversation'})`，实际键 `dsh.conversation.<sessionId>`，每敲一个字同步写），而 `useDraftMarker` 写的 U+200B 是草稿正文的一部分——所以这一层补的是「草稿回来了、批注列表空了」的那一半。

| 件 | 作用 |
|---|---|
| `state/annotation-persistence.ts` | 纯逻辑：载荷编解码、保留策略。不碰 DOM，`verify-bundle` 直接 import 它跑无头用例 |
| `state/annotation-storage.ts` | 环境探测：有 localStorage 就用纯 localStorage 后端，没有就退内存。单独放一份是为了让纯逻辑模块不碰 `globalThis` |
| `state/annotation-store.ts` | 内存 Map + 持久化钩子；`bindAnnotationSession()` 绑定会话并在微任务里 adopt；`adoptStorageAnnotations()` 处理其它标签的 storage 变更 |

- **键**：`dsh.select-quote.annotations.<sessionId>`，载荷 `{v: 2, updatedAt, items, outbound}`（`outbound` 见[机制 18](features.md)；读到 `v: 1` 时视为 `outbound = []`，零迁移）。和草稿同一个形状，所以刷新、切会话、重启的行为与草稿一致。
- **写时机**：每次增删改之后立刻写（没有防抖，和草稿一样）。`clearAnnotations(sessionId, reason)` 的 `'discarded'`（移除全部 / 目标删除）清空当前 `items` 并移除对应 handoff，只有该分区 `items` 与 `outbound` 都为空时才删存储键；`'sent'`（发送）清空 `items`，把对应源 `outbound` 标成 `sent` 永久保留。失败不回滚。
- **恢复时机**：会话 id 绑定时（composer 挂载 / 切会话）。`bindAnnotationSession` 在渲染期被调用，所以 adopt 走 `queueMicrotask`，避免在别人的 render 里 `setState`。内存里已有的条目按 id 覆盖恢复值（只可能是更新的），绑定前落在 `pending` 桶里的也会一起搬过去。**重绑定本身也是一次发布**：新会话没有任何可恢复条目时（分叉出的全新会话），`adoptPersistedAnnotations` 什么都不改、返回 false，`bindAnnotationSession` 仍在微任务里补一次 `notify()`——「待发批注 → 正文 mark」的 job 同步（`syncPendingAnnotationJobs`）据此按**新分区**重读，旧会话的 job 被丢弃、正文 mark 被摘除；否则分叉会话里会出现「划词还在、批注卡没了」的错位（卡读新分区已经消失，mark 是全局注册表重渲染又画回来的）。原会话分区原样停在 `bySession` 与存储里，切回去时卡与 mark 一起恢复，无数据丢失。同一 tick 内连续绑定两次时只有最后一次算数：被覆盖的那次在微任务里发现活动会话已变，直接跳过 adopt——不发布、不搬 `pending` 桶；它的存储原样保留，等下次绑回该会话再恢复。
- **跨标签**：`apply()` 的持久化 effect 监听 `window.storage`，按 `dsh.select-quote.annotations.<sessionId>` 重新加载并**替换**本地分区（last-write-wins）。本地每次变更都同步写存储，所以收到事件时内存只会比存储旧；替换而不是合并，才不会把另一个标签已经发送清空的批注复活。`key === null`（`localStorage.clear()`）时重读本标签持有的全部分区。非活动且未缓存的分区忽略，绑定会话时自然会读存储。
- **mark 为什么还对得上**：待发批注的 mark id 就是批注自己的 `id`（`ann_<时间戳>_<随机>`），随载荷一起存，刷新后重新装饰得到同一个 mark；历史侧由 `TranscriptQuoteCard` 生成 `dqsm_<消息flowKey>_<序号>`，同一条消息内稳定。`index` 取列表下标，摘要条目点回去照样能找到；删除前面的批注时，`applyAnnotationMarks` 会同步已有 mark 的 `data-dsq-ann-index`，不重新包裹文本，摘要与正文角标始终一致。
- **保留**：本地 pending 最近 20 个会话 + 7 天，双条件；未发送 handoff 按 `outbound.updatedAt` 与目标 pending 成对淘汰；`sent` 永久保留，并让所在会话 key 免于会话级淘汰。`apply()` 时扫一遍自己前缀。宿主自己不回收 per-session 键（本机实测留着 9 个会话的 `dsh.sidebar-right.v1.*`），所以这活儿归插件。
- **为什么不用宿主的 client-store**：新版插件规范明确**不要 require Harness Client 包**（原话：它们随时会变、纯 JS 无类型检查、抛错会把你整个 slot 条目清掉），而我们的后端选择发生在 `apply()` 的 effect 里——`defineStore().create()` 只要因为宿主改 API 而抛，就是 issue #7 那类"启动健康检查未激活 → 无错误信息的硬失败"。况且宿主的持久化底层本来就是 localStorage（构造时整值读入、每次变更整值写回、键 `${persist}.${scopeKey}`），与直接后端**同键同形**，换过来零迁移、零数据丢失；
- **对账**：挂载时双向对齐 marker 与批注列表（批注空 + 草稿有 marker → 抹掉；有批注 + marker 缺 → 补上），两边都幂等，和 `useDraftMarker` 的那次写入不冲突。**合成期间一律不写草稿**：宿主 store 的 draft 在 `compositionstart` 后会瞬态变空（候选串还没进 store），此时补写 marker 会让编辑器内容被整体替换，拼音第一个字符直接消失。`useComposing()` 在 document 捕获段听 composition 事件，对账 effect 见到就跳过；等 `compositionend`、候选文本作为一次 draft 变更落地，effect 自然会重跑。
- **不做的**：没有 sessionId 就只在内存（宿主能在打字前就 mint 好会话，这条是"不该发生"的退路）；hero 换工作区宿主只搬 draft + 附件，批注留在原会话 id 的分区里、不跟着搬，切回原会话时按上面的重绑定语义恢复（宿主若换发新 id 则不会回来）；fork 会话宿主发全新 id，批注不继承——但重绑定必发布（见上），分叉会话里划词与批注卡同进同退，不会只剩划词一边。跨标签只做 last-write-wins，不做字段级合并（跨页同时编辑同一条时后写覆盖）。
- **验**：`pnpm run verify` 里用 query-bust 的 import 拿到第二个模块实例当"刷新"，跑一遍「存 → 清内存 → 回灌 → 对账 → 清除 → 保留」，另用两个实例共享一份 Map 存储验证跨标签写入/清空/回填；单测 `bindAnnotationSession` 的同步切分区 + 微任务 adopt、分叉重绑定必发布、同一 tick 被覆盖的 bind 不 adopt。浏览器实测另算。
- **手工自验（分叉会话）**：原会话正文里选一段加上批注（不发送）→ 用宿主的分叉入口分叉 → fork 会话里该段不应有下划线与角标、输入框没有批注卡 → 切回原会话，下划线与批注卡一起恢复（`dsh.select-quote.annotations.<原 sessionId>` 仍在存储里）。
- **历史性能快照（2026-10-22，dsh 0.2.1-rc.2，Chrome；仅代表当时实现与环境，不是当前版本基准）**：34 条批注 / 98 条消息，流式 15.6s 采样 937 帧，p95 17.2ms、最大 33.3ms，无 >50ms 长任务；滚动 + 工具条跟随 120 帧，p95 17.5ms、无长任务；JS heap 61MB → 61MB。空闲期优化：没有 job 时不调度 mark 的 rAF，没有待剥离表面时不调度回声的 rAF。历史 `dqsm_*` job 与已渲染批注一一对应；当前宿主不卸载旧消息，未观察到随时间增长，暂不做卸载清理（宿主若引入虚拟列表需补）。`bySession` 只保留有未发批注的会话，持久化本身限制 20 个会话 / 7 天。

## 12. 插件页的标题、描述、图标（包展示元信息）

宿主**不激活插件**就能读出插件管理页与设置项里的展示信息：解析 `<包名>/locale/en.json` 发现英文入口，再枚举该目录下所有 `*.json`（文件名必须是语言 id，且都必须解析回同一个目录），读各自的 `meta.title` / `meta.description`；图标取 `<包名>/icon`（或 package.json 顶层的 `icon` 字段，优先级更高）转成 data URL。所以：

| 件 | 作用 |
|---|---|
| `locale/{en,zh,ja,es,fr,de,ru,pt}.json` | 八份展示文案，`en` 是发现入口；与界面文案（`i18n.ts`）是两套东西，各管各的 |
| `icon.svg` | 36×36 对话气泡 + 加号，B2FFDA → 0099FF 渐变、透明底（面板自供背景）；≤256 KiB、自包含（data URL 里没有网络可谈，外链一律无效） |
| `package.json` | `exports` 加 `./locale/*.json` 与 `./icon`；`files` 加 `locale/*.json` 与 `icon.svg`——漏了 `files`，npm 包里的插件页就只剩默认插画 |

- **回退链**：标题 `locale meta.title → package.json name → 完整插件名`，描述 `locale meta.description → package.json description → 不显示`；locale 文件名非法、大小写重复、解析出的目录不同或 `meta` 字段无效，会让本次元信息读取整体失败并返回诊断；只有 icon 读取失败时才保留已经解析出的标题与描述；
- **为什么值得单独做**：没有这些，插件页显示的是技术名 `dsh-select-quote` 和默认插画——用户在两列插件列表里认不出它是干什么的；
- **验**：`checkPackageMeta()` 覆盖核心读取路径与打包检查（自引用解析、语言 id、同目录、字段非空、图标类型/体积/包内路径），并附加 SVG 脚本/外链检查；它并不与宿主实现逐条等价，例如不会复刻宿主的小写语言 id 重复检查，并跑 `npm pack --dry-run --json` 核对**实际发货清单**——`files` 写漏只有这一步能发现。改文案只改 JSON；改图标改完记得肉眼看一次渲染（文件名对不代表字节能画）。

## 14. 配置：Host 持有，client 通过 configForms 跟随

- **Host 半**（`src/index.ts`）导出 schemastery `Config`，字段全部 `.volatile()`：入口的 `triggerMode`（`auto` / `contextmenu` / `both`，默认 `auto`）、`toolbarPlacement`（`above` / `below`，默认 `below`）、`mergeHostSurface`（默认 `true`，见[机制 19](selection-and-documents.md)）；按钮的 `showCopy` / `showTranslate` / `showAskInSide` / `showAnnotate`（默认全 `true`）、`showButtonText`（默认 `true`）、`countAnimation`（`none` / `subtle` / `dots`，默认 `subtle`）、`annotationStyle`（`card` / `quote`，默认 `card`）；翻译的 `translateTarget`（`auto` 或八种具体语言，默认 `auto`）、`translateHideSameLanguage`（默认 `false`）、`translateProvider` / `translateModel` / `translateReasoningEffort` / `translatePrompt`（默认空串，其中 `translateReasoningEffort` 为空表示沿用“优先关闭思考”的内置策略）；以及 `sideTaskMode`（`separate` / `reuse`，默认 `separate`）、`sideForkRetentionDays`（0–3650 的整数，默认 30，0 关闭清理）、`shortcut`（默认 `false`）。只有 volatile 字段进入设置镜像，普通字段不可编辑。`lib/index.js` 现在由 `tsdown.host.config.ts` 编译，schemastery 打进产物——发布包不依赖 profile 如何解析宿主包。`apply(ctx, config)` 收到的是 volatile 引用，读取用 `.get()`。
- **client 拿不到 `apply` 的配置**。`src/client/config.ts` 在嵌套的 `ctx.inject(['configForms'], …)` 里按**行 id**（`select-quote`，不是包名）取 `configForms.get(ROW_ID)`，把快照 `value` 归一化后发布到模块级 store；缺服务、`loading`、非法枚举都落在默认值（`auto` / `above` / `false` / `separate`）。`ROW_ID` 与 `PACKAGE_NAME` 只在 `src/shared/identity.ts` 定义；两份 patch 的行 id 由 verify 对齐。
- **配置区不是 `Config` 的副产物**：注册 `plugins.bundle.config`（key = 包名 `dsh-select-quote`），宿主把它渲染在插件页的**外层**——描述与行列表之间，不需要再进入某一行的「配置」页。Host 对这个槽位**不传 `form`**（只有 `plugins.row.config` 的 page 才传），所以注册项用 slot 的 `inject` 面把 `scope.configForms.get(ROW_ID)` 的控制器以 `configForm` prop 交给组件（不用 `form`，避免与宿主 owner prop 撞名）；组件用 `useSyncExternalStore` 订阅快照，写入走控制器的 `set(field, value)`。注册仍包在 `configForms.whileServed([ROW_ID], …)` 里：namespace 不在 describe 镜像中时不出现配置区，也不留半死的表单；`locale` 座位填 `select-quote`，文案走同一套词典。页面按 tab 分五组（归属表在 `settings/settingsGroups.ts`，见机制 21）：`entry` 放 `triggerMode`、条件显示的 `toolbarPlacement`（仅当 `triggerMode` 为 `auto` / `both` **且 `mergeHostSurface` 关闭**时出现）与 `mergeHostSurface`；`buttons` 放四枚动作开关、`showButtonText`、`countAnimation` 与 `annotationStyle`；`translate` 放目标语言、同语言隐藏、模型选择器与自定义提示词；`side` 放 `sideTaskMode` 与 `sideForkRetentionDays` 数字输入；`shortcut` 放开关与两条命令的**当前生效键位**。所有分段选择都复用 `Segmented`（`ConfigRow.tsx`）：选中格是一块绝对定位的 thumb，切值只改 `transform`/`width`，尺寸按当前标签的 `getBoundingClientRect()` 测量并用 `ResizeObserver` 跟随语言和字体变化；`prefers-reduced-motion` 下关掉过渡。键位另有来源：`shortcut-menu.ts` 订阅 `ctx.shortcuts.catalog`，把本插件两条命令的 `label` / `keys` / `issue` / `conflicts` 发布到模块级 store，`ConfigRow` 用 `useSyncExternalStore` 读取；开关关闭、命令未注册时列表不显示，撞键或未绑定时分别显示提示，用户在宿主「快捷键」设置里改键后这里不问刷新就更新。
- **控件点击即提交**：所有 tab 的控件都通过 `form.set(field, value)` 写入对应配置字段；模型选择器会一次提交 provider/model 两个字段。控制器负责写入排队、revision 与失败后的恢复；Host 校验后持久化到 profile 的用户层 patch（`id: select-quote` 下的 `config.*`），刷新/重启由 Host 重新解析；其它标签页改值会经设置文档推过来，`subscribeConfig()` 触发 `refresh()` / 快捷键重注册，工具条与命令即时跟上。
- **读取点在事件里**：`SelectionToolbar.refresh()` 每次都用 `resolveTriggers(getConfig()).auto` 判断，不是渲染时快照；`readSelectionSnapshot()` 每次读 `getConfig().toolbarPlacement` 决定挂首行上方还是下方，所以改配置后一次 `refresh()` 就换边。触屏不受 `triggerMode` / `toolbarPlacement` 影响，始终走底部操作条。`shortcut` 独立于 `triggerMode`，由 `shortcut-menu.ts` 在开启时向宿主注册命令（见[机制 15](selection-and-documents.md)）。
- **改字段要同步**：`src/index.ts` 的 `Config`、`src/client/config.ts` 的 `DEFAULT_CONFIG` / `normalizeConfig` / `publishConfig` 去重、`ConfigRow` 组件、八份词典与 verify 的 host/client 对齐断言。verify 会直接加载 `lib/index.js` 核对字段集合、默认值、`.volatile()` 与非法值拒绝，并跑一次没有 `configForms` 的降级 `apply()`。

## 21. 设置页的 tab：归属表 + 真 tablist + 记住上次的组

- **归属是数据，不是 JSX**：`settings/settingsGroups.ts` 的 `SETTINGS_GROUPS` 写明每组 id、词典键和它拥有的配置字段。`settingsGroups.test.ts` 拿 `DEFAULT_CONFIG` 的键去对这张表，断言**每个字段恰好属于一个组**——否则新加的字段会悄悄没有 tab，而 verify 只在产物里 grep 控件名，看不出来。加字段的顺序固定：schema → `DEFAULT_CONFIG` → 这张表 → 视图。
- **不复用 `Segmented`**：那个是 `role="radiogroup"`（记住一个值），tab 是 `role="tablist"` + `aria-controls` 的导航。共用组件等于对读屏器撒谎。`SettingsTabs.tsx` 用 roving tabindex（只有当前 tab 是 `tabIndex=0`）+ ←→/Home/End，方向键同时移焦点与选区（automatic activation，五个短标签没有中间态）。
- **指示器只动 transform/width**：和 `Segmented` 同一套测量（`getBoundingClientRect` + `ResizeObserver`），但曲线是 280ms `cubic-bezier(0.32, 0.72, 0, 1)`（spring），并且**激活 tab 不改字重**——400→500 会改变标签盒宽，把指示器测偏。动效参数借用自 Lumno 扩展的 options 页。
- **一次只渲染一个面板**：非活动组不进 DOM。面板进入是 200ms 的 translateY(4px)+opacity，**不做离场**（要留住旧子树 200ms，而用户切得比这快）。设置页不是磨砂浮层，所以这里用 opacity 不违反「磨砂层动画不带 opacity」那条。
- **记住上次的组**：配置区在 `plugins.bundle.config` 的 `whileServed` 里，离开插件页就卸载，`useState` 会重置。所以写 `localStorage` 的 `dsh-select-quote.settings-group`；读写都包 try/catch，存储被禁只损失「记得哪个 tab」，不影响任何配置。
- **窄列**：`.dsq_tabsStrip` 横向滚、不换行（换成两行就不再像导航），滚动条隐藏。
- **控件是原件，不是抄写的**：`settings/rows.tsx` 收四个：`SettingsPanel`（tabpanel 外壳）、`SettingRow`（左文案右控件）、`SwitchRow`（整行可点的布尔行）、`SettingsNotice`（`role="status"` 的提示条）。此前开关行写了六份、设置行写了五份，已经各自漂移（有的 hint 折两行、有的没有 hint），每调一次动画要改六处。原件只收 props，不读配置、不写表单——**守卫规则留在 `ConfigRow`**（哪一枚不许关、哪个值要连写两个字段）。
- **动效来自同一套刻度**（Lumno 扩展的 options 页，1.4.1）：tab 指示器与 `Segmented` 的 thumb 都用 280ms `cubic-bezier(0.32, 0.72, 0, 1)`；按压是 `translateY(1px) scale(0.98)` + `brightness(0.95)`（120ms）；开关轨道颜色跟随 150ms（原来只有滑块在动、轨道瞬切）；输入框与选择器的描边 180ms 过渡，聚焦才出现软环；提示条 160ms 淡入 + 3px 上移。**激活 tab 不改字重**（400→500 会让测量出的指示器偏位，见上），这是有意识放弃的一条。
