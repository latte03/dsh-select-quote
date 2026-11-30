import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONFIG,
  attachConfigForm,
  getConfig,
  hasAnyButton,
  normalizeConfig,
  publishConfig,
  resolveTriggers,
  subscribeConfig,
  translateModelChoice,
  translateRouteFields,
  type ConfigFormSource,
  type SelectQuoteConfig,
} from './config.ts'

describe('normalizeConfig', () => {
  it('falls back to the defaults for a missing or malformed snapshot', () => {
    expect(normalizeConfig(undefined)).toEqual(DEFAULT_CONFIG)
    expect(normalizeConfig(null)).toEqual(DEFAULT_CONFIG)
    expect(normalizeConfig({ triggerMode: 'nope', shortcut: 'yes' })).toEqual(DEFAULT_CONFIG)
  })

  it('keeps known values and each field independently', () => {
    expect(normalizeConfig({ triggerMode: 'both' })).toEqual({
      triggerMode: 'both',
      toolbarPlacement: 'below',
      mergeHostSurface: true,
      shortcut: false,
      showCopy: true,
      showTranslate: true,
      showAskInSide: true,
      showAnnotate: true,
      showButtonText: true,
      countAnimation: 'subtle',
      annotationStyle: 'card',
      sideTaskMode: 'separate',
      sideForkRetentionDays: 30,
      translateTarget: 'auto',
      translateHideSameLanguage: false,
      translateProvider: '',
      translateModel: '',
      translateReasoningEffort: '',
      translatePrompt: '',
    })
    expect(normalizeConfig({ shortcut: true })).toEqual({
      triggerMode: 'auto',
      toolbarPlacement: 'below',
      mergeHostSurface: true,
      shortcut: true,
      showCopy: true,
      showTranslate: true,
      showAskInSide: true,
      showAnnotate: true,
      showButtonText: true,
      countAnimation: 'subtle',
      annotationStyle: 'card',
      sideTaskMode: 'separate',
      sideForkRetentionDays: 30,
      translateTarget: 'auto',
      translateHideSameLanguage: false,
      translateProvider: '',
      translateModel: '',
      translateReasoningEffort: '',
      translatePrompt: '',
    })
  })

  it('defaults to cards and accepts only the two annotation styles', () => {
    expect(DEFAULT_CONFIG.annotationStyle).toBe('card')
    expect(normalizeConfig(undefined).annotationStyle).toBe('card')
    expect(normalizeConfig({ annotationStyle: 'card' }).annotationStyle).toBe('card')
    expect(normalizeConfig({ annotationStyle: 'quote' }).annotationStyle).toBe('quote')
    expect(normalizeConfig({ annotationStyle: 'native' }).annotationStyle).toBe('card')
    expect(normalizeConfig({ annotationStyle: null }).annotationStyle).toBe('card')
  })

  it('accepts each count animation and rejects unknown values', () => {
    expect(normalizeConfig({ countAnimation: 'none' }).countAnimation).toBe('none')
    expect(normalizeConfig({ countAnimation: 'subtle' }).countAnimation).toBe('subtle')
    expect(normalizeConfig({ countAnimation: 'dots' }).countAnimation).toBe('dots')
    expect(normalizeConfig({ countAnimation: 'bounce' }).countAnimation).toBe('subtle')
    expect(normalizeConfig({ countAnimation: null }).countAnimation).toBe('subtle')
  })

  it('keeps side-fork retention independent from the annotation appearance', () => {
    expect(normalizeConfig({ annotationStyle: 'quote', sideForkRetentionDays: 0 })).toMatchObject({
      annotationStyle: 'quote',
      sideForkRetentionDays: 0,
    })
    expect(normalizeConfig({ annotationStyle: 'card', sideForkRetentionDays: 3650 })).toMatchObject({
      annotationStyle: 'card',
      sideForkRetentionDays: 3650,
    })
  })

  it('clamps the cleanup period to whole days on a fixed range', () => {
    expect(normalizeConfig({ sideForkRetentionDays: 0 }).sideForkRetentionDays).toBe(0)
    expect(normalizeConfig({ sideForkRetentionDays: 12.9 }).sideForkRetentionDays).toBe(12)
    expect(normalizeConfig({ sideForkRetentionDays: -3 }).sideForkRetentionDays).toBe(0)
    expect(normalizeConfig({ sideForkRetentionDays: 99999 }).sideForkRetentionDays).toBe(3650)
    expect(normalizeConfig({ sideForkRetentionDays: '7' }).sideForkRetentionDays).toBe(30)
    expect(normalizeConfig({ sideForkRetentionDays: Number.NaN }).sideForkRetentionDays).toBe(30)
  })

  it('accepts both side-task modes and rejects unknown ones', () => {
    expect(normalizeConfig({ sideTaskMode: 'reuse' }).sideTaskMode).toBe('reuse')
    expect(normalizeConfig({ sideTaskMode: 'shared' }).sideTaskMode).toBe('separate')
  })

  it('accepts both toolbar sides and rejects unknown ones', () => {
    expect(normalizeConfig({ toolbarPlacement: 'below' }).toolbarPlacement).toBe('below')
    expect(normalizeConfig({ toolbarPlacement: 'left' }).toolbarPlacement).toBe('below')
  })

  it('keeps a known translation target and rejects unknown codes', () => {
    expect(normalizeConfig({ translateTarget: 'ja' }).translateTarget).toBe('ja')
    expect(normalizeConfig({ translateTarget: 'ko' }).translateTarget).toBe('auto')
  })

  it('keeps the hide-same-language switch only when boolean', () => {
    expect(normalizeConfig({ translateHideSameLanguage: true }).translateHideSameLanguage).toBe(
      true,
    )
    expect(
      normalizeConfig({ translateHideSameLanguage: 'yes' }).translateHideSameLanguage,
    ).toBe(false)
  })

  it('keeps the merge switch only when boolean', () => {
    expect(normalizeConfig({ mergeHostSurface: false }).mergeHostSurface).toBe(false)
    expect(normalizeConfig({ mergeHostSurface: 'yes' }).mergeHostSurface).toBe(true)
  })

  // Merged by default since the Host grew its own quote entry: two piles over
  // one selection overlap (issue #10). Flipping this back is a product
  // decision, so it has to be a red test rather than a silent default.
  it('merges into the Host surface unless the user turns it off', () => {
    expect(DEFAULT_CONFIG.mergeHostSurface).toBe(true)
    expect(normalizeConfig(undefined).mergeHostSurface).toBe(true)
  })

  it('keeps the label switch only when boolean', () => {
    expect(normalizeConfig({ showButtonText: false }).showButtonText).toBe(false)
    expect(normalizeConfig({ showButtonText: 'no' }).showButtonText).toBe(true)
  })

  it('keeps each button switch only when boolean', () => {
    const off = normalizeConfig({
      showCopy: false,
      showTranslate: false,
      showAskInSide: false,
      showAnnotate: false,
    })
    // Four switches off would empty the toolbar, so normalisation keeps the
    // plugin's own action — the one the whole plugin exists for.
    expect([off.showCopy, off.showTranslate, off.showAskInSide, off.showAnnotate]).toEqual([
      false,
      false,
      false,
      true,
    ])
    const three = normalizeConfig({
      showCopy: false,
      showTranslate: false,
      showAskInSide: false,
    })
    expect([three.showCopy, three.showTranslate, three.showAskInSide, three.showAnnotate]).toEqual([
      false,
      false,
      false,
      true,
    ])
    const last = normalizeConfig({
      showCopy: false,
      showTranslate: true,
      showAskInSide: false,
      showAnnotate: false,
    })
    expect([last.showCopy, last.showTranslate, last.showAskInSide, last.showAnnotate]).toEqual([
      false,
      true,
      false,
      false,
    ])
    const malformed = normalizeConfig({ showCopy: 'no', showTranslate: 0, showAskInSide: null })
    expect([malformed.showCopy, malformed.showTranslate, malformed.showAskInSide]).toEqual([
      true,
      true,
      true,
    ])
  })

  it('reports which switches would still paint a button', () => {
    expect(hasAnyButton({ showCopy: false, showTranslate: false, showAskInSide: false, showAnnotate: true })).toBe(true)
    expect(hasAnyButton({ showCopy: false, showTranslate: false, showAskInSide: false, showAnnotate: false })).toBe(false)
    expect(hasAnyButton(DEFAULT_CONFIG)).toBe(true)
  })

  it('keeps the translation route and prompt only when they are strings', () => {
    const config = normalizeConfig({
      translateProvider: 'deepseek-account',
      translateModel: 'deepseek-v4-pro',
      translateReasoningEffort: 'high',
      translatePrompt: 'Translate into {target}.',
    })
    expect(config.translateProvider).toBe('deepseek-account')
    expect(config.translateModel).toBe('deepseek-v4-pro')
    expect(config.translateReasoningEffort).toBe('high')
    expect(config.translatePrompt).toBe('Translate into {target}.')

    const malformed = normalizeConfig({
      translateProvider: 7,
      translateModel: null,
      translateReasoningEffort: false,
      translatePrompt: ['x'],
    })
    expect(malformed.translateProvider).toBe('')
    expect(malformed.translateModel).toBe('')
    expect(malformed.translateReasoningEffort).toBe('')
    expect(malformed.translatePrompt).toBe('')
  })
})

describe('translate route fields', () => {
  it('carries the stored effort into the picker value', () => {
    expect(
      translateModelChoice({
        translateProvider: 'deepseek-account',
        translateModel: 'deepseek-v4-pro',
        translateReasoningEffort: 'low',
      }),
    ).toEqual({
      provider: 'deepseek-account',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'low',
    })
    // Empty effort is the provider default, not a literal choice.
    expect(
      translateModelChoice({
        translateProvider: 'deepseek-account',
        translateModel: 'deepseek-v4-pro',
        translateReasoningEffort: '',
      }),
    ).toEqual({ provider: 'deepseek-account', model: 'deepseek-v4-pro' })
    // Half a route follows the conversation, so an effort alone is not a pick.
    expect(
      translateModelChoice({
        translateProvider: '',
        translateModel: 'deepseek-v4-pro',
        translateReasoningEffort: 'low',
      }),
    ).toBeNull()
  })

  it('writes all three fields for one picker decision', () => {
    expect(
      translateRouteFields({
        provider: 'deepseek-account',
        model: 'deepseek-v4-pro',
        reasoningEffort: 'high',
      }),
    ).toEqual({
      translateProvider: 'deepseek-account',
      translateModel: 'deepseek-v4-pro',
      translateReasoningEffort: 'high',
    })
    expect(translateRouteFields(null)).toEqual({
      translateProvider: '',
      translateModel: '',
      translateReasoningEffort: '',
    })
  })
})

describe('resolveTriggers', () => {
  it.each([
    ['auto', { auto: true, contextMenu: false, shortcut: false }],
    ['contextmenu', { auto: false, contextMenu: true, shortcut: false }],
    ['both', { auto: true, contextMenu: true, shortcut: false }],
  ] as const)('maps %s to its entry points', (triggerMode, want) => {
    expect(resolveTriggers({ triggerMode, shortcut: false })).toEqual(want)
  })

  it('keeps the shortcut switch independent of the trigger mode', () => {
    expect(resolveTriggers({ triggerMode: 'both', shortcut: true })).toEqual({
      auto: true,
      contextMenu: true,
      shortcut: true,
    })
  })
})

describe('publishConfig', () => {
  /** A value different from the default, for every field of the shape. */
  const alternatives: Record<keyof SelectQuoteConfig, unknown> = {
    triggerMode: 'contextmenu',
    toolbarPlacement: 'above',
    mergeHostSurface: false,
    shortcut: true,
    showCopy: false,
    showTranslate: false,
    showAskInSide: false,
    showAnnotate: false,
    showButtonText: false,
    countAnimation: 'dots',
    annotationStyle: 'quote',
    sideTaskMode: 'reuse',
    sideForkRetentionDays: 7,
    translateTarget: 'ja',
    translateHideSameLanguage: true,
    translateProvider: 'p',
    translateModel: 'm',
    translateReasoningEffort: 'low',
    translatePrompt: 'x',
  }

  // A field missing from the dedupe comparison never reaches the views; the
  // hand-written list that used to live in publishConfig lost showButtonText
  // exactly that way. This walks the shape instead of the list.
  for (const key of Object.keys(DEFAULT_CONFIG) as (keyof SelectQuoteConfig)[]) {
    it(`notifies when ${key} changes`, () => {
      publishConfig(undefined)
      let notified = 0
      const off = subscribeConfig(() => {
        notified += 1
      })
      publishConfig({ [key]: alternatives[key] })
      off()
      expect(getConfig()[key]).toBe(alternatives[key])
      expect(notified).toBe(1)
    })
  }

  it('stays quiet when the normalized value is unchanged', () => {
    publishConfig(undefined)
    let notified = 0
    const off = subscribeConfig(() => {
      notified += 1
    })
    publishConfig(undefined)
    publishConfig({})
    off()
    expect(notified).toBe(0)
  })
})

describe('attachConfigForm', () => {
  type Snapshot = ReturnType<ConfigFormSource['getSnapshot']>

  const makeForm = (snapshots: Snapshot[]) => {
    let index = 0
    const listeners = new Set<() => void>()
    return {
      getSnapshot: (): Snapshot => snapshots[Math.min(index, snapshots.length - 1)],
      subscribe(listener: () => void): () => void {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      push(next: Snapshot): void {
        index += 1
        snapshots[index] = next
        for (const listener of [...listeners]) listener()
      },
    }
  }

  it('ignores a loading snapshot instead of resetting to defaults', () => {
    publishConfig(undefined)
    const form = makeForm([
      { status: 'loading' },
      { status: 'ready', value: { showButtonText: false } },
    ])
    const off = attachConfigForm(form)
    // Still the defaults: nothing to publish yet, and no notify either.
    expect(getConfig().showButtonText).toBe(true)
    let notified = 0
    const stop = subscribeConfig(() => {
      notified += 1
    })
    form.push({ status: 'ready', value: { showButtonText: false } })
    stop()
    off()
    expect(getConfig().showButtonText).toBe(false)
    expect(notified).toBe(1)
  })

  it('keeps the last values when the form is disposed', () => {
    publishConfig(undefined)
    const form = makeForm([{ status: 'ready', value: { triggerMode: 'contextmenu' } }])
    const off = attachConfigForm(form)
    expect(getConfig().triggerMode).toBe('contextmenu')
    // Hot reload disposes and re-attaches; the store must not snap back to
    // defaults in between, or an open toolbar relayouts (labels, then icons).
    off()
    expect(getConfig().triggerMode).toBe('contextmenu')
  })
})
