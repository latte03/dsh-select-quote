# 架构、开发与目录

客户端贡献、构建/热更新链路和源码地图。改槽位、打包或开发流程前读这篇；宿主内部契约另见 [host-contracts.md](host-contracts.md)。

## 开发命令

```bash
pnpm run typecheck   # tsc --noEmit，应无输出
pnpm run test        # Vitest 纯逻辑用例（角标/定位/配置/快捷键矩阵）
pnpm run build       # 产出 lib/index.js 与 lib/client.js
pnpm run watch       # 增量重建
pnpm run sync:desktop        # 把 lib/ 推给桌面客户端已安装的副本（热更新）
pnpm run sync:desktop -- --watch
pnpm run sync:web            # 同上，目标换成 web profile（= sync-desktop.mjs --profile web）
pnpm run dev:desktop         # 上面两个一起开：增量重建 + 推送（scripts/dev-desktop.mjs 拉起两个子进程）
pnpm run verify      # 无头执行 lib/client.js：全部贡献都注册上，八语言词典键与占位符齐备，外加包展示元信息（locale + icon）按宿主规则解析、打包
pnpm run check       # typecheck + test + build + verify + verify:mirror（提交前跑这个；CI 同款）
pnpm run release     # check → 追加 CHANGELOG.md → 提升版本号并打 tag
```

**为什么有 `verify`**：`tsdown` 不做类型检查，一个语法坏掉的 bundle 也能构建"成功"，`verify` 则是浏览器之外的运行时注册与契约闸，类型、语法和构建错误还会由 `typecheck/test/build` 检查，并非唯一发现手段——它把 `lib/client.js` 放进假的 `window.__ModuleLoader__` 里跑一遍，用 mock ctx 调 `apply()`，逐项核对注册结果。改动 `src/client/index.tsx` 的注册项时，记得同步 `scripts/verify-bundle.mjs` 里的 `EXPECTED`。（最初的事故现场见 [`archive/investigations.md`](../archive/investigations.md)。）

**本地跑起来**：把 `dev.patch.example.yml` 复制成 `dev.patch.yml`（后者已 gitignore），插件路径必须是**绝对路径**（checkout 不在 profile 的 `node_modules` 里，Loader 没有包名可解析）。换机器/换目录时改那一行；本地 patch 不进仓库、不随 npm 包发布，发布版走 `cordis.patch.yml`（按包名）。

**桌面客户端的热更新（`sync:desktop`）**：宿主把 `@deepseek-ai/dsh-client-hmr` 挂在 web 组合包里（`dsh-web-app/cordis.patch.yml` 注明 always mounted，没有产物变化时静默）。它的 node 半每 500ms `statSync` 每个 roster 行 client 产物的 `mtimeMs/ctimeMs/size`，签名一变就调 `clientModules.rebuilt(id)` 重算 revision，并经 SSE `/plugins/events` 广播 `{type:"rebuilt",id,rev}`；浏览器半收到即 `ctx.modules.entries.reload(id, rev)`，只重载这一个插件模块。产物按 `?rev=<hash>` 取，新 revision 天然绕过 immutable 缓存。因此 `scripts/sync-desktop.mjs` 要同步变化的产物字节——它按 `$DSH_HOME`（默认 `~/.dsh`）+ profile（`--profile` / `$DSH_PROFILE`，默认 `desktop`）定位已安装副本，先比较字节，变化时**先删除目标再写入**，既改变宿主监听的 stat 签名，也切断 pnpm store 与其他 profile 的硬链接，避免原地写污染共享文件；字节相同则不重载。`--watch` 每 300ms 检查一次。换 package 版本（`pnpm add` / 市场更新）仍然必须重启客户端，热路径只覆盖产物字节。

## 客户端贡献

| 位置 | 类型 | 说明 |
|---|---|---|
| `shell.overlay` | list slot | `select-quote-toolbar`（order 100）：划词工具条 + 评论气泡。挂 root 级，切会话/看历史都不会失去观察 |
| `conversation.input.overlay` | list slot | `select-quote-card`（order 20）：输入框内的批注摘要；`select-quote-session-bridge`（order 1）：只负责把 `sessionId` 发布给 root 工具条 |
| `conversation.chat.user.before` | chain slot | `select-quote-user-before`：批注摘要块挂在宿主自己的 user 行上（`select` 只要 `kind === "user"`）；**不覆写任何 Chat 节点** |
| `conversation.chat.text-interaction` | keyed slot | 仅在 `mergeHostSurface` 打开时注册 key `quote`（`priority: -1`）**遮蔽**宿主 `message-quotes` 的引用按钮条目，在宿主自己的划词浮层里画「引用文本」+ 我们的动作行；关闭时注销条目，宿主原条目恢复并自己渲染 `conversation.chat.selection-actions` 子槽（官方 sidechat 次级按钮保留）。slot 声明全局唯一，遮蔽条目不重复声明子槽；合并时本插件自己的「在边提问」动作取代官方次级按钮。见[机制 19](selection-and-documents.md) |
| `plugins.bundle.config` | keyed slot | 按包名 `dsh-select-quote`：插件页**外层**（描述与行列表之间）直接渲染的分段控件、快捷键开关，以及开关下方从宿主 catalog 读取的当前键位；注册包在 `ctx.configForms.whileServed(['select-quote'], …)` 里，表单控制器经 slot `inject` 以 `configForm` prop 传入 |
| `ctx.uiConversation.userText` | 规则 | `select-quote.annotations`（order 10100）：气泡文本由宿主工厂生成时剥掉协议块，不再重写 `data.content` |
| `ctx.shortcuts` | 命令 | `select-quote.openMenu` / `select-quote.addToTask`：`shortcut` 开启时一起注册；无选区返回 `blocked`，评论步骤未完成时也返回 `blocked`，命中时经 `runtime.selection` 打开菜单 / 保存批注并开评论框；设置区订阅 `ctx.shortcuts.catalog` 显示当前键位；缺该服务时插件照常工作（见[机制 15](selection-and-documents.md)） |
| `ctx.sessions` | 客户端服务 | 跨会话批注读标题 / `updatedAt` / `cwd` / `blank` 并用 `create()` 新建空白会话；侧边提问用 `retain(id, {facets:{conversation:true}, connection:false})` 短暂持有子会话以写入草稿；`origin === 'side'` 的官方侧会话不接管主会话绑定（见[机制 16](features.md)、[机制 18](features.md)） |
| `ctx.workspaces` / `ctx.uiWorkspace` | 客户端服务（可选） | 读工作区分组与 `archivedSessionIds`，用 `openSession()` 跳转。handoff 缺 `sessions.create/list`、`workspaces.list`、`uiWorkspace.openSession` 时隐藏入口 |
| `ctx.conversation` | 客户端服务 | 侧边提问用 `conversation.input.for(binding.ctx).insertQuote(text)` 把选中原文写进子会话 composer 草稿（与官方 `SidechatControl` 同一公开入口，见[机制 16](features.md)） |
| `ctx.modelDirectories` | 客户端服务（可选） | 翻译设置页与模型选择复用宿主目录；侧边子会话模型由官方侧栏 composer 自行选择 |
| `ctx.sidebarRight` | 客户端服务 | 打开官方 sidechat 标签：`openResourceIn(sourceSessionId, dsh-resource://sidechat/session/<child>, {kind:'sidechat'})`，旧宿主退回 `openResource()`（见[机制 16](features.md)） |
| `remote.sidechat` | 随包内置的官方实验插件 Remote（0.4.0-alpha.2） | `cordis.patch.yml` 的 `select-quote-sidechat` 行自动挂载；profile 已单独启用官方 bundle 时由 `profileContext.startedBundles` 守卫跳过内置行。与 `conversation` 服务同时存在时才发布 `runtime.sideTask`；`fork()` 创建 `origin:'side'` 子会话，`archiveUnused()` 清理未使用的子会话。入口禁用时提示内置官方侧边对话插件未挂载 |
| `remote.selectQuoteTranslate` | Typert Remote | 客户端 `$mount` 得到翻译流（见[机制 17](features.md)） |
| `ctx.locale` | 语言服务 | 宿主缺 `ja/es/fr/de/ru/pt` 时先 `addLanguage`，再 `register('select-quote', {zh,en})` + 六种语言包各一次三参 `register` + `bind('select-quote')`，见下面[第 10 节](platform.md) |

不再注册 `select-quote` Chat 节点，也不再注册 Conversation Definition——摘要块内联在 `user` 节点里，原因见下面[第 4 节](transcript.md)。

## 目录结构

```
.github/workflows/check.yml        # CI：push/PR 上跑 pnpm run check
src/index.ts                       # Node 半：导出 17 个 volatile 配置字段，注册翻译服务
src/shared/identity.ts             # 包名、Loader 行 id、配置槽 key 的唯一来源
src/shared/plugin-remote.ts        # 翻译流的方法描述（Host 清单与客户端贡献共用）
src/shared/remote-info.ts          # RemoteInfo / NamedInput / ResultValue 的最小实现（不 require 宿主协议包）
src/typert.ts                      # Host Typert 清单（exports["./typert"] 自动注册）
src/remote.ts                      # Host-for-Client 贡献（exports["./remote"]，客户端与外部 assembly 共用）
src/translate-service.ts           # Host 服务：ctx.llm 直连模型，流式返回思考/累积译文/完成帧，关闭思考失败时上报思考态
src/client/remote.ts               # 客户端 Typert 贡献：重新导出 ./remote 后 $mount
src/client/index.tsx               # Client 半入口：注册 Slot、配置跟随、语言词典与装饰观察者；发布翻译桥与全局模型目录
src/client/config.ts               # 配置默认值/归一化/resolveTriggers + configForms 订阅发布
src/client/translate.ts            # 目标语言智能解析、本地语言粗判、内置/自定义提示词（纯逻辑）
src/client/translate-cache.ts      # 已完成译文的模块级 LRU（会话/选区/目标/显式路由/提示词）
src/client/settings/ConfigRow.tsx  # 插件页外层的配置区：状态、写入与四个 tab 的编排
src/client/settings/SettingsTabs.tsx      # tab 条：真 tablist + 实测指示器
src/client/settings/rows.tsx             # 复用的行原件：SettingsPanel / SettingRow / SwitchRow / SettingsNotice
src/client/settings/settingsGroups.ts    # 组 → 配置字段的归属表（settingsGroups.test.ts 校验覆盖）
src/client/selection/SelectionToolbar.tsx # 划词协调器：选中态、相位机与收尾顺序；动作分发与快捷键桥（state/open/add），各动作的状态与生命周期在同目录 flow hook 里
src/client/selection/useSelectionMenu.ts # 右键/快捷键菜单：选中快照锁存 + 同步 ref（DOM 监听在渲染之间关闭它）
src/client/selection/useAnnotationFlow.ts # 批注评论：打开即保存、评论补写、完成/外部关闭、宿主“加入任务”入口
src/client/selection/useSideQuestion.ts # 侧边提问：点击即打开官方侧栏草稿，成功后消费选中批注，失败走 toast
src/client/side-question/runSideQuestion.ts # 官方 sidechat fork → 等列表 → retain → 草稿 insertQuote → 打开官方标签的编排
src/client/side-question/official-sidechat.ts # 官方 sidechat 的 kind 与资源地址构造
src/client/selection/useHandoffFlow.ts # 放入流程：目标目录与订阅、目标选择器、写入/跳转、取消时的评论记忆
src/client/selection/useTranslatePopover.ts # 翻译流程：目标语言解析、流式请求与取消、复制反馈、缓存、浮层重排/Escape/焦点、固定窗提升/复用/持久化
src/client/selection/useSystemActions.ts # 复制与打开链接：交给系统后收起浮层，失败保留当前表面
src/client/selection/useSelectionWatcher.ts # 指针/选区/右键/滚动的监听编排（只管何时 refresh）
src/client/selection/host-surface.ts # 过桥：协调器把动作表发布给宿主浮层里那条接管条目
src/client/selection/HostQuoteSurface.tsx # 接管 `conversation.chat.text-interaction` 的 key `quote`：宿主席位 + 我们的动作行
src/client/selection/host-surface-fit.ts # 合并态「贴不下就只留图标」的判定（纯函数：行宽 vs 列宽）
src/client/selection/pointer-guard.ts # 浮层按压保护（press 会吃掉原生选区；输入框与可选结果区除外）
src/client/selection/SplitLabel.tsx # 分裂条目/菜单行共用的强调色标签渲染（目标会话名）
src/client/selection/useCommentPlacement.ts # 评论泡与提示条的测量/落位生命周期（评论 / 放入 / 翻译相位复用）
src/client/selection/ToolbarView.tsx # 纯视图：桌面工具条/评论泡、触屏底栏/抽屉、状态提示、放入面板
src/client/selection/TranslatePanel.tsx # 浮层/触屏/固定窗共用的翻译面板（含顶栏图钉与拖动把手挂点）
src/client/selection/TranslateWindowView.tsx # body 级固定翻译窗：顶栏拖动、pointer capture、视口钳制、portal
src/client/selection/translate-window.ts # 固定翻译窗的纯几何钳制（可单测）
src/client/selection/translation-view.ts # 翻译相位交给视图的状态（含流式文字、思考态、停止/错误摘要）与回调类型
src/client/state/translate-window-persistence.ts # 固定翻译窗位置与固定态的编解码/存储适配（纯逻辑）
src/client/state/translate-window-storage.ts # 固定翻译窗的 localStorage 环境探测
src/client/selection/LanguageMenu.tsx # 翻译语言下拉（浮层与设置页共用；body portal + data-dsq-menu）
src/client/selection/SelectionMenu.tsx # 右键/快捷键菜单（渲染 actions.ts 的同一份条目；body portal、键盘导航、外部关闭）
src/client/selection/actions.ts    # 工具条与右键菜单共用的动作清单（顺序、标签、图标、链接判定、分裂条目、destinationRows 展开）
src/client/selection/SessionTargetPicker.tsx # 放入目标选择器（工作区分组、搜索、键盘；body portal + data-dsq-menu）
src/client/selection/session-targets.ts # 目标目录纯逻辑：分组/排序/排除/默认目标/空白会话复用（可单测）
src/client/selection/handoff-actions.ts # 放入写入：先解析新会话目标，再按“目标 pending → 源 outbound”落库
src/client/selection/navigation.ts # 跨会话导航与源 mark 定位（openSession + 8 秒重试，不做全文搜索）
src/client/selection/popover-keys.ts # 评论泡/放入面板的 Enter 手势（复用宿主 isSubmitKey：Enter/⌘/Ctrl+Enter 提交，Shift+Enter 换行）
src/client/shortcut-menu.ts        # 宿主快捷键命令 openMenu / addToTask（按设置注册/注销；镜像 catalog 供设置页）
src/client/dom/menu-trigger.ts     # 右键接管纯判定：触发矩阵 + 点落选区矩形
src/client/composer/AnnotationPanel.tsx      # 输入框内批注摘要 + 发送动作拦截 + 撤回协议块还原
src/client/composer/useSendIntercept.ts      # 发送手势时把待发批注折进草稿
src/client/composer/useInlineQuotes.ts       # 原生 QuoteNode 与 pending 批注的一对一同步
src/client/composer/inline-quotes.ts         # 宿主引文插入/移除/恢复与 DOM 顺序序列化
src/client/composer/draft-write.ts           # setDraft / detect-span 原地插入的选择边界
src/client/composer/useDraftMarker.ts        # U+200B 对账（只有批注时让发送键保持可用）
src/client/dom/selection.ts        # 选区快照、工具条定位、复制、聚焦输入框
src/client/dom/floating-layer.ts   # 找到对话滚动容器，挂内容坐标的浮层 host（裁剪 + 层带）
src/client/ui/touch.ts             # coarse pointer / visualViewport 探测（触屏底部操作条与抽屉）
src/client/ui/Kbd.tsx              # 提交键的 ⏎ 键帽：React `<Kbd>` + DOM `createKbd()`，触屏由调用方隐藏
src/client/ui/HoverTip.tsx         # 图标态的名称提示（portal 到 body，140ms 从锚点移入）
src/client/dom/tip-placement.ts    # 提示落位：水平居中、贴边内收、上方放不下就翻到下方
src/client/ui/comment-block.ts     # 评论要不要画：三处（批注卡/预览/放入面板）共用一条规则
src/client/ui/summary-heading.ts   # 一条批注时卡片的标题/提示：引文 + 评论，否则退回「N 条批注」
src/client/ui/summary-count.ts     # 计数徽章的入场方向：加了往上升、删了往下落、没变就原地画
src/client/ui/CountBadge.tsx       # 计数图块：CountTile 是纯视图（点阵 / 数字），CountBadge 只订阅设置
src/client/ui/pixel-count.ts       # 5×7 点阵数字：字形表、行程合并、缩放适配（纯几何，无颜色无 DOM）
src/client/ui/loading-dots.ts      # 点阵波浪的两组焦点延迟（纯几何）
src/client/ui/AnnotationCardView.tsx # 摘要卡/悬停列表/预览共用视图与 WAAPI 生命周期
src/client/ui/toast/Toast.tsx      # body 级 Toast 的 React 视图；命令式入口复用同一组件
src/client/ui/toast/state.ts      # 单实例 Toast 状态与重计时序号
src/client/useConfig.ts            # 订阅设置钩子；config.ts 保持无 React 依赖
src/client/model/types.ts          # 模型目录的只读面与选择类型
src/client/model/rank.ts           # 宿主同款有序子序列搜索排序（纯逻辑，可单测）
src/client/model/ModelSelect.tsx   # 宿主 composer 模型位的移植：两级菜单、搜索、键盘、跟随主会话
src/client/model/globalDirectory.ts # 无会话的模型目录：设置页用宿主全局目录喂同一个 ModelSelect
src/client/model/label.ts          # 官方 Flash 的 1017 发布标签判定（宿主 label 子槽位的本地复刻）
src/client/dom/document-overlay.ts # 侧栏文档预览内的非破坏式高亮/角标覆盖层
src/client/dom/message-text.ts     # 消息纯净文本遍历、选区→字符偏移定位
src/client/dom/annotate-text.ts    # 正文 mark（下划线+序号徽章）的注册表与装饰
src/client/dom/badge-layout.ts     # 角标碰撞避让的纯几何（右移两格→向上叠，带边界）
src/client/dom/scrollToAnnotation.ts # 点击批注滚动到正文 mark 并闪烁
src/client/dom/stripSubmissionEcho.ts # 发送回显气泡里剥掉协议块（只改展示）
src/client/dom/decorateAnnotationDirectives.ts # 模型回的 :dsh-annotation{index="N"} 渲染成可点 chip
src/client/dom/chipPreview.ts      # chip 的 hover/focus/click 预览 + 正文 mark 的点击/键盘回看（浮层状态与生命周期）
src/client/dom/chipPreviewDom.ts   # 预览的叶子 DOM：标签/正文、图标按钮、内联两步删除
src/client/dom/preview-anchors.ts  # 预览锚点纯查询：mark/chip 归属消息、摘要卡、flow item、闪烁
src/client/dom/popoverPlacement.ts # 浮层定位（翻转 + 视口夹取）
src/client/dom/comment-placement.ts # 评论泡/提示条的纯几何（上下翻转 + 夹取，可单测）
src/client/dom/composer-host.ts    # composer DOM 约定（[data-composer-card] 等）
src/client/state/annotation-store.ts # 每会话待发批注 + 源 outbound 状态（内存 Map + 持久化钩子 + 跨会话同步/兜底对账）
src/client/state/handoff.ts        # 跨会话记录的纯逻辑：selectionKey、稳定 hash、mark 分组、保留判定
src/client/state/document-store.ts # 文档批注的内存状态、订阅与 mark 同步
src/client/state/document-persistence.ts # 文档批注载荷与独立持久化键的纯逻辑
src/client/state/document-storage.ts # 文档批注的 localStorage 后端
src/client/state/annotation-persistence.ts # 持久化纯逻辑：载荷、保留策略
src/client/state/annotation-storage.ts     # 环境探测（localStorage / 空），不碰 require
src/client/protocol/annotation-protocol.ts # 批注 wire 格式（含 source 定位）
src/client/protocol/quote-protocol.ts      # 旧 > 引用块协议 / U+200B 标记 / 文本工具
src/client/transcript/chat-seat.ts     # 席位拿到 {source,kind}：按 rpcId 或 flow key 解析消息正文（纯逻辑）
src/client/transcript/TranscriptQuoteCard.tsx # 对话记录里的批注摘要块（单个块 + 悬停列表）
src/client/transcript/quote-registry.ts # 用户消息 flow key → 解析后的 quotes（chip 预览取原文/评论）
src/client/transcript/UserBeforeCard.tsx  # 装饰席位上的批注摘要块：解析正文、跳过子会话继承行
src/client/transcript/protocol-rule.ts  # uiConversation.userText 规则：气泡文本剥掉协议块
src/client/ui/icons.tsx               # lucide 图标唯一来源：Shape 存 markup，React 走 LucideIcon、纯 DOM 走 iconMarkup()
src/client/ui/toast.ts                # body 级瞬时提示（归档目标、放入成功、定位失败）
src/client/i18n.ts                   # 语言包清单、复数形式挑选、把 t() 转给宿主 bind 结果；词典在 i18n/<lang>.ts
src/client/i18n/{zh,en,ja,es,fr,de,ru,pt}.ts # 每种语言一份扁平键词典
src/client/useLocale.ts              # 语言变化时重渲染（useSyncExternalStore 挂在 ctx.locale）
src/client/styles.ts                 # 按序拼接四层 CSS、注入 style、导出 cx / A / 类名映射
src/client/styles/tokens.ts          # 第 1 层：产品 token 的 --dsq-* 别名
src/client/styles/atoms.ts           # 第 2 层：形状原子表，规则与类名同源生成
src/client/styles/components/index.ts # 第 3 层拼接入口：按原顺序组合下列子系统
src/client/styles/components/{selection,model,annotations,documents,composer,preview,handoff,toast,a11y,settings}.ts # 组件样式，模块顺序即层叠顺序
src/client/styles/host.ts            # 第 4 层：keyframes、主题翻转与触达宿主 DOM 的规则
src/client/runtime.ts              # 跨 slot 的运行时共享（sessionId、selection 快捷键桥、sideTask、translate、全局模型目录、配置写入器、子代理会话判定）
src/client/context.d.ts            # 客户端 Context 服务的类型补充
scripts/build.mjs                  # host 编译到 lib/index.js、typert 清单到 lib/typert.js、remote 贡献到 lib/remote.js，再跑 client tsdown 构建与 ModuleLoader 包装
tsdown.host.config.ts              # Host 半构建配置（ESM / Node，bundle schemastery）
tsdown.typert.config.ts            # Typert 清单构建配置（bundle zod，避免宿主解析依赖）
tsdown.remote.config.ts            # Host-for-Client 贡献构建配置（ESM / browser，bundle zod）
scripts/sync-desktop.mjs           # 把 lib/ 写进桌面 profile 已安装副本，借宿主热更新（--watch 常驻）
scripts/dev-desktop.mjs            # 拉起 build --watch + sync --watch 两个子进程，任一退出就收摊
scripts/verify-bundle.mjs          # 无头 bundle 校验（EXPECTED 贡献项、配置链路、./remote 可挂载贡献、八种语言词典与占位符守恒、宿主已内置语言包时不重复 addLanguage、包展示元信息与发货清单）
scripts/verify-mirror.mjs          # verify:mirror 入口：真实 React + headless Chrome 跑流式镜像、文档覆盖层、原生引文与回跳契约
scripts/mirror-harness/           # 镜像回归的页面、React 驱动与 Chrome 断言
cordis.patch.yml                   # bundle 加载层（按包名，随 npm 包发布；插入内置官方 sidechat 行 + 重复挂载守卫与本插件行）
dev.patch.example.yml              # 本地 --patch 开发层模板（复制为 gitignored 的 dev.patch.yml）
docs/internals.md                  # 实现说明入口与主题索引
docs/internals/                   # 按主题拆分的实现机制、宿主契约与排错
docs/archive/                      # 历史调查记录（只读存档，结论已并入主题文档）
locale/                            # 插件页展示元信息（en/zh/ja/es/fr/de/ru/pt 的 meta.title / meta.description，宿主不激活插件即可读）
icon.svg                           # 插件页图标（36×36 气泡 + 加号，随 npm 包发布）
lib/                               # 构建产物（gitignore；发布前自动构建，运行时直接读它）
```
