import { quoteBlockOf } from '../protocol/annotation-protocol.ts'

export interface InlineQuoteActions {
  insertQuote?(text: string): boolean
  captureInsertion?(): { start: number; end: number; draftRev: number }
  insertText?(text: string, span: { start: number; end: number; draftRev: number }): boolean
}

const QUOTE_SELECTOR = '[data-composer-quote]'
const ID_ATTRIBUTE = 'data-dsq-inline-quote'
const REMOVING_ATTRIBUTE = 'data-dsq-inline-removing'

export function inlineQuoteNodes(card: HTMLElement): HTMLElement[] {
  return Array.from(card.querySelectorAll<HTMLElement>(QUOTE_SELECTOR))
}

type InlineDraftPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'quote'; readonly text: string }

/**
 * Read the live Lexical DOM in document order, keeping every quote as its own
 * block. Unlike the Host's plain draft string, this distinguishes an official
 * QuoteNode from our tagged one even when their text is identical.
 */
export function readInlineQuoteDraft(card: HTMLElement): string | null {
  const editor = card.querySelector<HTMLElement>('[data-composer-input], [contenteditable="true"]')
  if (editor === null) return null
  const parts: InlineDraftPart[] = []
  let text = ''
  const flushText = (): void => {
    const value = text.replace(/\r\n?/gu, '\n').trim()
    if (value !== '') parts.push({ kind: 'text', text: value })
    text = ''
  }
  const walk = (node: Node): void => {
    if (node instanceof HTMLElement && node.matches(QUOTE_SELECTOR)) {
      flushText()
      parts.push({
        kind: 'quote',
        text: node.querySelector('[data-quote-preview-text]')?.textContent ?? '',
      })
      return
    }
    if (node instanceof Text) {
      text += node.nodeValue ?? ''
      return
    }
    if (node instanceof HTMLElement && node.tagName === 'BR') {
      text += '\n'
      return
    }
    const block = node instanceof HTMLElement && node !== editor && /^(P|DIV)$/u.test(node.tagName)
    if (block) text += '\n'
    for (const child of node.childNodes) walk(child)
    if (block) text += '\n'
  }
  walk(editor)
  flushText()
  return parts.map((part) => part.kind === 'quote' ? quoteBlockOf(part.text) : part.text).join('\n\n')
}

export function tagInlineQuote(node: HTMLElement, id: string): void {
  node.setAttribute(ID_ATTRIBUTE, id)
  node.tabIndex = 0
}

/** Remove a quote the Host restored as plain Markdown before reinserting its node. */
export async function removeRestoredQuoteText(
  card: HTMLElement,
  actions: InlineQuoteActions,
  text: string,
): Promise<boolean> {
  const capture = actions.captureInsertion
  const insert = actions.insertText
  if (typeof capture !== 'function' || typeof insert !== 'function') return false
  const formatted = text.replace(/\r\n?/gu, '\n').split('\n').map((line) => `> ${line}`).join('\n')
  const editor = card.querySelector<HTMLElement>('[contenteditable="true"]')
  if (editor === null) return false
  const walker = editor.ownerDocument.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    if (!(node instanceof Text) || node.parentElement?.closest(QUOTE_SELECTOR) !== null) continue
    const at = (node.nodeValue ?? '').indexOf(formatted)
    if (at < 0) continue
    const range = editor.ownerDocument.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + formatted.length)
    const selection = editor.ownerDocument.defaultView?.getSelection()
    if (selection === undefined || selection === null) return false
    selection.removeAllRanges()
    selection.addRange(range)
    editor.ownerDocument.dispatchEvent(new Event('selectionchange'))
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    const span = capture.call(actions)
    if (span.end - span.start !== formatted.length) return false
    const applied = insert.call(actions, '', span)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    return applied
  }
  return false
}

/** Insert through the Host and resolve only after Lexical commits the new node. */
export function insertInlineQuote(
  card: HTMLElement,
  actions: InlineQuoteActions,
  text: string,
): Promise<HTMLElement | null> {
  if (typeof actions.insertQuote !== 'function') return Promise.resolve(null)
  const insert = actions.insertQuote.bind(actions)
  const before = new Set(inlineQuoteNodes(card))
  return new Promise((resolve) => {
    let settled = false
    const finish = (node: HTMLElement | null): void => {
      if (settled) return
      settled = true
      observer.disconnect()
      window.clearTimeout(timer)
      resolve(node)
    }
    const findAdded = (): HTMLElement | null =>
      inlineQuoteNodes(card).find((node) => !before.has(node)) ?? null
    const observer = new MutationObserver(() => finish(findAdded()))
    observer.observe(card, { childList: true, subtree: true })
    const timer = window.setTimeout(() => finish(findAdded()), 1000)
    try {
      if (insert(text) !== true) finish(null)
    } catch {
      finish(null)
    }
  })
}

/** Use the Host's own remove control so Lexical stays the source of truth. */
export function removeInlineQuote(node: HTMLElement): boolean {
  if (node.hasAttribute(REMOVING_ATTRIBUTE)) return false
  const control =
    node.querySelector<HTMLElement>('button[data-removable], button') ??
    node.querySelector<HTMLElement>('[data-removable]')
  if (control === null) return false
  node.setAttribute(REMOVING_ATTRIBUTE, 'true')
  control.click()
  window.setTimeout(() => node.removeAttribute(REMOVING_ATTRIBUTE), 0)
  return true
}

/** Report user/deleted quote nodes, ignoring mode-switch removals and DOM moves. */
export function watchInlineQuotes(
  card: HTMLElement,
  onRemove: (id: string) => void,
): () => void {
  let known = new Set(inlineQuoteNodes(card))
  const observer = new MutationObserver(() => {
    if (!card.isConnected) return
    const current = new Set(inlineQuoteNodes(card))
    for (const node of known) {
      if (current.has(node) && node.isConnected) continue
      if (node.hasAttribute(REMOVING_ATTRIBUTE)) continue
      const id = node.getAttribute(ID_ATTRIBUTE)
      if (id !== null) onRemove(id)
    }
    known = current
  })
  observer.observe(card, { childList: true, subtree: true })
  return () => observer.disconnect()
}
