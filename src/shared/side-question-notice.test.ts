import { describe, expect, it } from 'vitest'
import {
  NOTICE_SUMMARY_MAX_CHARS,
  SIDE_QUESTION_NOTICE_KIND,
  boundNoticeSummary,
  sideQuestionNotice,
} from './side-question-notice.ts'

const LABEL = '在侧边提问 · 这段原文'

describe('sideQuestionNotice', () => {
  it('is a user-role notice the transcript folds into one collapsed line', () => {
    const notice = sideQuestionNotice({ childId: 'child-1', label: LABEL })
    expect(notice.role).toBe('user')
    expect(notice.source).toMatchObject({
      kind: SIDE_QUESTION_NOTICE_KIND,
      form: 'notice',
      childId: 'child-1',
      // The collapsed row shows exactly the name the sidebar tab carries.
      summary: LABEL,
    })
  })

  it('names the child and says the answer stays in the sidebar', () => {
    const notice = sideQuestionNotice({ childId: 'child-1', label: LABEL })
    expect(notice.content).toHaveLength(1)
    const text = notice.content[0]?.text ?? ''
    expect(text).toContain('child-1')
    expect(text).toContain(LABEL)
    expect(text).toMatch(/right sidebar/)
    // Without this the parent reads the notice as work running on its behalf.
    expect(text).toMatch(/neither its transcript nor its answer/)
    expect(text).toMatch(/not report back here on its own/)
  })

  it('mints a fresh identity unless one is supplied', () => {
    const first = sideQuestionNotice({ childId: 'child-1', label: LABEL })
    const second = sideQuestionNotice({ childId: 'child-1', label: LABEL })
    expect(first.id).not.toBe(second.id)
    expect(sideQuestionNotice({ childId: 'child-1', label: LABEL, newId: () => 'fixed' }).id).toBe('fixed')
  })

  it('stays JSON-serializable, which is what the session log requires', () => {
    const notice = sideQuestionNotice({ childId: 'child-1', label: LABEL })
    expect(structuredClone(notice)).toEqual(notice)
  })

  it('bounds an over-long summary instead of tripping the Host limit', () => {
    const notice = sideQuestionNotice({ childId: 'child-1', label: 'x'.repeat(400) })
    expect(notice.source.summary).toHaveLength(NOTICE_SUMMARY_MAX_CHARS)
    expect(notice.source.summary.endsWith('…')).toBe(true)
  })
})

describe('boundNoticeSummary', () => {
  it('keeps a line that already fits', () => {
    const exact = 'x'.repeat(NOTICE_SUMMARY_MAX_CHARS)
    expect(boundNoticeSummary(exact)).toBe(exact)
  })

  it('ellipsizes one character past the budget', () => {
    const over = 'x'.repeat(NOTICE_SUMMARY_MAX_CHARS + 1)
    const bounded = boundNoticeSummary(over)
    expect(bounded).toHaveLength(NOTICE_SUMMARY_MAX_CHARS)
    expect(bounded.slice(0, -1)).toBe('x'.repeat(NOTICE_SUMMARY_MAX_CHARS - 1))
    expect(bounded.endsWith('…')).toBe(true)
  })
})
