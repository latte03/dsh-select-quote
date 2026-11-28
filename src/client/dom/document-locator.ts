import type { DocumentRect, DocumentSource } from '../protocol/annotation-protocol.ts'

const PREVIEW_SELECTOR = '[data-textpreview-state]'
const PDF_PAGE_SELECTOR = '[data-pdf-page]'
const TEXT_PAGE_SELECTOR = '[data-textpreview-page]'
const LINE_SELECTOR = '[data-textpreview-line]'
const SKIP_SELECTOR = '[data-dsq-layer], [data-dsq-file-overlay], script, style, textarea, input'

interface PageAnchor {
  readonly element: HTMLElement
  readonly page?: number
  readonly line?: number
  readonly kind: 'pdf' | 'text'
}

function elementOf(node: Node | null): Element | null {
  return node instanceof Element ? node : node?.parentElement ?? null
}

function positiveInt(value: string | null): number | undefined {
  if (value === null) return undefined
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

function previewRootOf(node: Node): HTMLElement | null {
  const element = elementOf(node)
  if (element === null) return null
  return element.closest<HTMLElement>(PREVIEW_SELECTOR) ?? element.closest<HTMLElement>('[data-textpreview-content]')
}

function pageAnchorOf(node: Node): PageAnchor | null {
  const element = elementOf(node)
  if (element === null) return null
  const pdf = element.closest<HTMLElement>(PDF_PAGE_SELECTOR)
  if (pdf) {
    return { element: pdf, page: positiveInt(pdf.getAttribute('data-pdf-page')), kind: 'pdf' }
  }
  const text = element.closest<HTMLElement>(TEXT_PAGE_SELECTOR)
  if (text) {
    return {
      element: text,
      page: positiveInt(text.getAttribute('data-textpreview-page')),
      line: positiveInt(element.closest(LINE_SELECTOR)?.getAttribute('data-textpreview-line') ?? null),
      kind: 'text',
    }
  }
  return null
}

function coordinateRootOf(node: Node, preview: HTMLElement): HTMLElement {
  const anchor = pageAnchorOf(node)
  if (anchor?.kind === 'pdf') {
    return anchor.element.querySelector<HTMLElement>('[data-document-zoom-surface]') ?? anchor.element
  }
  if (anchor) return anchor.element
  return preview.querySelector<HTMLElement>('[data-textpreview-body]') ?? preview
}

function fileNameOf(preview: HTMLElement, address: string): string | undefined {
  const label = preview.querySelector('[data-textpreview-path]')?.textContent?.trim()
  if (label) return label
  const withoutQuery = address.split(/[?#]/, 1)[0] ?? address
  const last = withoutQuery.split('/').filter(Boolean).pop()
  if (!last) return undefined
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

function normalizedRect(rect: DOMRect, root: HTMLElement): DocumentRect | null {
  const box = root.getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0 || rect.width <= 0 || rect.height <= 0) return null
  const round = (value: number): number => Math.round(value * 1_000_000) / 1_000_000
  return {
    x: round((rect.left - box.left) / box.width),
    y: round((rect.top - box.top) / box.height),
    width: round(rect.width / box.width),
    height: round(rect.height / box.height),
  }
}

function skipped(node: Text): boolean {
  return node.parentElement?.closest(SKIP_SELECTOR) !== null
}

function textNodesInRange(range: Range): Text[] {
  const root = range.commonAncestorContainer
  if (root instanceof Text) return skipped(root) ? [] : [root]
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!(node instanceof Text) || skipped(node)) continue
    try {
      if (range.intersectsNode(node)) out.push(node)
    } catch {
      // A host re-render can detach a node between selection and capture.
    }
  }
  return out
}

/** Capture a durable file-preview locator while the native Range still exists. */
export function readDocumentSource(range: Range, selectedText: string): DocumentSource | undefined {
  const preview = previewRootOf(range.startContainer)
  if (preview === null) return undefined
  const address = preview.getAttribute('data-textpreview-url')
  if (!address) return undefined

  const startAnchor = pageAnchorOf(range.startContainer)
  const endAnchor = pageAnchorOf(range.endContainer)
  const kind: DocumentSource['kind'] =
    startAnchor?.kind ?? endAnchor?.kind ?? (preview.querySelector('[data-pdf-preview]') ? 'pdf' : 'text')
  const rects: DocumentRect[] = []
  const seen = new Set<string>()
  for (const node of textNodesInRange(range)) {
    const nodeRange = document.createRange()
    nodeRange.selectNodeContents(node)
    if (node === range.startContainer) nodeRange.setStart(node, range.startOffset)
    if (node === range.endContainer) nodeRange.setEnd(node, range.endOffset)
    const root = coordinateRootOf(node, preview)
    const page = pageAnchorOf(node)?.page
    for (const rect of nodeRange.getClientRects()) {
      const normalized = normalizedRect(rect, root)
      if (normalized === null) continue
      const item: DocumentRect = { ...(page === undefined ? {} : { page }), ...normalized }
      const key = JSON.stringify(item)
      if (seen.has(key)) continue
      seen.add(key)
      rects.push(item)
      if (rects.length >= 512) break
    }
    if (rects.length >= 512) break
  }

  const name = fileNameOf(preview, address)
  return {
    address,
    ...(name ? { name } : {}),
    kind,
    text: selectedText,
    ...(startAnchor?.page === undefined ? {} : { page: startAnchor.page }),
    ...(endAnchor?.page === undefined ? {} : { endPage: endAnchor.page }),
    ...(startAnchor?.line === undefined ? {} : { line: startAnchor.line }),
    ...(endAnchor?.line === undefined ? {} : { endLine: endAnchor.line }),
    rects,
  }
}
