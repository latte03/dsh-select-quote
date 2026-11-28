/**
 * One body-level transient notice, mirroring the host's `Toast` shape.
 *
 * The host owns its own component (`@deepseek-ai/dsh-client-ui-primitives`) and
 * exposes it only as a module-table seed; this plugin does not require host
 * client packages, so the shape is reproduced here: `text` / `icon` / `tone` /
 * `anchor` / `holdMs` / `actions` / `onDone`, a portal to `document.body`, and a
 * timer that hands the notice to `onDone` after the exit animation.
 *
 * Two deliberate differences from the host: `tone` also picks the glyph and the
 * colour (its `tone` only swaps the success check), and `anchor` is clamped to
 * the viewport (see `anchor.ts`).
 *
 * Motion: entrance rises, exit collapses with `clip-path` — no `opacity`
 * anywhere. The rule that forbids opacity exists for frosted surfaces, and this
 * one is solid, but keeping the vocabulary means the component can be moved
 * inside a frosted container later without relearning the constraint.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { styles } from '../../styles.ts'
import { LucideIcon } from '../icons.tsx'
import { clampToViewport } from './anchor.ts'
import { toastRole, type ToastTone } from './role.ts'
import { toastTiming } from './timing.ts'

/** One inline action, rendered inside the notice text like the host's. */
export interface ToastAction {
  readonly label: string
  /** Text drawn before the button ("or", a comma, …); omitted draws none. */
  readonly prefix?: string
  readonly onClick: () => void
}

export interface ToastProps {
  /** Notice body. Already localized: the component never calls `t()`. */
  readonly text: string
  readonly tone?: ToastTone
  /** Overrides the tone's default glyph. */
  readonly icon?: ReactNode
  /** Element to centre over; omitted keeps the bottom-centre seat. */
  readonly anchor?: Element | null
  /** Hold in milliseconds; omitted uses {@link toastTiming}'s default. */
  readonly holdMs?: number
  readonly actions?: readonly ToastAction[]
  /** Called once, after the exit animation, so the owner can unmount. */
  readonly onDone?: () => void
  /**
   * Identity of this notice. A new value restarts the hold without remounting,
   * which is how a repeated message retimes instead of flashing.
   */
  readonly noticeId?: number
}

/** Default glyph per tone; `neutral` draws none. */
function toastGlyph(tone: ToastTone, icon: ReactNode | undefined): ReactNode {
  if (icon !== undefined) {
    return <span className={styles.toastIcon} data-tone={tone} aria-hidden>{icon}</span>
  }
  if (tone === 'success') {
    return <span className={styles.toastIcon} data-tone="success" aria-hidden><LucideIcon name="check" size={13} /></span>
  }
  if (tone === 'error' || tone === 'warning') {
    return <span className={styles.toastIcon} data-tone="error" aria-hidden><LucideIcon name="circle-alert" size={13} /></span>
  }
  return null
}

export function Toast({
  text, tone = 'neutral', icon, anchor, holdMs, actions, onDone, noticeId,
}: ToastProps) {
  const timing = useMemo(() => toastTiming(holdMs), [holdMs])
  const [leaving, setLeaving] = useState(false)
  const [left, setLeft] = useState<number | null>(null)
  const nodeRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef(onDone)

  // `onDone` is usually an inline closure; the timer must not restart for it.
  useLayoutEffect(() => {
    doneRef.current = onDone
  }, [onDone])

  // Anchor: centre over the element that just went away, then keep it on screen.
  useLayoutEffect(() => {
    if (anchor === null || anchor === undefined) {
      setLeft(null)
      return
    }
    const place = (): void => {
      const node = nodeRef.current
      if (node === null) return
      const rect = anchor.getBoundingClientRect()
      setLeft(clampToViewport(rect.left + rect.width / 2, node.offsetWidth, window.innerWidth))
    }
    place()
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
    }
  }, [anchor])

  // One timer pair per notice: hold, then exit, then report. `noticeId` and
  // `text` are the identity of the notice, so a repeat restarts the hold while
  // the DOM (and its entrance animation) stays put.
  useEffect(() => {
    setLeaving(false)
    const hold = window.setTimeout(() => {
      setLeaving(true)
    }, timing.hold)
    const finish = window.setTimeout(() => {
      doneRef.current?.()
    }, timing.doneAt)
    return () => {
      window.clearTimeout(hold)
      window.clearTimeout(finish)
    }
  }, [timing.hold, timing.doneAt, text, noticeId])

  const aria = toastRole({ tone, hasActions: (actions?.length ?? 0) > 0 })
  const style: CSSProperties = {
    ...left === null ? {} : { left },
    '--dsq-toast-hold': `${String(timing.hold)}ms`,
  } as CSSProperties

  return createPortal(
    <div
      ref={nodeRef}
      className={styles.toast}
      role={aria.role}
      aria-live={aria.live}
      aria-atomic="true"
      data-tone={tone}
      {...leaving ? { 'data-leaving': 'true' } : {}}
      style={style}
    >
      {toastGlyph(tone, icon)}
      <span className={styles.toastText}>
        {text}
        {actions?.map((action, index) => (
          <Fragment key={`${String(index)}:${action.label}`}>
            {action.prefix === undefined ? null : action.prefix}
            <button
              type="button"
              className={styles.toastAction}
              onClick={action.onClick}
            >
              {action.label}
            </button>
          </Fragment>
        ))}
      </span>
    </div>,
    document.body,
  )
}
