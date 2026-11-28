/**
 * Which live region a toast claims.
 *
 * Everything this plugin announces transiently is advisory: the failure the user
 * needs is already drawn where they are looking (`.dsq_status`). An `alert`
 * interrupts a screen reader mid-sentence, so it is reserved for the one case
 * that cannot wait — an error that offers an action the user has to take.
 */

/** Tone of one notice; it drives colour and the default glyph. */
export type ToastTone = 'neutral' | 'success' | 'warning' | 'error'

/** ARIA wiring for one notice. */
export interface ToastRole {
  readonly role: 'status' | 'alert'
  readonly live: 'polite' | 'assertive'
}

/**
 * Pick the live region for one notice.
 * @param input.tone - notice tone.
 * @param input.hasActions - whether the notice carries an inline action.
 * @returns the role and its matching `aria-live` value.
 */
export function toastRole(input: {
  readonly tone: ToastTone
  readonly hasActions: boolean
}): ToastRole {
  return input.tone === 'error' && input.hasActions
    ? { role: 'alert', live: 'assertive' }
    : { role: 'status', live: 'polite' }
}
