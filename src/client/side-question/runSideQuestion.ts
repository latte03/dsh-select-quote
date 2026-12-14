/**
 * Client-side side-conversation flow over dsh 0.3's official sidechat plugin.
 *
 * Mirrors the official selection action: fork a child through `remote.sidechat`,
 * wait until the Client lists it, retain the child just long enough to insert
 * the selected text into its composer draft as an atomic quote, and open the
 * official right-Sidebar tab. The user then types and sends in that draft.
 */

import type { SessionListSnapshot } from '../selection/session-targets.ts'
import { SIDECHAT_KIND, sidechatAddress } from './official-sidechat.ts'

const RETAIN_SOURCE = 'selectQuoteSideQuestion'

/** A failure with the host or local error code that the toast layer maps. */
export class SideQuestionError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'SideQuestionError'
    this.code = code
  }
}

/** Locale key for the reason a side conversation could not be started. */
export function sideTaskFailureKey(
  error: unknown,
): 'toolbar.sideTaskFailed' | 'toolbar.sideTaskNoTurn' | 'toolbar.sideTaskUnsupported' {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? (error as { readonly code?: unknown }).code
    : undefined
  if (code === 'session/fork-unavailable') return 'toolbar.sideTaskNoTurn'
  if (code === 'gateway/bad-request') return 'toolbar.sideTaskUnsupported'
  return 'toolbar.sideTaskFailed'
}

export interface SideQuestionSessionReference {
  readonly binding: {
    readonly ctx: unknown
  }
  release(): void
}

export interface SidechatRemoteError {
  readonly code: string
  readonly message: string
  readonly details?: { readonly sessionId?: string }
}

export type SidechatForkResult =
  | { readonly ok: true; readonly value: { readonly sessionId: string } }
  | { readonly ok: false; readonly error: SidechatRemoteError }

export type SidechatArchiveUnusedResult =
  | { readonly ok: true; readonly value: { readonly archived?: boolean } }
  | { readonly ok: false; readonly error: SidechatRemoteError }

/** The official plugin's Host Remote namespace, mounted as `remote.sidechat`. */
export interface SidechatRemoteApi {
  fork(request: { sessionId: string; titlePrefix?: string }): Promise<SidechatForkResult>
  archiveUnused?(
    request: { sessionId: string },
  ): Promise<SidechatArchiveUnusedResult>
}

export interface SideQuestionSessions {
  readonly list: {
    getSnapshot(): SessionListSnapshot
    subscribe(listener: () => void): () => void
  }
  retain(
    id: string,
    options: {
      source: string
      signal?: AbortSignal
      facets?: { conversation?: boolean }
      connection?: boolean
    },
  ): SideQuestionSessionReference
}

export interface SideQuestionConversation {
  readonly input: {
    for(context: unknown): { insertQuote(text: string): boolean }
  }
}

export interface SideQuestionHost {
  readonly sidechat: SidechatRemoteApi
  readonly sessions: SideQuestionSessions
  readonly conversation: SideQuestionConversation
  readonly sidebar: {
    openResourceIn?(
      sessionId: string,
      address: string,
      options?: { kind?: string },
    ): void
    openResource?(address: string, options?: { kind?: string }): void
  }
}

export interface SideQuestionRequest {
  readonly parentSessionId: string
  readonly quote: string
  readonly label: string
}

/** Wait until the Client lists the child; the tab's resource retention needs it. */
function waitForListed(
  list: SideQuestionSessions['list'],
  sessionId: string,
): Promise<void> {
  if (list.getSnapshot().byId[sessionId] !== undefined) return Promise.resolve()
  return new Promise((resolve) => {
    const unlock = (): void => {
      unsubscribe()
      resolve()
    }
    const unsubscribe = list.subscribe(() => {
      if (list.getSnapshot().byId[sessionId] !== undefined) unlock()
    })
  })
}

async function forkSideConversation(
  host: SideQuestionHost,
  request: SideQuestionRequest,
): Promise<string> {
  const result = await host.sidechat.fork({
    sessionId: request.parentSessionId,
    titlePrefix: request.label,
  })
  if (result.ok) return result.value.sessionId
  const { error } = result
  // The Host publishes the child even when attaching its Workspace fails.
  const attached = error.details?.sessionId
  if (
    error.code === 'session/workspace-attach-failed'
    && typeof attached === 'string'
    && attached !== ''
  ) return attached
  throw new SideQuestionError(error.code, `side conversation fork failed: ${error.code}: ${error.message}`)
}

async function archiveUnused(host: SideQuestionHost, childId: string): Promise<void> {
  if (typeof host.sidechat.archiveUnused !== 'function') return
  try {
    await host.sidechat.archiveUnused({ sessionId: childId })
  } catch {
    // Best-effort cleanup of a failed creation; the original error matters more.
  }
}

/**
 * Create an official side conversation, seed its composer draft with the
 * selected text as an atomic quote, and open its official Sidebar tab.
 */
export async function runSideQuestion(
  host: SideQuestionHost,
  request: SideQuestionRequest,
): Promise<void> {
  if (request.parentSessionId === '') throw new Error('no active session')
  const source = host.sessions.list.getSnapshot().byId[request.parentSessionId]
  if (source?.origin === 'subagent' || source?.origin === 'side') {
    throw new SideQuestionError(
      'gateway/bad-request',
      `a ${source.origin} session cannot be the source of a side conversation`,
    )
  }

  let childId: string | undefined
  let opened = false
  try {
    childId = await forkSideConversation(host, request)
    await waitForListed(host.sessions.list, childId)

    // Same retain shape as the official SidechatControl: the conversation facet
    // gives the child a composer draft, and no event connection is needed for
    // this short-lived reference.
    const reference = host.sessions.retain(childId, {
      source: RETAIN_SOURCE,
      facets: { conversation: true },
      connection: false,
    })
    try {
      host.conversation.input.for(reference.binding.ctx).insertQuote(request.quote)
      const address = sidechatAddress(childId)
      if (typeof host.sidebar.openResourceIn === 'function') {
        host.sidebar.openResourceIn(request.parentSessionId, address, { kind: SIDECHAT_KIND })
      } else {
        host.sidebar.openResource?.(address, { kind: SIDECHAT_KIND })
      }
      opened = true
    } finally {
      reference.release()
    }
  } catch (error) {
    if (childId !== undefined && !opened) await archiveUnused(host, childId)
    throw error
  }
}
