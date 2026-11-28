import { afterEach, describe, expect, it } from 'vitest'
import type { DocumentSource, SelectionAnnotation } from '../protocol/annotation-protocol.ts'
import type { KeyValueStorage } from './annotation-persistence.ts'
import { createDocumentPersistence } from './document-persistence.ts'
import {
  getDocumentAnnotations,
  removeDocumentAnnotation,
  setDocumentPersistence,
  syncDocumentAnnotation,
  updateDocumentAnnotationComment,
} from './document-store.ts'

function memoryStorage(): KeyValueStorage {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    keys: () => [...values.keys()],
  }
}

const source = (address: string, text = '同一段原文'): DocumentSource => ({
  address,
  name: address.split('/').pop(),
  kind: 'pdf',
  text,
  page: 1,
  rects: [{ page: 1, x: 0.1, y: 0.2, width: 0.3, height: 0.01 }],
})

const annotation = (id: string, document: DocumentSource, comment = ''): SelectionAnnotation => ({
  id,
  text: document.text,
  ...(comment ? { comment } : {}),
  sources: [{ text: document.text, document }],
})

afterEach(() => setDocumentPersistence(null))

describe('document annotation store', () => {
  it('persists file highlights independently of pending sessions', () => {
    const storage = memoryStorage()
    setDocumentPersistence(createDocumentPersistence(storage))
    syncDocumentAnnotation(annotation('ann_1', source('dsh-resource://file/session/s/a.pdf'), '评论'))
    expect(getDocumentAnnotations()).toHaveLength(1)

    setDocumentPersistence(null)
    setDocumentPersistence(createDocumentPersistence(storage))
    expect(getDocumentAnnotations()[0]).toMatchObject({ id: 'ann_1', comment: '评论' })
  })

  it('keeps identical text from different files separate', () => {
    setDocumentPersistence(createDocumentPersistence(memoryStorage()))
    syncDocumentAnnotation(annotation('ann_1', source('dsh-resource://file/session/s/a.pdf')))
    syncDocumentAnnotation(annotation('ann_2', source('dsh-resource://file/session/s/b.pdf')))
    expect(getDocumentAnnotations()).toHaveLength(2)
  })

  it('reuses one ledger record for the same passage and updates its comment', () => {
    setDocumentPersistence(createDocumentPersistence(memoryStorage()))
    const document = source('dsh-resource://file/session/s/a.pdf')
    syncDocumentAnnotation(annotation('ann_1', document, '旧评论'))
    syncDocumentAnnotation(annotation('ann_2', document, '新评论'))
    expect(getDocumentAnnotations()).toHaveLength(1)
    expect(getDocumentAnnotations()[0]).toMatchObject({ id: 'ann_1', comment: '新评论' })
    updateDocumentAnnotationComment('ann_1', '最后评论')
    expect(getDocumentAnnotations()[0]?.comment).toBe('最后评论')
  })

  it('removes a ledger record by id or source', () => {
    setDocumentPersistence(createDocumentPersistence(memoryStorage()))
    const document = source('dsh-resource://file/session/s/a.pdf')
    syncDocumentAnnotation(annotation('ann_1', document))
    removeDocumentAnnotation('missing', document)
    expect(getDocumentAnnotations()).toHaveLength(0)
  })
})
