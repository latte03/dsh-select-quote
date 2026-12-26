import { beforeAll, describe, expect, it } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { bindTestLocale } from '../i18n.testkit.ts'
import { TranslatePanel, TranslateQuote } from './TranslatePanel.tsx'
import type { TranslationActions } from './translation-view.ts'

beforeAll(() => {
  bindTestLocale('zh')
})

function renderQuiet(element: ReactElement): string {
  const original = console.error
  console.error = (...args: unknown[]): void => {
    const first = args[0]
    if (typeof first === 'string' && first.includes('useLayoutEffect does nothing on the server')) {
      return
    }
    original(...args)
  }
  try {
    return renderToStaticMarkup(element)
  } finally {
    console.error = original
  }
}

function actions(overrides: Partial<TranslationActions> = {}): TranslationActions {
  return {
    target: 'en',
    state: { status: 'pending' },
    copied: false,
    onTarget: () => {},
    onCopy: () => {},
    onRetry: () => {},
    onStop: () => {},
    onClose: () => {},
    ...overrides,
  }
}

describe('TranslatePanel', () => {
  it('offers a pin button on the transient desktop popover', () => {
    const html = renderQuiet(
      <TranslatePanel
        translate={actions({ onPin: () => {} })}
        quote={<TranslateQuote text="待翻译的原文" />}
      />,
    )
    expect(html).toContain('aria-label="固定窗口"')
    expect(html).not.toContain('aria-pressed')
    expect(html).toContain('待翻译的原文')
    expect(html).toContain('data-dsq-selectable="true"')
    expect(html).not.toContain('data-dsq-drag-handle')
  })

  it('paints the pinned state and drag handle in the fixed window', () => {
    const html = renderQuiet(
      <TranslatePanel
        translate={actions({ onPin: () => {}, pinned: true })}
        headerHandlers={{}}
      />,
    )
    expect(html).toContain('data-dsq-drag-handle="true"')
    expect(html).toContain('aria-label="取消固定"')
    expect(html).toContain('aria-pressed="true"')
  })

  it('keeps pin and close controls out of the touch sheet', () => {
    const html = renderQuiet(
      <TranslatePanel touch translate={actions({ onPin: () => {} })} />,
    )
    expect(html).not.toContain('aria-label="固定窗口"')
    expect(html).not.toContain('aria-label="关闭"')
    expect(html).not.toContain('data-dsq-drag-handle')
  })

  it('keeps partial text and offers retry after stopping a stream', () => {
    const html = renderQuiet(
      <TranslatePanel
        translate={actions({
          onPin: () => {},
          state: { status: 'stopped', text: '部分译文' },
        })}
      />,
    )
    expect(html).toContain('部分译文')
    expect(html).toContain('已停止')
    expect(html).toContain('重试')
    expect(html).not.toContain('>停止<')
  })

  it('renders copy on success and stop while pending', () => {
    const done = renderQuiet(
      <TranslatePanel
        translate={actions({ state: { status: 'done', text: '全文' } })}
      />,
    )
    expect(done).toContain('aria-label="复制译文"')
    expect(done).not.toContain('重试')

    const pending = renderQuiet(<TranslatePanel translate={actions()} />)
    expect(pending).toContain('停止')
    expect(pending).toContain('正在翻译…')
  })
})
