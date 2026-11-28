/**
 * Single-instance policy for the body-level toast.
 *
 * One notice on screen at a time: the newest replaces the visible one (the
 * host's features behave the same way — each owns one toast). No queue: a
 * transient notice is worthless once the moment has passed. Every accepted
 * notice bumps `seq`, which the component watches to restart its timer without
 * remounting, so a repeated message retimes instead of flashing.
 */

/** One notice's payload. */
export interface ToastNotice {
  readonly text: string
  /** Hold in milliseconds; omitted uses the default budget. */
  readonly holdMs?: number
}

/** What the bridge currently shows. */
export interface ToastState {
  /** Identity of the visible notice; monotone across accepted notices. */
  readonly seq: number
  readonly notice: ToastNotice | null
}

/** Nothing on screen. */
export const IDLE_TOAST: ToastState = Object.freeze({ seq: 0, notice: null })

/**
 * Apply one request to the single instance.
 * @param state - current state.
 * @param input - the notice to show, or `null` to dismiss.
 * @returns the next state; an empty text and a repeated dismiss are no-ops.
 */
export function nextToast(state: ToastState, input: ToastNotice | null): ToastState {
  if (input === null) return state.notice === null ? state : { seq: state.seq, notice: null }
  const text = input.text.trim()
  if (text === '') return state
  return { seq: state.seq + 1, notice: { ...input, text } }
}
