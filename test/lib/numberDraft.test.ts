import { describe, expect, it } from 'vitest'
import { draftText, parseNumber, typeDraft } from '../../src/lib/numberDraft'
import type { NumberDraft, NumberRules } from '../../src/lib/numberDraft'

const REPS: NumberRules = { min: 1, max: 100 }
const WEIGHT: NumberRules = { min: 0.5, max: 1000, decimal: true }

/** Feeds successive field contents through the draft, as the component does. */
function type(start: number, texts: string[], rules: NumberRules) {
  let value = start
  let draft: NumberDraft | null = null
  for (const text of texts) {
    draft = typeDraft(draft, value, text, rules)
    value = draft.emitted
  }
  return { value, shown: draftText(draft, value) }
}

describe('number field typing', () => {
  it('lets every digit be deleted and a new number typed', () => {
    expect(type(10, ['1', ''], REPS)).toEqual({ value: 10, shown: '' })
    expect(type(10, ['1', '', '8'], REPS)).toEqual({ value: 8, shown: '8' })
  })

  it('accepts a decimal comma or point', () => {
    expect(type(10, ['', '2', '22', '22,', '22,5'], WEIGHT)).toEqual({ value: 22.5, shown: '22,5' })
    expect(parseNumber('22.5', WEIGHT)).toBe(22.5)
  })

  it('limits the reported value to the range', () => {
    expect(parseNumber('1555', REPS)).toBe(100)
    expect(parseNumber('0', WEIGHT)).toBe(0.5)
  })

  it('ignores text that is not a number', () => {
    for (const text of ['', ',', 'abc', '-5', '1e3']) expect(parseNumber(text, WEIGHT)).toBeNull()
  })

  it('drops the draft when the value changes elsewhere', () => {
    const draft = typeDraft(null, 10, '', WEIGHT)
    expect(draftText(draft, 12.5)).toBe('12.5')
    expect(typeDraft(draft, 12.5, '', WEIGHT).emitted).toBe(12.5)
  })
})
