import type { DocumentSource } from '../protocol/annotation-protocol.ts'
import type { KeyValueStorage } from './annotation-persistence.ts'

export const DOCUMENT_ANNOTATION_KEY = 'dsh.select-quote.documents.v1'
export const MAX_DOCUMENT_ANNOTATIONS = 2000

export interface DocumentAnnotation {
  readonly id: string
  readonly source: DocumentSource
  readonly comment: string
  readonly createdAt: number
  readonly updatedAt: number
}

export interface DocumentAnnotationPersistence {
  load(): readonly DocumentAnnotation[]
  save(items: readonly DocumentAnnotation[]): boolean
  clear(): void
}

interface Payload {
  readonly v: 1
  readonly updatedAt: number
  readonly items: readonly DocumentAnnotation[]
}

function isDocumentAnnotation(value: unknown): value is DocumentAnnotation {
  if (value === null || typeof value !== 'object') return false
  const item = value as Partial<DocumentAnnotation>
  const source = item.source as Partial<DocumentSource> | undefined
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    source !== undefined &&
    typeof source.address === 'string' &&
    source.address.length > 0 &&
    typeof source.text === 'string' &&
    (source.kind === 'pdf' || source.kind === 'text') &&
    Array.isArray(source.rects) &&
    typeof item.comment === 'string' &&
    typeof item.createdAt === 'number' &&
    typeof item.updatedAt === 'number'
  )
}

function decode(raw: string | null): readonly DocumentAnnotation[] {
  if (raw === null) return []
  try {
    const payload = JSON.parse(raw) as Partial<Payload> | null
    return Array.isArray(payload?.items) ? payload.items.filter(isDocumentAnnotation) : []
  } catch {
    return []
  }
}

export function createDocumentPersistence(storage: KeyValueStorage): DocumentAnnotationPersistence {
  let degraded = false
  return {
    load: () => decode(storage.getItem(DOCUMENT_ANNOTATION_KEY)),
    save: (items) => {
      if (degraded) return false
      const kept = [...items].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_DOCUMENT_ANNOTATIONS)
      const payload: Payload = { v: 1, updatedAt: Date.now(), items: kept }
      try {
        storage.setItem(DOCUMENT_ANNOTATION_KEY, JSON.stringify(payload))
        return true
      } catch {
        degraded = true
        console.warn('dsh-select-quote: document annotation persistence disabled (storage write failed)')
        return false
      }
    },
    clear: () => {
      try {
        storage.removeItem(DOCUMENT_ANNOTATION_KEY)
      } catch {
        // A blocked store only loses persistence; the in-memory ledger still works.
      }
    },
  }
}
