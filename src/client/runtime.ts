/**
 * Shared runtime handles across slot scopes.
 *
 * The selection toolbar mounts at root (`shell.overlay`) while the annotation
 * panel is session-scoped, so both sides read one partition keyed by the
 * session the host minted for the active composer.
 *
 * The Host shortcut commands live in `apply()`, outside React, and need a way
 * back into the mounted toolbar; that bridge is published here as well.
 */
import type { SelectionSnapshot } from './dom/selection.ts'
import type { ModelDirectoryFace, ModelGroup } from './model/types.ts'
import type { TranslateLanguage } from './translate.ts'
import type { TranslateStreamEvent } from '../shared/plugin-remote.ts'
import type {
  SessionListSnapshot,
  WorkspaceListSnapshot,
} from './selection/session-targets.ts'

export type SelectionBridgeState = 'ready' | 'no-selection' | 'busy'

export interface SelectionBridge {
  /** Whether a keyboard command can act right now, and why not. */
  state(): SelectionBridgeState
  /** Open the menu beside the selection, if it is still there. */
  open(): void
  /** Save the selection as an annotation and open its comment step. */
  add(): void
}

/**
 * Host faces the cross-session handoff needs. Published only when the shell
 * provides all three services, so an older host simply hides the entry point.
 */
export interface HandoffHost {
  sessionsSnapshot(): SessionListSnapshot
  subscribeSessions(listener: () => void): () => void
  workspacesSnapshot(): WorkspaceListSnapshot
  subscribeWorkspaces(listener: () => void): () => void
  /** Switches the main view; throws when the target cannot be opened. */
  openSession(sessionId: string): void
  /** Mints (or reuses) a session without navigating; resolves its id. */
  createSession(request: { workspaceId?: string; cwd?: string }): Promise<string>
}

export interface SidebarRightApi {
  openResource(address: string, options: { kind: string }): void
  openResourceIn?(
    sessionId: string,
    address: string,
    options?: { kind?: string },
  ): void
}

const handoffHostListeners = new Set<() => void>()

export function setHandoffHost(host: HandoffHost | undefined): void {
  runtime.handoffHost = host
  for (const listener of [...handoffHostListeners]) listener()
}

export function subscribeHandoffHost(listener: () => void): () => void {
  handoffHostListeners.add(listener)
  return () => {
    handoffHostListeners.delete(listener)
  }
}

export const runtime: {
  sessionId?: string
  handoffHost?: HandoffHost
  sidebarRight?: SidebarRightApi
  selection?: SelectionBridge
  /**
   * Opens an official side conversation for one latched selection, quoting the
   * selected text into the child's composer draft and opening the Sidebar tab.
   * Published only while dsh 0.3's sidechat Remote and conversation service are
   * mounted.
   */
  sideTask?: (snapshot: SelectionSnapshot) => Promise<void>
  /**
   * Stream one translation of `text` into `target`.
   *
   * Published only once the Remote group and the Host model service are both
   * live; when absent the toolbar offers a clear "unavailable" state instead
   * of a button that never answers. Events carry whole text snapshots, never
   * deltas, so a late frame can replace the painted result safely. Taking plain
   * text (not a selection snapshot) lets the pinned window retry/switch
   * language after the original selection is gone.
   */
  translate?: (
    text: string,
    target: TranslateLanguage,
    signal: AbortSignal,
    onEvent: (event: TranslateStreamEvent) => void,
  ) => Promise<void>
  /**
   * Read-only model directory face for a live session.
   *
   * Published by the `modelDirectories` injection; absent when the shell has no
   * model-selection plugin, in which case the picker is simply not offered.
   */
  modelDirectoryFor?: (sessionId: string) => ModelDirectoryFace | undefined
  /**
   * Host-generation model catalog, not tied to a session. The settings page uses
   * it to offer the same routes as the composer's model menu.
   */
  modelCatalog?: () => Promise<readonly ModelGroup[]>
  /** Write one live config field (the translation language menu persists its pick). */
  setConfigField?: (field: string, value: unknown) => void
  /**
   * Whether a session belongs to a subagent conversation.
   *
   * A subagent chat mounts the same composer overlay for its own child session;
   * treating that child as the active session would retarget the root toolbar.
   * Official side conversations (`origin: 'side'`) are covered by the guard below.
   */
  isSubagentSession?: (sessionId: string) => boolean
  /**
   * Whether a session is an official side conversation (`origin: 'side'`).
   *
   * The official sidechat bundle mounts the child conversation in the right
   * Sidebar; it must not take over the main annotation binding.
   */
  isSidebarForkSession?: (sessionId: string) => boolean
  /**
   * Jumps to this plugin's page in the Host plugin panel, where the settings
   * section lives. Absent when the shell has no plugin manager, and the gear
   * is then simply not offered.
   */
  openPluginSettings?: () => void
  /**
   * Whether the Host paints a selection surface at all.
   *
   * The merged mode hands our actions to the Host's pill, which only exists
   * while some plugin has registered a text-interaction handler. Reading false
   * must keep our own toolbar: a selection with no surface would have no
   * actions anywhere (see `selection/host-pill.ts`).
   */
  hostSelectionPill?: () => boolean
} = {}

export function setRuntimeSession(sessionId: string | undefined): void {
  if (sessionId) runtime.sessionId = sessionId
}
