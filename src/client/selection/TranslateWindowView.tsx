/**
 * Pinned translation window: a body-level fixed dialog promoted from the
 * transient popover. It streams the same translation session (no restart on
 * pin), can be dragged by its header, remembers its viewport position and
 * closes on Escape/its close button; when unpinned an outside press also
 * closes it. Geometry and streaming live in the hook/view sibling modules.
 */

import {
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n.ts'
import { A, cx, styles } from '../styles.ts'
import { TranslatePanel, TranslateQuote } from './TranslatePanel.tsx'
import { clampTranslateWindow } from './translate-window.ts'
import type { TranslationActions } from './translation-view.ts'

const FALLBACK_SIZE = { width: 360, height: 220 }

const HEADER_INTERACTIVE =
  'button, a, input, textarea, select, [role="option"], [data-dsq-menu], [contenteditable="true"]'

export interface TranslateWindowViewProps {
  readonly windowRef: MutableRefObject<HTMLDivElement | null>
  readonly left: number
  readonly top: number
  readonly pinned: boolean
  readonly quoteText: string
  readonly translate: TranslationActions
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  readonly onMove: (left: number, top: number, commit?: boolean) => void
}

interface DragState {
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  readonly originLeft: number
  readonly originTop: number
  readonly width: number
  readonly height: number
  lastLeft: number
  lastTop: number
}

function viewportSize(): { width: number; height: number } {
  return { width: window.innerWidth, height: window.innerHeight }
}

export function TranslateWindowView({
  windowRef,
  left,
  top,
  pinned,
  quoteText,
  translate,
  onPointerDown,
  onMove,
}: TranslateWindowViewProps): ReactNode {
  const dragRef = useRef<DragState | null>(null)
  const [dragging, setDragging] = useState(false)
  const latestRef = useRef({ left, top })
  latestRef.current = { left, top }

  // Restored or resized windows must stay fully visible; the ResizeObserver
  // also catches the panel growing while a reasoning/text stream expands it.
  useLayoutEffect(() => {
    const el = windowRef.current
    if (el === null) return
    const clamp = (): void => {
      const current = latestRef.current
      const rect = el.getBoundingClientRect()
      const size =
        rect.width > 0 && rect.height > 0
          ? { width: rect.width, height: rect.height }
          : FALLBACK_SIZE
      const next = clampTranslateWindow(current.left, current.top, size, viewportSize())
      if (next.left !== current.left || next.top !== current.top) {
        latestRef.current = next
        onMove(next.left, next.top, false)
      }
    }
    clamp()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => clamp())
    observer?.observe(el)
    window.addEventListener('resize', clamp)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', clamp)
    }
  }, [onMove, windowRef])

  const releaseCapture = (
    target: HTMLDivElement,
    pointerId: number,
  ): void => {
    try {
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
    } catch {
      // The pointer may already be gone (window closed mid-drag).
    }
  }

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    releaseCapture(event.currentTarget, event.pointerId)
    if (!commit) {
      onMove(drag.lastLeft, drag.lastTop, true)
      return
    }
    const next = clampTranslateWindow(
      drag.originLeft + event.clientX - drag.startX,
      drag.originTop + event.clientY - drag.startY,
      { width: drag.width, height: drag.height },
      viewportSize(),
    )
    onMove(next.left, next.top, true)
  }

  const onHeaderPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !event.isPrimary) return
    const target = event.target
    if (target instanceof Element && target.closest(HEADER_INTERACTIVE) !== null) return
    const el = windowRef.current
    if (el === null) return
    event.preventDefault()
    event.stopPropagation()
    const rect = el.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: left,
      originTop: top,
      width: rect.width > 0 ? rect.width : FALLBACK_SIZE.width,
      height: rect.height > 0 ? rect.height : FALLBACK_SIZE.height,
      lastLeft: left,
      lastTop: top,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Capture is best-effort; pointer events still arrive while over the handle.
    }
    setDragging(true)
  }

  const onHeaderPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    const next = clampTranslateWindow(
      drag.originLeft + event.clientX - drag.startX,
      drag.originTop + event.clientY - drag.startY,
      { width: drag.width, height: drag.height },
      viewportSize(),
    )
    drag.lastLeft = next.left
    drag.lastTop = next.top
    onMove(next.left, next.top, false)
  }

  const onHeaderPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    finishDrag(event, true)
  }

  const onHeaderPointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    finishDrag(event, false)
  }

  const onHeaderLostPointerCapture = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    onMove(drag.lastLeft, drag.lastTop, true)
  }

  return createPortal(
    <div
      ref={windowRef}
      className={cx(A.col, styles.translateWindow)}
      style={{ left, top }}
      role="dialog"
      aria-label={t('translate.windowAria')}
      data-dsq-translate-window="true"
      data-pinned={pinned ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : undefined}
      onPointerDown={onPointerDown}
    >
      <TranslatePanel
        translate={translate}
        quote={<TranslateQuote text={quoteText} />}
        headerHandlers={{
          onPointerDown: onHeaderPointerDown,
          onPointerMove: onHeaderPointerMove,
          onPointerUp: onHeaderPointerUp,
          onPointerCancel: onHeaderPointerCancel,
          onLostPointerCapture: onHeaderLostPointerCapture,
        }}
      />
    </div>,
    document.body,
  )
}
