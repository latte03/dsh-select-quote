import { describe, expect, it } from 'vitest'
import { DRAFT_MARKER, stripDraftMarker } from '../protocol/quote-protocol.ts'
import { planDraftMarker, reconcileDraftMarker } from './useDraftMarker.ts'

describe('reconcileDraftMarker', () => {
  it('leaves an empty draft alone when no annotation is pending', () => {
    expect(reconcileDraftMarker('', 0)).toBeNull()
    expect(reconcileDraftMarker('words', 0)).toBeNull()
  })

  it('strips a marker left behind when the last annotation goes', () => {
    expect(reconcileDraftMarker(DRAFT_MARKER, 0)).toBe('')
    expect(reconcileDraftMarker(`words${DRAFT_MARKER}`, 0)).toBe('words')
    expect(reconcileDraftMarker(`  ${DRAFT_MARKER}`, 0)).toBe('  ')
  })

  it('marks a whitespace-only draft while annotations are pending', () => {
    expect(reconcileDraftMarker('', 1)).toBe(DRAFT_MARKER)
    expect(reconcileDraftMarker('  ', 1)).toBe(`  ${DRAFT_MARKER}`)
    expect(stripDraftMarker(reconcileDraftMarker('  ', 1) ?? '')).toBe('  ')
  })

  it('does not write twice and never touches real words', () => {
    expect(reconcileDraftMarker(DRAFT_MARKER, 1)).toBeNull()
    expect(reconcileDraftMarker('words', 1)).toBeNull()
    expect(reconcileDraftMarker(`words${DRAFT_MARKER}`, 1)).toBeNull()
  })
})

describe('planDraftMarker', () => {
  const plain = { nativeQuotes: false, folding: false }
  const native = { nativeQuotes: true, folding: false }
  const folding = { nativeQuotes: false, folding: true }

  it('keeps the plain-text rule when neither state applies', () => {
    expect(planDraftMarker('', 1, plain)).toEqual({ kind: 'rewrite', text: DRAFT_MARKER })
    expect(planDraftMarker(`words${DRAFT_MARKER}`, 0, plain)).toEqual({ kind: 'rewrite', text: 'words' })
    expect(planDraftMarker('words', 1, plain)).toEqual({ kind: 'none' })
  })

  it('never adds a marker while quote nodes hold the annotations', () => {
    expect(planDraftMarker('', 1, native)).toEqual({ kind: 'none' })
    expect(planDraftMarker('words', 2, native)).toEqual({ kind: 'none' })
  })

  it('asks for an in-place strip instead of a rewrite beside quote nodes', () => {
    expect(planDraftMarker(DRAFT_MARKER, 1, native)).toEqual({ kind: 'strip' })
    expect(planDraftMarker(`${DRAFT_MARKER}> quote`, 0, native)).toEqual({ kind: 'strip' })
  })

  it('leaves the draft alone while the folded block may still be in the editor', () => {
    expect(planDraftMarker(`> quote${DRAFT_MARKER}# Response annotations:`, 0, folding)).toEqual({ kind: 'none' })
    expect(planDraftMarker(`${DRAFT_MARKER}# Response annotations:`, 0, folding)).toEqual({ kind: 'none' })
  })
})
