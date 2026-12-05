import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { composerCardOf } from '../dom/composer-host.ts'
import { scrollToAnnotation } from '../dom/scrollToAnnotation.ts'
import { t } from '../i18n.ts'
import { isSessionArchived, openDocumentSource, openSourceAndLocate, sessionTitleOf } from '../selection/navigation.ts'
import { showToast } from '../ui/toast.ts'
import {
  annotationTitle,
  bindAnnotationSession,
  clearAnnotations,
  getAnnotations,
  removeAnnotation,
  restoreAnnotations,
  subscribeAnnotations,
  updateAnnotationComment,
  type SelectionAnnotation,
} from '../state/annotation-store.ts'
import { ensureToolbarStyles, A, cx, styles } from '../styles.ts'
import { useConfig } from '../useConfig.ts'
import { handoffMarkIdOf } from '../state/handoff.ts'
import {
  ANNOTATIONS_BLOCK_OPEN,
  readComposedDraft,
} from '../protocol/annotation-protocol.ts'
import { AnnotationSummary, type AnnotationSummaryItem } from '../ui/AnnotationCardView.tsx'
import { planDraftMarker } from './useDraftMarker.ts'
import { writeDraft, type InputActionsFace } from './draft-write.ts'
import { useSendIntercept } from './useSendIntercept.ts'
import { useInlineQuotes } from './useInlineQuotes.ts'
import { readInlineQuoteDraft, removeDraftMarkerText } from './inline-quotes.ts'

export interface AnnotationPanelProps {
  useInput: <T>(selector: (state: { draft: string; draftRev: number }) => T) => T
  inputActions: InputActionsFace
  sessionId?: string
}

const EMPTY: readonly SelectionAnnotation[] = []

/**
 * True while an IME composition is in flight.
 *
 * Composition events bubble, so a capture listener on the document sees them
 * wherever the composer lives. Anything that writes the draft must check this:
 * replacing editor content mid-composition drops the composing text.
 */
function useComposing(): MutableRefObject<boolean> {
  const composing = useRef(false)
  useEffect(() => {
    const onStart = (): void => {
      composing.current = true
    }
    const onEnd = (): void => {
      composing.current = false
    }
    document.addEventListener('compositionstart', onStart, true)
    document.addEventListener('compositionend', onEnd, true)
    return () => {
      document.removeEventListener('compositionstart', onStart, true)
      document.removeEventListener('compositionend', onEnd, true)
    }
  }, [])
  return composing
}

/**
 * Composer annotation summary (`conversation.input.overlay`).
 *
 * Pending selections never enter the editor as text: the summary card is the
 * only affordance, and the JSON protocol block is folded into the draft one
 * capture-phase step before the composer's own send handler reads it.
 */
export function AnnotationPanel({
  useInput,
  inputActions,
  sessionId,
}: AnnotationPanelProps): ReactNode {
  const draft = useInput((state) => state.draft)
  const { annotationStyle } = useConfig()
  const [items, setItems] =   useState<readonly SelectionAnnotation[]>(EMPTY)
  const stackRef = useRef<HTMLDivElement | null>(null)
  const draftRef = useRef(draft)
  const actionsRef = useRef(inputActions)
  const sessionRef = useRef(sessionId)
  const foldingRef = useRef(false)
  const composing = useComposing()
  draftRef.current = draft
  actionsRef.current = inputActions
  sessionRef.current = sessionId

  const setDraft = useCallback((text: string) => {
    // Never a blind `setDraft`: on dsh 0.2.2 the composer is a Lexical editor
    // whose `setDraft` clears the document, which would drop a quote the user
    // put in first. The draft we were handed is the current one; the helper
    // rewrites it in place whenever the host offers an append-only verb.
    selfWrites.current += 1
    writeDraft(actionsRef.current, text, draftRef.current)
  }, [])

  const readNativeDraft = useCallback((): string => {
    const root = stackRef.current
    const card = root === null ? null : composerCardOf(root)
    return card === null ? draftRef.current : readInlineQuoteDraft(card) ?? draftRef.current
  }, [])

  /**
   * Bumped whenever this component rewrites the draft itself.
   *
   * The rewind path below treats *any* draft carrying a complete protocol
   * block as a withdrawn message and lifts its annotations back into the
   * pending list. The host publishes every programmatic write as a normal
   * draft change, so without this counter the plugin's own write would be read
   * back as a rewind. The restore records the stamp it ran at and bails when
   * the draft it is looking at was produced by a later self-write.
   */
  const selfWrites = useRef(0)
  /** Stamp of the newest self-write the rewind path has already accounted for. */
  const seenSelfWrite = useRef(0)

  const sync = useCallback(() => {
    setItems(getAnnotations(sessionRef.current))
  }, [])

  useEffect(() => {
    bindAnnotationSession(sessionId)
  }, [sessionId])

  useLayoutEffect(() => {
    ensureToolbarStyles()
    sync()
    return subscribeAnnotations(sync)
  }, [sync, sessionId])

  // dsh-rewind refills a withdrawn message verbatim, protocol block included
  // (it reads the durable text blocks and writes them into the composer). Undo
  // that fold here: put the annotations back into the pending summary and the
  // user's own words back into the editor, so a rewind lands on the same state
  // the message was composed from instead of a wall of JSON.
  //
  // Runs only when a COMPLETE block is present, and never for the block this
  // plugin just folded at the send gesture — a draft that merely mentions the
  // markers is left alone. `foldingRef` clears as soon as the folded draft is
  // gone from the editor (sent and cleared, or replaced by this restore).
  useLayoutEffect(() => {
    if (!draft.includes(ANNOTATIONS_BLOCK_OPEN)) {
      foldingRef.current = false
      return
    }
    if (foldingRef.current || composing.current) return
    // A draft this component produced (marker reconcile, send fold) is never a
    // rewind — reading it back is what resurrected a card the user had just
    // deleted.
    if (seenSelfWrite.current === selfWrites.current) return
    const restored = readComposedDraft(draft)
    if (restored === null) return
    foldingRef.current = true
    seenSelfWrite.current = selfWrites.current
    restoreAnnotations(sessionId, restored.annotations)
    setDraft(restored.rest)
  }, [draft, sessionId, setDraft, composing])

  const onInlineRemove = useCallback((id: string) => {
    removeAnnotation(sessionId, id)
    sync()
  }, [sessionId, sync])

  const inline = useInlineQuotes({
    rootRef: stackRef,
    items,
    style: annotationStyle,
    actions: inputActions,
    ...(sessionId === undefined ? {} : { sessionId }),
    foldingRef,
    onRemove: onInlineRemove,
  })

  /** Delete a marker the card style left behind without rebuilding the editor. */
  const stripMarker = useCallback((): void => {
    // A panel with nothing pending renders no root, so fall back to the card
    // the quote sync last worked on.
    const card = stackRef.current === null ? inline.cardRef.current : composerCardOf(stackRef.current)
    if (card === null) return
    selfWrites.current += 1
    void removeDraftMarkerText(card, actionsRef.current)
  }, [inline.cardRef])

  // Keep the draft non-empty while annotations are pending, so the Host's send
  // button and Enter stay available for an annotation-only message. The marker
  // is invisible and the submit path strips it; the user-text rule hides the
  // protocol block, and the stylesheet hides the resulting empty bubble.
  //
  // When the last annotation is removed, the marker goes too. Real words are
  // never touched. Never write while an IME composition is in flight: the host
  // store's draft goes transiently empty when composition starts, and a
  // programmatic write at that moment replaces the editor content.
  //
  // A Host rewrite drops every quote node, so with native quotes the marker is
  // never added and an inherited one is deleted in place; once the protocol
  // block is folded the draft is the message being serialized and is left alone.
  useEffect(() => {
    if (composing.current) return
    const plan = planDraftMarker(draft, items.length, {
      nativeQuotes: inline.active,
      folding: foldingRef.current,
    })
    if (plan.kind === 'rewrite') setDraft(plan.text)
    else if (plan.kind === 'strip') stripMarker()
  }, [draft, items.length, setDraft, composing, inline.active, stripMarker])

  useSendIntercept({
    itemCount: items.length,
    draftRef,
    actionsRef,
    sessionId,
    serializeQuotes: inline.active,
    readDraft: readNativeDraft,
    onSelfWrite: () => {
      selfWrites.current += 1
    },
    onFolded: () => setItems(EMPTY),
    foldingRef,
  })

  // Reserve draft height under the absolute summary (1/5-width card).
  useEffect(() => {
    if (inline.active) return
    const element = stackRef.current
    if (!element) return
    const card = composerCardOf(element)
    if (!card) return
    const apply = (): void => {
      card.style.setProperty('--dsq-quote-pad', `${element.offsetHeight + 16}px`)
    }
    card.classList.add(styles.cardPad)
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(element)
    return () => {
      observer.disconnect()
      card.classList.remove(styles.cardPad)
      card.style.removeProperty('--dsq-quote-pad')
    }
  }, [items, inline.active])

  const onRemoveAll = useCallback(() => {
    clearAnnotations(sessionRef.current, 'discarded')
    setItems(EMPTY)
  }, [])

  const dropIfEmpty = useCallback(() => {
    setItems(getAnnotations(sessionRef.current))
  }, [])

  const onItemSelect = useCallback((index: number, item: AnnotationSummaryItem) => {
    if (item.document) {
      openDocumentSource(item.document)
      return
    }
    scrollToAnnotation(index + 1, item.text, { markId: item.id })
  }, [])

  const onItemRemove = useCallback((_index: number, item: AnnotationSummaryItem) => {
    const currentSessionId = sessionRef.current
    if (item.id) {
      removeAnnotation(currentSessionId, item.id)
    } else {
      // Fallback: drop by text match.
      const current = getAnnotations(currentSessionId)
      const hit = current.find((entry) => entry.text === item.text)
      if (hit) removeAnnotation(currentSessionId, hit.id)
    }
    dropIfEmpty()
  }, [dropIfEmpty])

  const onItemEdit = useCallback((_index: number, item: AnnotationSummaryItem, comment: string) => {
    const currentSessionId = sessionRef.current
    const id = item.id ?? getAnnotations(currentSessionId).find((entry) => entry.text === item.text)?.id
    if (!id) return
    updateAnnotationComment(currentSessionId, id, comment)
    sync()
  }, [sync])

  /**
   * "From: <source>" opens the source conversation and flashes its arrow mark.
   * A cross-session item has no mark in THIS transcript by design, so this is
   * the only jump; nothing is searched by text here.
   */
  const onItemOrigin = useCallback((_index: number, item: AnnotationSummaryItem) => {
    const origin = item.origin
    if (!origin) return
    const live = sessionTitleOf(origin.sessionId, origin.title)
    if (isSessionArchived(origin.sessionId)) {
      showToast(t('handoff.archived', { title: live }))
      return
    }
    const entry = getAnnotations(sessionRef.current).find((candidate) => candidate.id === item.id)
    const handoffId = origin.handoffId ?? entry?.origin?.handoffId
    openSourceAndLocate({
      sessionId: origin.sessionId,
      text: entry?.text ?? item.text,
      ...(entry ? { sources: entry.sources } : {}),
      ...(handoffId ? { markId: handoffMarkIdOf(handoffId) } : {}),
    })
  }, [])

  if (!sessionId || items.length === 0) return null
  if (inline.active) return <div ref={stackRef} hidden />

  return (
    <div
      ref={stackRef}
      className={cx(A.col, styles.cardStack)}
    >
      <AnnotationSummary
        count={items.length}
        items={items.map((item) => {
          const document = item.sources.find((source) => source.document !== undefined)?.document
          return {
            id: item.id,
            title: annotationTitle(item),
            text: item.text,
            comment: item.comment,
            ...(document ? { document } : {}),
            ...(item.origin
              ? {
                  origin: {
                    sessionId: item.origin.sessionId,
                    title: sessionTitleOf(item.origin.sessionId, item.origin.title),
                    archived: isSessionArchived(item.origin.sessionId),
                    ...(item.origin.handoffId ? { handoffId: item.origin.handoffId } : {}),
                  },
                }
              : {}),
          }
        })}
        onRemoveAll={onRemoveAll}
        onItemSelect={onItemSelect}
        onItemRemove={onItemRemove}
        onItemEdit={onItemEdit}
        onItemOrigin={onItemOrigin}
      />
    </div>
  )
}

/** Alias kept for overlay registration. */
export const QuoteCard = AnnotationPanel
