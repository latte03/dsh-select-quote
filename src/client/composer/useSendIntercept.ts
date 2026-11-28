import { useEffect, type MutableRefObject } from 'react'
import { composerCardOf, isSubmitKey, willSubmit } from '../dom/composer-host.ts'
import { composeAnnotatedMessage, composeInlineAnnotatedMessage } from '../protocol/annotation-protocol.ts'
import { clearAnnotations, getAnnotations } from '../state/annotation-store.ts'
import { writeDraft, insertDraftTextAtSelectionStart, type InputActionsFace } from './draft-write.ts'

export interface SendInterceptDeps {
  readonly itemCount: number
  readonly draftRef: MutableRefObject<string>
  /** Rewrites the draft in place where the host supports it (see `draft-write`). */
  readonly actionsRef: MutableRefObject<InputActionsFace>
  /** Session whose pending list this composer owns (never the global bind). */
  readonly sessionId?: string
  /** Stamps the fold as a self-write so it is not read back as a rewind. */
  readonly onSelfWrite: () => void
  readonly onFolded: () => void
  /**
   * Set while the composed draft may still be in the editor. The composer
   * half must not treat the block it just wrote as a rewind restore.
   */
  readonly foldingRef?: MutableRefObject<boolean>
  /** Preserve native QuoteNodes by inserting only the protocol text. */
  readonly serializeQuotes?: boolean
  /** Fallback snapshot for hosts without a non-destructive text insertion verb. */
  readonly readDraft?: () => string
}

/**
 * Fold pending annotations into the draft at the send gesture (Enter in the
 * composer, or the primary send button) so the composer's submit path carries
 * the JSON protocol block.
 */
export function useSendIntercept({
  itemCount,
  draftRef,
  actionsRef,
  sessionId,
  onSelfWrite,
  onFolded,
  foldingRef,
  serializeQuotes = false,
  readDraft,
}: SendInterceptDeps): void {
  useEffect(() => {
    if (itemCount === 0) return

    const inject = (): void => {
      const current = getAnnotations(sessionId)
      if (current.length === 0) return
      if (foldingRef !== undefined) foldingRef.current = true
      onSelfWrite()
      // Native mode already has one QuoteNode per annotation. Insert only the
      // protocol text at the selection's leading edge: replacing the draft here
      // would delete both our quotes and any official quotes the user interleaved.
      const inserted = serializeQuotes && insertDraftTextAtSelectionStart(
        actionsRef.current,
        composeInlineAnnotatedMessage('', current),
      )
      if (!inserted) {
        const draft = serializeQuotes && readDraft !== undefined ? readDraft() : draftRef.current
        const compose = serializeQuotes ? composeInlineAnnotatedMessage : composeAnnotatedMessage
        writeDraft(actionsRef.current, compose(draft, current), draftRef.current)
      }
      // Cross-session records stay (state becomes `sent`) while the target
      // list clears; a plain clear would delete the source's arrow mark.
      clearAnnotations(sessionId, 'sent')
      onFolded()
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isSubmitKey(event)) return
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.isContentEditable) return
      const card = composerCardOf(target)
      if (!card || !willSubmit(card, draftRef.current)) return
      inject()
    }

    const onClick = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      const card = composerCardOf(target)
      if (!card) return
      const button = target.closest('button')
      if (!button || (button as HTMLButtonElement).disabled) return
      const buttons = card.querySelectorAll('button')
      if (buttons.length === 0 || buttons[buttons.length - 1] !== button) return
      if (button.querySelector('svg rect') !== null) return
      inject()
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('click', onClick, true)
    }
  }, [itemCount, draftRef, actionsRef, sessionId, onSelfWrite, onFolded, foldingRef, serializeQuotes, readDraft])
}
