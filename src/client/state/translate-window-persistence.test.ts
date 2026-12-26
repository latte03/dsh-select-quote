import { describe, expect, it } from 'vitest'
import type { KeyValueStorage } from './annotation-persistence.ts'
import {
  createTranslateWindowPersistence,
  decodeTranslateWindow,
  encodeTranslateWindow,
  TRANSLATE_WINDOW_KEY,
} from './translate-window-persistence.ts'

function memoryStorage(failWrites = false): KeyValueStorage & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (failWrites) throw new Error('quota exceeded')
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
    keys: () => [...data.keys()],
  }
}

describe('translate window persistence', () => {
  it('round-trips position and pin state', () => {
    const raw = encodeTranslateWindow({ left: 120.4, top: 48, pinned: true })
    expect(decodeTranslateWindow(raw)).toEqual({ left: 120.4, top: 48, pinned: true })
  })

  it('rejects missing, malformed or out-of-shape payloads', () => {
    expect(decodeTranslateWindow(null)).toBeNull()
    expect(decodeTranslateWindow('not json')).toBeNull()
    expect(decodeTranslateWindow(JSON.stringify({ v: 2, left: 1, top: 2, pinned: true }))).toBeNull()
    expect(decodeTranslateWindow(JSON.stringify({ v: 1, left: '1', top: 2, pinned: true }))).toBeNull()
    expect(decodeTranslateWindow(JSON.stringify({ v: 1, left: 1, top: 2 }))).toBeNull()
  })

  it('rejects non-finite coordinates', () => {
    // JSON has no NaN/Infinity literals, but an overflowing exponent parses to
    // Infinity; decode must not accept it as a drag origin.
    const raw = '{"v":1,"left":1e999,"top":2,"pinned":true}'
    expect(decodeTranslateWindow(raw)).toBeNull()
  })

  it('reads and writes the plugin key prefix', () => {
    const storage = memoryStorage()
    const persistence = createTranslateWindowPersistence(storage)
    expect(persistence.load()).toBeNull()
    expect(persistence.save({ left: 12, top: 34, pinned: true })).toBe(true)
    expect(storage.data.has(TRANSLATE_WINDOW_KEY)).toBe(true)
    expect(persistence.load()).toEqual({ left: 12, top: 34, pinned: true })
  })

  it('degrades on storage write failures without throwing', () => {
    const storage = memoryStorage(true)
    const persistence = createTranslateWindowPersistence(storage)
    expect(persistence.save({ left: 0, top: 0, pinned: false })).toBe(false)
    expect(persistence.save({ left: 1, top: 1, pinned: true })).toBe(false)
    expect(persistence.load()).toBeNull()
  })
})
