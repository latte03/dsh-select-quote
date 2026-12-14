/**
 * Whether the merged surface can stand in for our own toolbar.
 *
 * `mergeHostSurface` suppresses the floating toolbar and lets the Host's
 * selection pill carry the actions. That pill is not a given: the Host paints it
 * from `uiConversation.interactions`, where a plugin registers a gesture
 * handler and the handler that opens the surface names the keyed cell to
 * render (the Host's `message-quotes` holds `quote`). With no handler at all —
 * a shell without that plugin, or one where it was disabled — a selection
 * raises nothing, so deferring would hide every action behind a surface that
 * never appears.
 *
 * Kept pure so the matrix is testable here: the toolbar passes its live state,
 * the settings page passes the same probe for its warning.
 */

/** Everything the deferral decision reads from the toolbar's live state. */
export interface HostPillState {
  /** The user's `mergeHostSurface` setting. */
  readonly mergeHostSurface: boolean
  /** Touch keeps the bottom bar; the Host pill is a pointer surface. */
  readonly touch: boolean
  /** Selection phase; a running comment / handoff / translate step is ours alone. */
  readonly phase: string
  /** A latched right-click menu keeps its own host alive. */
  readonly menuOpen: boolean
  /** `false` for a selection inside the right Sidebar's file preview: no Host pill there. */
  readonly transcript: boolean
  /** An open target picker is our surface too, so unmounting would drop it. */
  readonly pickerOpen: boolean
  /** Whether the Host really has a handler that opens a selection surface. */
  readonly hostPill: boolean
}

/**
 * Whether an idle selection should stay hidden because the Host pill shows it.
 * @param state - live toolbar state and the Host probe.
 * @returns true only when the merged surface will actually appear.
 */
export function shouldDeferToHostPill(state: HostPillState): boolean {
  return state.mergeHostSurface
    && !state.touch
    && state.phase === 'idle'
    && !state.menuOpen
    && state.transcript
    && !state.pickerOpen
    && state.hostPill
}

/** Warning kinds the entry tab can show for the merge switch. */
export type MergeHostSurfaceWarning = 'host-missing' | null

/**
 * Whether the settings page has to warn that merging cannot work here.
 * @param input - the switch value and the same Host probe the toolbar uses.
 * @returns `'host-missing'` when merging is on and nothing would render.
 */
export function mergeHostSurfaceWarning(input: {
  readonly mergeHostSurface: boolean
  readonly hostPill: boolean
}): MergeHostSurfaceWarning {
  return input.mergeHostSurface && !input.hostPill ? 'host-missing' : null
}
