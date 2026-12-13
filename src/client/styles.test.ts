import { afterEach, describe, expect, it } from 'vitest'
import { ensureToolbarStyles } from './styles.ts'
import { COMPONENTS_CSS } from './styles/components/index.ts'
import { A11Y_CSS } from './styles/components/a11y.ts'
import { ANNOTATIONS_CSS } from './styles/components/annotations.ts'
import { COMPOSER_CSS } from './styles/components/composer.ts'
import { DOCUMENTS_CSS } from './styles/components/documents.ts'
import { HANDOFF_CSS } from './styles/components/handoff.ts'
import { MODEL_CSS } from './styles/components/model.ts'
import { PREVIEW_CSS } from './styles/components/preview.ts'
import { SELECTION_CSS } from './styles/components/selection.ts'
import { SETTINGS_CSS } from './styles/components/settings.ts'
import { SIDE_CSS } from './styles/components/side.ts'
import { TOAST_CSS } from './styles/components/toast.ts'
import { HOST_CSS } from './styles/host.ts'

interface FakeSheet {
  textContent: string
  dataset: Record<string, string>
}

interface FakeHead {
  readonly appended: FakeSheet[]
  appendChild(node: FakeSheet): void
}

const original = (globalThis as { document?: unknown }).document

/** Install the smallest document `ensureToolbarStyles` can run against. */
function install(existing: FakeSheet | null): FakeHead {
  const head: FakeHead = {
    appended: [],
    appendChild(node: FakeSheet) {
      this.appended.push(node)
    },
  }
  const fake = {
    querySelector: () => existing,
    createElement: (): FakeSheet => ({ textContent: '', dataset: {} }),
    head,
  }
  ;(globalThis as { document?: unknown }).document = fake
  return head
}

afterEach(() => {
  ;(globalThis as { document?: unknown }).document = original
})

describe('ensureToolbarStyles', () => {
  it('preserves the documented component cascade', () => {
    const layers = [
      SELECTION_CSS,
      MODEL_CSS,
      ANNOTATIONS_CSS,
      DOCUMENTS_CSS,
      COMPOSER_CSS,
      PREVIEW_CSS,
      HANDOFF_CSS,
      TOAST_CSS,
      A11Y_CSS,
      SETTINGS_CSS,
      SIDE_CSS,
    ]
    const positions = layers.map((layer) => COMPONENTS_CSS.indexOf(layer))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(positions[layers.indexOf(DOCUMENTS_CSS)]!).toBeLessThan(positions[layers.indexOf(COMPOSER_CSS)]!)
    expect(positions[layers.indexOf(TOAST_CSS)]!).toBeLessThan(positions[layers.indexOf(A11Y_CSS)]!)
    expect(positions.at(-1)).toBe(positions[layers.indexOf(SIDE_CSS)])
  })

  it('hides an annotation-only bubble on both Host DOM chains', () => {
    // 0.2.x renders the text seat directly under the bubble's only span; 0.3
    // adds the `conversation.user.text` Factory root and the conversation's own
    // wrapper span, so both chains must stay pinned here.
    const normalized = ANNOTATIONS_CSS.replace(/\s+/g, ' ')
    expect(normalized).toContain(
      "> span:only-child > span[data-slot='conversation.user.text.node']:only-child > span:empty:only-child",
    )
    expect(normalized).toContain(
      "> span[data-slot-factory='conversation.user.text']:only-child > span:only-child > span[data-slot='conversation.user.text.node']:only-child > span:empty:only-child",
    )
  })

  it('hides the Host quote card body, not only its text', () => {
    // The Host portal mounts `div.card > span[data-quote-popover]`; hiding the
    // span alone leaves the card's own box behind as an empty rounded
    // rectangle on every hover of a quote chip we bound.
    const normalized = HOST_CSS.replace(/\s+/g, ' ')
    expect(normalized).toContain('body[data-dsq-quote-preview-open] [data-quote-popover]')
    expect(normalized).toContain('body[data-dsq-quote-preview-open] :has(> [data-quote-popover])')
  })

  it('keeps tokens, atoms, components and host in cascade order', () => {
    const head = install(null)
    ensureToolbarStyles()
    const sheet = head.appended[0]?.textContent ?? ''
    expect(sheet.indexOf(':root')).toBeLessThan(sheet.indexOf('.dsq_a_row'))
    expect(sheet.indexOf('.dsq_a_row')).toBeLessThan(sheet.indexOf(SELECTION_CSS))
    expect(sheet.indexOf(SIDE_CSS)).toBeLessThan(sheet.indexOf(HOST_CSS))
  })
  it('injects the sheet once when the page has none', () => {
    const head = install(null)
    ensureToolbarStyles()
    expect(head.appended).toHaveLength(1)
    expect(head.appended[0]?.textContent).toContain('.dsq_hostPill')
  })

  it('rewrites a sheet an earlier copy of the module left behind', () => {
    // The Host reloads client modules while the document survives, so the tag
    // outlives the code that wrote it. A stale sheet has to be replaced.
    const stale: FakeSheet = { textContent: '/* the sheet from an older bundle */', dataset: {} }
    const head = install(stale)
    ensureToolbarStyles()
    expect(head.appended).toHaveLength(0)
    expect(stale.textContent).toContain('.dsq_hostPill')
    expect(stale.textContent).not.toContain('older bundle')
  })
})
