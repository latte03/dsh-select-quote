/**
 * Scroll the conversation to one annotation: its inline mark in the message
 * body first, then a DOM node that still contains the selected text.
 */

import { findAnnotationMark, flashAnnotationMark } from './annotate-text.ts'
import { cleanTextOf, cleanTextRange, overlappingEntries } from './message-text.ts'

export interface AnnotationScrollTarget {
  readonly markId?: string
  readonly messageId?: string
  readonly startOffset?: number
  readonly endOffset?: number
}

/** Scrolls to the mark (or its source text) and reports whether anything was found. */
export function scrollToAnnotation(
  index: number,
  text: string,
  target: AnnotationScrollTarget = {},
): boolean {
  const mark = findAnnotationMark(index, text, target.markId)
  if (mark) {
    flashAnnotationMark(mark)
    return true
  }
  if (target.messageId !== undefined) {
    const item = flowByKey(target.messageId)
    if (item === null) return false
    const located = locateText(item, text, target.startOffset, target.endOffset)
    const anchor = located ?? item
    anchor.scrollIntoView({ block: 'center', behavior: 'smooth' })
    return true
  }
  const byText = findElementByText(text)
  if (byText) {
    byText.scrollIntoView({ block: 'center', behavior: 'smooth' })
    return true
  }
  return false
}

function flowByKey(key: string): HTMLElement | null {
  for (const item of document.querySelectorAll<HTMLElement>('[data-chat-flow-key]')) {
    if (item.dataset.chatFlowKey === key) return item
  }
  return null
}

function sameText(a: string, b: string): boolean {
  return a.replace(/\s+/g, '') === b.replace(/\s+/g, '')
}

function locateText(
  item: HTMLElement,
  text: string,
  startOffset?: number,
  endOffset?: number,
): HTMLElement | null {
  const full = cleanTextOf(item)
  let located = startOffset !== undefined && endOffset !== undefined
    ? cleanTextRange(item, startOffset, endOffset)
    : null
  if (located === null || !sameText(full.slice(located.from, located.to), text)) {
    const needle = text.trim()
    const at = needle.length >= 2 ? full.indexOf(needle) : -1
    located = at < 0 ? null : cleanTextRange(item, at, at + needle.length)
  }
  if (located === null) return null
  const first = overlappingEntries(located.entries, located.from, located.to)[0]
  return first?.entry.node.parentElement ?? null
}

function findElementByText(text: string): HTMLElement | null {
  const needle = text.trim().slice(0, 32)
  if (needle.length < 2) return null
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let best: HTMLElement | null = null
  let bestScore = 0
  while (walker.nextNode()) {
    const node = walker.currentNode
    const value = node.textContent ?? ''
    if (!value.includes(needle)) continue
    const el = node.parentElement
    if (!el || el.closest(
      '[data-dsq-toolbar], [data-dsq-chip-preview], [data-selection-annotation-summary], [data-composer-card], [data-dsq-deco]',
    )) continue
    if (el.closest('[data-chat-flow-key]') === null) continue
    // Prefer the deepest reasonably sized block.
    const score = value.length < 500 ? 2 : 1
    if (score > bestScore) {
      best = el
      bestScore = score
      if (score === 2) break
    }
  }
  return best
}
