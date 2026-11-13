import { describe, expect, it } from 'vitest'
import type { SideQuestionNotice } from './side-question-notice.ts'
import {
  createSideQuestion,
  type SideTaskDeps,
  type SideTaskRequest,
  type SubagentService,
} from './side-question-dispatch.ts'
import { reusableChildId } from './side-task-reuse.ts'

type StartSpec = Parameters<SubagentService['startActivation']>[0]
type PromptRequest = Parameters<SubagentService['prompt']>[0]

interface Recorded {
  readonly start: StartSpec[]
  readonly prompt: PromptRequest[]
  readonly injected: SideQuestionNotice[]
  readonly warnings: string[]
  lookups: number
}

function harness(options: {
  start?: (spec: StartSpec) => Promise<{ childId: string }>
  prompt?: (request: PromptRequest) => Promise<{ messageId: string }>
  inject?: (notice: SideQuestionNotice) => void
  /** A Host old enough to predate the Agent inbox face. */
  withInject?: boolean
} = {}): { deps: SideTaskDeps; calls: Recorded } {
  const calls: Recorded = { start: [], prompt: [], injected: [], warnings: [], lookups: 0 }
  const subagents: SubagentService = {
    async startActivation(spec) {
      calls.start.push(spec)
      return options.start === undefined ? { childId: 'child-new' } : options.start(spec)
    },
    async prompt(request) {
      calls.prompt.push(request)
      return options.prompt === undefined ? { messageId: 'msg-1' } : options.prompt(request)
    },
  }
  const agent = {
    id: 'parent-1',
    ...(options.withInject === false
      ? {}
      : {
          inject(notice: SideQuestionNotice) {
            calls.injected.push(notice)
            options.inject?.(notice)
          },
        }),
  }
  return {
    deps: {
      subagents: () => {
        calls.lookups += 1
        return subagents
      },
      agent,
      newRequestId: () => 'request-1',
      onWarn: (message) => {
        calls.warnings.push(message)
      },
    },
    calls,
  }
}

const question = (overrides: Partial<SideTaskRequest> = {}): SideTaskRequest => ({
  prompt: '  what does this passage mean?  ',
  label: '在侧边提问 · what does this',
  ...overrides,
})

describe('createSideQuestion: new child', () => {
  it('forks with caller delivery and tells the main conversation it exists', async () => {
    const { deps, calls } = harness()
    const result = await createSideQuestion(deps, question())

    expect(result).toEqual({ childId: 'child-new' })
    expect(calls.start).toHaveLength(1)
    const spec = calls.start[0]
    expect(spec?.provider).toBe('fork')
    // The answer belongs to the sidebar: no settlement notice, no parent turn.
    expect(spec?.delivery).toBe('caller')
    expect(spec?.childId).toBeUndefined()
    expect(spec?.label).toBe('在侧边提问 · what does this')
    // The prompt reaches the child trimmed, as the browser typed it.
    expect(spec?.request.prompt).toEqual([{ type: 'text', text: 'what does this passage mean?' }])
    expect(spec?.signal).toBeInstanceOf(AbortSignal)

    expect(calls.injected).toHaveLength(1)
    expect(calls.injected[0]?.source).toMatchObject({
      kind: 'select-quote-side-question',
      form: 'notice',
      childId: 'child-new',
      summary: '在侧边提问 · what does this',
    })
    expect(calls.warnings).toEqual([])
  })

  it('falls back to the service name when the caller omits a label', async () => {
    const { deps, calls } = harness()
    await createSideQuestion(deps, question({ label: undefined }))
    expect(calls.start[0]?.label).toBe('selectQuoteSideTask')
  })

  it('forwards the composer route as the child agent options', async () => {
    const { deps, calls } = harness()
    await createSideQuestion(deps, question({ model: { provider: 'p', model: 'm' } }))
    // No inherited effort unless the caller chose one.
    expect(calls.start[0]?.request.agentOptions).toEqual({ provider: 'p', model: 'm' })

    const withEffort = harness()
    await createSideQuestion(withEffort.deps, question({ model: { provider: 'p', model: 'm', reasoningEffort: 'high' } }))
    expect(withEffort.calls.start[0]?.request.agentOptions).toEqual({
      provider: 'p', model: 'm', reasoningEffort: 'high',
    })
  })
})

describe('createSideQuestion: reuse mode', () => {
  it('continues the existing child without announcing it again', async () => {
    const { deps, calls } = harness()
    const result = await createSideQuestion(deps, question({ reuse: true }))

    const reserved = reusableChildId('parent-1')
    expect(result).toEqual({ childId: reserved })
    expect(calls.prompt).toHaveLength(1)
    expect(calls.prompt[0]).toMatchObject({
      requestId: 'request-1',
      parentSessionId: 'parent-1',
      childSessionId: reserved,
      mode: 'continuable',
      delivery: 'queue',
      content: [{ type: 'text', text: 'what does this passage mean?' }],
    })
    expect(calls.start).toEqual([])
    // One created child, one notice: a continuation adds no second row.
    expect(calls.injected).toEqual([])
  })

  it('announces once when the reuse child does not exist yet', async () => {
    const reserved = reusableChildId('parent-1')
    const { deps, calls } = harness({
      prompt: () => Promise.reject({ code: 'subagent/not-resumable' }),
      start: () => Promise.resolve({ childId: reserved }),
    })
    const result = await createSideQuestion(deps, question({ reuse: true }))

    expect(result).toEqual({ childId: reserved })
    expect(calls.start).toHaveLength(1)
    expect(calls.start[0]?.childId).toBe(reserved)
    expect(calls.start[0]?.delivery).toBe('caller')
    expect(calls.injected).toHaveLength(1)
    expect(calls.injected[0]?.source.childId).toBe(reserved)
  })

  it('surfaces any other refusal without creating or announcing anything', async () => {
    const refusal = { code: 'subagent/delivery-unavailable' }
    const { deps, calls } = harness({ prompt: () => Promise.reject(refusal) })
    await expect(createSideQuestion(deps, question({ reuse: true }))).rejects.toBe(refusal)
    expect(calls.start).toEqual([])
    expect(calls.injected).toEqual([])
  })
})

describe('createSideQuestion: failure containment', () => {
  it('refuses an empty prompt before touching the subagent service', async () => {
    const { deps, calls } = harness()
    await expect(createSideQuestion(deps, question({ prompt: '   ' })))
      .rejects.toThrow('side task prompt must not be empty')
    expect(calls.lookups).toBe(0)
  })

  it('keeps the creation when the notice cannot be delivered', async () => {
    const { deps, calls } = harness({
      inject: () => {
        throw new Error('inbox closed')
      },
    })
    await expect(createSideQuestion(deps, question())).resolves.toEqual({ childId: 'child-new' })
    expect(calls.injected).toHaveLength(1)
    expect(calls.warnings).toHaveLength(1)
  })

  it('keeps the creation on a Host whose agent has no inbox face', async () => {
    const { deps, calls } = harness({ withInject: false })
    await expect(createSideQuestion(deps, question())).resolves.toEqual({ childId: 'child-new' })
    expect(calls.injected).toEqual([])
    expect(calls.warnings).toEqual([])
  })
})
