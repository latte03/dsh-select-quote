/**
 * Translation flow: target resolution, one streaming request, cache, copy
 * feedback, popover placement/keys/focus, and the pinned fixed window's
 * lifecycle. The toolbar owns the selection surface and calls `reset()`
 * whenever it closes; an open pinned window owns its session and survives
 * `reset()` so the popover can be dismissed without aborting the window.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react'
import { getConfig } from '../config.ts'
import { clearNativeSelection, copyText, type SelectionSnapshot } from '../dom/selection.ts'
import { activeLocale, t } from '../i18n.ts'
import { runtime } from '../runtime.ts'
import {
  createBrowserTranslateWindowPersistence,
} from '../state/translate-window-storage.ts'
import type { TranslateWindowPersistence } from '../state/translate-window-persistence.ts'
import {
  MAX_TRANSLATE_CHARS,
  resolveTranslatePrompt,
  resolveTranslateTarget,
  type TranslateLanguage,
} from '../translate.ts'
import { readTranslation, writeTranslation } from '../translate-cache.ts'
import { dismissHostPill } from './host-surface.ts'
import {
  clampTranslateWindow,
  placeTranslateWindowNear,
  TRANSLATE_WINDOW_MARGIN,
  type TranslateWindowAnchor,
  type TranslateWindowPosition,
  type TranslateWindowSize,
  type TranslateWindowState,
} from './translate-window.ts'
import type { TranslationState } from './translation-view.ts'
import type { SelectionPhase } from './useSelectionWatcher.ts'

export interface TranslatePopoverInput {
  readonly sessionId?: string
  readonly phase: SelectionPhase
  readonly touch: boolean
  readonly commentWrapRef: MutableRefObject<HTMLElement | null>
  /** Re-places the popover; it grows while the translation streams in. */
  readonly placeCommentPop: () => void
  readonly hide: () => void
  readonly setStatus: (value: string | null) => void
  readonly setActive: (snapshot: SelectionSnapshot | null) => void
  readonly dismissMenu: () => boolean
  readonly setPhase: (phase: SelectionPhase) => void
}

const FALLBACK_WINDOW_SIZE = { width: 360, height: 220 }

function currentViewport(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1024, height: 768 }
  return { width: window.innerWidth, height: window.innerHeight }
}

/** Viewport box of the live selection, used to anchor a first-time pin. */
function currentSelectionAnchor(): TranslateWindowAnchor | null {
  if (typeof window === 'undefined') return null
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  const rect = selection.getRangeAt(0).getBoundingClientRect()
  if (rect.width <= 0 && rect.height <= 0) return null
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

export function useTranslatePopover(input: TranslatePopoverInput) {
  const {
    sessionId,
    phase,
    touch,
    commentWrapRef,
    placeCommentPop,
    hide,
    setStatus,
    setActive,
    dismissMenu,
    setPhase,
  } = input
  const [translation, setTranslation] = useState<TranslationState | null>(null)
  const [target, setTarget] = useState<TranslateLanguage>('en')
  const [copied, setCopied] = useState(false)
  const [quoteText, setQuoteText] = useState('')
  const quoteTextRef = useRef('')
  const [windowState, setWindowState] = useState<TranslateWindowState | null>(null)
  const windowStateRef = useRef<TranslateWindowState | null>(null)
  const windowOpenRef = useRef(false)
  const windowPinnedRef = useRef(false)
  const windowRef = useRef<HTMLDivElement | null>(null)
  const persistenceRef = useRef<TranslateWindowPersistence | null>(null)
  /** Invalidates a late response after close, stop, or a new target. */
  const runRef = useRef(0)
  /** Aborts the host call and its stream when the surface or target changes. */
  const controllerRef = useRef<AbortController | null>(null)
  const copiedTimerRef = useRef<number | null>(null)

  const persistence = useCallback((): TranslateWindowPersistence => {
    if (persistenceRef.current === null) {
      persistenceRef.current = createBrowserTranslateWindowPersistence()
    }
    return persistenceRef.current
  }, [])

  const applyWindowState = useCallback((next: TranslateWindowState | null): void => {
    windowStateRef.current = next
    windowOpenRef.current = next !== null
    windowPinnedRef.current = next?.pinned ?? false
    setWindowState(next)
  }, [])

  const saveWindow = useCallback(
    (state: TranslateWindowState): void => {
      persistence().save({
        left: Math.round(state.left),
        top: Math.round(state.top),
        pinned: state.pinned,
      })
    },
    [persistence],
  )

  const setQuote = useCallback((text: string): void => {
    quoteTextRef.current = text
    setQuoteText(text)
  }, [])

  /** Run one translation; a later attempt invalidates and aborts this stream. */
  const request = useCallback(
    (text: string, nextTarget: TranslateLanguage) => {
      const run = runtime.translate
      controllerRef.current?.abort()
      controllerRef.current = null
      const generation = ++runRef.current
      setCopied(false)
      if (text.length > MAX_TRANSLATE_CHARS) {
        setTranslation({ status: 'tooLong' })
        return
      }
      // The key mirrors exactly what the host will send: the same text, target,
      // route and resolved prompt, under the same session. A hit skips the call
      // entirely and paints the finished translation at once.
      const settings = getConfig()
      const cacheKey = {
        text,
        target: nextTarget,
        provider: settings.translateProvider.trim(),
        model: settings.translateModel.trim(),
        reasoningEffort: settings.translateReasoningEffort.trim(),
        prompt: resolveTranslatePrompt(settings.translatePrompt, nextTarget),
        sessionId: sessionId ?? '',
      }
      const cached = readTranslation(cacheKey)
      if (cached !== undefined) {
        setTranslation({ status: 'done', text: cached })
        return
      }
      if (!run) {
        console.warn('dsh-select-quote: translation is unavailable; the remote is not mounted')
        setTranslation({ status: 'unavailable' })
        return
      }
      const controller = new AbortController()
      controllerRef.current = controller
      setTranslation({ status: 'pending' })
      void run(text, nextTarget, controller.signal, (event) => {
        if (generation !== runRef.current) return
        if (event.type === 'thinking') {
          setTranslation((previous) => ({
            status: 'pending',
            text: previous?.text,
            reasoning: previous?.reasoning,
            thinking: event.active,
          }))
          return
        }
        if (event.type === 'reasoning') {
          setTranslation((previous) => ({
            status: 'pending',
            text: previous?.text,
            reasoning: event.text,
            thinking: true,
          }))
          return
        }
        if (event.type === 'text') {
          setTranslation((previous) => ({
            status: 'pending',
            text: event.text,
            reasoning: previous?.reasoning,
            thinking: false,
          }))
          return
        }
        writeTranslation(cacheKey, event.text)
        setTranslation((previous) => ({
          status: 'done',
          text: event.text,
          reasoning: previous?.reasoning,
        }))
      }).then(
        () => {
          if (generation === runRef.current) controllerRef.current = null
        },
        (error) => {
          if (generation !== runRef.current || controller.signal.aborted) return
          controllerRef.current = null
          const detail = error instanceof Error ? error.message : String(error)
          console.error('dsh-select-quote: translation failed', {
            target: nextTarget,
            chars: text.length,
            error,
          })
          setTranslation((previous) => ({
            status: 'error',
            text: previous?.text,
            reasoning: previous?.reasoning,
            error: detail,
          }))
        },
      )
    },
    [sessionId],
  )

  const clearSession = useCallback((): void => {
    runRef.current += 1
    controllerRef.current?.abort()
    controllerRef.current = null
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current)
      copiedTimerRef.current = null
    }
    setTranslation(null)
    setCopied(false)
    quoteTextRef.current = ''
    setQuoteText('')
  }, [])

  const openWindow = useCallback(
    (
      text: string,
      nextTarget: TranslateLanguage,
      pinned: boolean,
      position: { left: number; top: number },
    ): void => {
      const clamped = clampTranslateWindow(
        position.left,
        position.top,
        FALLBACK_WINDOW_SIZE,
        currentViewport(),
      )
      const next: TranslateWindowState = { left: clamped.left, top: clamped.top, pinned }
      applyWindowState(next)
      saveWindow(next)
      setQuote(text)
      setTarget(nextTarget)
      request(text, nextTarget)
    },
    [applyWindowState, request, saveWindow, setQuote],
  )

  /** Open the translate surface for the latched quote and start at once. */
  const begin = useCallback(
    (snapshot: SelectionSnapshot) => {
      const text = snapshot.text
      const nextTarget = resolveTranslateTarget(
        text,
        getConfig().translateTarget,
        activeLocale(),
      )
      setStatus(null)
      if (windowOpenRef.current) {
        // The pinned window is a singleton: a new selection translates in place
        // and aborts the previous stream. Keep its position and pin state.
        dismissHostPill()
        dismissMenu()
        clearNativeSelection()
        setActive(null)
        setPhase('idle')
        setQuote(text)
        setTarget(nextTarget)
        request(text, nextTarget)
        return
      }
      const saved = persistence().load()
      if (saved?.pinned === true) {
        // An unclean shutdown left a pinned window; restore it at its saved
        // viewport position instead of falling back to a transient popover.
        dismissHostPill()
        dismissMenu()
        clearNativeSelection()
        setActive(null)
        setPhase('idle')
        openWindow(text, nextTarget, true, saved)
        return
      }
      setActive(snapshot)
      dismissMenu()
      setPhase('translate')
      setQuote(text)
      setTarget(nextTarget)
      request(text, nextTarget)
    },
    [
      dismissMenu,
      openWindow,
      persistence,
      request,
      setActive,
      setPhase,
      setQuote,
      setStatus,
    ],
  )

  const changeTarget = useCallback(
    (nextTarget: TranslateLanguage) => {
      if (quoteTextRef.current.length === 0) return
      setTarget(nextTarget)
      // The same live config the settings page edits: the next selection and
      // the settings row both start from this pick.
      runtime.setConfigField?.('translateTarget', nextTarget)
      request(quoteTextRef.current, nextTarget)
    },
    [request],
  )

  const copy = useCallback(() => {
    if (translation?.status !== 'done' || translation.text === undefined) return
    void copyText(translation.text).then(
      () => {
        setCopied(true)
        if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current)
        copiedTimerRef.current = window.setTimeout(() => {
          copiedTimerRef.current = null
          setCopied(false)
        }, 1600)
      },
      () => setStatus(t('toolbar.copyFailed')),
    )
  }, [setStatus, translation])

  const retry = useCallback(() => {
    if (quoteTextRef.current.length === 0) return
    request(quoteTextRef.current, target)
  }, [request, target])

  /** Stop streaming but keep the surface (and the text received so far). */
  const stop = useCallback(() => {
    const controller = controllerRef.current
    if (controller === null) return
    runRef.current += 1
    controller.abort()
    controllerRef.current = null
    setTranslation((previous): TranslationState | null =>
      previous !== null && previous.status === 'pending'
        ? { ...previous, status: 'stopped' }
        : previous,
    )
  }, [])

  const close = useCallback(() => {
    clearNativeSelection()
    hide()
  }, [hide])

  /** Drop the transient stream and its UI; a pinned window owns its session. */
  const reset = useCallback(() => {
    if (windowOpenRef.current) return
    clearSession()
  }, [clearSession])

  /**
   * Promote the transient popover into the fixed window. The stream is left
   * untouched (not aborted and not restarted). A remembered window position
   * wins; without one the window lands next to the current selection (below it
   * if there is room, otherwise above), clamped into the viewport.
   */
  const pin = useCallback(() => {
    const text = quoteTextRef.current
    if (text.length === 0) return
    const viewport = currentViewport()
    const pop = commentWrapRef.current
    const popRect = pop?.getBoundingClientRect()
    const size: TranslateWindowSize =
      popRect !== undefined && popRect.width > 0 && popRect.height > 0
        ? { width: popRect.width, height: popRect.height }
        : FALLBACK_WINDOW_SIZE
    const saved = persistence().load()
    let position: TranslateWindowPosition
    let clampSize = FALLBACK_WINDOW_SIZE
    if (saved !== null) {
      position = saved
    } else {
      const selection = currentSelectionAnchor()
      if (selection !== null) {
        position = placeTranslateWindowNear(selection, size, viewport)
        clampSize = size
      } else if (popRect !== undefined) {
        position = { left: popRect.left, top: popRect.top }
        clampSize = size
      } else {
        position = {
          left: viewport.width - FALLBACK_WINDOW_SIZE.width - TRANSLATE_WINDOW_MARGIN,
          top: TRANSLATE_WINDOW_MARGIN,
        }
      }
    }
    const clamped = clampTranslateWindow(
      position.left,
      position.top,
      clampSize,
      viewport,
    )
    const next: TranslateWindowState = { left: clamped.left, top: clamped.top, pinned: true }
    applyWindowState(next)
    saveWindow(next)
    dismissHostPill()
    dismissMenu()
    clearNativeSelection()
    setStatus(null)
    setActive(null)
    setPhase('idle')
  }, [
    applyWindowState,
    commentWrapRef,
    dismissMenu,
    persistence,
    saveWindow,
    setActive,
    setPhase,
    setStatus,
  ])

  const togglePin = useCallback(() => {
    const current = windowStateRef.current
    if (current === null) return
    const next: TranslateWindowState = { ...current, pinned: !current.pinned }
    applyWindowState(next)
    saveWindow(next)
  }, [applyWindowState, saveWindow])

  const moveWindow = useCallback(
    (left: number, top: number, commit = false): void => {
      const current = windowStateRef.current
      if (current === null) return
      const next: TranslateWindowState = { ...current, left, top }
      applyWindowState(next)
      if (commit) saveWindow(next)
    },
    [applyWindowState, saveWindow],
  )

  const closeWindow = useCallback(() => {
    const current = windowStateRef.current
    if (current !== null) {
      // Closing forgets the pinned state (the next translate opens as a
      // transient popover) while keeping the last position for the next pin.
      persistence().save({
        left: Math.round(current.left),
        top: Math.round(current.top),
        pinned: false,
      })
    }
    clearSession()
    applyWindowState(null)
  }, [applyWindowState, clearSession, persistence])

  const closeUnpinnedWindow = useCallback(() => {
    if (!windowOpenRef.current || windowPinnedRef.current) return
    closeWindow()
  }, [closeWindow])

  // The result area grows while text streams in; re-place once per frame so a
  // flipped popover keeps clearing the selection and the viewport edge.
  const placeFrameRef = useRef<number | null>(null)
  const schedulePlace = useCallback(() => {
    if (placeFrameRef.current !== null) return
    placeFrameRef.current = window.requestAnimationFrame(() => {
      placeFrameRef.current = null
      placeCommentPop()
    })
  }, [placeCommentPop])
  useEffect(
    () => () => {
      if (placeFrameRef.current !== null) {
        window.cancelAnimationFrame(placeFrameRef.current)
        placeFrameRef.current = null
      }
    },
    [],
  )
  useLayoutEffect(() => {
    if (phase !== 'translate') return
    schedulePlace()
  }, [phase, schedulePlace, target, translation])

  // No input owns the transient popover or an idle pinned window, so Escape is
  // handled at the window. An open language menu owns its own Escape; leave
  // that press to it. While another phase (comment/hand-off) is open, its own
  // key handling owns Escape and the pinned window stays put.
  const windowOpen = windowState !== null
  useEffect(() => {
    const popoverOwnsEscape = phase === 'translate'
    const windowOwnsEscape = phase === 'idle' && windowOpen
    if (!popoverOwnsEscape && !windowOwnsEscape) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const focused = document.activeElement
      if (focused instanceof Element && focused.closest('[data-dsq-menu]') !== null) return
      event.preventDefault()
      if (popoverOwnsEscape) {
        clearNativeSelection()
        hide()
      } else {
        closeWindow()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeWindow, hide, phase, windowOpen])

  // Keyboard opens land on the language button; the popover has no text field
  // to focus. Touch keeps the sheet free of a raised keyboard.
  useEffect(() => {
    if (phase !== 'translate' || touch) return
    queueMicrotask(() => {
      commentWrapRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    })
  }, [commentWrapRef, phase, touch])

  return {
    translation,
    target,
    copied,
    window: windowState,
    windowText: quoteText,
    windowRef,
    begin,
    changeTarget,
    copy,
    retry,
    stop,
    close,
    reset,
    pin,
    togglePin,
    moveWindow,
    closeWindow,
    closeUnpinnedWindow,
  }
}
