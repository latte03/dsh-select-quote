import { describe, expect, it } from 'vitest'
import { clampToViewport } from './anchor.ts'
import { toastRole } from './role.ts'
import { IDLE_TOAST, nextToast } from './state.ts'
import {
  TOAST_EXIT_MS,
  TOAST_HOLD_MAX_MS,
  TOAST_HOLD_MIN_MS,
  TOAST_HOLD_MS,
  toastTiming,
} from './timing.ts'

describe('toastTiming', () => {
  it('holds for the host default and budgets one exit after it', () => {
    expect(toastTiming()).toEqual({
      hold: TOAST_HOLD_MS,
      enter: 140,
      exit: TOAST_EXIT_MS,
      doneAt: TOAST_HOLD_MS + TOAST_EXIT_MS,
    })
  })

  it('keeps a caller hold inside the readable window', () => {
    expect(toastTiming(1).hold).toBe(TOAST_HOLD_MIN_MS)
    expect(toastTiming(60_000).hold).toBe(TOAST_HOLD_MAX_MS)
    expect(toastTiming(4200).hold).toBe(4200)
  })

  it('treats junk as the default rather than NaN maths', () => {
    expect(toastTiming(Number.NaN).hold).toBe(TOAST_HOLD_MS)
    expect(toastTiming(Number.POSITIVE_INFINITY).hold).toBe(TOAST_HOLD_MS)
  })

  it('never lets the exit outlast the hold', () => {
    const shortest = toastTiming(TOAST_HOLD_MIN_MS)
    expect(shortest.exit).toBeLessThan(shortest.hold)
    expect(shortest.doneAt).toBe(shortest.hold + shortest.exit)
  })
})

describe('toastRole', () => {
  it('announces politely by default', () => {
    expect(toastRole({ tone: 'neutral', hasActions: false })).toEqual({ role: 'status', live: 'polite' })
    expect(toastRole({ tone: 'error', hasActions: false })).toEqual({ role: 'status', live: 'polite' })
    expect(toastRole({ tone: 'success', hasActions: true })).toEqual({ role: 'status', live: 'polite' })
  })

  it('interrupts only for an error that asks the user to act', () => {
    expect(toastRole({ tone: 'error', hasActions: true })).toEqual({ role: 'alert', live: 'assertive' })
  })
})

describe('clampToViewport', () => {
  it('leaves a centred notice alone', () => {
    expect(clampToViewport(500, 200, 1000)).toBe(500)
  })

  it('pushes a notice back inside both gutters', () => {
    expect(clampToViewport(10, 200, 1000)).toBe(108)
    expect(clampToViewport(990, 200, 1000)).toBe(892)
  })

  it('centres when the notice is wider than the room', () => {
    expect(clampToViewport(300, 1200, 1000)).toBe(500)
  })

  it('falls back to the middle for an unmeasurable anchor', () => {
    expect(clampToViewport(Number.NaN, 200, 1000)).toBe(500)
    expect(clampToViewport(400, Number.NaN, 1000)).toBe(400)
  })
})

describe('nextToast', () => {
  it('ignores an empty message and a repeated dismiss', () => {
    expect(nextToast(IDLE_TOAST, { text: '   ' })).toBe(IDLE_TOAST)
    expect(nextToast(IDLE_TOAST, null)).toBe(IDLE_TOAST)
  })

  it('bumps the identity for every accepted notice, repeats included', () => {
    const first = nextToast(IDLE_TOAST, { text: '复制失败' })
    expect(first).toEqual({ seq: 1, notice: { text: '复制失败' } })
    // A repeat retimes the same row: the seq moves, the text does not re-fade.
    const again = nextToast(first, { text: '复制失败' })
    expect(again.seq).toBe(2)
    expect(again.notice?.text).toBe('复制失败')
  })

  it('replaces the visible notice and trims the text', () => {
    const shown = nextToast(IDLE_TOAST, { text: ' A ', holdMs: 4200 })
    expect(shown.notice).toEqual({ text: 'A', holdMs: 4200 })
    expect(nextToast(shown, { text: 'B' }).notice?.text).toBe('B')
  })

  it('dismisses without moving the identity', () => {
    const shown = nextToast(IDLE_TOAST, { text: 'A' })
    expect(nextToast(shown, null)).toEqual({ seq: 1, notice: null })
  })
})
