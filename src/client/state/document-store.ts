import type { DocumentSource, SelectionAnnotation } from '../protocol/annotation-protocol.ts'
import type { DocumentAnnotation, DocumentAnnotationPersistence } from './document-persistence.ts'

export type { DocumentAnnotation } from './document-persistence.ts'

const EMPTY: readonly DocumentAnnotation[] = []
const records = new Map<string, DocumentAnnotation>()
const listeners = new Set<() => void>()

let persistence: DocumentAnnotationPersistence | null = null
let loaded = false
let degraded = false

function notify(): void {
  for (const listener of [...listeners]) listener()
}

export function subscribeDocumentAnnotations(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setDocumentPersistence(port: DocumentAnnotationPersistence | null): void {
  persistence = port
  loaded = false
  degraded = false
  records.clear()
  if (port !== null) {
    loaded = true
    for (const item of port.load()) records.set(item.id, item)
  }
  notify()
}

export function reloadDocumentAnnotations(): void {
  if (persistence === null) return
  records.clear()
  for (const item of persistence.load()) records.set(item.id, item)
  notify()
}

export function isDocumentPersistenceDegraded(): boolean {
  return degraded
}

function ensureLoaded(): void {
  if (loaded || persistence === null) return
  loaded = true
  for (const item of persistence.load()) records.set(item.id, item)
}

function persist(): void {
  if (persistence === null) return
  if (!persistence.save([...records.values()])) degraded = true
}

export function documentKeyOf(source: DocumentSource): string {
  const text = source.text.replace(/\s+/g, ' ').trim()
  return [
    source.address,
    source.page === undefined ? '' : String(source.page),
    source.line === undefined ? '' : String(source.line),
    text,
  ].join('\u0000')
}

function sourceOf(annotation: SelectionAnnotation): DocumentSource | undefined {
  return annotation.sources.find((source) => source.document !== undefined)?.document
}

/** Mirror one pending/restored annotation into the long-lived file ledger. */
export function syncDocumentAnnotation(annotation: SelectionAnnotation): void {
  const source = sourceOf(annotation)
  if (source === undefined) return
  ensureLoaded()
  const key = documentKeyOf(source)
  const existing = [...records.values()].find((item) => documentKeyOf(item.source) === key)
  const id = existing?.id ?? annotation.id
  const now = Date.now()
  const next: DocumentAnnotation = {
    id,
    source,
    comment: annotation.comment ?? '',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }
  for (const [recordId, item] of records) {
    if (recordId === id || documentKeyOf(item.source) === key) records.delete(recordId)
  }
  records.set(id, next)
  persist()
  notify()
}

export function updateDocumentAnnotationComment(
  id: string,
  comment: string,
  source?: DocumentSource,
): void {
  ensureLoaded()
  const key = source === undefined ? undefined : documentKeyOf(source)
  const target = [...records.values()].find(
    (item) => item.id === id || (key !== undefined && documentKeyOf(item.source) === key),
  )
  if (target === undefined) return
  records.set(target.id, { ...target, comment: comment.trim(), updatedAt: Date.now() })
  persist()
  notify()
}

export function removeDocumentAnnotation(id: string, source?: DocumentSource): void {
  ensureLoaded()
  const key = source === undefined ? undefined : documentKeyOf(source)
  let changed = false
  for (const [recordId, item] of records) {
    if (recordId !== id && (key === undefined || documentKeyOf(item.source) !== key)) continue
    records.delete(recordId)
    changed = true
  }
  if (!changed) return
  persist()
  notify()
}

export function getDocumentAnnotations(address?: string): readonly DocumentAnnotation[] {
  ensureLoaded()
  const items = [...records.values()].filter((item) => address === undefined || item.source.address === address)
  return items.sort((a, b) => a.createdAt - b.createdAt)
}

export function getDocumentAnnotation(id: string): DocumentAnnotation | undefined {
  ensureLoaded()
  return records.get(id)
}

export function clearDocumentAnnotations(): void {
  ensureLoaded()
  if (records.size === 0) return
  records.clear()
  persist()
  notify()
}

export { EMPTY as EMPTY_DOCUMENT_ANNOTATIONS }
