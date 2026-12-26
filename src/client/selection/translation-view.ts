import type { TranslateLanguage } from '../translate.ts'

/** One translation attempt as the popover or pinned window paints it. */
export interface TranslationState {
  readonly status: 'pending' | 'done' | 'error' | 'tooLong' | 'unavailable' | 'stopped'
  /** Whole translation so far; present while streaming and after success. */
  readonly text?: string
  /** Model reasoning so far, when the route keeps thinking enabled. */
  readonly reasoning?: string
  /** The route could not disable reasoning, so the model is still thinking. */
  readonly thinking?: boolean
  /** Host failure text shown under the retry hint (full detail stays in the log). */
  readonly error?: string
}

/** Handlers and state the paint-only toolbar and pinned window need. */
export interface TranslationActions {
  readonly target: TranslateLanguage
  readonly state: TranslationState
  readonly copied: boolean
  /** Present on the pinned window's toggle; omitted on the transient popover. */
  readonly pinned?: boolean
  onTarget(target: TranslateLanguage): void
  onCopy(): void
  onRetry(): void
  onStop(): void
  onClose(): void
  /** Pin the popover into the fixed window, or toggle the window's pin. */
  onPin?(): void
}
