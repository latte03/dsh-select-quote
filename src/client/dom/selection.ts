/** Selection snapshot used by the floating toolbar. */
import { getConfig, type ToolbarPlacement } from '../config.ts'
import type { DocumentSource } from '../protocol/annotation-protocol.ts'
import { floatingLayerFor, type FloatingLayer } from './floating-layer.ts'
import { readDocumentSource } from './document-locator.ts'
import { rangeOffsetsInFlowItem, type MessageLocator } from './message-text.ts'
import { selectionSurfaceOf, type SelectionSurface } from './selection-surface.ts'

export interface SelectionSnapshot {
  /** Trimmed selected text. */
  readonly text: string
  /** Which selectable surface raised the quote UI. */
  readonly surface: SelectionSurface
  /**
   * Toolbar anchor inside the surface's scroll layer: center-x / top-y in
   * content coordinates (they move with the scrolled content).
   */
  readonly left: number
  readonly top: number
  /** The toolbar hangs under the first line (preference, or no room above). */
  readonly below: boolean
  /** Bottom of the whole selection (content coords), for the comment popover. */
  readonly selectionBottom: number
  /** Scroll container the toolbar portals into (clips and stacks with it). */
  readonly layer: FloatingLayer
  /** Where the selection lives in the transcript, when it resolves. */
  readonly source?: MessageLocator
  /** File preview locator for Sidebar PDF, Office, text, Markdown and code selections. */
  readonly document?: DocumentSource
  /** href of the anchor the selection sits in, when it sits in one. */
  readonly anchorHref?: string
}

const TOOLBAR_OFFSET = 12
const BELOW_GAP = 8
/** Estimated toolbar height; only used to decide above vs below at content top. */
const TOOLBAR_HEIGHT = 40
const VIEWPORT_MARGIN = 12
const LINE_TOP_TOLERANCE = 3

/**
 * True only for the resident composer / inputs — never for transcript text.
 * (A broad `isContentEditable` / `role=textbox` walk rejects legitimate chat
 * selections when an ancestor is editable.)
 */
function isInsideComposerInput(node: Node | null): boolean {
  let current: Node | null = node
  while (current) {
    if (current instanceof HTMLElement) {
      if (current.closest('[data-dsq-toolbar]')) return true
      if (current.matches('textarea, input, [data-lexical-editor="true"]')) return true
      if (current.closest('[data-composer-card]') && current.isContentEditable) return true
    }
    current = current.parentNode
  }
  return false
}

function mergeRects(rects: DOMRect[]): DOMRect {
  const left = Math.min(...rects.map((rect) => rect.left))
  const right = Math.max(...rects.map((rect) => rect.right))
  const top = Math.min(...rects.map((rect) => rect.top))
  const bottom = Math.max(...rects.map((rect) => rect.bottom))
  return DOMRect.fromRect({
    height: bottom - top,
    width: right - left,
    x: left,
    y: top,
  })
}

function getRangeFirstLineRect(range: Range): DOMRect | undefined {
  const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0)
  if (rects.length === 0) {
    const rect = range.getBoundingClientRect()
    return rect.width > 0 || rect.height > 0 ? rect : undefined
  }
  const firstTop = Math.min(...rects.map((rect) => rect.top))
  const firstLineRects = rects.filter((rect) => Math.abs(rect.top - firstTop) <= LINE_TOP_TOLERANCE)
  return mergeRects(firstLineRects)
}

/**
 * Resolve the toolbar side from the user preference and the two fits.
 *
 * `above` keeps the shipped behaviour: above the first line, flipping below
 * only when the transcript top leaves no room. `below` flips back up when the
 * toolbar would cross the visible bottom edge; if neither side fits (a tiny
 * viewport), the preference wins.
 */
export function toolbarHangsBelow(
  preferred: ToolbarPlacement,
  aboveFits: boolean,
  belowFits: boolean,
): boolean {
  if (preferred === 'below') return belowFits || !aboveFits
  return !aboveFits
}

/** Keep the centered toolbar inside the visible horizontal band. */
function anchorX(rect: DOMRect, bounds: DOMRect): number {
  const center = rect.left + rect.width / 2
  const min = bounds.left + VIEWPORT_MARGIN
  const max = Math.max(min, bounds.right - VIEWPORT_MARGIN)
  return Math.min(Math.max(center, min), max)
}

/**
 * Horizontal correction for a toolbar centered on the selection.
 *
 * Centering alone keeps the anchor point inside the band, but the toolbar has
 * width: near either edge half of it lands outside the clipped scroller. After
 * mount (when the width is measurable), shift the whole bar back inside the
 * visible band. A bar wider than the band is centered instead, since neither
 * edge can be satisfied then.
 */
export function toolbarShiftWithin(
  box: { readonly left: number; readonly right: number; readonly width: number },
  bounds: { readonly left: number; readonly right: number },
  margin: number = VIEWPORT_MARGIN,
): number {
  const bandLeft = bounds.left + margin
  const bandRight = bounds.right - margin
  const bandWidth = bandRight - bandLeft
  if (bandWidth <= 0) return 0
  if (box.width >= bandWidth) {
    return (bandLeft + bandRight) / 2 - (box.left + box.width / 2)
  }
  if (box.left < bandLeft) return bandLeft - box.left
  if (box.right > bandRight) return bandRight - box.right
  return 0
}

/**
 * True when the selection's first line still touches the viewport.
 *
 * The toolbar anchors to that line, so once it has scrolled fully out of
 * view there is nothing to anchor to and the snapshot reads as "gone" — the
 * toolbar hides and comes back when the user scrolls to the selection again
 * (scroll re-reads the selection). A partially visible line still counts:
 * `toolbarPosition` parks the toolbar at the viewport edge in that case.
 */
function isFirstLineOnScreen(rect: DOMRect): boolean {
  return (
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  )
}

/**
 * First-line box of the live selection in viewport coordinates.
 *
 * The keyboard entry has no pointer to anchor to, so it opens the same menu
 * beside the selected words; the first line is what the reader is looking at.
 */
export function selectionFirstLineRect(): DOMRect | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  return getRangeFirstLineRect(selection.getRangeAt(0)) ?? null
}

/**
 * Read the live selection when it is a non-empty range inside one selectable
 * surface — a conversation message or a Sidebar file preview — and outside the
 * composer / our own chrome.
 */
export function readSelectionSnapshot(toolbarRoot?: HTMLElement | null): SelectionSnapshot | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null

  const { anchorNode, focusNode } = selection
  if (!anchorNode || !focusNode) return null
  if (isInsideComposerInput(anchorNode) || isInsideComposerInput(focusNode)) return null
  if (toolbarRoot?.contains(anchorNode) || toolbarRoot?.contains(focusNode)) return null
  // Both ends must live in the same surface: selecting across the transcript
  // and the Sidebar (or over app chrome) is not a quote.
  const surface = selectionSurfaceOf(anchorNode)
  if (surface === null || selectionSurfaceOf(focusNode) !== surface) return null

  const text = selection.toString().replace(/\r\n/g, '\n').trim()
  if (!text) return null

  const rect = getRangeFirstLineRect(selection.getRangeAt(0))
  if (!rect) return null
  // Scrolled out of view: no anchor for the toolbar (see isFirstLineOnScreen).
  if (!isFirstLineOnScreen(rect)) return null

  const layer = floatingLayerFor(anchorNode)
  const bounds = layer.bounds()
  const x = anchorX(rect, bounds)
  // Content coordinates: the anchor moves with the scrolled text, and the
  // scroller clips it. No top clamp — a toolbar above the first line must slide
  // under the transcript's top edge (the header) like the content itself.
  const above = layer.toContent(x, rect.top - TOOLBAR_OFFSET)
  // At the very top of the transcript there is no room above the first line at
  // all; hanging it under the line is better than clipping it away entirely.
  const aboveFits = above.top >= TOOLBAR_HEIGHT
  // Below must clear the scroller's own bottom edge, which already stops at the
  // composer seat in the overlay layout.
  const belowFits = rect.bottom + BELOW_GAP + TOOLBAR_HEIGHT <= bounds.bottom
  const below = toolbarHangsBelow(getConfig().toolbarPlacement, aboveFits, belowFits)
  const anchor = below ? layer.toContent(x, rect.bottom + BELOW_GAP) : above
  // The comment popover starts under the whole selection, not under the
  // toolbar: the toolbar sits only 12px above the first line, so a popover
  // anchored to it would cover the selected words.
  const range = selection.getRangeAt(0)
  const union = range.getBoundingClientRect()
  const selectionBottom = layer.toContent(0, union.height > 0 ? union.bottom : rect.bottom).top
  const source = rangeOffsetsInFlowItem(range)
  const documentSource = surface === 'sidebarFile' ? readDocumentSource(range, text) : undefined
  // A selection over a link's wording is still "a link" as far as the user is
  // concerned, so carry the anchor's href for the open action.
  const anchorElement = anchorNode instanceof Element ? anchorNode : anchorNode.parentElement
  const anchorHref = anchorElement?.closest('a[href]')?.getAttribute('href') ?? undefined
  return {
    text,
    surface,
    left: anchor.left,
    top: anchor.top,
    below,
    selectionBottom,
    layer,
    ...(source ? { source } : {}),
    ...(documentSource ? { document: documentSource } : {}),
    ...(anchorHref ? { anchorHref } : {}),
  }
}

export function clearNativeSelection(): void {
  window.getSelection()?.removeAllRanges()
}

/**
 * Put text on the clipboard, falling back to the legacy selection copy.
 *
 * The async Clipboard API is the good path, but it is not always available in
 * practice: it rejects with `NotAllowedError` when the document is not focused
 * (a popover opened over an unfocused window, DevTools holding focus, an
 * embedded frame) and on origins the browser does not treat as secure. Only
 * reaching for the fallback when the API is *missing* turned every one of those
 * into a hard failure — the copy button reported "copy failed" and the text was
 * lost. Try the API, and on rejection fall back before giving up.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Fall through: the legacy path needs no permission, only a selection.
    }
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '-9999px'
  document.body.appendChild(area)
  const previous = document.activeElement
  area.select()
  let copied = false
  try {
    copied = document.execCommand('copy')
  } finally {
    area.remove()
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
  }
  if (!copied) throw new Error('the clipboard rejected the copy')
}
