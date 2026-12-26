import { browserStorage } from './annotation-storage.ts'
import {
  createTranslateWindowPersistence,
  type TranslateWindowPersistence,
} from './translate-window-persistence.ts'

/** Browser-local storage adapter for the pinned translation window. */
export function createBrowserTranslateWindowPersistence(): TranslateWindowPersistence {
  const storage = browserStorage()
  if (storage !== null) return createTranslateWindowPersistence(storage)
  return {
    load: () => null,
    save: () => false,
  }
}
