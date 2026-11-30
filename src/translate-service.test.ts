import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { SelectQuoteTranslate } from './translate-service.ts'

interface PreparedConfig {
  provider: string
  model: string
  reasoningEffort?: string
}

interface Harness {
  readonly attempts: PreparedConfig[]
  translate(
    request: Record<string, string>,
  ): Promise<{ type: string; text?: string; active?: boolean }[]>
}

const route = { provider: 'test-provider', model: 'glm-5.3-flash' }

function harness(
  options: { reject?: (config: PreparedConfig) => boolean } = {},
): Harness {
  const attempts: PreparedConfig[] = []
  const llm = {
    async prepareCall(config: PreparedConfig) {
      attempts.push({ ...config })
      if (options.reject?.(config) === true) {
        const error = new Error('the provider does not support this level') as Error & {
          code?: string
        }
        error.code = 'UNSUPPORTED_REASONING_EFFORT'
        throw error
      }
      return {
        config: { ...config },
        async *stream() {
          yield { type: 'text-delta', text: '你好' }
        },
      }
    },
  }
  const services = {
    reflect: { provide() {} },
    llm,
    logger: { info() {}, warn() {}, debug() {} },
    get: () => undefined,
  }
  const service = new SelectQuoteTranslate(services as unknown as Context)
  return {
    attempts,
    async translate(request) {
      const agent = { id: 'session-test', options: route }
      const events: { type: string; text?: string; active?: boolean }[] = []
      for await (const event of service.translate(
        agent,
        { text: 'Hello', target: 'zh', prompt: 'Translate into Chinese.', ...request },
        new AbortController().signal,
      )) {
        events.push(event)
      }
      return events
    },
  }
}

describe('SelectQuoteTranslate reasoning effort', () => {
  it('sends the configured effort verbatim and reports thinking', async () => {
    const { attempts, translate } = harness()
    const events = await translate({ ...route, reasoningEffort: 'low' })

    expect(attempts).toEqual([{ ...route, reasoningEffort: 'low' }])
    expect(events[0]).toEqual({ type: 'thinking', active: true })
    expect(events.at(-1)).toEqual({ type: 'done', text: '你好' })
  })

  it('raises a rejected explicit effort instead of falling back', async () => {
    const { attempts, translate } = harness({
      reject: (config) => config.reasoningEffort === 'low',
    })

    await expect(translate({ ...route, reasoningEffort: 'low' })).rejects.toThrow(
      /configured reasoning effort "low" was rejected by test-provider\/glm-5\.3-flash: UNSUPPORTED_REASONING_EFFORT/,
    )
    expect(attempts).toEqual([{ ...route, reasoningEffort: 'low' }])
  })

  it('keeps the prefer-off policy when no effort is configured', async () => {
    const { attempts, translate } = harness({
      reject: (config) => config.reasoningEffort === 'off',
    })
    const events = await translate({ ...route })

    expect(attempts).toEqual([
      { ...route, reasoningEffort: 'off' },
      { ...route },
    ])
    expect(events[0]).toEqual({ type: 'thinking', active: false })
    expect(events[1]).toEqual({ type: 'text', text: '你好' })
  })

  it('uses off when the provider accepts it', async () => {
    const { attempts, translate } = harness()
    const events = await translate({ ...route })

    expect(attempts).toEqual([{ ...route, reasoningEffort: 'off' }])
    expect(events[0]).toEqual({ type: 'thinking', active: false })
    expect(events[1]).toEqual({ type: 'text', text: '你好' })
  })

  it('ignores an effort that arrives without an explicit route', async () => {
    const { attempts, translate } = harness()
    await translate({ reasoningEffort: 'low' })

    expect(attempts).toEqual([{ ...route, reasoningEffort: 'off' }])
  })
})
