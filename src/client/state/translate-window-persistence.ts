/**
 * Persistence for the pinned translation window's viewport position and pin
 * state. Storage is injected and this module touches no DOM, mirroring the
 * annotation/document persistence modules; the browser probe lives in
 * `translate-window-storage.ts`.
 */

import type { KeyValueStorage } from './annotation-persistence.ts'

export const TRANSLATE_WINDOW_KEY = 'dsh.select-quote.translate-window.v1'

export interface StoredTranslateWindow {
  readonly left: number
  readonly top: number
  readonly pinned: boolean
}

export interface TranslateWindowPersistence {
  load(): StoredTranslateWindow | null
  save(window: StoredTranslateWindow): boolean
}

interface Payload {
  readonly v: 1
  readonly left: number
  readonly top: number
  readonly pinned: boolean
}

export function encodeTranslateWindow(window: StoredTranslateWindow): string {
  const payload: Payload = {
    v: 1,
    left: window.left,
    top: window.top,
    pinned: window.pinned,
  }
  return JSON.stringify(payload)
}

export function decodeTranslateWindow(raw: string | null): StoredTranslateWindow | null {
  if (raw === null) return null
  try {
    const payload = JSON.parse(raw) as Partial<Payload> | null
    if (
      payload === null ||
      typeof payload !== 'object' ||
      payload.v !== 1 ||
      typeof payload.left !== 'number' ||
      typeof payload.top !== 'number' ||
      typeof payload.pinned !== 'boolean' ||
      !Number.isFinite(payload.left) ||
      !Number.isFinite(payload.top)
    ) {
      return null
    }
    return { left: payload.left, top: payload.top, pinned: payload.pinned }
  } catch {
    return null
  }
}

export function createTranslateWindowPersistence(
  storage: KeyValueStorage,
): TranslateWindowPersistence {
  let degraded = false
  return {
    load: () => decodeTranslateWindow(storage.getItem(TRANSLATE_WINDOW_KEY)),
    save: (window) => {
      if (degraded) return false
      try {
        storage.setItem(TRANSLATE_WINDOW_KEY, encodeTranslateWindow(window))
        return true
      } catch {
        degraded = true
        console.warn(
          'dsh-select-quote: translate window persistence disabled (storage write failed)',
        )
        return false
      }
    },
  }
}
