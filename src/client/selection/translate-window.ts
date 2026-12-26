/**
 * Pure geometry for the pinned translation window. Kept apart from the React
 * view so clamping (drag, restore, viewport resize) is testable without DOM.
 */

export const TRANSLATE_WINDOW_MARGIN = 8

export interface TranslateWindowSize {
  readonly width: number
  readonly height: number
}

export interface TranslateWindowViewport {
  readonly width: number
  readonly height: number
}

export interface TranslateWindowPosition {
  readonly left: number
  readonly top: number
}

export interface TranslateWindowAnchor extends TranslateWindowPosition, TranslateWindowSize {}

export interface TranslateWindowState extends TranslateWindowPosition {
  readonly pinned: boolean
}

function safeMarginOf(margin: number): number {
  return Number.isFinite(margin) ? Math.max(0, margin) : TRANSLATE_WINDOW_MARGIN
}

function axis(value: number, size: number, viewport: number, margin: number): number {
  const start = Number.isFinite(value) ? value : 0
  const max = Math.max(margin, viewport - Math.max(0, size) - margin)
  return Math.min(Math.max(start, margin), max)
}

/** Keep the whole window inside the viewport, with an 8px breathing margin. */
export function clampTranslateWindow(
  left: number,
  top: number,
  size: TranslateWindowSize,
  viewport: TranslateWindowViewport,
  margin = TRANSLATE_WINDOW_MARGIN,
): TranslateWindowPosition {
  const safeMargin = safeMarginOf(margin)
  return {
    left: axis(left, size.width, viewport.width, safeMargin),
    top: axis(top, size.height, viewport.height, safeMargin),
  }
}

/**
 * Place a newly pinned window in the vicinity of the current selection: below
 * it when there is room, otherwise above it, while keeping the window inside
 * the viewport horizontally and vertically.
 */
export function placeTranslateWindowNear(
  anchor: TranslateWindowAnchor,
  size: TranslateWindowSize,
  viewport: TranslateWindowViewport,
  margin = TRANSLATE_WINDOW_MARGIN,
): TranslateWindowPosition {
  const safeMargin = safeMarginOf(margin)
  const left = anchor.left + anchor.width / 2 - size.width / 2
  const below = anchor.top + anchor.height + safeMargin
  const above = anchor.top - size.height - safeMargin
  const fitsBelow = below + size.height <= viewport.height - safeMargin
  const fitsAbove = above >= safeMargin
  const top = fitsBelow || !fitsAbove ? below : above
  return clampTranslateWindow(left, top, size, viewport, safeMargin)
}
