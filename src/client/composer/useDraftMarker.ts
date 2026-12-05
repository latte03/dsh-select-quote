import { DRAFT_MARKER, stripDraftMarker, withDraftMarker } from '../protocol/quote-protocol.ts'

/**
 * Keep the Host's send affordances enabled exactly while annotations are pending.
 *
 * The Host disables the primary send button and Enter on an empty draft, so an
 * annotation-only message could never reach the send intercept. A zero-width
 * marker makes the draft non-empty; the submit path strips it, and the userText
 * rule hides the protocol block, so the bubble is empty and only the quote card
 * shows.
 *
 * Returns the draft to write, or `null` when the current draft is already right.
 * Only the composer owns the write: keeping this pure makes the cases testable
 * without a DOM.
 */
export function reconcileDraftMarker(draft: string, pending: number): string | null {
  const marked = draft.includes(DRAFT_MARKER)
  if (pending === 0) return marked ? stripDraftMarker(draft) : null
  // Real words already keep the composer non-empty; the marker is not needed.
  if (stripDraftMarker(draft).trim() !== '') return null
  return marked ? null : withDraftMarker(draft)
}

/** What the composer should do about the marker in the draft it is looking at. */
export type DraftMarkerPlan =
  | { readonly kind: 'none' }
  /** Replace the whole draft; safe only while it holds nothing but plain text. */
  | { readonly kind: 'rewrite'; readonly text: string }
  /** Delete the marker character where it sits, leaving every QuoteNode alone. */
  | { readonly kind: 'strip' }

export interface DraftMarkerContext {
  /** Host quote nodes hold the pending annotations. */
  readonly nativeQuotes: boolean
  /** The block folded at the send gesture may still be in the editor. */
  readonly folding: boolean
}

/**
 * Marker decision for one draft, on top of the plain-text rule.
 *
 * A Host `setDraft` clears every atomic node, so the two states that would put
 * a QuoteNode in the editor forbid the rewrite: while quote nodes hold the
 * annotations they also keep the send affordance live (no marker is added, and
 * one left over from the card style is deleted in place); once the protocol
 * block is folded the draft is the message being serialized, and the Host
 * clears or keeps it as a whole.
 */
export function planDraftMarker(
  draft: string,
  pending: number,
  context: DraftMarkerContext,
): DraftMarkerPlan {
  if (context.folding) return { kind: 'none' }
  if (context.nativeQuotes) return draft.includes(DRAFT_MARKER) ? { kind: 'strip' } : { kind: 'none' }
  const next = reconcileDraftMarker(draft, pending)
  return next === null ? { kind: 'none' } : { kind: 'rewrite', text: next }
}
