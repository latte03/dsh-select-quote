import { randomUUID } from 'node:crypto'
import { SIDE_TASK_SERVICE } from './plugin-remote.ts'
import { isNotResumable, reusableChildId } from './side-task-reuse.ts'
import { sideQuestionNotice, type SideQuestionNotice } from './side-question-notice.ts'

/**
 * One side question end to end: create (or continue) the fork-backed child and
 * tell the main conversation it exists.
 *
 * Kept out of the Host service class so the whole decision — reuse
 * continuation, the not-resumable fallback, the notice — is a function of two
 * structural collaborators, testable without a Cordis context.
 */

/** Structural slice of `@deepseek-ai/dsh-subagent` this plugin calls. */
export interface SubagentService {
  startActivation(spec: {
    provider: string
    /** Required by the Host's activation spec even when the caller omits it. */
    label: string
    /** Reserved identity; requires a local (continuable) backend. */
    childId?: string
    delivery: 'parent' | 'caller'
    request: {
      parent: unknown
      prompt: readonly { type: 'text'; text: string }[]
      /** Per-child route override merged over the parent's current options. */
      agentOptions?: {
        provider: string
        model: string
        reasoningEffort?: string
      }
    }
    signal: AbortSignal
  }): Promise<{ childId: string }>
  /** Browser-equivalent continuation prompt, including cold resume. */
  prompt(
    request: {
      requestId: string
      parentSessionId: string
      childSessionId: string
      mode: 'continuable'
      delivery: 'queue' | 'steer'
      content: readonly { type: 'text'; text: string }[]
    },
    signal: AbortSignal,
  ): Promise<{ messageId: string }>
}

/** Optional child route chosen in the side-task composer. */
export interface SideTaskModel {
  provider: string
  model: string
  reasoningEffort?: string
}

/**
 * The owning conversation, as the Gateway resolves it: a live Host Agent, not a
 * session stub. `inject` is absent on a Host old enough to predate the Agent
 * inbox face; the notice is skipped there instead of failing the creation.
 */
export interface LiveAgent {
  readonly id: string
  /** Model-facing context for the next step; never wakes the driver. */
  inject?(message: SideQuestionNotice): void
}

/** Wire request as `shared/plugin-remote.ts` declares it. */
export interface SideTaskRequest {
  prompt: string
  label?: string
  model?: SideTaskModel
  /** Continue the parent's one side-task child instead of forking a new one. */
  reuse?: boolean
}

/** Everything one dispatch needs, injected so tests can stand in for the Host. */
export interface SideTaskDeps {
  /** Resolved lazily: an empty prompt is refused before any service lookup. */
  readonly subagents: () => SubagentService
  readonly agent: LiveAgent
  /** Continuation identity; the Host mints one per question. */
  readonly newRequestId?: () => string
  /** Cancellation for every Host call this dispatch makes. */
  readonly signal?: AbortSignal
  /** Best-effort failures that must not fail the creation. */
  readonly onWarn?: (message: string, error: unknown) => void
}

/**
 * Announce one newly created child to its parent conversation.
 *
 * Best effort by contract: the child exists by the time this runs, so a Host
 * that cannot take the message must not turn a successful creation into a
 * failed one.
 * @param deps - dispatch collaborators.
 * @param childId - the created child session id.
 * @param label - display label the sidebar tab and parent catalog use.
 */
function announce(deps: SideTaskDeps, childId: string, label: string): void {
  const { inject } = deps.agent
  if (inject === undefined) return
  try {
    inject.call(deps.agent, sideQuestionNotice({ childId, label }))
  } catch (error: unknown) {
    deps.onWarn?.('side question notice was not delivered to the main conversation', error)
  }
}

/**
 * Create or continue the parent's side child.
 *
 * `delivery: "caller"` stays: the answer belongs to the sidebar, and the Host's
 * settlement notice would otherwise start a turn in the main conversation for
 * every side question. The creation notice carries the fact that the Host does
 * not deliver instead.
 * @param deps - subagent service, owning agent, and cancellation.
 * @param request - question, display label, optional child route and reuse mode.
 * @returns the child session the browser opens in the sidebar.
 * @throws when the prompt is empty, the subagent service is absent, or the Host
 *   refuses the creation for a reason other than a missing reuse child.
 */
export async function createSideQuestion(
  deps: SideTaskDeps,
  request: SideTaskRequest,
): Promise<{ childId: string }> {
  const prompt = request.prompt.trim()
  if (!prompt) throw new Error('side task prompt must not be empty')
  const subagents = deps.subagents()
  const signal = deps.signal ?? new AbortController().signal
  const newRequestId = deps.newRequestId ?? randomUUID
  const label = request.label?.trim() || SIDE_TASK_SERVICE
  const agentOptions =
    request.model === undefined
      ? undefined
      : {
          provider: request.model.provider,
          model: request.model.model,
          ...(request.model.reasoningEffort === undefined
            ? {}
            : { reasoningEffort: request.model.reasoningEffort }),
        }
  const childId = request.reuse === true ? reusableChildId(deps.agent.id) : undefined
  if (childId !== undefined) {
    try {
      await subagents.prompt(
        {
          requestId: newRequestId(),
          parentSessionId: deps.agent.id,
          childSessionId: childId,
          mode: 'continuable',
          delivery: 'queue',
          content: [{ type: 'text', text: prompt }],
        },
        signal,
      )
      // A continuation adds a question to a child the parent was already told
      // about when it was created.
      return { childId }
    } catch (error) {
      // The deterministic child does not exist yet (first question in this
      // mode, or its session was deleted): create it below under the same id.
      // Every other refusal is real — running/capacity/authorization — and
      // must surface instead of silently forking a parallel child.
      if (!isNotResumable(error)) throw error
    }
  }
  const receipt = await subagents.startActivation({
    provider: 'fork',
    // The Host requires a label; the browser always sends one, but a direct
    // caller must not be able to omit a field the activation spec requires.
    label,
    ...(childId === undefined ? {} : { childId }),
    delivery: 'caller',
    request: {
      parent: deps.agent,
      prompt: [{ type: 'text', text: prompt }],
      ...(agentOptions === undefined ? {} : { agentOptions }),
    },
    signal,
  })
  announce(deps, receipt.childId, label)
  return { childId: receipt.childId }
}
