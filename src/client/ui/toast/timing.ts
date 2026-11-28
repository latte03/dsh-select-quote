/**
 * One timing budget for the body-level toast.
 *
 * The host's own `Toast` holds for `holdMs` (3000 by default) and calls back a
 * second later to cover its exit. We keep the same shape but a shorter exit, and
 * the numbers live here so the component, the bridge and the stylesheet cannot
 * drift: the stylesheet's exit duration is asserted against {@link TOAST_EXIT_MS}
 * by `scripts/verify-bundle.mjs`.
 */

/** Hold time when a caller does not choose one; matches the host's default. */
export const TOAST_HOLD_MS = 3000

/** A notice shorter than this is gone before it can be read. */
export const TOAST_HOLD_MIN_MS = 1200

/** Long enough for a two-line notice with an action, short enough to trust. */
export const TOAST_HOLD_MAX_MS = 15000

/** Entrance: rise into place (`dsq-toast-rise`). */
export const TOAST_ENTER_MS = 140

/** Exit: collapse upward (`.dsq_toast[data-leaving]`); JS unmounts at this point. */
export const TOAST_EXIT_MS = 220

/** Resolved budget for one notice. */
export interface ToastTiming {
  /** Milliseconds the notice stays still. */
  readonly hold: number
  /** Milliseconds the entrance animation runs. */
  readonly enter: number
  /** Milliseconds the exit animation runs (the CSS must match). */
  readonly exit: number
  /** Milliseconds from mount to `onDone`. */
  readonly doneAt: number
}

/**
 * Resolve and clamp one notice's timing.
 * @param holdMs - caller's hold, in milliseconds; omitted uses the default.
 * @returns the frozen budget for that notice.
 */
export function toastTiming(holdMs?: number): ToastTiming {
  const requested = holdMs ?? TOAST_HOLD_MS
  const hold = Number.isFinite(requested)
    ? Math.min(Math.max(Math.round(requested), TOAST_HOLD_MIN_MS), TOAST_HOLD_MAX_MS)
    : TOAST_HOLD_MS
  return { hold, enter: TOAST_ENTER_MS, exit: TOAST_EXIT_MS, doneAt: hold + TOAST_EXIT_MS }
}
