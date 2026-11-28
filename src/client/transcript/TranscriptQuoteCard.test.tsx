import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { bindTestLocale } from '../i18n.testkit.ts'
import { publishConfig } from '../config.ts'
import { TranscriptQuoteCard } from './TranscriptQuoteCard.tsx'

const quote = {
  title: '体感会稍微凉一些',
  text: '体感会稍微凉一些',
  comment: '未来的几天的天气呢',
}

beforeAll(() => bindTestLocale('zh'))
afterEach(() => publishConfig(undefined))

describe('TranscriptQuoteCard', () => {
  it('keeps only the Host quote surface in native mode', () => {
    publishConfig({ annotationStyle: 'quote' })
    const html = renderToStaticMarkup(
      <TranscriptQuoteCard node={{ data: { quotes: [quote] } }} />,
    )
    expect(html).toContain('data-dsq-native-quotes="true"')
    expect(html).not.toContain('dsq_tSummary')
    expect(html).not.toContain('data-selection-annotation-summary')
  })

  it('keeps the summary card in card mode', () => {
    publishConfig({ annotationStyle: 'card' })
    const html = renderToStaticMarkup(
      <TranscriptQuoteCard node={{ data: { quotes: [quote] } }} />,
    )
    expect(html).toContain('dsq_tSummary')
    expect(html).toContain('data-selection-annotation-summary="true"')
    expect(html).toContain('未来的几天的天气呢')
  })
})
