/**
 * Side-conversation flow: one click hands the latched quote to the official
 * sidechat flow, which forks a child, quotes the passage into the child's
 * composer draft and opens the right-Sidebar tab. The user keeps typing there.
 */

import { useCallback } from 'react'
import { clearNativeSelection, type SelectionSnapshot } from '../dom/selection.ts'
import { t } from '../i18n.ts'
import { runtime } from '../runtime.ts'
import { getAnnotations, removeAnnotation } from '../state/annotation-store.ts'
import { selectionKeyOf } from '../state/handoff.ts'
import { sideTaskFailureKey } from '../side-question/runSideQuestion.ts'
import { showToast } from '../ui/toast.ts'

export interface SideQuestionInput {
  readonly hide: () => void
  readonly setStatus: (value: string | null) => void
}

/**
 * Remove the pending draft annotations that stand for this selection.
 *
 * A pending item carries every source the selection resolved to; the side
 * conversation carries the same locator. Matching on `selectionKeyOf` keeps
 * two annotations of identical text from different messages apart, and falls
 * back to plain text when the snapshot has no locator (the selection missed
 * the transcript model).
 */
export function consumeQuote(
  target: {
    readonly text: string
    readonly source?: SelectionSnapshot['source']
  },
  sessionId?: string,
): void {
  const source = target.source
  const wanted = selectionKeyOf(
    target.text,
    source === undefined
      ? undefined
      : {
          text: target.text,
          messageId: source.messageId,
          startOffset: source.startOffset,
          endOffset: source.endOffset,
        },
  )
  for (const item of getAnnotations(sessionId)) {
    const matches = item.sources.some((candidate) =>
      // A locator-less snapshot can only match on text.
      source === undefined
        ? candidate.text === target.text
        : selectionKeyOf(candidate.text, candidate) === wanted,
    )
    if (matches) removeAnnotation(sessionId, item.id)
  }
}

export function useSideQuestion({ hide, setStatus }: SideQuestionInput) {
  /**
   * Open an official side conversation with this selection quoted into its
   * draft. The surface closes right away like the official action; a later
   * failure is reported out of band because the selection is already gone.
   */
  const open = useCallback(
    (snapshot: SelectionSnapshot) => {
      const run = runtime.sideTask
      if (!run) {
        setStatus(t('toolbar.sideTaskUnavailable'))
        return
      }
      setStatus(null)
      clearNativeSelection()
      hide()
      void run(snapshot).then(
        () => {
          // The quote now lives in the side conversation draft, so the pending
          // card that stands for it must go too. `useSendIntercept` only
          // watches the Host composer's own send gesture, and this action lives
          // outside that card — without this the card would linger and ride
          // along with the next ordinary message as a duplicate.
          consumeQuote(snapshot)
        },
        (error) => {
          showToast(t(sideTaskFailureKey(error)))
          console.error('dsh-select-quote: side conversation failed', error)
        },
      )
    },
    [hide, setStatus],
  )

  return { open }
}
