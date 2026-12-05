/**
 * Mirror-split regression, run in real Chromium by `pnpm run verify:mirror`.
 *
 * The decorator's contract is with React's reconciler and the real DOM, so it is
 * asserted against real React 18 rather than jsdom: streaming chunks, inline
 * markup appearing mid-paragraph, orphan cleanup, the deferred `<code>` form,
 * and a host module reload over a live document.
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { watchAnnotationDirectives } from '../../src/client/dom/decorateAnnotationDirectives.ts'
import { readDocumentSource } from '../../src/client/dom/document-locator.ts'
import { refreshDocumentAnnotations, scrollToDocumentAnnotation, watchDocumentAnnotations } from '../../src/client/dom/document-overlay.ts'
import { createDocumentPersistence } from '../../src/client/state/document-persistence.ts'
import {
  removeDocumentAnnotation,
  setDocumentPersistence,
  syncDocumentAnnotation,
  updateDocumentAnnotationComment,
} from '../../src/client/state/document-store.ts'
import { clearAnnotations, getAnnotations, saveAnnotation } from '../../src/client/state/annotation-store.ts'
import { ensureToolbarStyles } from '../../src/client/styles.ts'
import { AnnotationPanel } from '../../src/client/composer/AnnotationPanel.tsx'
import type { InputActionsFace } from '../../src/client/composer/draft-write.ts'
import { getConfig, publishConfig } from '../../src/client/config.ts'
import { DRAFT_MARKER } from '../../src/client/protocol/quote-protocol.ts'
import {
  insertInlineQuote,
  readInlineQuoteDraft,
  removeInlineQuote,
  removeRestoredQuoteText,
  tagInlineQuote,
  watchInlineQuotes,
} from '../../src/client/composer/inline-quotes.ts'
import {
  bindChipPreview,
  bindTranscriptQuotePreview,
  closeChipPreview,
} from '../../src/client/dom/chipPreview.ts'
import { quotesOwnerBefore } from '../../src/client/dom/preview-anchors.ts'
import { scrollToAnnotation } from '../../src/client/dom/scrollToAnnotation.ts'
import { registerMessageQuotes } from '../../src/client/transcript/quote-registry.ts'
import { runtime } from '../../src/client/runtime.ts'
import type { ParsedAnnotation } from '../../src/client/protocol/annotation-protocol.ts'

const D = (i: number): string => `:dsh-annotation{index="${i}"}`
const CHIP = '[data-dsq-ann-directive]'

interface Result { name: string; ok: boolean; detail: string }
const results: Result[] = []
function check(name: string, ok: boolean, detail = ''): void {
  results.push({ name, ok, detail })
}

const mount = document.createElement('div')
document.body.appendChild(mount)
ensureToolbarStyles()
const root = createRoot(mount)
const dispose = watchAnnotationDirectives(document.body)

const tick = (): Promise<void> => new Promise(r => setTimeout(r, 0))

/**
 * Faithful to the host: AssistantMarkdown root carries data-streaming, the body
 * holds an array of blocks separated by "\n", and a paragraph is
 * `jsx("p", { children: [...] })` — children is ALWAYS an array, even with one
 * item, which is what makes React build a HostText fiber instead of calling
 * setTextContent on the element.
 */
function render(blocks: unknown[], streaming: boolean): void {
  const body: unknown[] = []
  for (const b of blocks) {
    if (body.length > 0) body.push('\n')
    body.push(b)
  }
  flushSync(() => {
    root.render(
      createElement('div', { 'data-streaming': streaming || undefined },
        createElement('div', { children: body })),
    )
  })
}

const para = (key: number, inline: unknown[]): unknown =>
  createElement('p', { key, children: inline })

const codeSpan = (key: number, text: string): unknown =>
  createElement('code', { key, children: text })

/** Prose of an element with the plugin's own chips excluded. */
function prose(el: Element): string {
  let out = ''
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.parentElement?.closest(CHIP)) continue
    out += node.nodeValue ?? ''
  }
  return out
}

const p = (): HTMLElement => mount.querySelector('p') as HTMLElement
const chips = (): NodeListOf<Element> => mount.querySelectorAll(CHIP)

async function streamingProse(): Promise<void> {
  const chunks = ['alpha ', `alpha ${D(1)}`, `alpha ${D(1)} beta`, `alpha ${D(1)} beta gamma`]
  let hostNode: Node | null = null
  let chip: Element | null = null
  for (const [i, text] of chunks.entries()) {
    render([para(0, [text])], true)
    await tick()
    const first = p().firstChild
    check(`S1.${i} host text node still first and connected`,
      first instanceof Text && first.isConnected, String(first?.nodeName))
    if (hostNode === null) hostNode = first
    else check(`S1.${i} React kept the same text node`, first === hostNode)
    const expected = text.split(D(1)).join('')
    check(`S1.${i} no prose lost`, prose(p()) === expected, `${JSON.stringify(prose(p()))} want ${JSON.stringify(expected)}`)
    const want = text.includes(D(1)) ? 1 : 0
    check(`S1.${i} chip count`, chips().length === want, String(chips().length))
    if (want === 1) {
      if (chip === null) chip = chips()[0]
      else check(`S2.${i} chip identity stable across chunks`, chips()[0] === chip)
      check(`S1.${i} prefix kept in host node`, (first as Text).nodeValue === 'alpha ',
        JSON.stringify((first as Text).nodeValue))
    }
  }
  // Stream end: the host swaps the streaming renderer for a full re-parse, so
  // every element object is new even though the text is identical.
  render([para(0, [`alpha ${D(1)} beta gamma`])], false)
  await tick()
  check('S6 prose intact after stream-end re-parse', prose(p()) === 'alpha  beta gamma', JSON.stringify(prose(p())))
  check('S6 exactly one chip after re-parse', chips().length === 1, String(chips().length))
}

/**
 * A burst of stream deltas can commit twice in one task, and the final chunk
 * may share its task with the stream-end attribute removal. Every characterData
 * record of that batch is superseded by the node's final value; planning once
 * per callback keeps a stale record from consuming the one-shot self-write
 * flag, which would retire the mirror and drop the tail for the rest of the
 * task (permanently if that was the last chunk).
 */
async function batchedCommits(): Promise<void> {
  await settle()
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  check('S17 precondition chip present', chips().length === 1, String(chips().length))
  render([para(0, [`alpha ${D(1)} beta gamma`])], true)
  render([para(0, [`alpha ${D(1)} beta gamma delta`])], true)
  await tick()
  check('S17 batched chunks keep the reading order',
    transcript(p()) === expected(`alpha ${D(1)} beta gamma delta`), JSON.stringify(transcript(p())))
  check('S17 batched chunks keep one chip', chips().length === 1, String(chips().length))
  check('S17 batched chunks keep the mirror', p().querySelector('[data-dsq-ann-mirror]') !== null)
  // Final chunk and `data-streaming` removal committed in one task.
  const last = `alpha ${D(1)} beta gamma delta final`
  render([para(0, [`alpha ${D(1)} beta gamma delta`])], true)
  render([para(0, [last])], false)
  await tick()
  check('S17 batched stream end keeps the reading order',
    transcript(p()) === expected(last), JSON.stringify(transcript(p())))
  check('S17 batched stream end keeps one chip', chips().length === 1, String(chips().length))
}

async function orphanCleanup(): Promise<void> {
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  check('S3 precondition chip present', chips().length === 1)
  // A new inline node appears: React deletes the old Text fiber at index 0 and
  // mounts <strong> there. Our mirrors must go with their host node.
  render([para(0, [createElement('strong', { key: 0, children: 'bold' }), ' tail'])], true)
  await tick()
  check('S3 no orphan chip', chips().length === 0, String(chips().length))
  check('S3 no duplicate prose', prose(p()) === 'bold tail', JSON.stringify(prose(p())))
}

async function inlineCode(): Promise<void> {
  const raw = D(1)
  let codeEl: Element | null = null
  for (let i = 0; i < 3; i++) {
    render([para(0, [codeSpan(0, raw)])], true)
    await tick()
    const code = mount.querySelector('code')
    check(`S4.${i} code element survives streaming`, code !== null && code.textContent === raw,
      JSON.stringify(code?.textContent))
    if (codeEl === null) codeEl = code
    else check(`S4.${i} code element identity stable`, code === codeEl)
    check(`S4.${i} code form deferred while streaming`, chips().length === 0, String(chips().length))
  }
  render([para(0, [codeSpan(0, raw)])], false)
  await tick()
  check('S5 code form chips once the stream ends', chips().length === 1, String(chips().length))
  const code = mount.querySelector('code')
  check('S5 host code element kept for React to remove', code !== null)
  check('S5 code element emptied and hidden',
    code?.textContent === '' && code?.classList.contains('dsq_annCodeHost'),
    `${JSON.stringify(code?.textContent)} ${code?.className}`)
  check('S5 hidden rule reaches the sheet',
    code !== null && getComputedStyle(code).display === 'none',
    code === null ? 'no code' : getComputedStyle(code).display)
  // React writes the directive back (a re-render): must not grow a second chip.
  render([para(0, [codeSpan(0, raw)])], false)
  await tick()
  check('S5 re-render does not duplicate the chip', chips().length === 1, String(chips().length))
  // Deleting the paragraph is what used to throw NotFoundError.
  render([para(0, ['plain'])], false)
  await tick()
  check('S5 paragraph deletion after code chip survives', chips().length === 0, String(chips().length))
}

async function multipleDirectives(): Promise<void> {
  const text = `a ${D(1)} b ${D(3)} c`
  render([para(0, [text])], true)
  await tick()
  check('S7 two chips', chips().length === 2, String(chips().length))
  check('S7 prose intact', prose(p()) === 'a  b  c', JSON.stringify(prose(p())))
  const indices = [...chips()].map(c => (c as HTMLElement).dataset.dsqAnnDirective)
  check('S7 chip order', indices.join(',') === '1,3', indices.join(','))
  // Adjacent directives must not produce an empty text sibling.
  render([para(0, [`${D(1)}${D(2)}`])], true)
  await tick()
  check('S7 adjacent directives', chips().length === 2, String(chips().length))
  const box = p().querySelector('[data-dsq-ann-mirror]')
  check('S7 no empty mirror text',
    box !== null && [...box.childNodes].every(n => !(n instanceof Text) || n.nodeValue !== ''),
    JSON.stringify([...(box?.childNodes ?? [])].map(n => n.nodeName)))
  // The model rewrote the paragraph: fewer directives, different prose.
  render([para(0, [`only ${D(2)} left`])], true)
  await tick()
  check('S7 stale chip retired', chips().length === 1, String(chips().length))
  check('S7 prose after rewrite', prose(p()) === 'only  left', JSON.stringify(prose(p())))
}

/**
 * Host-shaped inline children: `Kn = e.map((r, i) => Zp(r, i, ctx))` keys every
 * node by INDEX and returns raw strings for text, so text fibers carry implicit
 * index keys and can never be "moved" by a key change.
 */
function inline(text: string): unknown[] {
  const out: unknown[] = []
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const key = out.length
    if (m[1] !== undefined) out.push(createElement('strong', { key, children: [m[1]] }))
    else if (m[2] !== undefined) out.push(createElement('code', { key, children: m[2] }))
    else out.push(createElement('a', { key, href: m[4], children: [m[3]] }))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** What the paragraph should read as, with markdown markers and chips resolved. */
function expected(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/:d?sh-annotation\{index="(\d+)"\}/g, '[[$1]]')
}

/** DOM-order reading of a paragraph, chips included as [[N]]. */
function transcript(el: Element): string {
  let out = ''
  const walk = (n: Node): void => {
    if (n instanceof Text) { out += n.nodeValue ?? ''; return }
    if (!(n instanceof Element)) return
    if (n.matches(CHIP)) { out += `[[${(n as HTMLElement).dataset.dsqAnnDirective}]]`; return }
    for (const c of n.childNodes) walk(c)
  }
  for (const c of el.childNodes) walk(c)
  return out
}

async function settle(): Promise<void> {
  render([para(0, ['reset'])], true)
  await tick()
}

/**
 * Point 3: a directive-bearing paragraph that grows bold / link / inline code
 * mid-stream. React appends the new inline fibers AFTER our mirror box (it does
 * not know the box exists), so the reading order is the thing to assert.
 */
async function inlineGrowth(): Promise<void> {
  const cases: [string, string[]][] = [
    ['S9 bold after the directive', [
      `alpha ${D(1)} beta`,
      `alpha ${D(1)} beta **bold** tail`,
      `alpha ${D(1)} beta **bold** tail more`,
    ]],
    ['S10 bold before the directive', [
      `alpha ${D(1)} beta`,
      `**bold** alpha ${D(1)} beta`,
      `**bold** alpha ${D(1)} beta tail`,
    ]],
    ['S10b bold between prose and directive', [
      `alpha ${D(1)} beta`,
      `alpha **bold** ${D(1)} beta`,
    ]],
    ['S11 link after the directive', [
      `alpha ${D(1)} beta`,
      `alpha ${D(1)} beta [x](https://example.com) tail`,
    ]],
    ['S12 inline code beside a prose directive', [
      `alpha ${D(1)} beta`,
      `alpha ${D(1)} beta \`code\` tail`,
    ]],
    ['S12b two directives split by new bold', [
      `a ${D(1)} b ${D(2)} c`,
      `a ${D(1)} b **bold** ${D(2)} c`,
    ]],
  ]
  for (const [name, chunks] of cases) {
    await settle()
    for (const [i, text] of chunks.entries()) {
      render([para(0, inline(text))], true)
      await tick()
      const want = expected(text)
      check(`${name} chunk ${i} reading order`, transcript(p()) === want,
        `${JSON.stringify(transcript(p()))} want ${JSON.stringify(want)}`)
      const wantChips = (text.match(/:d?sh-annotation\{/g) ?? []).length
      check(`${name} chunk ${i} chip count`, chips().length === wantChips,
        `${chips().length} want ${wantChips}`)
    }
    // Stream end: full re-parse, every element object new.
    const last = chunks[chunks.length - 1]
    render([para(0, inline(last))], false)
    await tick()
    check(`${name} after stream end`, transcript(p()) === expected(last),
      `${JSON.stringify(transcript(p()))} want ${JSON.stringify(expected(last))}`)
  }
}

/**
 * Point 2: React rewrote the node to exactly the old prefix (the directive was
 * regenerated away, the prose before it unchanged). The idempotence guard must
 * not mistake that for our own truncation write and keep a stale mirror.
 */
async function prefixRewrite(): Promise<void> {
  await settle()
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  check('S13 precondition chip present', chips().length === 1, String(chips().length))
  render([para(0, ['alpha '])], true)
  await tick()
  check('S13 stale mirror retired', chips().length === 0, String(chips().length))
  check('S13 no duplicate prose', transcript(p()) === 'alpha ', JSON.stringify(transcript(p())))
  check('S13 mirror box gone', p().querySelector('[data-dsq-ann-mirror]') === null)
  // And the message is finished: no further chunk will ever repair it.
  render([para(0, ['alpha '])], false)
  await tick()
  check('S13 still clean after stream end', transcript(p()) === 'alpha ', JSON.stringify(transcript(p())))
}

/**
 * Point 1: can an insertion record reach us before the deletion of the node
 * whose mirror the new node would adopt? React commits deletions before
 * placements, and MutationObserver hands records over in chronological order.
 */
async function recordOrder(): Promise<void> {
  await settle()
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  const seen: string[] = []
  const obs = new MutationObserver(recs => {
    for (const r of recs) seen.push(`${r.type}:${r.removedNodes.length}/${r.addedNodes.length}`)
  })
  obs.observe(p(), { childList: true, subtree: true, characterData: true })
  render([para(0, inline(`**bold** alpha ${D(1)} beta`))], true)
  await tick()
  obs.disconnect()
  check('S14 deletion recorded before insertion', seen[0] === 'childList:1/0', seen.join(' '))
  check('S14 no orphan after re-reconcile', transcript(p()) === expected(`**bold** alpha ${D(1)} beta`),
    JSON.stringify(transcript(p())))
}

/** Does Blink queue a characterData record when nodeValue is set to itself? */
async function identicalWrite(): Promise<void> {
  await settle()
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  const node = p().firstChild as Text
  const seen: string[] = []
  const obs = new MutationObserver(recs => {
    for (const r of recs) seen.push(`${r.type}:${JSON.stringify(r.oldValue)}`)
  })
  obs.observe(node, { characterData: true, characterDataOldValue: true })
  node.nodeValue = node.nodeValue
  await tick()
  check('S15 identical nodeValue write queues a record', seen.length > 0, seen.join(' ') || 'none')
  obs.disconnect()
}

/** Which records does the S10b transition actually produce for the host node? */
async function rewriteRecords(): Promise<void> {
  await settle()
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  const node = p().firstChild as Text
  const seen: string[] = []
  const obs = new MutationObserver(recs => {
    for (const r of recs) {
      const who = r.target === node ? 'host' : r.target.nodeName
      seen.push(`${r.type}@${who}:${JSON.stringify(r.oldValue)}→${JSON.stringify((r.target as Text).nodeValue)}`)
    }
  })
  obs.observe(p(), { childList: true, subtree: true, characterData: true, characterDataOldValue: true })
  render([para(0, inline(`alpha **bold** ${D(1)} beta`))], true)
  await tick()
  obs.disconnect()
  check('S16 host rewrite is observable even when the value is unchanged',
    seen[0]?.startsWith('characterData@host') === true, seen.join(' | '))
}

async function documentOverlay(): Promise<void> {
  const address = 'dsh-resource://file/session/session-1/docs/report.pdf'
  const fixture = document.createElement('div')
  fixture.setAttribute('data-textpreview-state', 'text')
  fixture.setAttribute('data-textpreview-url', address)
  fixture.innerHTML = `
    <div data-textpreview-content>
      <div data-textpreview-body>
        <section data-pdf-preview>
          <div data-pdf-page="1">
            <div data-document-zoom-surface style="position:relative;width:600px;height:180px">
              <div data-pdf-text>
                <div class="textLayer" style="position:relative;padding:24px;font:16px/24px sans-serif">
                  <span>Alpha beta gamma</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>`
  document.body.append(fixture)

  const text = fixture.querySelector('[data-pdf-text] span')?.firstChild
  if (!(text instanceof Text)) {
    check('D0 fixture text exists', false)
    fixture.remove()
    return
  }
  const range = document.createRange()
  range.setStart(text, 6)
  range.setEnd(text, 10)
  const source = readDocumentSource(range, 'beta')
  check('D1 captures file address and page', source?.address === address && source.page === 1,
    JSON.stringify(source))
  check('D2 captures normalized page rectangles', (source?.rects.length ?? 0) > 0,
    String(source?.rects.length ?? 0))
  const surface = fixture.querySelector<HTMLElement>('[data-document-zoom-surface]')
  const selectedWidth = range.getBoundingClientRect().width
  const capturedWidth = (source?.rects[0]?.width ?? 0) * (surface?.getBoundingClientRect().width ?? 0)
  check('D2b clips the rectangle to the selected text node range',
    Math.abs(capturedWidth - selectedWidth) < 1,
    `selected=${selectedWidth} captured=${capturedWidth}`)
  if (!source) {
    fixture.remove()
    return
  }

  const values = new Map<string, string>()
  setDocumentPersistence(createDocumentPersistence({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    keys: () => [...values.keys()],
  }))
  syncDocumentAnnotation({
    id: 'ann_doc_1',
    text: 'beta',
    comment: '文档评论',
    sources: [{ text: 'beta', document: source }],
  })
  const dispose = watchDocumentAnnotations()
  refreshDocumentAnnotations()
  await tick()
  const overlay = fixture.querySelector('[data-dsq-file-overlay]')
  check('D3 paints a preview overlay', overlay !== null)
  check('D4 paints highlight geometry', (fixture.querySelectorAll('[data-dsq-file-mark]').length ?? 0) > 0)
  check('D5 paints one clickable badge', fixture.querySelectorAll('[data-dsq-file-badge]').length === 1)
  const badgeBeforeRefresh = fixture.querySelector('[data-dsq-file-badge]')
  check('D6 leaves the host text layer unchanged',
    fixture.querySelector('[data-pdf-text]')?.textContent?.replace(/\s+/g, ' ').trim() === 'Alpha beta gamma',
    JSON.stringify(fixture.querySelector('[data-pdf-text]')?.textContent))

  updateDocumentAnnotationComment('ann_doc_1', '更新后的评论')
  refreshDocumentAnnotations()
  await tick()
  check('D7 ledger edits keep the overlay alive', fixture.querySelector('[data-dsq-file-overlay]') !== null)
  check('D7b repainting preserves the clickable badge node',
    badgeBeforeRefresh !== null && badgeBeforeRefresh === fixture.querySelector('[data-dsq-file-badge]'))

  removeDocumentAnnotation('ann_doc_1')
  refreshDocumentAnnotations()
  await tick()
  check('D8 deleting the ledger entry removes the overlay', fixture.querySelector('[data-dsq-file-overlay]') === null,
    `overlays=${fixture.querySelectorAll('[data-dsq-file-overlay]').length}`)
  check('D8b locating waits while the target badge is absent',
    scrollToDocumentAnnotation(source) === false)

  syncDocumentAnnotation({
    id: 'ann_doc_1',
    text: 'beta',
    comment: '文档评论',
    sources: [{ text: 'beta', document: source }],
  })
  refreshDocumentAnnotations()
  await tick()
  check('D8c locating succeeds after the lazy badge appears',
    scrollToDocumentAnnotation(source) === true)

  removeDocumentAnnotation('ann_doc_1')
  refreshDocumentAnnotations()
  dispose()
  setDocumentPersistence(null)
  fixture.remove()
}

async function directiveAlias(): Promise<void> {
  await settle()
  const raw = ':sh-annotation{index="1"} 后文'
  render([para(0, [raw])], true)
  await tick()
  check('S17 missing-d directive becomes a chip', chips().length === 1, String(chips().length))
  check('S17 missing-d directive keeps following prose', transcript(p()) === '[[1]] 后文', transcript(p()))
}

async function previewAnchors(): Promise<void> {
  const fixture = document.createElement('div')
  document.body.append(fixture)
  const flow = (key: string, kind: string, turn: string): HTMLElement => {
    const item = document.createElement('div')
    item.setAttribute('data-chat-flow-key', key)
    item.setAttribute('data-chat-flow-kind', kind)
    item.setAttribute('data-chat-turn', turn)
    fixture.append(item)
    return item
  }
  const currentSource = flow('source-current', 'assistant-step', '2')
  const currentMark = document.createElement('span')
  currentMark.setAttribute('data-dsq-ann-mark', 'dqsm_user-10_0')
  currentMark.setAttribute('data-dsq-ann-index', '1')
  currentMark.textContent = '新原文'
  currentSource.append(currentMark)
  const oldSource = flow('source-old', 'assistant-step', '7')
  const oldMark = document.createElement('span')
  oldMark.setAttribute('data-dsq-ann-mark', 'dqsm_user-8_0')
  oldMark.setAttribute('data-dsq-ann-index', '1')
  oldMark.textContent = '旧原文'
  oldSource.append(oldMark)
  const oldUser = flow('user-8', 'user', '8')
  const oldCard = document.createElement('div')
  oldCard.className = 'dsq_tSummary'
  oldUser.append(oldCard)
  const currentUser = flow('user-10', 'user', '10')
  const reply = flow('assistant-10', 'assistant-step', '10')
  const chip = document.createElement('button')
  chip.textContent = '批注 1'
  reply.append(chip)
  const unregisterOld = registerMessageQuotes('user-8', [{ title: '旧', text: '旧原文', comment: '' }])
  const unregisterCurrent = registerMessageQuotes('user-10', [{ title: '新', text: '新原文', comment: '', messageId: 'source-current' }])
  check('P1 chip owner comes from the matching Host turn, not the last summary card',
    quotesOwnerBefore(chip, 1) === 'user-10', String(quotesOwnerBefore(chip, 1)))
  bindChipPreview(chip, 1)
  chip.click()
  await tick()
  const previewText = document.querySelector('[data-dsq-chip-preview]')?.textContent ?? ''
  check('P3 chip preview reads the quote from the matching Host turn',
    previewText.includes('新原文') && !previewText.includes('旧原文'), previewText)
  document.querySelector<HTMLButtonElement>('[data-dsq-chip-jump]')?.click()
  await tick()
  check('P3 chip jump flashes the matching turn mark, not the last same-index mark',
    document.querySelector('.dsq_annMarkFlash') === currentMark,
    document.querySelector('.dsq_annMarkFlash')?.getAttribute('data-dsq-ann-mark') ?? 'none')
  closeChipPreview(false)
  document.querySelectorAll('.dsq_annMarkFlash').forEach((mark) => mark.classList.remove('dsq_annMarkFlash'))
  const nativeAnchor = document.createElement('span')
  currentUser.append(nativeAnchor)
  bindTranscriptQuotePreview(nativeAnchor, { title: '新', text: '新原文', comment: '' }, 1)
  nativeAnchor.click()
  await tick()
  const nativePreviewText = document.querySelector('[data-dsq-chip-preview]')?.textContent ?? ''
  check('P4 native quote preview uses its owning user turn, not the last same-index mark',
    nativePreviewText.includes('新原文') && !nativePreviewText.includes('旧原文'), nativePreviewText)
  document.querySelector<HTMLButtonElement>('[data-dsq-chip-jump]')?.click()
  await tick()
  check('P4 native quote jump flashes the mark owned by that user turn',
    document.querySelector('.dsq_annMarkFlash') === currentMark,
    document.querySelector('.dsq_annMarkFlash')?.getAttribute('data-dsq-ann-mark') ?? 'none')
  closeChipPreview(false)
  document.querySelectorAll('.dsq_annMarkFlash').forEach((mark) => mark.classList.remove('dsq_annMarkFlash'))

  const documentAnchor = document.createElement('span')
  currentUser.append(documentAnchor)
  const documentQuote: ParsedAnnotation = {
    title: '文件',
    text: '文件原文',
    comment: '文件评论',
    document: {
      address: 'dsh-resource://file/session/example',
      kind: 'text',
      name: 'example.txt',
      line: 2,
      text: '文件原文',
      rects: [],
    },
  }
  let openedDocument: { address: string; kind: string } | undefined
  const originalSidebar = runtime.sidebarRight
  runtime.sidebarRight = {
    openResource(address, options) {
      openedDocument = { address, kind: options.kind }
    },
  }
  try {
    bindTranscriptQuotePreview(documentAnchor, documentQuote, 1)
    documentAnchor.click()
    await tick()
    check('P7 native document quote preview keeps its jump action',
      document.querySelector('[data-dsq-chip-jump]') !== null,
      document.querySelector('[data-dsq-chip-preview]')?.textContent ?? '')
    document.querySelector<HTMLButtonElement>('[data-dsq-chip-jump]')?.click()
    await tick()
    check('P7 native document quote opens its file preview',
      openedDocument?.address === documentQuote.document?.address && openedDocument.kind === 'text',
      JSON.stringify(openedDocument))
  } finally {
    closeChipPreview(false)
    runtime.sidebarRight = originalSidebar
  }
  documentAnchor.remove()

  currentMark.style.display = 'none'
  document.querySelectorAll('.dsq_annMarkFlash').forEach((mark) => mark.classList.remove('dsq_annMarkFlash'))
  const originalJumpScroll = Element.prototype.scrollIntoView
  let fallbackKey: string | null = null
  Element.prototype.scrollIntoView = function (): void {
    fallbackKey = this.closest('[data-chat-flow-key]')?.getAttribute('data-chat-flow-key') ?? null
  }
  try {
    chip.click()
    await tick()
    document.querySelector<HTMLButtonElement>('[data-dsq-chip-jump]')?.click()
    await tick()
  } finally {
    Element.prototype.scrollIntoView = originalJumpScroll
  }
  check('P6 hidden mark falls back to the source message before the quote owner',
    fallbackKey === 'source-current', String(fallbackKey))
  closeChipPreview(false)
  unregisterOld()
  unregisterCurrent()
  fixture.remove()

  const scrollFixture = document.createElement('div')
  document.body.append(scrollFixture)
  const preview = document.createElement('div')
  preview.setAttribute('data-dsq-chip-preview', '')
  const previewNode = document.createElement('p')
  previewNode.textContent = '目标原文'
  preview.append(previewNode)
  const source = document.createElement('div')
  source.setAttribute('data-chat-flow-key', 'source-1')
  const sourceText = document.createElement('p')
  sourceText.textContent = '目标原文'
  source.append(sourceText)
  const wrongMark = document.createElement('span')
  wrongMark.setAttribute('data-dsq-ann-index', '1')
  wrongMark.textContent = '目标原文'
  source.append(wrongMark)
  const secondSource = document.createElement('div')
  secondSource.setAttribute('data-chat-flow-key', 'source-2')
  const secondSourceText = document.createElement('p')
  secondSourceText.textContent = '目标原文'
  secondSource.append(secondSourceText)
  scrollFixture.append(preview, source, secondSource)
  const original = Element.prototype.scrollIntoView
  let scrolledKey: string | null = null
  Element.prototype.scrollIntoView = function (): void {
    scrolledKey = this.closest('[data-chat-flow-key]')?.getAttribute('data-chat-flow-key') ?? null
  }
  let found = false
  try {
    found = scrollToAnnotation(1, '目标原文')
  } finally {
    Element.prototype.scrollIntoView = original
  }
  check('P2 text fallback never scrolls the open preview card', found && scrolledKey === 'source-1',
    `found=${found} target=${scrolledKey}`)

  scrolledKey = null
  Element.prototype.scrollIntoView = function (): void {
    scrolledKey = this.closest('[data-chat-flow-key]')?.getAttribute('data-chat-flow-key') ?? null
  }
  try {
    found = (scrollToAnnotation as unknown as (
      index: number,
      text: string,
      target: { markId: string; messageId: string; startOffset: number; endOffset: number },
    ) => boolean)(1, '目标原文', { markId: 'missing', messageId: 'source-2', startOffset: 0, endOffset: 4 })
  } finally {
    Element.prototype.scrollIntoView = original
  }
  check('P5 explicit source locator disambiguates identical text in different messages',
    found && scrolledKey === 'source-2', `found=${found} target=${scrolledKey}`)
  scrollFixture.remove()
}

async function inlineQuotes(): Promise<void> {
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  card.contentEditable = 'true'
  document.body.append(card)
  const makeQuote = (text: string): HTMLElement => {
    const quote = document.createElement('span')
    quote.setAttribute('data-composer-quote', '')
    quote.setAttribute('contenteditable', 'false')
    const preview = document.createElement('span')
    preview.setAttribute('data-quote-preview', '')
    const label = document.createElement('span')
    label.setAttribute('data-quote-preview-text', '')
    label.textContent = text
    const remove = document.createElement('button')
    remove.setAttribute('data-removable', '')
    remove.addEventListener('click', () => quote.remove())
    preview.append(label, remove)
    quote.append(preview)
    return quote
  }
  const official = makeQuote('official')
  card.append(official)
  const inserted = await insertInlineQuote(card, {
    insertQuote(text) {
      window.setTimeout(() => card.append(makeQuote(text)), 0)
      return true
    },
  }, 'annotation')
  check('Q1 insertInlineQuote waits for the Host node', inserted !== null)
  check('Q1 official quote is not mistaken for the inserted node', inserted !== official)
  if (inserted === null) {
    card.remove()
    return
  }
  tagInlineQuote(inserted, 'ann-1')
  check('Q2 inserted node carries the annotation id',
    inserted.getAttribute('data-dsq-inline-quote') === 'ann-1')
  check('Q2 inserted node is keyboard focusable', inserted.tabIndex === 0)

  const removed: string[] = []
  const stop = watchInlineQuotes(card, (id) => removed.push(id))
  inserted.querySelector<HTMLButtonElement>('button')?.click()
  await tick()
  check('Q3 Host removal reports the annotation id', removed.join(',') === 'ann-1', removed.join(','))
  stop()

  const second = makeQuote('second')
  card.append(second)
  tagInlineQuote(second, 'ann-2')
  const suppressed: string[] = []
  const stopSecond = watchInlineQuotes(card, (id) => suppressed.push(id))
  check('Q4 mode switch uses the Host remove control', removeInlineQuote(second))
  await tick()
  check('Q4 programmatic removal does not delete store data', suppressed.length === 0, suppressed.join(','))
  stopSecond()

  const rejected = await insertInlineQuote(card, { insertQuote: () => false }, 'nope')
  check('Q5 rejected insertion resolves null', rejected === null)

  const editor = document.createElement('div')
  editor.contentEditable = 'true'
  editor.textContent = '> alpha > beta '
  card.append(editor)
  const cleaned = await removeRestoredQuoteText(card, {
    captureInsertion() {
      const range = window.getSelection()?.getRangeAt(0)
      return { start: range?.startOffset ?? 0, end: range?.endOffset ?? 0, draftRev: 1 }
    },
    insertText(_text, span) {
      editor.firstChild?.deleteData(span.start, span.end - span.start)
      return true
    },
  }, 'alpha')
  check('Q6 restored Markdown quote text is removed', cleaned && editor.textContent === ' > beta ', JSON.stringify(editor.textContent))

  const historyAnchor = document.createElement('span')
  const historyPreview = document.createElement('span')
  historyPreview.setAttribute('data-quote-preview', '')
  const historyText = document.createElement('span')
  historyText.setAttribute('data-quote-preview-text', '')
  historyText.textContent = '历史引文'
  historyPreview.append(historyText)
  historyAnchor.append(historyPreview)
  card.append(historyAnchor)
  bindTranscriptQuotePreview(historyAnchor, {
    title: '历史引文',
    text: '历史引文',
    comment: '历史评论',
  }, 1)
  historyAnchor.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
  await tick()
  check('Q7 history quote opens the plugin preview',
    document.querySelector('[data-dsq-chip-preview]')?.textContent?.includes('历史评论') === true)
  check('Q7 plugin preview suppresses the Host tooltip',
    document.body.hasAttribute('data-dsq-quote-preview-open'))
  closeChipPreview(false)
  check('Q7 closing the plugin preview restores Host tooltips',
    !document.body.hasAttribute('data-dsq-quote-preview-open'))

  const mixed = document.createElement('div')
  mixed.setAttribute('data-composer-card', '')
  const mixedEditor = document.createElement('div')
  mixedEditor.setAttribute('data-composer-input', '')
  mixedEditor.contentEditable = 'true'
  const mixedParagraph = document.createElement('p')
  mixedParagraph.append(
    makeQuote('偏北风'),
    document.createTextNode(' 用户 '),
    makeQuote('体感会稍微凉一些'),
    document.createTextNode(' 尾巴'),
  )
  mixedEditor.append(mixedParagraph)
  mixed.append(mixedEditor)
  document.body.append(mixed)
  check('Q8 mixed official and plugin quotes keep DOM order',
    readInlineQuoteDraft(mixed) === '> 偏北风\n\n用户\n\n> 体感会稍微凉一些\n\n尾巴',
    JSON.stringify(readInlineQuoteDraft(mixed)))

  const duplicateEditor = document.createElement('div')
  duplicateEditor.setAttribute('data-composer-input', '')
  duplicateEditor.contentEditable = 'true'
  const duplicateParagraph = document.createElement('p')
  duplicateParagraph.append(
    makeQuote('同文'),
    document.createTextNode(' '),
    makeQuote('同文'),
    document.createTextNode(' 问题'),
  )
  duplicateEditor.append(duplicateParagraph)
  mixed.replaceChildren(duplicateEditor)
  check('Q9 identical official and plugin quotes stay distinct',
    readInlineQuoteDraft(mixed) === '> 同文\n\n> 同文\n\n问题',
    JSON.stringify(readInlineQuoteDraft(mixed)))
  mixed.remove()
  card.remove()
}

async function composerSessionIsolation(): Promise<void> {
  const previousSession = runtime.sessionId
  const sessionA = 'mirror-composer-a'
  const sessionB = 'mirror-composer-b'
  saveAnnotation(sessionA, { text: 'A only' })
  saveAnnotation(sessionB, { text: 'B only' })

  const useInput = <T,>(selector: (state: { draft: string; draftRev: number }) => T): T =>
    selector({ draft: 'question', draftRev: 1 })
  const writes: string[] = []
  const inputActions = {
    setDraft(text: string): void { writes.push(text) },
    captureInsertion() { return { start: 0, end: 8, draftRev: 1 } },
    insertText(text: string): boolean { writes.push(text); return true },
  }
  const host = document.createElement('div')
  host.setAttribute('data-composer-card', '')
  const panelMount = document.createElement('div')
  const editor = document.createElement('div')
  editor.contentEditable = 'true'
  const send = document.createElement('button')
  host.append(panelMount, editor, send)
  document.body.append(host)
  const panelRoot = createRoot(panelMount)
  const renderPanel = (sessionId: string): void => {
    flushSync(() => {
      panelRoot.render(createElement(AnnotationPanel, { useInput, inputActions, sessionId }))
    })
  }

  runtime.sessionId = sessionA
  renderPanel(sessionA)
  await tick()
  check('C1 composer initially shows its own session', panelMount.textContent?.includes('A only') === true)
  renderPanel(sessionB)
  await tick()
  check('C2 reused composer switches to the new session',
    panelMount.textContent?.includes('B only') === true && panelMount.textContent?.includes('A only') === false,
    panelMount.textContent ?? '')

  panelMount.querySelector('button')?.click()
  await tick()
  panelMount.querySelector('button')?.click()
  await tick()
  check('C3 remove-all clears only the current session',
    getAnnotations(sessionA).length === 1 && getAnnotations(sessionB).length === 0,
    `a=${getAnnotations(sessionA).length} b=${getAnnotations(sessionB).length}`)

  saveAnnotation(sessionB, { text: 'B send' })
  renderPanel(sessionB)
  await tick()
  runtime.sessionId = sessionA
  send.click()
  await tick()
  check('C4 sending an embedded composer consumes only its own annotations',
    getAnnotations(sessionA).length === 1 && getAnnotations(sessionB).length === 0,
    `a=${getAnnotations(sessionA).length} b=${getAnnotations(sessionB).length}`)
  check('C5 the sent protocol contains the current session annotation',
    writes.some((text) => text.includes('B send') && !text.includes('A only')))

  panelRoot.unmount()
  host.remove()
  clearAnnotations(sessionA)
  clearAnnotations(sessionB)
  runtime.sessionId = previousSession
}

interface ComposerLeaf {
  readonly node: Text | null
  readonly start: number
  /** Detect-projection width: one character for a quote. */
  readonly length: number
  /** Clipboard projection: a quote expands to its Markdown blockquote. */
  readonly text: string
}

/**
 * A Lexical-like composer for the send gesture. Quote nodes are atomic (one
 * detect character, a Markdown clipboard projection), `insertText` edits in
 * place, and `setDraft` rebuilds the paragraph as plain text — which is how
 * the real Host drops every quote node.
 */
function nativeComposer(initial: string): {
  host: HTMLElement
  panelMount: HTMLElement
  send: HTMLElement
  inputActions: InputActionsFace
  useInput: <T>(selector: (state: { draft: string; draftRev: number }) => T) => T
  quotes: () => number
  draft: () => string
  rewrites: string[]
  type: (text: string) => void
} {
  const host = document.createElement('div')
  host.setAttribute('data-composer-card', '')
  const panelMount = document.createElement('div')
  const editor = document.createElement('div')
  editor.setAttribute('data-composer-input', '')
  editor.contentEditable = 'true'
  const paragraph = document.createElement('p')
  if (initial !== '') paragraph.append(document.createTextNode(initial))
  editor.append(paragraph)
  const send = document.createElement('button')
  send.textContent = '发送消息'
  host.append(panelMount, editor, send)
  document.body.append(host)
  let rev = 1
  /** The text node a captured range selection lives in. */
  let borrowed: Text | null = null
  const rewrites: string[] = []
  const leaves = (): ComposerLeaf[] => {
    const out: ComposerLeaf[] = []
    const walk = (parent: Node): void => {
      for (const child of parent.childNodes) {
        const start = out.reduce((sum, leaf) => sum + leaf.length, 0)
        if (child instanceof Text) {
          out.push({ node: child, start, length: child.data.length, text: child.data })
        } else if (child instanceof HTMLElement && child.hasAttribute('data-composer-quote')) {
          const label = child.querySelector('[data-quote-preview-text]')?.textContent ?? ''
          out.push({ node: null, start, length: 1, text: `> ${label}` })
        } else if (child instanceof HTMLElement) {
          walk(child)
        }
      }
    }
    walk(paragraph)
    return out
  }
  const detectLength = (): number => leaves().reduce((sum, leaf) => sum + leaf.length, 0)
  const draft = (): string => leaves().map((leaf) => leaf.text).join('')
  const inputActions: InputActionsFace = {
    insertQuote(text) {
      const quote = document.createElement('span')
      quote.setAttribute('data-composer-quote', '')
      quote.setAttribute('contenteditable', 'false')
      const preview = document.createElement('span')
      preview.setAttribute('data-quote-preview', '')
      const label = document.createElement('span')
      label.setAttribute('data-quote-preview-text', '')
      label.textContent = text
      const remove = document.createElement('button')
      remove.setAttribute('data-removable', '')
      remove.addEventListener('click', () => quote.remove())
      preview.append(label, remove)
      quote.append(preview)
      paragraph.append(quote, document.createTextNode(' '))
      rev += 1
      return true
    },
    captureInsertion() {
      const range = document.getSelection()?.rangeCount ? document.getSelection()?.getRangeAt(0) : null
      const node = range?.startContainer
      if (node instanceof Text && editor.contains(node) && node.parentElement?.closest('[data-composer-quote]') === null) {
        borrowed = node
        return { start: range?.startOffset ?? 0, end: range?.endOffset ?? 0, draftRev: rev }
      }
      borrowed = null
      return { start: detectLength(), end: detectLength(), draftRev: rev }
    },
    insertText(text, span) {
      if (span.draftRev !== rev) return false
      if (borrowed !== null && span.end > span.start) {
        borrowed.deleteData(span.start, span.end - span.start)
        if (text !== '') borrowed.insertData(span.start, text)
      } else {
        const leaf = leaves().find((entry) => entry.node !== null && entry.start <= span.start
          && span.start < entry.start + entry.length)
        if (leaf?.node !== null && leaf?.node !== undefined) leaf.node.insertData(span.start - leaf.start, text)
        else paragraph.append(document.createTextNode(text))
      }
      rev += 1
      return true
    },
    setDraft(text) {
      rewrites.push(text)
      paragraph.textContent = text
      rev += 1
    },
  }
  const useInput = <T,>(selector: (state: { draft: string; draftRev: number }) => T): T =>
    selector({ draft: draft(), draftRev: rev })
  return {
    host,
    panelMount,
    send,
    inputActions,
    useInput,
    quotes: () => paragraph.querySelectorAll('[data-composer-quote]').length,
    draft,
    rewrites,
    type(text) {
      paragraph.append(document.createTextNode(text))
      rev += 1
    },
  }
}

/** Mount the panel on one composer; the Host republishes the draft after every editor commit. */
function mountNativePanel(
  composer: ReturnType<typeof nativeComposer>,
  sessionId: string,
): { settle: () => Promise<void>; close: () => void } {
  const panelRoot = createRoot(composer.panelMount)
  const renderPanel = (): void => {
    flushSync(() => {
      panelRoot.render(createElement(AnnotationPanel, {
        useInput: composer.useInput, inputActions: composer.inputActions, sessionId,
      }))
    })
  }
  renderPanel()
  return {
    async settle(): Promise<void> {
      let settled = false
      for (let pass = 0; pass < 6 && !settled; pass += 1) {
        await tick()
        const before = composer.draft()
        renderPanel()
        await tick()
        settled = composer.draft() === before
      }
    },
    close(): void {
      panelRoot.unmount()
      composer.host.remove()
    },
  }
}

async function composerNativeFold(): Promise<void> {
  const previous = getConfig()
  const session = 'mirror-composer-native'
  const style = (annotationStyle: 'card' | 'quote'): void => {
    publishConfig({ ...getConfig(), annotationStyle })
  }
  const state = (composer: ReturnType<typeof nativeComposer>): string =>
    `${composer.quotes()} quotes, rewrites=${composer.rewrites.length}, ${JSON.stringify(composer.draft().slice(0, 30))}`

  try {
    // Text first, then annotations: clearing the pending list at the send
    // gesture is not a request to delete the quotes it just folded.
    style('quote')
    const typed = nativeComposer('问题')
    saveAnnotation(session, { text: '甲', comment: '第一条' })
    saveAnnotation(session, { text: '乙' })
    const typedPanel = mountNativePanel(typed, session)
    await typedPanel.settle()
    check('N1 native annotations become one quote node each', typed.quotes() === 2, state(typed))
    typed.send.click()
    await typedPanel.settle()
    check('N2 the send gesture keeps every quote node', typed.quotes() === 2, state(typed))
    check('N3 the send gesture never rewrites the draft', typed.rewrites.length === 0, typed.rewrites.join('|'))
    check('N4 the outgoing draft carries the quotes and the block',
      typed.draft().includes('> 甲') && typed.draft().includes('> 乙')
      && typed.draft().includes('<response-annotations>') && typed.draft().includes('"annotation":"第一条"'),
      typed.draft().slice(0, 80))
    check('N4 sending consumed the pending annotations', getAnnotations(session).length === 0)
    typedPanel.close()

    // Annotations first on an empty draft: the quote nodes keep the send button
    // live, so no marker is written and nothing rewrites the draft at the fold.
    const empty = nativeComposer('')
    saveAnnotation(session, { text: '丙' })
    saveAnnotation(session, { text: '丁' })
    const emptyPanel = mountNativePanel(empty, session)
    await emptyPanel.settle()
    check('N5 an empty draft gets no marker beside native quotes',
      empty.quotes() === 2 && !empty.draft().includes(DRAFT_MARKER), state(empty))
    empty.type('问题')
    await emptyPanel.settle()
    empty.send.click()
    await emptyPanel.settle()
    check('N6 quotes added before the text survive the send gesture',
      empty.quotes() === 2 && empty.rewrites.length === 0 && !empty.draft().includes(DRAFT_MARKER), state(empty))
    emptyPanel.close()

    // A marker the card style wrote goes in place, not through a rewrite.
    style('card')
    const switched = nativeComposer('')
    saveAnnotation(session, { text: '戊' })
    const switchedPanel = mountNativePanel(switched, session)
    await switchedPanel.settle()
    check('N7 the card style still marks an empty draft', switched.draft().includes(DRAFT_MARKER),
      JSON.stringify(switched.draft()))
    style('quote')
    await switchedPanel.settle()
    check('N8 switching to native quotes removes the marker without a rewrite',
      switched.quotes() === 1 && switched.rewrites.length === 0 && !switched.draft().includes(DRAFT_MARKER),
      state(switched))
    switched.send.click()
    await switchedPanel.settle()
    check('N9 the recovered quote survives the send gesture',
      switched.quotes() === 1 && switched.rewrites.length === 0
      && switched.draft().includes('<response-annotations>'), state(switched))
    switchedPanel.close()
  } finally {
    publishConfig(previous)
    clearAnnotations(session)
  }
}

function report(): void {
  const failed = results.filter(r => !r.ok)
  ;(window as unknown as Record<string, unknown>).__mirrorResults = {
    total: results.length,
    failed: failed.length,
    failures: failed,
    all: results,
  }
  document.title = failed.length === 0 ? `PASS ${results.length}` : `FAIL ${failed.length}/${results.length}`
  const out = document.getElementById('out') ?? document.createElement('pre')
  out.id = 'out'
  out.textContent = JSON.stringify({ total: results.length, failed: failed.length, failures: failed }, null, 1)
  document.body.appendChild(out)
}

async function main(): Promise<void> {
  for (const [name, fn] of [
    ['streamingProse', streamingProse],
    ['batchedCommits', batchedCommits],
    ['orphanCleanup', orphanCleanup],
    ['inlineCode', inlineCode],
    ['multipleDirectives', multipleDirectives],
    ['inlineGrowth', inlineGrowth],
    ['prefixRewrite', prefixRewrite],
    ['recordOrder', recordOrder],
    ['identicalWrite', identicalWrite],
    ['rewriteRecords', rewriteRecords],
    ['directiveAlias', directiveAlias],
    ['previewAnchors', previewAnchors],
    ['documentOverlay', documentOverlay],
    ['composerSessionIsolation', composerSessionIsolation],
    ['inlineQuotes', inlineQuotes],
    ['composerNativeFold', composerNativeFold],
  ] as const) {
    try {
      await fn()
    } catch (error) {
      check(`${name} threw`, false, `${String(error)}\n${(error as Error).stack ?? ''}`)
    }
  }
  // Leave a live streaming paragraph, then drop the watcher the way a host
  // module reload does: the document and React's DOM stay, module state goes.
  // reload.js is a separate module instance with an empty WeakMap.
  render([para(0, [`alpha ${D(1)} beta`])], true)
  await tick()
  const state = {
    hostNode: p().firstChild as Text,
    chipBefore: chips()[0] as HTMLElement,
    results,
    report,
  }
  dispose()
  ;(window as unknown as Record<string, unknown>).__reload = state
  const script = document.createElement('script')
  script.src = './reload.js'
  document.body.appendChild(script)
}

void main()