import { Service, type Context } from '@deepseek-ai/cordis'
import { SIDE_TASK_SERVICE } from './shared/plugin-remote.ts'
import {
  createSideQuestion,
  type LiveAgent,
  type SideTaskRequest,
  type SubagentService,
} from './shared/side-question-dispatch.ts'

/**
 * Class-prototype key the Typert Gateway reads its Remote method markers from.
 * It is a plain string (not a Symbol), so a third-party package can publish the
 * same marker without importing the protocol package at runtime.
 */
const REMOTE_METHOD_DESCRIPTOR = '@deepseek-ai/dsh-typert-protocol/remote-methods'
const REMOTE_METHODS = Object.freeze({
  version: 1,
  methods: Object.freeze([Object.freeze({ method: 'create', invocation: Object.freeze({ kind: 'direct' }) })]),
})

/**
 * Host face of the side-task entry point.
 *
 * The browser cannot create a subagent: only the Host half owns
 * `ctx.subagents`, and only a subagent session carries `origin: "subagent"`
 * (which is what keeps it out of the session list). `delivery: "caller"`
 * suppresses the settlement notice the parent would otherwise receive — every
 * side question would otherwise wake a turn in the main conversation — so the
 * creation itself is announced with an injected `notice` instead
 * (`shared/side-question-dispatch.ts`).
 */
export class SelectQuoteSideTask extends Service {
  /** Visible binding the Gateway's source-mode discovery requires. */
  readonly typertRemote: { service: unknown; serviceKey: string; namespace: string }

  constructor(ctx: Context) {
    super(ctx, SIDE_TASK_SERVICE)
    this.typertRemote = Object.freeze({
      service: this,
      serviceKey: SIDE_TASK_SERVICE,
      namespace: SIDE_TASK_SERVICE,
    })
  }

  async create(agent: LiveAgent, request: SideTaskRequest): Promise<{ childId: string }> {
    return createSideQuestion(
      {
        subagents: () => this.subagents(),
        agent,
        onWarn: (message, error) => {
          const detail = error instanceof Error ? error.message : String(error)
          this.ctx.logger.warn(`${message}: ${detail}`)
        },
      },
      request,
    )
  }

  /** The subagent capability this entry point cannot work without. */
  private subagents(): SubagentService {
    const subagents = (this.ctx as unknown as { subagents?: SubagentService }).subagents
    if (subagents === undefined) throw new Error('the subagent service is unavailable')
    return subagents
  }
}

// Attach after the class declaration: the Gateway reads markers off the live
// instance's prototype, and the key is the protocol package's public string.
Object.defineProperty(SelectQuoteSideTask.prototype, REMOTE_METHOD_DESCRIPTOR, {
  configurable: true,
  value: REMOTE_METHODS,
})
