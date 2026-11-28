/**
 * Imperative face of the body-level toast.
 *
 * The toolbar owns its own status line (`.dsq_status`), but some feedback
 * happens from plain DOM surfaces — an arrow-mark preview, a history card —
 * where no React tree is mounted. This module gives those call sites one
 * function while the rendering, timing and motion all live in `./toast/`:
 * a single React root parked on `document.body`.
 *
 * One notice at a time, last one wins (see `toast/state.ts`). A repeated
 * message bumps the notice identity, so the hold restarts without remounting —
 * no flicker, no replayed entrance.
 */
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Toast } from './toast/Toast.tsx'
import { IDLE_TOAST, nextToast, type ToastState } from './toast/state.ts'
import { TOAST_HOLD_MS } from './toast/timing.ts'

/** Marks the body-level node this module owns, across module reloads. */
const HOST_ATTR = 'data-dsq-toast-host'

interface ToastHost {
  readonly node: HTMLDivElement
  readonly root: Root
}

let host: ToastHost | null = null
let state: ToastState = IDLE_TOAST

/** Create or adopt the single host node. */
function ensureHost(): ToastHost {
  if (host !== null) return host
  // The host reloads client modules while the document stays put, so a dead
  // copy of this module can leave a node behind. Replace it instead of stacking.
  for (const stale of document.querySelectorAll(`[${HOST_ATTR}]`)) stale.remove()
  const node = document.createElement('div')
  node.setAttribute(HOST_ATTR, '')
  document.body.append(node)
  host = { node, root: createRoot(node) }
  return host
}

/** Render the current state into the host (no state change of its own). */
function paint(): void {
  if (host === null) return
  const { seq, notice } = state
  host.root.render(
    notice === null
      ? null
      : createElement(Toast, {
          text: notice.text,
          ...notice.holdMs === undefined ? {} : { holdMs: notice.holdMs },
          noticeId: seq,
          onDone: dismissToast,
        }),
  )
}

/**
 * Apply one notice request.
 * @param input - notice to show, or `null` to dismiss.
 */
function request(input: { text: string; holdMs?: number } | null): void {
  const before = state
  state = nextToast(state, input)
  if (state === before) return
  ensureHost()
  paint()
}

/**
 * Show one transient notice, replacing whatever is on screen.
 * @param message - already-localized text; empty is ignored.
 * @param durationMs - hold in milliseconds; omitted uses the shared default.
 */
export function showToast(message: string, durationMs = TOAST_HOLD_MS): void {
  if (typeof document === 'undefined' || !message) return
  request(
    durationMs === TOAST_HOLD_MS ? { text: message } : { text: message, holdMs: durationMs },
  )
}

/** Take the visible notice down; idempotent. */
export function dismissToast(): void {
  request(null)
}

/** Tear the host down (plugin disposal / module reload). */
export function disposeToast(): void {
  state = IDLE_TOAST
  const current = host
  host = null
  if (current === null) return
  current.root.unmount()
  current.node.remove()
}
