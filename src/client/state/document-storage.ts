import { browserStorage } from './annotation-storage.ts'
import {
  createDocumentPersistence,
  type DocumentAnnotationPersistence,
} from './document-persistence.ts'

export function createDocumentAnnotationPersistence(): DocumentAnnotationPersistence {
  const storage = browserStorage()
  return storage ? createDocumentPersistence(storage) : { load: () => [], save: () => false, clear: () => {} }
}
