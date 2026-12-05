import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { composerCardOf } from '../dom/composer-host.ts'
import {
  scheduleInlineQuotePreviewClose,
  showInlineQuotePreview,
} from '../dom/chipPreview.ts'
import type { SelectionAnnotation } from '../state/annotation-store.ts'
import { getAnnotations } from '../state/annotation-store.ts'
import type { AnnotationStyle } from '../config.ts'
import type { InputActionsFace } from './draft-write.ts'
import {
  inlineQuoteNodes,
  insertInlineQuote,
  removeInlineQuote,
  removeRestoredQuoteText,
  tagInlineQuote,
  watchInlineQuotes,
} from './inline-quotes.ts'

interface InlineQuotesInput {
  readonly rootRef: MutableRefObject<HTMLDivElement | null>
  readonly items: readonly SelectionAnnotation[]
  readonly style: AnnotationStyle
  readonly actions: InputActionsFace
  readonly sessionId?: string
  /** True while the protocol block folded at the send gesture may still be in the editor. */
  readonly foldingRef?: MutableRefObject<boolean>
  readonly onRemove: (id: string) => void
}

/** Keep Host quote nodes and the pending annotation list in one-to-one sync. */
export function useInlineQuotes({
  rootRef,
  items,
  style,
  actions,
  sessionId,
  foldingRef,
  onRemove,
}: InlineQuotesInput): { active: boolean; unavailable: boolean; cardRef: MutableRefObject<HTMLElement | null> } {
  const [unavailable, setUnavailable] = useState(false)
  const nodesRef = useRef(new Map<string, HTMLElement>())
  /** The composer card the last pass worked on; outlives a panel that renders nothing. */
  const cardRef = useRef<HTMLElement | null>(null)
  const queueRef = useRef(Promise.resolve())
  const mountedRef = useRef(true)
  const sessionRef = useRef(sessionId)
  sessionRef.current = sessionId

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const run = async (): Promise<void> => {
      if (!mountedRef.current) return
      const root = rootRef.current
      const firstNode = nodesRef.current.values().next().value as HTMLElement | undefined
      const card = root === null ? null : composerCardOf(root)
      const owner = card ?? firstNode?.closest<HTMLElement>('[data-composer-card]') ?? null
      if (owner === null) return
      cardRef.current = owner

      const removeAll = (): void => {
        for (const node of nodesRef.current.values()) removeInlineQuote(node)
        nodesRef.current.clear()
      }
      const bind = (node: HTMLElement, item: SelectionAnnotation, index: number): void => {
        const show = (): void => {
          const live = getAnnotations(sessionId).find((entry) => entry.id === item.id) ?? item
          showInlineQuotePreview(node, live, index + 1)
        }
        node.addEventListener('pointerenter', show)
        node.addEventListener('pointerleave', scheduleInlineQuotePreviewClose)
        node.addEventListener('focusin', show)
        node.addEventListener('click', (event) => {
          if (event.target instanceof Element && event.target.closest('button, [data-removable]') !== null) return
          show()
        })
      }

      for (const [id, node] of nodesRef.current) {
        if (node.isConnected && owner.contains(node)) continue
        nodesRef.current.delete(id)
      }
      const untagged = inlineQuoteNodes(owner).filter((node) => !node.hasAttribute('data-dsq-inline-quote'))
      for (const [index, item] of items.entries()) {
        if (nodesRef.current.has(item.id)) continue
        const at = untagged.findIndex((node) =>
          node.querySelector('[data-quote-preview-text]')?.textContent === item.text,
        )
        if (at < 0) continue
        const node = untagged.splice(at, 1)[0]
        tagInlineQuote(node, item.id)
        nodesRef.current.set(item.id, node)
        bind(node, item, index)
      }

      for (const item of items) {
        if (nodesRef.current.has(item.id)) continue
        await removeRestoredQuoteText(owner, actions, item.text)
      }

      if (style !== 'quote' || typeof actions.insertQuote !== 'function') {
        removeAll()
        setUnavailable(style === 'quote')
        return
      }

      setUnavailable(false)
      // A fold in flight owns the editor: clearing the pending list is not a
      // request to delete the quotes that were just folded into the message.
      if (!foldingRef?.current) {
        const wanted = new Set(items.map((item) => item.id))
        for (const [id, node] of nodesRef.current) {
          if (wanted.has(id)) continue
          removeInlineQuote(node)
          nodesRef.current.delete(id)
        }
      }

      for (const [index, item] of items.entries()) {
        if (!mountedRef.current || sessionRef.current !== sessionId) return
        if (nodesRef.current.has(item.id)) continue
        const node = await insertInlineQuote(owner, actions, item.text)
        if (!mountedRef.current || sessionRef.current !== sessionId) {
          if (node !== null) removeInlineQuote(node)
          return
        }
        if (node === null) {
          removeAll()
          setUnavailable(true)
          return
        }
        tagInlineQuote(node, item.id)
        nodesRef.current.set(item.id, node)
        bind(node, item, index)
      }
    }
    queueRef.current = queueRef.current.then(run, run)
  }, [rootRef, items, style, actions, sessionId])

  useEffect(() => {
    const root = rootRef.current
    const card = root === null ? null : composerCardOf(root)
    if (card === null || style !== 'quote' || unavailable) return
    return watchInlineQuotes(card, (id) => {
      nodesRef.current.delete(id)
      onRemove(id)
    })
  }, [rootRef, style, unavailable, onRemove, items.length])

  return { active: style === 'quote' && !unavailable, unavailable, cardRef }
}
