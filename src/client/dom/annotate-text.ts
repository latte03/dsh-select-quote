/**
 * Inline annotation marks in message bodies.
 *
 * Every annotation (pending in the composer, or durable in a sent message)
 * resolves to a character range inside its source message. The range is
 * wrapped in a `.dsq_annMark` span — highlight underline plus a circular
 * ordinal badge — and kept in sync with the transcript through a
 * MutationObserver, because React re-renders replace the marked nodes.
 */

import { t } from '../i18n.ts'
import { styles } from '../styles.ts'
import type { SelectionAnnotation } from '../state/annotation-store.ts'
import {
  groupHandoffs,
  type OutboundAnnotation,
} from '../state/handoff.ts'
import {
  BADGE_BOTTOM,
  BADGE_HEIGHT,
  BADGE_MARGIN,
  BADGE_WIDTH,
  placeBadges,
} from './badge-layout.ts'
import { cleanTextOf, cleanTextRange, overlappingEntries } from './message-text.ts'

const MARK_ATTR = 'data-dsq-ann-mark'
const INDEX_ATTR = 'data-dsq-ann-index'
const ROBOT_ATTR = 'data-dsq-ann-robot'
const ARROW_ATTR = 'data-dsq-ann-arrow'
const FLASH_MS = 1500

export interface AnnotationJob {
  /** Stable id of the mark; doubles as the summary item's scroll key. */
  readonly markId: string
  /** `data-chat-flow-key` of the message that owns the annotated text. */
  readonly messageId: string
  /** One-based annotation number shown in the badge; 0 for an arrow mark. */
  readonly index: number
  readonly text: string
  readonly startOffset?: number
  readonly endOffset?: number
  /**
   * `badge` (default) is the ordinal superscript; `arrow` is the single `↗`
   * marker left by a selection sent to another conversation.
   */
  /** obot keeps the ordinal slot but paints a bot glyph (side questions). */
  readonly variant?: 'badge' | 'arrow' | 'robot'
  /** Localized target names for the arrow mark's aria-label. */
  readonly targetLabel?: string
}

const jobs = new Map<string, AnnotationJob>()
let pendingIds = new Set<string>()
let handoffIds = new Set<string>()

function attrValue(value: string): string {
  return value.replace(/["\\]/g, '\\$&')
}

const FLOW_SELECTOR = '[data-chat-flow-key]'

interface FlowLookup {
  readonly all: HTMLElement[]
  readonly byKey: Map<string, HTMLElement>
}

/**
 * One pass over the rendered messages instead of one query per annotation.
 * `querySelectorAll` preserves document order, so the first copy of a key wins,
 * matching the old per-job `querySelector`.
 */
function flowLookup(scope: ParentNode): FlowLookup {
  const all = [...scope.querySelectorAll<HTMLElement>(FLOW_SELECTOR)]
  const byKey = new Map<string, HTMLElement>()
  for (const item of all) {
    const key = item.getAttribute('data-chat-flow-key')
    if (key && !byKey.has(key)) byKey.set(key, item)
  }
  return { all, byKey }
}

function flowKeyOf(item: HTMLElement): string {
  return item.getAttribute('data-chat-flow-key') ?? ''
}

/**
 * An annotation's source may sit in a block nested inside its message (for
 * example a reasoning panel), so a touched flow item answers to its own key
 * and every enclosing message key.
 */
function anchorKeysOf(item: HTMLElement): string[] {
  const keys: string[] = []
  for (let el: Element | null = item; el; el = el.parentElement?.closest(FLOW_SELECTOR) ?? null) {
    const key = el.getAttribute('data-chat-flow-key')
    if (key) keys.push(key)
  }
  return keys
}

/** Items in a partial pass, grouped by flow key; other messages are not touched. */
function groupByFlowKey(items: ReadonlySet<HTMLElement>): Map<string, HTMLElement[]> {
  const grouped = new Map<string, HTMLElement[]>()
  for (const item of items) {
    for (const key of anchorKeysOf(item)) {
      const list = grouped.get(key) ?? []
      list.push(item)
      grouped.set(key, list)
    }
  }
  return grouped
}

/** The flow item that owns a mutated node, if any. */
function ownerFlowItem(node: Node | null): HTMLElement | null {
  if (!node) return null
  if (node instanceof Element) return node.closest<HTMLElement>(FLOW_SELECTOR)
  return node.parentElement?.closest<HTMLElement>(FLOW_SELECTOR) ?? null
}

function affectedFlowItems(records: readonly MutationRecord[]): Set<HTMLElement> {
  const items = new Set<HTMLElement>()
  const addOwner = (node: Node | null): void => {
    const owner = ownerFlowItem(node)
    if (owner?.isConnected) items.add(owner)
  }
  /** An added wrapper can hold several newly rendered messages. */
  const addSubtree = (node: Node): void => {
    const owner = ownerFlowItem(node)
    if (owner) {
      if (owner.isConnected) items.add(owner)
      return
    }
    if (!(node instanceof Element)) return
    for (const nested of node.querySelectorAll<HTMLElement>(FLOW_SELECTOR)) {
      if (nested.isConnected) items.add(nested)
    }
  }
  for (const record of records) {
    // A mutation on a transcript-level container is not evidence that every
    // message below it changed; only the nodes it added can be new content.
    addOwner(record.target)
    if (record.type !== 'childList') continue
    for (const node of record.addedNodes) addSubtree(node)
  }
  return items
}

/**
 * Whitespace-insensitive comparison: `selection.toString()` inserts newlines
 * at block boundaries, while the clean-text concatenation has none, so both
 * sides are compared with all whitespace removed.
 */
function sameText(a: string, b: string): boolean {
  const norm = (value: string): string => value.replace(/\s+/g, '')
  return norm(a) === norm(b)
}

/**
 * The mark's own prose, without the badge glyph.
 *
 * The badge is a child element carrying the ordinal or the arrow, so plain
 * `textContent` returns "…text1" and never equals the annotation text.
 */
function markTextOf(mark: Element): string {
  let text = ''
  for (const node of mark.childNodes) {
    if (node instanceof Text) text += node.data
    else if (node instanceof Element && !node.classList.contains(styles.annBadge)) text += node.textContent ?? ''
  }
  return text
}

/**
 * Already decorated by THIS job. A different job may wrap the same span (a
 * local pending annotation and the outbound arrow of the same selection are
 * separate marks), so the check must be by mark id, not by any mark.
 */
function isMarked(
  pieces: readonly { entry: { node: Text } }[],
  markId: string,
): boolean {
  return pieces.some(
    (piece) =>
      piece.entry.node.parentElement?.closest(`[${MARK_ATTR}="${attrValue(markId)}"]`) != null,
  )
}

function markLabel(index: number): string {
  return t('mark.previewAria', { index })
}

/** The badge fragment is the keyboard entry into that annotation's preview. */
function makeBadgeInteractive(mark: HTMLElement, index: number): void {
  mark.tabIndex = 0
  mark.setAttribute('role', 'button')
  mark.setAttribute('aria-haspopup', 'dialog')
  const label = markLabel(index)
  if (mark.getAttribute('aria-label') !== label) mark.setAttribute('aria-label', label)
}

/** The arrow badge opens the outbound preview (targets, status, removal). */
function makeArrowInteractive(mark: HTMLElement, targetLabel?: string): void {
  mark.tabIndex = 0
  mark.setAttribute('role', 'button')
  mark.setAttribute('aria-haspopup', 'dialog')
  const label = t('handoff.markAria', { target: targetLabel ?? '' })
  if (mark.getAttribute('aria-label') !== label) mark.setAttribute('aria-label', label)
}

/**
 * Attach the badge element to the mark's last fragment.
 *
 * Called **after** the mark is in the document: `Range.surroundContents()`
 * clears the new parent's children before moving the range into it, so a badge
 * appended beforehand is silently dropped.
 */
function attachBadge(mark: HTMLSpanElement, job: AnnotationJob): void {
  const badge = document.createElement('i')
  badge.className = styles.annBadge
  badge.setAttribute('aria-hidden', 'true')
  if (job.variant === 'arrow') {
    badge.setAttribute(ARROW_ATTR, 'true')
    badge.textContent = '↗'
  } else if (job.variant === 'robot') {
    badge.setAttribute(ROBOT_ATTR, 'true')
  } else {
    badge.textContent = String(job.index)
  }
  mark.append(badge)
}

function createMark(job: AnnotationJob, withIndex: boolean): HTMLSpanElement {
  const mark = document.createElement('span')
  mark.className = styles.annMark
  mark.setAttribute(MARK_ATTR, job.markId)
  if (job.variant === 'arrow') {
    // Every fragment identifies the same mark; the badge rides the last one.
    if (withIndex) {
      mark.setAttribute(ARROW_ATTR, 'true')
      makeArrowInteractive(mark, job.targetLabel)
    }
    return mark
  }
  // Only the last fragment carries the ordinal, so the corner badge shows once.
  if (withIndex) {
    mark.setAttribute(INDEX_ATTR, String(job.index))
    makeBadgeInteractive(mark, job.index)
  }
  return mark
}

/**
 * Wrap `[from, to)` in marks. Each text-node fragment becomes its own span so
 * selections that cross inline elements or paragraph boundaries never reorder
 * the DOM; fragments of one annotation share the mark id, and the ordinal
 * badge rides on the final fragment (end of the annotation).
 *
 * `surroundContents` is load-bearing: `extractContents()` leaves the text
 * before **and after** the range in the same node, so inserting the mark at
 * `node.nextSibling` (the old implementation) appended every partial selection
 * to the end of its parent — a selection starting at offset 0, such as the
 * sentence after a colon, visibly jumped to the paragraph's end.
 */
function wrapRange(item: HTMLElement, job: AnnotationJob, from: number, to: number): boolean {
  const located = cleanTextRange(item, from, to)
  if (!located) return false
  const pieces = overlappingEntries(located.entries, located.from, located.to)
  if (pieces.length === 0) return false

  let wrapped = false
  pieces.forEach((piece, i) => {
    const node = piece.entry.node
    if (!node.parentElement) return
    const range = document.createRange()
    range.setStart(node, piece.start - piece.entry.start)
    range.setEnd(node, piece.end - piece.entry.start)
    const last = i === pieces.length - 1
    const mark = createMark(job, last)
    range.surroundContents(mark)
    if (last) attachBadge(mark, job)
    wrapped = true
  })
  return wrapped
}

function decorateAtOffsets(item: HTMLElement, job: AnnotationJob): boolean {
  if (job.startOffset === undefined || job.endOffset === undefined) return false
  const located = cleanTextRange(item, job.startOffset, job.endOffset)
  if (!located) return false
  if (!sameText(cleanTextOf(item).slice(located.from, located.to), job.text)) return false
  const pieces = overlappingEntries(located.entries, located.from, located.to)
  if (pieces.length === 0 || isMarked(pieces, job.markId)) return false
  return wrapRange(item, job, located.from, located.to)
}

function decorateBySearch(item: HTMLElement, job: AnnotationJob): boolean {
  const full = cleanTextOf(item)
  const needle = job.text.trim()
  if (needle.length < 2) return false
  // Second pattern tolerates block boundaries: selection text carries newlines
  // the DOM concatenation does not, so words may adjoin with zero whitespace.
  // It must be a real RegExp — `indexOf` would search for the literal "\s*".
  const patterns = [
    new RegExp(escapeRegExp(needle), 'g'),
    new RegExp(needle.split(/\s+/).map(escapeRegExp).join('\\s*'), 'g'),
  ]
  for (const pattern of patterns) {
    for (const match of full.matchAll(pattern)) {
      const at = match.index ?? 0
      const length = match[0].length
      if (length === 0) continue
      const located = cleanTextRange(item, at, at + length)
      if (located) {
        const pieces = overlappingEntries(located.entries, located.from, located.to)
        if (
          pieces.length > 0 &&
          !isMarked(pieces, job.markId) &&
          wrapRange(item, job, located.from, located.to)
        ) {
          return true
        }
      }
    }
  }
  return false
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function decorateJob(item: HTMLElement, job: AnnotationJob): boolean {
  if (decorateAtOffsets(item, job)) return true
  return decorateBySearch(item, job)
}

/**
 * Existing marks are kept, but their ordinal is owned by the job: removing an
 * earlier annotation renumbers the rest without re-wrapping the text. Only the
 * final fragment carries the badge.
 */
function refreshMarkIndex(item: HTMLElement, job: AnnotationJob): boolean {
  const marks = Array.from(
    item.querySelectorAll<HTMLElement>(`[${MARK_ATTR}="${attrValue(job.markId)}"]`),
  )
  if (marks.length === 0) return false
  const last = marks[marks.length - 1]
  if (job.variant === 'arrow') {
    if (!last.hasAttribute(ARROW_ATTR)) last.setAttribute(ARROW_ATTR, 'true')
    makeArrowInteractive(last, job.targetLabel)
    return true
  }
  const next = String(job.index)
  if (last.getAttribute(INDEX_ATTR) !== next) last.setAttribute(INDEX_ATTR, next)
  makeBadgeInteractive(last, job.index)
  return true
}

/** Refresh the localized labels after a language switch (marks survive renders). */
export function refreshAnnotationMarkLabels(): void {
  if (typeof document === 'undefined') return
  for (const mark of document.querySelectorAll<HTMLElement>(`[${INDEX_ATTR}]`)) {
    const index = Number(mark.getAttribute(INDEX_ATTR) ?? 0)
    if (index > 0) makeBadgeInteractive(mark, index)
  }
  for (const mark of document.querySelectorAll<HTMLElement>(`[${ARROW_ATTR}]`)) {
    const markId = mark.getAttribute(MARK_ATTR) ?? ''
    makeArrowInteractive(mark, jobs.get(markId)?.targetLabel)
  }
}

/**
 * Resolve overlapping ordinal badges. Two annotations can end at the same
 * offset (nested ranges), which puts their pseudo-element badges on the same
 * pixel; nearby ends can also touch. Measure every last fragment, then write
 * the offset back as variables inherited by `::after`. The badge's transform
 * never participates in text layout. Collisions are resolved inside each
 * message block, and a stack may not climb into the message above.
 */
/** The badge element of one mark, when it has one. */
function badgeOf(mark: HTMLElement): HTMLElement | null {
  return mark.querySelector<HTMLElement>(`.${styles.annBadge}`)
}

/**
 * Position one badge at the end of its mark's **last line fragment**.
 *
 * `left: 100%` cannot do this: a mark that wraps is one inline box spanning
 * several lines, and the percentage resolves against a width that has nothing
 * to do with where the text actually ends (measured: a 678px-wide two-line mark
 * resolved to `left: 0`, another 91px-wide one to `left: 90.88px`). So the
 * badge is a real element placed in pixels: measure the last client rect of a
 * range over the mark's text, then convert it into the mark's own coordinate
 * space.
 */
function placeBadge(mark: HTMLElement, badge: HTMLElement): { dx: number; dy: number } | null {
  const text = mark.firstChild
  if (!(text instanceof Text) || text.length === 0) return null
  const range = document.createRange()
  range.setStart(text, 0)
  range.setEnd(text, text.length)
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 || rect.height > 0)
  const last = rects[rects.length - 1]
  if (last === undefined) return null
  // The badge's absolute origin inside an inline box is NOT the mark's own left
  // edge: for an inline that wraps, Chrome derives it from the line boxes and
  // it can sit hundreds of pixels to the right (measured: mark at x=325, badge
  // at left:0 painted at x=653). So the origin is measured, not assumed.
  badge.style.left = '0px'
  badge.style.top = '0px'
  badge.style.transform = 'none'
  const origin = badge.getBoundingClientRect()
  if (origin.width === 0 && origin.height === 0) return null
  const height = origin.height || BADGE_HEIGHT
  const dx = last.right + BADGE_MARGIN - origin.left
  const dy = last.bottom - height - BADGE_BOTTOM - origin.top
  badge.style.transform = `translate(${dx}px, ${dy}px)`
  return { dx, dy }
}

function layoutBadges(scope: ParentNode): void {
  const marks = Array.from(
    scope.querySelectorAll<HTMLElement>(`[${INDEX_ATTR}], [${ARROW_ATTR}]`),
  )
  const badges = new Map<HTMLElement, HTMLElement>()
  const bases = new WeakMap<HTMLElement, { dx: number; dy: number }>()
  for (const mark of marks) {
    const badge = badgeOf(mark)
    if (badge === null) continue
    badges.set(mark, badge)
    const base = placeBadge(mark, badge)
    if (base !== null) bases.set(badge, base)
  }
  if (marks.length < 2) return
  const scroller = marks[0]?.closest('[data-conversation-scroll]')
  const scrollerRect = scroller instanceof Element ? scroller.getBoundingClientRect() : null
  const rightEdge =
    scrollerRect && scrollerRect.width > 0
      ? scrollerRect.right
      : document.documentElement.clientWidth
  const scrollerTop = scrollerRect && scrollerRect.height > 0 ? scrollerRect.top : 0

  // Badges only compete inside the block that holds their text: a stack never
  // climbs out of its message into the one above, so messages stay independent.
  const groups = new Map<Element | null, HTMLElement[]>()
  for (const mark of marks) {
    const owner = mark.closest(FLOW_SELECTOR)
    const group = groups.get(owner)
    if (group) group.push(mark)
    else groups.set(owner, [mark])
  }
  for (const [owner, group] of groups) {
    if (group.length < 2) continue
    const ownerRect = owner?.getBoundingClientRect()
    const topEdge =
      Math.max(scrollerTop, ownerRect && ownerRect.height > 0 ? ownerRect.top : scrollerTop) + 4
    const anchors = group
      .map((mark) => {
        const badge = badges.get(mark)
        if (badge === undefined) return null
        const rect = badge.getBoundingClientRect()
        return {
          badge,
          index: Number(mark.getAttribute(INDEX_ATTR) ?? 0),
          x: rect.left,
          y: rect.top,
          width: rect.width || BADGE_WIDTH,
          height: rect.height || BADGE_HEIGHT,
          visible: rect.width > 0 && rect.height > 0,
        }
      })
      .filter((anchor): anchor is NonNullable<typeof anchor> => anchor !== null && anchor.visible)
      .sort((a, b) => a.index - b.index)
    if (anchors.length < 2) continue
    const offsets = placeBadges(anchors, { right: rightEdge - 4, top: topEdge })
    anchors.forEach((anchor, i) => {
      const { dx, dy } = offsets[i]
      // Collisions add to the resting offset; the badge keeps its base position.
      const base = bases.get(anchor.badge)
      if (base === undefined) return
      anchor.badge.style.transform = `translate(${base.dx + dx}px, ${base.dy + dy}px)`
    })
  }
}

/** True when this message row is rendered inside the right sidebar's session pane. */
function insideSidePane(node: Element): boolean {
  return node.closest('[data-sidebar-right-session]') !== null
}

/**
 * Apply registered jobs. With `only`, touch just those rendered messages — the
 * mutation-driven path — instead of resolving and scanning every message for
 * every job. Badge collisions live inside one message's text flow, so both
 * paths resolve them per message.
 */
export function applyAnnotationMarks(
  root?: ParentNode,
  only?: ReadonlySet<HTMLElement>,
): void {
  if (jobs.size === 0) return
  const scope = root ?? (typeof document === 'undefined' ? undefined : document.body)
  if (!scope) return
  const lookup = only ? null : flowLookup(scope)
  const onlyByKey = only ? groupByFlowKey(only) : null
  const onlyItems = only ? [...only].filter((item) => flowKeyOf(item) !== '') : []

  for (const job of [...jobs.values()]) {
    const items = only
      ? job.messageId === ''
        ? onlyItems
        : (onlyByKey?.get(job.messageId) ?? [])
      : job.messageId === ''
        ? (lookup?.all ?? [])
        : [lookup?.byKey.get(job.messageId)].filter(
            (item): item is HTMLElement => item !== undefined,
          )
    let decorated = false
    for (const item of items) {
      // A forked child copies the parent's messages verbatim — same
      // `data-chat-flow-key`, same text — so a job registered by the parent
      // card would decorate the copy too. Inside a side pane only the job that
      // belongs there (the bot-marked side question) may paint.
      if (job.variant !== 'robot' && insideSidePane(item)) continue
      // Refresh every rendered copy that already carries the mark, including
      // copies after the first one that owns the decoration.
      if (refreshMarkIndex(item, job)) {
        decorated = true
        continue
      }
      if (decorated) continue
      // Cheap pre-filter for locator-less jobs, which scan every message.
      if (job.messageId === '' && !item.textContent?.includes(job.text.trim().slice(0, 16))) {
        continue
      }
      if (decorateJob(item, job)) decorated = true
    }
  }

  if (!only) {
    layoutBadges(scope)
    // Decoration runs before the browser has finished laying the message out
    // (fonts, images, wrapping), so a badge measured here can be positioned
    // against a stale line box. One frame later the geometry is final.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => layoutBadges(scope))
    }
    return
  }
  for (const item of only) {
    if (item.isConnected) layoutBadges(item)
  }
}

/** Re-place every badge; call after any layout change that moves text. */
export function relayoutAnnotationMarks(root?: ParentNode): void {
  if (typeof document === 'undefined') return
  layoutBadges(root ?? document.body)
}

/** Insert or refresh jobs; identical jobs are no-ops. */
export function upsertAnnotationJobs(next: readonly AnnotationJob[]): void {
  let changed = false
  for (const job of next) {
    const prev = jobs.get(job.markId)
    if (
      prev &&
      prev.messageId === job.messageId &&
      prev.index === job.index &&
      prev.text === job.text &&
      prev.startOffset === job.startOffset &&
      prev.endOffset === job.endOffset &&
      prev.variant === job.variant &&
      prev.targetLabel === job.targetLabel
    ) {
      continue
    }
    jobs.set(job.markId, job)
    changed = true
  }
  if (changed) applyAnnotationMarks()
}

function unwrapMarks(markId: string): void {
  const marks = document.querySelectorAll(`[${MARK_ATTR}="${attrValue(markId)}"]`)
  for (const mark of marks) {
    const parent = mark.parentNode
    if (!parent) continue
    // The ordinal badge is a real element inside the mark (not a pseudo
    // element), so unwrapping children would leave it floating in the
    // paragraph with no highlight to anchor it.
    for (const badge of mark.querySelectorAll(`.${styles.annBadge}`)) badge.remove()
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark)
    parent.removeChild(mark)
    parent.normalize()
  }
}

/** Drop jobs and unwrap their marks (annotation removed). */
export function dropAnnotationJobs(ids: readonly string[]): void {
  let changed = false
  for (const id of ids) {
    if (jobs.delete(id)) {
      unwrapMarks(id)
      changed = true
    }
  }
  if (changed) applyAnnotationMarks()
}

/**
 * Diff the pending store into jobs; call on every annotation-store change.
 *
 * Items with `origin` were selected in another conversation: their offsets do
 * not resolve here, so they must not draw a body mark in this transcript. They
 * still occupy their ordinal in the summary list, which is why the index is
 * the full-list position.
 */
export function syncPendingAnnotationJobs(annotations: readonly SelectionAnnotation[]): void {
  const next = new Set(annotations.filter((item) => item.origin === undefined).map((item) => item.id))
  const removed = [...pendingIds].filter((id) => !next.has(id))
  pendingIds = next
  if (removed.length > 0) dropAnnotationJobs(removed)
  upsertAnnotationJobs(
    annotations
      .map((item, i) => ({ item, index: i + 1 }))
      .filter(({ item }) => item.origin === undefined)
      .map(({ item, index }) => ({
        markId: item.id,
        messageId: item.sources[0]?.messageId ?? '',
        index,
        text: item.text,
        startOffset: item.sources[0]?.startOffset,
        endOffset: item.sources[0]?.endOffset,
      })),
  )
}

/**
 * Diff source-side handoff records into arrow marks. One job per selection key,
 * so sending the same passage to several conversations leaves one `↗` and
 * deleting one destination never re-wraps the text.
 */
export function syncHandoffMarks(records: readonly OutboundAnnotation[]): void {
  const groups = groupHandoffs(records)
  const next = new Set(groups.map((group) => group.markId))
  const removed = [...handoffIds].filter((id) => !next.has(id))
  handoffIds = next
  if (removed.length > 0) dropAnnotationJobs(removed)
  upsertAnnotationJobs(
    groups.map((group) => ({
      markId: group.markId,
      messageId: group.messageId,
      index: 0,
      variant: 'arrow' as const,
      text: group.text,
      startOffset: group.startOffset,
      endOffset: group.endOffset,
      targetLabel: group.records
        .map((record) => record.destination.title.trim())
        .filter((title, index, all) => title !== '' && all.indexOf(title) === index)
        .join(', '),
    })),
  )
}

/**
 * Observe the transcript and re-apply marks after re-renders. Mutations are
 * narrowed to the flow items that actually changed; streaming a reply no
 * longer walks every annotation in the conversation on each frame. Resizes
 * still force a full pass because line wrapping moves every badge anchor.
 */
export function watchAnnotationMarks(root?: ParentNode): () => void {
  const el = root ?? (typeof document === 'undefined' ? undefined : document.body)
  if (!el || typeof MutationObserver === 'undefined') return () => {}
  applyAnnotationMarks(el)
  let frame = 0
  let pending = new Set<HTMLElement>()
  let needsFull = false
  const run = (): void => {
    frame = 0
    const only = pending
    const full = needsFull
    pending = new Set()
    needsFull = false
    if (full) applyAnnotationMarks(el)
    else if (only.size > 0) applyAnnotationMarks(el, only)
  }
  const schedule = (records?: readonly MutationRecord[]): void => {
    // Nothing to maintain until a job exists; upsert applies synchronously.
    if (jobs.size === 0) {
      pending.clear()
      needsFull = false
      return
    }
    if (records) {
      for (const item of affectedFlowItems(records)) pending.add(item)
    }
    if (frame === 0) frame = window.requestAnimationFrame(run)
  }
  const observer = new MutationObserver((records) => schedule(records))
  observer.observe(el, { childList: true, subtree: true })
  // Line wrapping changes without a relevant mutation when the window or a
  // side panel resizes; both can move the anchors under the badges.
  const onResize = (): void => {
    needsFull = true
    schedule()
  }
  window.addEventListener('resize', onResize)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', onResize)
    if (frame !== 0) window.cancelAnimationFrame(frame)
  }
}

/** Mark element of one registered job (pending item or outbound arrow). */
export function findMark(markId: string): HTMLElement | null {
  const mark = document.querySelector(`[${MARK_ATTR}="${attrValue(markId)}"]`)
  return mark instanceof HTMLElement ? mark : null
}

/** Mark for an annotation number, optionally restricted to `markId`. */
export function findAnnotationMark(
  index: number,
  text?: string,
  markId?: string,
): HTMLElement | null {
  if (markId) {
    const direct = document.querySelector(`[${MARK_ATTR}="${attrValue(markId)}"]`)
    return direct instanceof HTMLElement ? direct : null
  }
  const marks = [...document.querySelectorAll(`[${INDEX_ATTR}="${index}"]`)].filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  )
  if (marks.length === 0) return null
  if (text) {
    const hit = marks.find((mark) => sameText(markTextOf(mark), text))
    if (hit) return hit
  }
  return marks[0]
}

/**
 * Mark for an annotation number that sits at or before `anchor` in the
 * transcript — the annotation belongs to the user turn preceding the reply
 * that references it.
 */
export function findAnnotationMarkBefore(index: number, anchor: HTMLElement): HTMLElement | null {
  const marks = [...document.querySelectorAll(`[${INDEX_ATTR}="${index}"]`)].filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  )
  if (marks.length === 0) return null
  const before = marks.filter((mark) => {
    if (mark === anchor) return true
    return (mark.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  })
  return before[before.length - 1] ?? marks[0]
}

/** Scroll a mark into view and flash it. */
export function flashAnnotationMark(mark: HTMLElement): void {
  mark.scrollIntoView({ block: 'center', behavior: 'smooth' })
  mark.classList.add(styles.annMarkFlash)
  window.setTimeout(() => mark.classList.remove(styles.annMarkFlash), FLASH_MS)
}
