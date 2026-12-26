# dsh-select-quote · [简体中文](README.md)

A [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/guide/quickstart) client plugin: selection annotations and quotes, in-place translation, and sidebar questions on top of the official experimental sidechat plugin bundled with this package. The selected text and your comment ride along with the next message; the text keeps its highlight and ordinal mark for jumping back.

[![DSH Open Plugins](https://img.shields.io/endpoint?url=https%3A%2F%2Fdshopen.org%2Fbadge%2Fdsh-select-quote.json)](https://dshopen.org/zh/plugins/dsh-select-quote/)
[![awesome-dsh-plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com/)
[![npm monthly downloads](https://img.shields.io/npm/dm/dsh-select-quote)](https://www.npmjs.com/package/dsh-select-quote)
[![DSH](https://img.shields.io/badge/DSH-%3E%3D0.4.0--alpha.2-blue)](package.json)

![dsh-select-quote](https://raw.githubusercontent.com/latte03/dsh-select-quote/main/assets/hero.png)

## Features

- **Selection toolbar**: select text in the conversation or in a Sidebar file preview to get **Open link / Copy / Translate / Annotate / Ask in sidebar**, depending on the selection and settings; file previews do not offer **Ask in sidebar**. In the conversation the buttons ride inside the host's own quote pill by default instead of raising a second bar
- **File-preview traces**: annotations in PDF, Word (`.docx`, through the host Office preview), plain text, source code and Markdown leave a highlight and ordinal badge on the source. Click to read the comment; reopening the same file restores the trace. Highlights stay on this machine and never rewrite the file
- **In-place translation**: streams next to the selection; the target follows the UI language by default, switching to English when the selection is already in that language, and the result copies in one click, with per-session cache reuse. Pin the popover from its top-right corner to turn it into a draggable, always-available translation window: the stream keeps running, the window position and pin state are remembered locally, and new selection translations update that window in place; closing it returns the next translation to the transient popover. Touch keeps the bottom sheet
- **Annotate and send**: **Annotate this conversation** is the main button, its chevron sends the passage elsewhere; the source keeps an arrow mark and the target shows "From: <session>". The target can jump back to the source passage, and the source arrow can open the target conversation
- **Marks and summary**: annotated text keeps a tint and an ordinal mark; the card above the composer edits, deletes, or jumps back, and clears on send. A lone annotation shows its quote and comment on the card itself; two or more are counted as "N annotations". Settings can switch to the host's native quote appearance, which inserts each annotation as a separate quote into the composer body; hover or focus still opens view, edit, and delete controls
- **Send annotations alone**: with annotations pending you can send on an empty composer, without adding any typed text
- **Sidebar questions**: open an official side conversation around one passage in a single click — **Ask in sidebar** forks the official sidechat child, quotes the selected text into its composer draft and opens the right-Sidebar tab, so you keep typing, pick a model and send there without interrupting the main conversation; this plugin draws the selection entry with the same flow as the official selection secondary button, while the fork, draft quote, tab, title, source-session panel and unused cleanup go through the official experimental Side conversation plugin bundled with this package (`@deepseek-ai/dsh-client-ui-sidechat` 0.4.0-alpha.2) and the public composer draft API; if the profile already enables the official sidechat bundle separately, the bundled row is skipped so it does not mount twice
- **Eight UI languages**: 简体中文 / English / 日本語 / Español / Français / Deutsch / Русский / Português

## Usage

**Install**: `dsh plugin --profile web add dsh-select-quote`, then `dsh --profile web`. On the desktop build, enter the package name inside the app and restart.

**Annotate**: click **Annotate** on a selection and it is saved at once; `Enter` or `⌘/Ctrl + Enter` submits, `Shift + Enter` adds a line. Click the annotation card to edit or jump back. In the chevron panel, **Send** keeps you here and **Send and open** goes to the target. With annotations pending, the composer may stay empty and the message still sends.

**Settings**: plugin page → `dsh-select-quote`; the settings sit behind four tabs (Entry / Buttons / Translation / Shortcuts), each row explains itself, and the last tab you opened is remembered. **Annotation appearance** in the Buttons tab switches between the summary card and the host's native quote style. **Keep at least one button on** — with every switch off the toolbar is empty, so the last switch refuses to turn off and says why.

**Shortcuts** are listed in mechanism 15 of [`docs/internals/selection-and-documents.md`](docs/internals/selection-and-documents.md) (the in-app Settings → Shortcuts shows the keys actually in effect); **limitations** live in [`docs/limitations.md`](docs/limitations.md); the entry point for development commands and internal conventions is [`docs/internals.md`](docs/internals.md).

## License

[MIT](LICENSE) © 2026 agan · thanks to [@imallakov](https://github.com/imallakov) (multilingual support and cross-platform builds), [@Ladersbt](https://github.com/Ladersbt), [@EliteOtaku](https://github.com/EliteOtaku).
