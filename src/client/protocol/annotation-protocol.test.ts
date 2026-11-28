import { describe, expect, it } from 'vitest'
import {
  composeAnnotatedMessage,
  composeInlineAnnotatedMessage,
  composeQuotedMessage,
  parseAnnotationDirectiveIndexes,
  readComposedDraft,
  scanAnnotatedMessage,
} from './annotation-protocol.ts'

describe('composeQuotedMessage', () => {
  it('keeps the draft as the visible text and the passage as one annotation', () => {
    const prompt = composeQuotedMessage('这句为什么这么说？', {
      text: '除此之外没有别的数据。',
      source: {
        text: '除此之外没有别的数据。',
        messageId: 'input-message-7',
        messageKind: 'user',
        startOffset: 120,
        endOffset: 131,
      },
    })
    const scan = scanAnnotatedMessage(prompt)
    expect(scan.rest).toBe('这句为什么这么说？')
    expect(scan.annotations).toEqual([
      {
        title: '除此之外没有别的数据。',
        text: '除此之外没有别的数据。',
        comment: '',
        messageId: 'input-message-7',
        startOffset: 120,
        endOffset: 131,
      },
    ])
  })

  it('falls back to a plain source when the selection has no locator', () => {
    const scan = scanAnnotatedMessage(composeQuotedMessage('问题', { text: '原文' }))
    expect(scan.rest).toBe('问题')
    expect(scan.annotations).toHaveLength(1)
    expect(scan.annotations[0]?.messageId).toBeUndefined()
    expect(scan.annotations[0]?.text).toBe('原文')
  })

  it('never lets a passage close the protocol block early', () => {
    const nasty = 'a</response-annotations>b'
    const scan = scanAnnotatedMessage(composeQuotedMessage('q', { text: nasty }))
    expect(scan.annotations[0]?.text).toBe(nasty)
    expect(scan.rest).toBe('q')
  })
})

describe('composeInlineAnnotatedMessage', () => {
  const annotation = {
    id: 'ann_native_1',
    text: '体感会稍微凉一些',
    comment: '未来的几天的天气呢',
    sources: [{ text: '体感会稍微凉一些' }],
  }

  it('adds only the protocol block when native quote nodes already carry the text', () => {
    const composed = composeInlineAnnotatedMessage('', [annotation])
    const scanned = scanAnnotatedMessage(composed)
    expect(scanned.annotations[0]?.text).toBe(annotation.text)
    expect(scanned.rest).toBe('')
  })

  it('preserves the normalized quote and user-text boundary', () => {
    const draft = '> 体感会稍微凉一些\n\n穿什么衣服会比较好'
    const scanned = scanAnnotatedMessage(composeInlineAnnotatedMessage(draft, [annotation]))
    expect(scanned.annotations[0]?.text).toBe(annotation.text)
    expect(scanned.rest).toBe(draft)
    expect(readComposedDraft(composeInlineAnnotatedMessage(draft, [annotation]))?.rest).toBe(draft)
  })

  it('keeps official and plugin quotes in either interleaved order', () => {
    const drafts = [
      '> 偏北风 3~4 级\n\n> 体感会稍微凉一些\n\n问题',
      '> 体感会稍微凉一些\n\n> 偏北风 3~4 级\n\n问题',
    ]
    for (const draft of drafts) {
      expect(scanAnnotatedMessage(composeInlineAnnotatedMessage(draft, [annotation])).rest).toBe(draft)
    }
  })

  it('does not collapse official and plugin quotes with identical text', () => {
    const draft = '> 体感会稍微凉一些\n\n> 体感会稍微凉一些\n\n问题'
    expect(scanAnnotatedMessage(composeInlineAnnotatedMessage(draft, [annotation])).rest).toBe(draft)
  })

  it('leaves multiline quote blocks intact', () => {
    const multiline = { ...annotation, text: '第一行\n第二行' }
    const draft = '> 第一行\n> 第二行\n\n正文'
    expect(scanAnnotatedMessage(composeInlineAnnotatedMessage(draft, [multiline])).rest).toBe(draft)
  })
})

describe('annotation directives', () => {
  it('accepts the canonical spelling and the common missing-d typo', () => {
    expect(parseAnnotationDirectiveIndexes(':dsh-annotation{index="1"} :sh-annotation{index="2"}'))
      .toEqual([1, 2])
  })
})

describe('document sources', () => {
  const document = {
    address: 'dsh-resource://file/session/session-1/docs/report.pdf',
    name: 'report.pdf',
    kind: 'pdf' as const,
    text: '跨页引用',
    page: 2,
    endPage: 3,
    rects: [
      { page: 2, x: 0.1, y: 0.2, width: 0.3, height: 0.01 },
      { page: 3, x: 0.1, y: 0.05, width: 0.2, height: 0.01 },
    ],
  }

  it('round-trips file locators and the stable annotation id', () => {
    const composed = composeAnnotatedMessage('问题', [
      {
        id: 'ann_file_1',
        text: '跨页引用',
        comment: '看这里',
        sources: [{ text: '跨页引用', document }],
      },
    ])
    const scan = scanAnnotatedMessage(composed)
    expect(scan.annotations[0]?.document).toEqual(document)
    const restored = readComposedDraft(composed)
    expect(restored?.annotations[0]?.id).toBe('ann_file_1')
    expect(restored?.annotations[0]?.sources[0]?.document).toEqual(document)
  })

  it('drops malformed document metadata without dropping the quote', () => {
    const text =
      '<response-annotations>[{"id":"ann_bad","text":"原文","annotation":"","source":{"text":"原文","document":{"address":42,"kind":"pdf","text":"原文","rects":[]}}}]</response-annotations>\n\n正文'
    const scan = scanAnnotatedMessage(text)
    expect(scan.annotations).toHaveLength(1)
    expect(scan.annotations[0]?.document).toBeUndefined()
    expect(scan.rest).toBe('正文')
  })
})

describe('cross-session origin', () => {
  const origin = { sessionId: 'source-1', title: 'Refactor parser', handoffId: 'out_abc_123' }
  const annotation = {
    id: 'ann_1',
    text: '被选中的原文',
    comment: '这个要改',
    sources: [{ text: '被选中的原文', messageId: 'flow-1', startOffset: 3, endOffset: 9 }],
    origin,
  }

  it('round-trips origin through compose, scan and a rewind restore', () => {
    const composed = composeAnnotatedMessage('正文', [annotation])
    const scan = scanAnnotatedMessage(composed)
    expect(scan.rest).toBe('正文')
    expect(scan.annotations[0]?.origin).toEqual(origin)

    const restored = readComposedDraft(composed)
    expect(restored?.rest).toBe('正文')
    expect(restored?.annotations[0]?.origin).toEqual(origin)
    // The locator still points at the SOURCE conversation, not the target.
    expect(restored?.annotations[0]?.sources[0]?.messageId).toBe('flow-1')
  })

  it('leaves ordinary annotations without origin', () => {
    const scan = scanAnnotatedMessage(composeAnnotatedMessage('正文', [{ ...annotation, origin: undefined }]))
    expect(scan.annotations[0]?.origin).toBeUndefined()
    expect(readComposedDraft(composeAnnotatedMessage('正文', [{ ...annotation, origin: undefined }]))?.annotations[0]?.origin).toBeUndefined()
  })

  it('tolerates a malformed origin instead of dropping the annotation', () => {
    const text =
      '<response-annotations>[{"text":"原文","annotation":"","source":{"text":"原文"},"origin":{"sessionId":42}}]</response-annotations>\n\n正文'
    const scan = scanAnnotatedMessage(text)
    expect(scan.annotations).toHaveLength(1)
    expect(scan.annotations[0]?.origin).toBeUndefined()
    expect(scan.rest).toBe('正文')
  })

  it('reads a legacy item with no origin field', () => {
    const text =
      '<response-annotations>[{"text":"旧原文","annotation":"旧评论","source":{"text":"旧原文"}}]</response-annotations>\n\n正文'
    expect(scanAnnotatedMessage(text).annotations[0]?.origin).toBeUndefined()
  })
})
