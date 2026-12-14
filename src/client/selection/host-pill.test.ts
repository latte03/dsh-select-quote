import { describe, expect, it } from 'vitest'
import { mergeHostSurfaceWarning, shouldDeferToHostPill, type HostPillState } from './host-pill.ts'

const merged: HostPillState = {
  mergeHostSurface: true,
  touch: false,
  phase: 'idle',
  menuOpen: false,
  transcript: true,
  pickerOpen: false,
  hostPill: true,
}

describe('shouldDeferToHostPill', () => {
  it('defers only when the Host really paints a pill over an idle transcript selection', () => {
    expect(shouldDeferToHostPill(merged)).toBe(true)
  })

  it('keeps our toolbar when the Host has nothing to merge into', () => {
    // A shell without the Host's quotes plugin raises no surface at all, so
    // deferring would leave the selection with no actions (issue #10 follow-up).
    expect(shouldDeferToHostPill({ ...merged, hostPill: false })).toBe(false)
  })

  it('keeps our own surface for every state that belongs to us', () => {
    expect(shouldDeferToHostPill({ ...merged, mergeHostSurface: false })).toBe(false)
    expect(shouldDeferToHostPill({ ...merged, touch: true })).toBe(false)
    expect(shouldDeferToHostPill({ ...merged, phase: 'comment' })).toBe(false)
    expect(shouldDeferToHostPill({ ...merged, phase: 'translate' })).toBe(false)
    expect(shouldDeferToHostPill({ ...merged, phase: 'handoff' })).toBe(false)
    expect(shouldDeferToHostPill({ ...merged, menuOpen: true })).toBe(false)
    expect(shouldDeferToHostPill({ ...merged, pickerOpen: true })).toBe(false)
  })

  it('keeps our toolbar in the Sidebar file preview, where no Host pill exists', () => {
    expect(shouldDeferToHostPill({ ...merged, transcript: false })).toBe(false)
  })
})

describe('mergeHostSurfaceWarning', () => {
  it('warns only when merging is on and no pill would render', () => {
    expect(mergeHostSurfaceWarning({ mergeHostSurface: true, hostPill: false })).toBe('host-missing')
    expect(mergeHostSurfaceWarning({ mergeHostSurface: true, hostPill: true })).toBeNull()
    expect(mergeHostSurfaceWarning({ mergeHostSurface: false, hostPill: false })).toBeNull()
  })
})
