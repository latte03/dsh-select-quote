import type { DocumentRect, DocumentSource } from '../protocol/annotation-protocol.ts'
import { t } from '../i18n.ts'
import { styles } from '../styles.ts'
import {
  documentKeyOf,
  getDocumentAnnotations,
  subscribeDocumentAnnotations,
  type DocumentAnnotation,
} from '../state/document-store.ts'
import { findDocumentTextRange } from './document-text.ts'

const OVERLAY_ATTR = 'data-dsq-file-overlay'
const MARK_ATTR = 'data-dsq-file-mark'
const BADGE_ATTR = 'data-dsq-file-badge'
const KEY_ATTR = 'data-dsq-file-key'
const PDF_PAGE_SELECTOR = '[data-pdf-page]'
const TEXT_PAGE_SELECTOR = '[data-textpreview-page]'

interface PixelRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

interface MarkRender {
  readonly record: DocumentAnnotation
  readonly index: number
  readonly rects: readonly PixelRect[]
}

interface ContainerRender {
  readonly container: HTMLElement
  readonly marks: readonly MarkRender[]
}

function previewRoots(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-textpreview-url]')]
}

function pageElement(preview: HTMLElement, page: number): HTMLElement | null {
  return (
    preview.querySelector<HTMLElement>(`${PDF_PAGE_SELECTOR}[data-pdf-page="${page}"]`) ??
    preview.querySelector<HTMLElement>(`${TEXT_PAGE_SELECTOR}[data-textpreview-page="${page}"]`)
  )
}

function primaryContainer(preview: HTMLElement, source: DocumentSource): HTMLElement | null {
  if (source.page !== undefined) {
    const page = pageElement(preview, source.page)
    if (page === null) return null
    return page.querySelector<HTMLElement>('[data-document-zoom-surface]') ?? page
  }
  if (source.line !== undefined) {
    const line = preview.querySelector<HTMLElement>(`[data-textpreview-line="${source.line}"]`)
    const page = line?.closest<HTMLElement>(TEXT_PAGE_SELECTOR)
    if (page) return page
  }
  return preview.querySelector<HTMLElement>('[data-textpreview-body]') ?? preview
}

function searchRootOf(container: HTMLElement): ParentNode {
  return container.querySelector<HTMLElement>('[data-pdf-text]') ?? container
}

function toPixelRect(rect: DOMRect, container: HTMLElement): PixelRect | null {
  const box = container.getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0 || rect.width <= 0 || rect.height <= 0) return null
  return {
    x: ((rect.left - box.left) / box.width) * container.clientWidth,
    y: ((rect.top - box.top) / box.height) * container.clientHeight,
    width: (rect.width / box.width) * container.clientWidth,
    height: (rect.height / box.height) * container.clientHeight,
  }
}

function storedPixelRects(container: HTMLElement, rects: readonly DocumentRect[]): PixelRect[] {
  const out: PixelRect[] = []
  for (const rect of rects) {
    const width = rect.width * container.clientWidth
    const height = rect.height * container.clientHeight
    if (width <= 0 || height <= 0) continue
    out.push({ x: rect.x * container.clientWidth, y: rect.y * container.clientHeight, width, height })
  }
  return out
}

function freshPixelRects(container: HTMLElement, source: DocumentSource): PixelRect[] | null {
  const range = findDocumentTextRange(searchRootOf(container), source.text)
  if (range === null) return null
  const rects = [...range.getClientRects()]
    .map((rect) => toPixelRect(rect, container))
    .filter((rect): rect is PixelRect => rect !== null)
  return rects.length > 0 ? rects : null
}

function sourceContainers(
  preview: HTMLElement,
  source: DocumentSource,
): Array<{ container: HTMLElement; page?: number; primary: boolean }> {
  const pages = new Set<number>()
  if (source.page !== undefined) pages.add(source.page)
  if (source.endPage !== undefined) pages.add(source.endPage)
  for (const rect of source.rects) {
    if (rect.page !== undefined) pages.add(rect.page)
  }
  if (pages.size === 0) {
    const container = primaryContainer(preview, source)
    return container === null ? [] : [{ container, primary: true }]
  }
  const out: Array<{ container: HTMLElement; page?: number; primary: boolean }> = []
  for (const page of pages) {
    const element = pageElement(preview, page)
    if (element === null) continue
    const container = element.querySelector<HTMLElement>('[data-document-zoom-surface]') ?? element
    out.push({ container, page, primary: page === source.page })
  }
  return out
}

function buildContainerRenders(preview: HTMLElement, records: readonly DocumentAnnotation[]): ContainerRender[] {
  const byContainer = new Map<HTMLElement, MarkRender[]>()
  for (const [offset, record] of records.entries()) {
    const source = record.source
    for (const target of sourceContainers(preview, source)) {
      const pageRects = source.rects.filter((rect) => rect.page === target.page)
      const fresh = target.primary ? freshPixelRects(target.container, source) : null
      const rects = fresh ?? (pageRects.length > 0 ? storedPixelRects(target.container, pageRects) : [])
      if (rects.length === 0) continue
      const marks = byContainer.get(target.container) ?? []
      marks.push({ record, index: offset + 1, rects })
      byContainer.set(target.container, marks)
    }
  }
  return [...byContainer].map(([container, marks]) => ({ container, marks }))
}

function ensureOverlay(container: HTMLElement): HTMLElement {
  container.classList.add(styles.fileAnchor)
  const existing = container.querySelector<HTMLElement>(`:scope > [${OVERLAY_ATTR}]`)
  if (existing) return existing
  const overlay = document.createElement('span')
  overlay.setAttribute(OVERLAY_ATTR, '')
  overlay.className = styles.fileOverlay
  overlay.setAttribute('aria-hidden', 'false')
  container.append(overlay)
  return overlay
}

function paintContainer(render: ContainerRender): void {
  const overlay = ensureOverlay(render.container)
  const highlightsByMark = new Map<string, HTMLSpanElement[]>()
  const badgesByMark = new Map<string, HTMLButtonElement>()
  for (const child of [...overlay.children]) {
    if (child instanceof HTMLSpanElement && child.hasAttribute(MARK_ATTR)) {
      const id = child.getAttribute(MARK_ATTR) ?? ''
      const list = highlightsByMark.get(id) ?? []
      list.push(child)
      highlightsByMark.set(id, list)
    } else if (child instanceof HTMLButtonElement && child.hasAttribute(BADGE_ATTR)) {
      badgesByMark.set(child.getAttribute(BADGE_ATTR) ?? '', child)
    }
  }

  const keep = new Set<HTMLElement>()
  for (const mark of render.marks) {
    const highlights = highlightsByMark.get(mark.record.id) ?? []
    for (const [index, rect] of mark.rects.entries()) {
      let highlight = highlights[index]
      if (highlight === undefined) {
        highlight = document.createElement('span')
        highlight.className = styles.fileHighlight
        highlight.setAttribute(MARK_ATTR, mark.record.id)
        overlay.append(highlight)
      }
      highlight.style.left = `${rect.x}px`
      highlight.style.top = `${rect.y}px`
      highlight.style.width = `${rect.width}px`
      highlight.style.height = `${rect.height}px`
      keep.add(highlight)
    }
    const last = mark.rects[mark.rects.length - 1]
    if (!last) continue
    let badge = badgesByMark.get(mark.record.id)
    if (badge === undefined) {
      badge = document.createElement('button')
      badge.type = 'button'
      badge.className = styles.fileBadge
      badge.setAttribute(BADGE_ATTR, mark.record.id)
      overlay.append(badge)
    }
    badge.setAttribute(KEY_ATTR, documentKeyOf(mark.record.source))
    badge.setAttribute('aria-label', t('mark.previewAria', { index: mark.index }))
    badge.textContent = String(mark.index)
    badge.style.left = `${last.x + last.width + 4}px`
    badge.style.top = `${last.y - 1}px`
    keep.add(badge)
  }
  for (const child of [...overlay.children]) {
    if (child instanceof HTMLElement && !keep.has(child)) child.remove()
  }
}

function renderAll(): void {
  const live = new Set<HTMLElement>()
  for (const preview of previewRoots()) {
    const address = preview.getAttribute('data-textpreview-url')
    if (!address) continue
    const records = getDocumentAnnotations(address)
    if (records.length === 0) continue
    for (const render of buildContainerRenders(preview, records)) {
      live.add(render.container)
      paintContainer(render)
    }
  }
  for (const overlay of [...document.querySelectorAll<HTMLElement>(`[${OVERLAY_ATTR}]`)]) {
    const container = overlay.parentElement
    if (container !== null && live.has(container)) continue
    overlay.remove()
    container?.classList.remove(styles.fileAnchor)
  }
}

let frame = 0
let observer: MutationObserver | null = null
let resizeObserver: ResizeObserver | null = null
let unsubscribe: (() => void) | null = null
let onResize: (() => void) | null = null
let onScroll: (() => void) | null = null
let sizeTargets: Element[] = []

function schedule(): void {
  if (frame !== 0) return
  frame = window.requestAnimationFrame(() => {
    frame = 0
    renderAll()
    observeSizes()
  })
}

function observeSizes(): void {
  const next: Element[] = []
  for (const preview of previewRoots()) {
    next.push(preview)
    for (const page of preview.querySelectorAll(PDF_PAGE_SELECTOR)) next.push(page)
  }
  if (next.length === sizeTargets.length && next.every((element, index) => element === sizeTargets[index])) return
  sizeTargets = next
  resizeObserver?.disconnect()
  resizeObserver = new ResizeObserver(schedule)
  for (const element of next) resizeObserver.observe(element)
}

/** Recompute immediately; navigation and DOM contract tests use the same path. */
export function refreshDocumentAnnotations(): void {
  if (frame !== 0) window.cancelAnimationFrame(frame)
  frame = 0
  renderAll()
  observeSizes()
}

/** Keep file highlights alive across lazy pages, zoom, reloads and ledger edits. */
export function watchDocumentAnnotations(): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {}
  observer = new MutationObserver((records) => {
    const relevant = records.some((record) => {
      const target = record.target
      return !(target instanceof Element && target.closest(`[${OVERLAY_ATTR}]`))
    })
    if (relevant) schedule()
  })
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-textpreview-state', 'data-textpreview-url', 'hidden', 'style'],
  })
  resizeObserver = new ResizeObserver(schedule)
  onResize = schedule
  onScroll = schedule
  window.addEventListener('resize', onResize)
  document.addEventListener('scroll', onScroll, true)
  unsubscribe = subscribeDocumentAnnotations(schedule)
  schedule()
  return () => {
    if (frame !== 0) window.cancelAnimationFrame(frame)
    frame = 0
    observer?.disconnect()
    observer = null
    resizeObserver?.disconnect()
    resizeObserver = null
    sizeTargets = []
    unsubscribe?.()
    unsubscribe = null
    if (onResize) window.removeEventListener('resize', onResize)
    if (onScroll) document.removeEventListener('scroll', onScroll, true)
    onResize = null
    onScroll = null
    for (const overlay of [...document.querySelectorAll<HTMLElement>(`[${OVERLAY_ATTR}]`)]) {
      overlay.parentElement?.classList.remove(styles.fileAnchor)
      overlay.remove()
    }
  }
}

/** Scroll an open preview to one ledger entry and flash its badge. */
export function scrollToDocumentAnnotation(source: DocumentSource): boolean {
  const preview = previewRoots().find((root) => root.getAttribute('data-textpreview-url') === source.address)
  if (preview === undefined) return false
  const container = primaryContainer(preview, source)
  if (container === null) return false
  container.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const key = documentKeyOf(source)
  const badge = [...preview.querySelectorAll<HTMLElement>(`[${BADGE_ATTR}]`)].find(
    (element) => element.getAttribute(KEY_ATTR) === key,
  )
  if (badge === undefined) return false
  badge.classList.remove(styles.fileBadgeFlash)
  // Restart the flash when the same source is opened twice in a row.
  void badge.offsetWidth
  badge.classList.add(styles.fileBadgeFlash)
  window.setTimeout(() => badge.classList.remove(styles.fileBadgeFlash), 1400)
  return true
}
