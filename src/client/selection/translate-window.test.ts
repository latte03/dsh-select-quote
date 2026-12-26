import { describe, expect, it } from 'vitest'
import { clampTranslateWindow, TRANSLATE_WINDOW_MARGIN } from './translate-window.ts'

const viewport = { width: 1000, height: 800 }
const size = { width: 360, height: 220 }

describe('clampTranslateWindow', () => {
  it('leaves a position that already fits untouched', () => {
    expect(clampTranslateWindow(120, 90, size, viewport)).toEqual({ left: 120, top: 90 })
  })

  it('keeps an 8px margin from the top and left edges', () => {
    expect(clampTranslateWindow(-40, -100, size, viewport)).toEqual({
      left: TRANSLATE_WINDOW_MARGIN,
      top: TRANSLATE_WINDOW_MARGIN,
    })
  })

  it('keeps the whole window inside the right and bottom edges', () => {
    expect(clampTranslateWindow(900, 700, size, viewport)).toEqual({
      left: viewport.width - size.width - TRANSLATE_WINDOW_MARGIN,
      top: viewport.height - size.height - TRANSLATE_WINDOW_MARGIN,
    })
  })

  it('falls back to the margin when the viewport is smaller than the window', () => {
    expect(
      clampTranslateWindow(50, 50, size, { width: 200, height: 100 }),
    ).toEqual({
      left: TRANSLATE_WINDOW_MARGIN,
      top: TRANSLATE_WINDOW_MARGIN,
    })
  })

  it('treats non-finite coordinates as the origin', () => {
    expect(clampTranslateWindow(Number.NaN, Number.POSITIVE_INFINITY, size, viewport)).toEqual({
      left: TRANSLATE_WINDOW_MARGIN,
      top: TRANSLATE_WINDOW_MARGIN,
    })
  })
})
