import { describe, expect, it } from 'vitest'
import { SIDECHAT_KIND, sidechatAddress } from './official-sidechat.ts'
import {
  runSideQuestion,
  sideTaskFailureKey,
  SideQuestionError,
  type SideQuestionHost,
  type SideQuestionSessions,
} from './runSideQuestion.ts'

interface HostOptions {
  readonly parentId: string
  readonly childId: string
  readonly forkError?: { code: string; message: string; details?: { sessionId?: string } }
  readonly parentOrigin?: string
  readonly quoteError?: Error
  readonly listedLater?: boolean
  readonly legacySidebar?: boolean
  readonly archiveUnusedError?: Error
}

function makeHost(options: HostOptions) {
  const byId: Record<string, object> = {
    [options.parentId]: options.parentOrigin === undefined ? {} : { origin: options.parentOrigin },
  }
  const listeners = new Set<() => void>()
  const bindingCtx = { sessionScope: options.childId }
  const log = {
    fork: [] as { sessionId: string; titlePrefix?: string }[],
    retain: [] as { id: string; options: Record<string, unknown> }[],
    insertQuote: [] as { ctx: unknown; text: string }[],
    openIn: [] as { sessionId: string; address: string; kind?: string }[],
    open: [] as { address: string; kind?: string }[],
    archiveUnused: [] as string[],
    release: 0,
  }
  const list = {
    getSnapshot: () => ({ ids: Object.keys(byId), byId }),
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  const publishListed = (childId: string): void => {
    byId[childId] = {}
    for (const listener of [...listeners]) listener()
  }
  const sessions: SideQuestionSessions = {
    list,
    retain: (id, retainOptions) => {
      log.retain.push({ id, options: retainOptions })
      return {
        binding: { ctx: bindingCtx },
        release: () => { log.release += 1 },
      }
    },
  }
  const sidechat: SideQuestionHost['sidechat'] = {
    fork: async (request) => {
      log.fork.push(request)
      if (options.forkError !== undefined) {
        if (
          options.forkError.code === 'session/workspace-attach-failed' &&
          options.forkError.details?.sessionId !== undefined
        ) {
          publishListed(options.childId)
        }
        return { ok: false as const, error: options.forkError }
      }
      if (!options.listedLater) publishListed(options.childId)
      return { ok: true as const, value: { sessionId: options.childId } }
    },
    archiveUnused: async ({ sessionId }) => {
      if (options.archiveUnusedError !== undefined) throw options.archiveUnusedError
      log.archiveUnused.push(sessionId)
      return { ok: true as const, value: { archived: true } }
    },
  }
  const conversation: SideQuestionHost['conversation'] = {
    input: {
      for: (ctx) => ({
        insertQuote: (text) => {
          log.insertQuote.push({ ctx, text })
          if (options.quoteError !== undefined) throw options.quoteError
          return true
        },
      }),
    },
  }
  const sidebar: SideQuestionHost['sidebar'] = options.legacySidebar
    ? {
        openResource: (address, openOptions) => {
          log.open.push({ address, kind: openOptions?.kind })
        },
      }
    : {
        openResourceIn: (sessionId, address, openOptions) => {
          log.openIn.push({ sessionId, address, kind: openOptions?.kind })
        },
      }
  const host: SideQuestionHost = {
    sidechat,
    sessions,
    conversation,
    sidebar,
  }
  return { host, log, publishListed, bindingCtx }
}

describe('runSideQuestion over official sidechat', () => {
  it('forks, quotes the selected text into the child draft, and opens the official tab', async () => {
    const parentId = 'session-side-parent'
    const childId = 'session-side-child'
    const { host, log, bindingCtx } = makeHost({ parentId, childId })

    await runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '被选中的原文',
      label: '在侧边提问',
    })

    expect(log.fork).toEqual([{
      sessionId: parentId,
      titlePrefix: '在侧边提问',
    }])
    expect(log.retain).toEqual([{
      id: childId,
      options: {
        source: 'selectQuoteSideQuestion',
        facets: { conversation: true },
        connection: false,
      },
    }])
    expect(log.insertQuote).toEqual([{ ctx: bindingCtx, text: '被选中的原文' }])
    expect(log.openIn).toEqual([{
      sessionId: parentId,
      address: sidechatAddress(childId),
      kind: SIDECHAT_KIND,
    }])
    expect(log.open).toEqual([])
    expect(log.release).toBe(1)
    expect(log.archiveUnused).toEqual([])
  })

  it('waits for the child to appear in the client session list before retaining it', async () => {
    const parentId = 'session-side-parent-late'
    const childId = 'session-side-child-late'
    const { host, log, publishListed } = makeHost({
      parentId,
      childId,
      listedLater: true,
    })

    const done = runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '稍后出现',
      label: '侧边提问',
    })
    await Promise.resolve()
    expect(log.fork).toHaveLength(1)
    expect(log.retain).toEqual([])

    publishListed(childId)
    await done

    expect(log.retain).toHaveLength(1)
    expect(log.insertQuote).toEqual([{ ctx: expect.anything(), text: '稍后出现' }])
    expect(log.openIn).toEqual([{
      sessionId: parentId,
      address: sidechatAddress(childId),
      kind: SIDECHAT_KIND,
    }])
  })

  it('still opens the child when the host reports a workspace attach failure', async () => {
    const parentId = 'session-side-parent-attach'
    const childId = 'session-side-child-attach'
    const { host, log } = makeHost({
      parentId,
      childId,
      forkError: {
        code: 'session/workspace-attach-failed',
        message: 'workspace unavailable',
        details: { sessionId: childId },
      },
    })

    await runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '仍然打开',
      label: '侧边提问',
    })

    expect(log.insertQuote).toEqual([{ ctx: expect.anything(), text: '仍然打开' }])
    expect(log.openIn).toEqual([{
      sessionId: parentId,
      address: sidechatAddress(childId),
      kind: SIDECHAT_KIND,
    }])
  })

  it('throws the host refusal without creating or archiving anything', async () => {
    const parentId = 'session-side-parent-refused'
    const { host, log } = makeHost({
      parentId,
      childId: 'session-side-child-refused',
      forkError: { code: 'session/fork-unavailable', message: 'no started turn' },
    })

    await expect(runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '无法创建',
      label: '侧边提问',
    })).rejects.toThrow('session/fork-unavailable')

    expect(log.retain).toEqual([])
    expect(log.insertQuote).toEqual([])
    expect(log.openIn).toEqual([])
    expect(log.archiveUnused).toEqual([])
  })

  it('archives the unused child and releases the binding when seeding the draft fails', async () => {
    const parentId = 'session-side-parent-quote-fail'
    const childId = 'session-side-child-quote-fail'
    const { host, log } = makeHost({
      parentId,
      childId,
      quoteError: new Error('composer unavailable'),
    })

    await expect(runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '插不进去',
      label: '侧边提问',
    })).rejects.toThrow('composer unavailable')

    expect(log.openIn).toEqual([])
    expect(log.release).toBe(1)
    expect(log.archiveUnused).toEqual([childId])
  })

  it('does not mask the original failure when cleanup fails', async () => {
    const parentId = 'session-side-parent-cleanup-fail'
    const childId = 'session-side-child-cleanup-fail'
    const { host } = makeHost({
      parentId,
      childId,
      quoteError: new Error('composer unavailable'),
      archiveUnusedError: new Error('cleanup offline'),
    })

    await expect(runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '插不进去',
      label: '侧边提问',
    })).rejects.toThrow('composer unavailable')
  })

  it('falls back to openResource when the sidebar has no openResourceIn', async () => {
    const parentId = 'session-side-parent-legacy'
    const childId = 'session-side-child-legacy'
    const { host, log } = makeHost({ parentId, childId, legacySidebar: true })

    await runSideQuestion(host, {
      parentSessionId: parentId,
      quote: '兼容打开',
      label: '侧边提问',
    })

    expect(log.open).toEqual([{
      address: sidechatAddress(childId),
      kind: SIDECHAT_KIND,
    }])
  })

  it('refuses an embedded source before calling the remote', async () => {
    for (const origin of ['side', 'subagent']) {
      const { host, log } = makeHost({ parentId: 'parent', childId: 'child', parentOrigin: origin })
      await expect(runSideQuestion(host, {
        parentSessionId: 'parent',
        quote: 'x',
        label: '侧边提问',
      })).rejects.toMatchObject({ code: 'gateway/bad-request' })
      expect(log.fork).toEqual([])
    }
  })

  it('maps host refusals to specific toast messages', () => {
    expect(sideTaskFailureKey(new SideQuestionError('session/fork-unavailable', 'no turn')))
      .toBe('toolbar.sideTaskNoTurn')
    expect(sideTaskFailureKey(new SideQuestionError('gateway/bad-request', 'nested')))
      .toBe('toolbar.sideTaskUnsupported')
    expect(sideTaskFailureKey(new SideQuestionError('gateway/internal', 'boom')))
      .toBe('toolbar.sideTaskFailed')
    expect(sideTaskFailureKey(new Error('unknown'))).toBe('toolbar.sideTaskFailed')
  })

  it('rejects without calling the remote when there is no active session', async () => {
    const { host, log } = makeHost({ parentId: 'parent', childId: 'child' })
    await expect(runSideQuestion(host, {
      parentSessionId: '',
      quote: 'x',
      label: '侧边提问',
    })).rejects.toThrow('no active session')
    expect(log.fork).toEqual([])
  })
})
