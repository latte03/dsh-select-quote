import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { placePopover } from '../dom/popoverPlacement.ts'
import { popoverEnter } from '../selection/popover-keys.ts'
import { A, cx, styles } from '../styles.ts'
import { LucideIcon } from './icons.tsx'
import { Kbd } from './Kbd.tsx'
import { commentBlockOf } from './comment-block.ts'
import { CountBadge } from './CountBadge.tsx'
import { countDirection, type CountDirection } from './summary-count.ts'
import { summaryHeadingOf } from './summary-heading.ts'
import { t } from '../i18n.ts'
import { useLocale } from '../useLocale.ts'
import { useCoarsePointer } from './touch.ts'
import type { DocumentSource } from '../protocol/annotation-protocol.ts'

export interface AnnotationSummaryItem {
  readonly id?: string
  readonly title: string
  readonly text: string
  readonly comment?: string
  /** File preview locator when the selection came from the right Sidebar. */
  readonly document?: DocumentSource
  /** Present when this pending item was selected in another conversation. */
  readonly origin?: {
    readonly sessionId: string
    readonly title: string
    readonly archived: boolean
    /** Source outbound record id; the jump derives its arrow mark from it. */
    readonly handoffId?: string
  }
}

export interface AnnotationSummaryProps {
  readonly count: number
  readonly items: readonly AnnotationSummaryItem[]
  readonly onRemoveAll?: () => void
  readonly onItemSelect?: (index: number, item: AnnotationSummaryItem) => void
  /** Composer only: remove one pending annotation. */
  readonly onItemRemove?: (index: number, item: AnnotationSummaryItem) => void
  /** Composer only: persist one pending annotation's new comment. */
  readonly onItemEdit?: (index: number, item: AnnotationSummaryItem, comment: string) => void
  /** Composer only: open the source conversation of a cross-session item. */
  readonly onItemOrigin?: (index: number, item: AnnotationSummaryItem) => void
  /** The turn is being answered right now; only the transcript passes this. */
  readonly running?: boolean
}

/** Short grace for crossing the 12px bridge; the exit starts right after it. */
const CLOSE_DELAY = 40
/** After a viewport change, wait this long before position-checking the pointer. */
const SETTLE_DELAY = 600
/** Transparent strip on the facing side; the pointer crosses it in transit. */
const BRIDGE = 12
/**
 * Entrance length for the hover panel.
 *
 * Same treatment as the preview card: the surface (which carries the material
 * layer) moves as one, the content fades. Driven from here rather than the
 * stylesheet because the panel is portaled and measured before it is shown.
 */
const PANEL_ENTER_MS = 300
/** Matches the leaving animation below; the panel unmounts after it finishes. */
const EXIT_MS = 180

/**
 * The card's comment pair: label plus text, or nothing at all.
 *
 * Split out of the item list so the rule has one owner and one render site that
 * a test can reach without a DOM — the hover panel only mounts on pointer in,
 * so the list itself cannot be rendered to a string.
 */
export function SummaryComment({ comment }: { comment?: string }): ReactNode {
  const block = commentBlockOf(comment)
  if (block === null) return null
  return (
    <>
      <div className={styles.summaryItemLabel}>{t('summary.userComment')}</div>
      <div className={styles.summaryItemText}>{block.text}</div>
    </>
  )
}

/** Stable edit target: item id, with an index fallback for id-less callers. */
function editKeyOf(item: AnnotationSummaryItem | undefined, index: number): string {
  return item?.id ?? `index:${index}`
}

function documentLabelOf(document: DocumentSource | undefined): string {
  if (document === undefined) return ''
  const parts: string[] = []
  if (document.name) parts.push(document.name)
  if (document.page !== undefined) parts.push(`p. ${document.page}`)
  if (document.line !== undefined) parts.push(`L ${document.line}`)
  return parts.join(' · ')
}

/**
 * Qoder-style summary with a placement-aware hover list.
 *
 * The hover panel is portaled to <body>: the transcript wraps messages in
 * `contain: layout` surfaces, which become the containing block for
 * `position: fixed` descendants — a fixed panel inside them lands off-screen.
 * Open/close is React state; the pointer may sit on either the summary or the
 * portaled panel, so leaving one schedules a delayed close that entering the
 * other cancels. Comment editing happens inline in the list — the panel stays
 * put and auto-close is suppressed while an edit is open.
 */
export function AnnotationSummary({
  count,
  items,
  onRemoveAll,
  onItemSelect,
  onItemRemove,
  onItemEdit,
  onItemOrigin,
  running = false,
}: AnnotationSummaryProps): ReactNode {
  useLocale()
  const touch = useCoarsePointer()
  /** Title/hint text; the count wording only survives for 0 or 2+ annotations. */
  const heading = summaryHeadingOf(items, count)
  const [countMove, setCountMove] = useState<{ seen: number; dir: CountDirection | null }>({
    seen: count,
    dir: null,
  })
  // Render-phase update, on purpose: the badge tile is keyed by the count, so it
  // has to mount with the direction already decided. An effect would commit one
  // frame of the new number with no motion, then start the animation — a visible
  // stutter rather than a count.
  if (countMove.seen !== count) {
    setCountMove({ seen: count, dir: countDirection(countMove.seen, count) })
  }
  const rootRef = useRef<HTMLDivElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null)
  const editInputRef = useRef<HTMLTextAreaElement | null>(null)
  /** Set while keyboard focus is being restored after a deliberate close. */
  const focusGuardRef = useRef(false)
  /** Set by keyboard open; the effect focuses the panel once it is mounted. */
  const enterPanelRef = useRef(false)
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [renderPanel, setRenderPanel] = useState(false)
  const [closingPanel, setClosingPanel] = useState(false)
  const exitTimerRef = useRef<number | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  /** Item key (or 'all') waiting for the second press of its delete button. */
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  /** Set when the panel is about to open; the next placement plays the entrance. */
  const entranceRef = useRef(false)

  // A closed panel forgets the half-finished destructive step.
  useEffect(() => {
    if (!open) setConfirmRemove(null)
  }, [open])

  const place = useCallback(() => {
    const root = rootRef.current
    const pop = popRef.current
    if (!root || !pop) return
    const anchor = root.getBoundingClientRect()
    const inner = pop.firstElementChild instanceof HTMLElement ? pop.firstElementChild : null
    const panel = {
      width: inner?.offsetWidth || pop.offsetWidth || 300,
      height: (inner?.offsetHeight || pop.offsetHeight || 220) + BRIDGE,
    }
    // gap 0: the facing transparent pad is the hover bridge (no dead strip).
    // 优先放摘要上方；只有上方确实放不下、且下方更宽裕时才翻下去。
    const { top, left, side } = placePopover(anchor, panel, 'top', 0)
    pop.style.top = `${top}px`
    pop.style.left = `${left}px`
    // Only the facing side gets the bridge. Padding on the sides would shift the
    // visible card right of the summary's left edge.
    pop.style.paddingTop = side === 'bottom' ? `${BRIDGE}px` : '0'
    pop.style.paddingBottom = side === 'top' ? `${BRIDGE}px` : '0'
    pop.dataset.side = side
    pop.style.opacity = '1'
    // Entrance: the surface carries the material layer, so it takes the
    // transform; only the list fades. Same split as the preview card, and for
    // the same reason (an animating opacity would stop ::before sampling).
    if (entranceRef.current) {
      entranceRef.current = false
      const inner = pop.firstElementChild
      if (inner instanceof HTMLElement) {
        const from = side === 'top' ? '14px' : '-14px'
        inner.animate(
          [
            { transform: `translateY(${from}) scale(0.94)` },
            { transform: 'none' },
          ],
          { duration: PANEL_ENTER_MS, easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)' },
        )
      }
      const list = pop.querySelector<HTMLElement>(`.${styles.summaryList}`)
      list?.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: PANEL_ENTER_MS,
        easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)',
      })
    }
  }, [])

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const openPop = useCallback(() => {
    cancelClose()
    entranceRef.current = true
    setOpen(true)
  }, [cancelClose])

  const closePop = useCallback(() => {
    cancelClose()
    setOpen(false)
  }, [cancelClose])

  /** Keyboard-focusable controls in the open panel, in DOM order. */
  const focusables = useCallback((): HTMLElement[] => {
    const pop = popRef.current
    if (!pop) return []
    return Array.from(
      pop.querySelectorAll<HTMLElement>('button, textarea, [href], [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0)
  }, [])

  const focusPanel = useCallback(
    (edge: 'first' | 'last' = 'first') => {
      const list = focusables()
      const target = edge === 'first' ? list[0] : list[list.length - 1]
      target?.focus({ preventScroll: true })
    },
    [focusables],
  )

  /** Close the panel and put focus back on the summary without re-opening it. */
  const closeAndRestoreFocus = useCallback(() => {
    focusGuardRef.current = true
    closePop()
    rootRef.current?.focus({ preventScroll: true })
    window.setTimeout(() => {
      focusGuardRef.current = false
    }, 0)
  }, [closePop])

  const openAndEnterPanel = useCallback(() => {
    enterPanelRef.current = true
    openPop()
  }, [openPop])

  const scheduleClose = useCallback(() => {
    cancelClose()
    // An open inline edit is a committed interaction: never auto-close it.
    if (editing !== null) return
    closeTimerRef.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY)
  }, [cancelClose, editing])

  /** Touch pointers emit pointerleave on lift; only hover pointers auto-close. */
  const onPointerLeave = useCallback(
    (event?: ReactPointerEvent<HTMLElement>) => {
      if (event?.pointerType === 'touch') return
      scheduleClose()
    },
    [scheduleClose],
  )

  // A touch tap opens the panel; a second tap elsewhere closes it.
  const onSummaryPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== 'touch') return
      const target = event.target
      if (target instanceof Element && target.closest('button, textarea') !== null) return
      openPop()
    },
    [openPop],
  )

  // Clicking outside the summary/panel dismisses it on every pointer type.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (rootRef.current?.contains(target) || popRef.current?.contains(target)) return
      if (editing !== null) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open, editing])

  // Keep the panel mounted for the exit animation. Re-opening while it is
  // leaving cancels the timer and revives the same node. Layout effect so the
  // leaving class lands in the same paint as `open = false`.
  useLayoutEffect(() => {
    if (open) {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
      setClosingPanel(false)
      setRenderPanel(true)
      return
    }
    if (!renderPanel) return
    setClosingPanel(true)
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null
      setRenderPanel(false)
      setClosingPanel(false)
    }, EXIT_MS)
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
    }
  }, [open, renderPanel])

  /** True when the last seen pointer sits on the summary or the panel. */
  const pointerInsideCluster = useCallback((): boolean => {
    const point = lastPointerRef.current
    if (!point) return true
    for (const el of [rootRef.current, popRef.current]) {
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom) {
        return true
      }
    }
    return false
  }, [])

  // Place after open so measurement sees the real panel; re-place when the
  // list changes height (edit mode grows the item).
  useLayoutEffect(() => {
    if (!open) return
    place()
    // Second pass after layout settles (font swap / clamp reflow can shift height).
    const frame = window.requestAnimationFrame(() => place())
    return () => window.cancelAnimationFrame(frame)
  }, [open, place, items, editing])

  // Keyboard opened the panel: move focus to its first control once it exists.
  useLayoutEffect(() => {
    if (!open || !enterPanelRef.current) return
    enterPanelRef.current = false
    focusPanel('first')
  }, [open, focusPanel])

  // Track the pointer so viewport changes can tell "still hovering" from "gone".
  useEffect(() => {
    if (!open) return
    const track = (event: PointerEvent): void => {
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
    }
    window.addEventListener('pointermove', track, true)
    return () => window.removeEventListener('pointermove', track, true)
  }, [open])

  // Re-place on viewport / scroll changes: the anchor moves, the panel follows.
  // A reflow can fire pointerleave while the pointer is still on the cluster,
  // so the delayed close covers it; once things settle, close only when the
  // pointer really is outside (and no edit is in progress).
  useEffect(() => {
    if (!open) return
    let frame = 0
    const onViewportChange = (): void => {
      if (frame !== 0) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        place()
        if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = window.setTimeout(() => {
          settleTimerRef.current = null
          if (editing === null && !pointerInsideCluster()) setOpen(false)
        }, SETTLE_DELAY)
      })
    }
    // Scrolling the list itself cannot move the anchor, so it must not trigger
    // a re-place: the style writes during a wheel tick repaint the frosted
    // panel and show up as a flash.
    const onScroll = (event: Event): void => {
      const target = event.target
      if (target instanceof Node && popRef.current?.contains(target)) return
      onViewportChange()
    }
    window.addEventListener('resize', onViewportChange)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onViewportChange)
      document.removeEventListener('scroll', onScroll, true)
      if (frame !== 0) window.cancelAnimationFrame(frame)
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
    }
  }, [open, place, pointerInsideCluster, editing])

  // Focus the comment box when an item switches into edit mode.
  useEffect(() => {
    if (editing === null) return
    const focus = window.setTimeout(() => editInputRef.current?.focus(), 0)
    return () => window.clearTimeout(focus)
  }, [editing])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
    }
  }, [])

  const onPointerEnter = useCallback(() => {
    openPop()
  }, [openPop])

  const onBlur = useCallback(
    (e: { relatedTarget: Node | null }) => {
      // Editing pins the panel: losing focus to the page (click outside) must
      // not dismiss the draft. Only leaving edit mode re-arms closing.
      if (editing !== null) return
      const next = e.relatedTarget
      if (next instanceof Node) {
        if (rootRef.current?.contains(next)) return
        if (popRef.current?.contains(next)) return
      }
      closePop()
    },
    [closePop, editing],
  )

  /** Keyboard focus opens the panel; mouse/touch focus does not. */
  const onSummaryFocus = useCallback(() => {
    if (focusGuardRef.current) return
    if (rootRef.current?.matches(':focus-visible')) openPop()
  }, [openPop])

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (editing !== null) setEditing(null)
        else closeAndRestoreFocus()
        return
      }
      if (e.key === 'Enter' || e.key === ' ') {
        // Let the remove-all button handle its own activation.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        if (open) closePop()
        else openAndEnterPanel()
        return
      }
      if (e.key === 'ArrowDown' && e.target === e.currentTarget) {
        e.preventDefault()
        if (open) focusPanel('first')
        else openAndEnterPanel()
        return
      }
      if (e.key === 'Tab' && open && !e.shiftKey && e.target === e.currentTarget) {
        e.preventDefault()
        focusPanel('first')
      }
    },
    [closeAndRestoreFocus, closePop, editing, focusPanel, open, openAndEnterPanel],
  )

  const onPanelKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      // The panel is a React portal child of the summary, so its events would
      // otherwise bubble to the summary's keydown and fight this handler.
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (editing !== null) setEditing(null)
        else closeAndRestoreFocus()
        return
      }
      if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.stopPropagation()
      }
      const list = focusables()
      if (list.length === 0) return
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const index = active === null ? -1 : list.indexOf(active)
      if (e.key === 'Tab') {
        if (list.length === 1) {
          e.preventDefault()
          list[0].focus()
        } else if (!e.shiftKey && index === list.length - 1) {
          e.preventDefault()
          list[0].focus()
        } else if (e.shiftKey && index <= 0) {
          e.preventDefault()
          list[list.length - 1].focus()
        }
        return
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      // Arrow keys belong to the comment editor while it has focus.
      if (e.target instanceof HTMLTextAreaElement) return
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      const next = (index + step + list.length) % list.length
      list[next]?.focus({ preventScroll: true })
    },
    [closeAndRestoreFocus, editing, focusables],
  )

  const startEdit = useCallback((index: number) => {
    const item = items[index]
    if (!item) return
    setConfirmRemove(null)
    setEditing(editKeyOf(item, index))
    setEditDraft(item.comment ?? '')
  }, [items])

  const commitEdit = useCallback(() => {
    if (editing === null) return
    const index = items.findIndex((item, i) => editKeyOf(item, i) === editing)
    const item = items[index]
    if (item) onItemEdit?.(index, item, editDraft)
    setEditing(null)
  }, [editing, items, editDraft, onItemEdit])

  // `open` renders immediately (placement runs before paint); `renderPanel`
  // only keeps the node alive while the exit animation plays.
  const panel = open || renderPanel ? (
    <div
      ref={popRef}
      id={panelId}
      className={cx(
        styles.summaryHover,
        styles.summaryHoverOpen,
        closingPanel && !open && styles.summaryHoverLeaving,
      )}
      role="dialog"
      aria-label={t('summary.dialogAria', { count })}
      onPointerEnter={openPop}
      onPointerLeave={onPointerLeave}
      onKeyDown={onPanelKeyDown}
    >
      <div className={cx(A.col, styles.summaryHoverInner)}>
        <div className={cx(A.col, styles.summaryList)}>
          {items.map((item, i) => {
            const itemKey = editKeyOf(item, i)
            const isEditing = editing === itemKey
            const confirmingRemove = confirmRemove === itemKey
            return (
              <div key={item.id ?? `${i}`} className={styles.summaryItem}>
                <div className={cx(A.row, styles.summaryItemHead)}>
                  <div
                    className={cx(A.keep, A.gridMid, styles.summaryItemBadge)}
                    aria-hidden="true"
                  >
                    {String(i + 1)}
                  </div>
                  <div className={styles.summaryItemLabel}>{t('common.selectedText')}</div>
                  {!isEditing && (onItemRemove || onItemEdit) ? (
                    <div className={cx(A.row, styles.summaryItemActions)}>
                      {onItemEdit ? (
                        <button
                          type="button"
                          className={cx(A.plain, A.gridMid, styles.summaryItemAction)}
                          aria-label={t('summary.edit', { index: i + 1 })}
                          onClick={() => startEdit(i)}
                        >
                          <LucideIcon name="pencil" />
                        </button>
                      ) : null}
                      {onItemRemove ? (
                        <button
                          type="button"
                          className={cx(
                            A.plain,
                            confirmingRemove ? A.inlineRow : A.gridMid,
                            confirmingRemove ? styles.deleteConfirm : styles.summaryItemAction,
                          )}
                          data-confirming={confirmingRemove ? 'true' : undefined}
                          aria-label={
                            confirmingRemove
                              ? t('handoff.confirmRemove')
                              : t('summary.remove', { index: i + 1 })
                          }
                          title={
                            confirmingRemove
                              ? t('handoff.confirmRemove')
                              : t('summary.remove', { index: i + 1 })
                          }
                          onClick={() => {
                            if (!confirmingRemove) {
                              setConfirmRemove(itemKey)
                              return
                            }
                            setConfirmRemove(null)
                            onItemRemove(i, item)
                          }}
                        >
                          <span className={styles.deleteConfirmInner}>
                            <LucideIcon name="trash-2" />
                            <span className={styles.deleteConfirmLabel}>
                              {t('handoff.confirmRemove')}
                            </span>
                          </span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {isEditing ? (
                  <div className={styles.summaryItemMain}>
                    <div className={cx(styles.summaryItemText, styles.summaryItemTextEdit)}>
                      {item.text}
                    </div>
                    <div className={styles.summaryItemLabel}>{t('summary.userComment')}</div>
                    <textarea
                      ref={editInputRef}
                      className={cx(A.box, styles.annEditInput)}
                      placeholder={t('common.commentPlaceholder')}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          e.stopPropagation()
                          setEditing(null)
                          return
                        }
                        // Enter / Ctrl+Enter / Cmd+Enter save; Shift+Enter breaks,
                        // matching the toolbar's comment box and the host composer.
                        if (popoverEnter(e.nativeEvent) !== 'submit') return
                        e.preventDefault()
                        commitEdit()
                      }}
                    />
                    <div className={cx(A.row, styles.annEditActions)}>
                      <button
                        type="button"
                        className={cx(A.plain, styles.annEditCancel)}
                        onClick={() => setEditing(null)}
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        className={cx(A.plain, A.inlineRow, styles.annEditSave)}
                        aria-keyshortcuts="Enter"
                        style={touch ? undefined : { gap: 5 }}
                        onClick={commitEdit}
                      >
                        {t('common.save')}
                        {touch ? null : <Kbd />}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.summaryItemMain}>
                    {item.document ? (
                      <div className={styles.summaryItemLabel}>{documentLabelOf(item.document)}</div>
                    ) : null}
                    <button
                      type="button"
                      className={cx(A.plain, styles.summaryItemButton)}
                      onClick={() => {
                        onItemSelect?.(i, item)
                        closePop()
                      }}
                    >
                      <div className={styles.summaryItemText}>{item.title}</div>
                      <SummaryComment comment={item.comment} />
                    </button>
                    {item.origin ? (
                      <button
                        type="button"
                        className={cx(A.plain, A.inlineRow, styles.originLink)}
                        disabled={item.origin.archived}
                        title={
                          item.origin.archived
                            ? t('handoff.archived', { title: item.origin.title })
                            : t('handoff.fromAria', { title: item.origin.title })
                        }
                        aria-label={t('handoff.fromAria', { title: item.origin.title })}
                        onClick={() => onItemOrigin?.(i, item)}
                      >
                        <LucideIcon name="arrow-up-right" size={12} />
                        <span>{t('handoff.from', { title: item.origin.title })}</span>
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  ) : null

  return (
    <div
      ref={rootRef}
      className={cx(A.row, styles.summary)}
      tabIndex={0}
      data-selection-annotation-summary="true"
      aria-label={t('summary.aria', { count })}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? panelId : undefined}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerUp={onSummaryPointerUp}
      onFocus={onSummaryFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      <CountBadge key={count} count={count} dir={countMove.dir} running={running} />
      <div className={cx(A.grow, styles.summaryBody)}>
        <div className={styles.summaryTitle}>
          {heading.quote ?? t('summary.title', { count })}
        </div>
        {heading.quote === null ? (
          <>
            <div className={cx(styles.summaryHint, styles.summaryHintPointer)}>
              {t('summary.hint')}
            </div>
            <div className={cx(styles.summaryHint, styles.summaryHintTouch)}>
              {t('summary.hintTouch')}
            </div>
          </>
        ) : heading.comment === null ? null : (
          /* One comment is content, not an affordance: it reads the same on a
             phone as on a desktop, so the pointer/touch split drops out. */
          <div className={styles.summaryHint}>{heading.comment}</div>
        )}
      </div>
      {onRemoveAll ? (
        <button
          type="button"
          className={cx(
            A.plain,
            confirmRemove === 'all' ? A.inlineRow : A.gridMid,
            confirmRemove === 'all' ? styles.deleteConfirm : styles.cardClose,
          )}
          data-confirming={confirmRemove === 'all' ? 'true' : undefined}
          aria-label={
            confirmRemove === 'all' ? t('handoff.confirmRemove') : t('summary.removeAll')
          }
          title={confirmRemove === 'all' ? t('handoff.confirmRemove') : t('summary.removeAll')}
          onClick={() => {
            if (confirmRemove !== 'all') {
              setConfirmRemove('all')
              return
            }
            setConfirmRemove(null)
            onRemoveAll()
          }}
        >
          <span className={styles.deleteConfirmInner}>
            <LucideIcon name="x" size={13} />
            <span className={styles.deleteConfirmLabel}>{t('handoff.confirmRemove')}</span>
          </span>
        </button>
      ) : null}
      {panel !== null && typeof document !== 'undefined' ? createPortal(panel, document.body) : null}
    </div>
  )
}
