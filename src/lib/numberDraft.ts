/** Text a person is part-way through typing into a number field. */
export interface NumberDraft {
  text: string
  /** Value to fall back to when the field is left empty or unreadable. */
  base: number
  /** Last value reported to the parent. If the parent's value differs, the draft is stale. */
  emitted: number
}

export interface NumberRules {
  min: number
  max: number
  /** Allow one decimal place. */
  decimal?: boolean
}

/** Reads typed text, accepting a decimal comma. Returns null when there is no number in it yet. */
export function parseNumber(text: string, { min, max, decimal }: NumberRules): number | null {
  const raw = text.trim().replace(',', '.')
  if (!/^(\d+\.?\d*|\.\d+)$/.test(raw)) return null
  const n = Number(raw)
  const rounded = decimal ? Math.round(n * 10) / 10 : Math.round(n)
  return Math.min(max, Math.max(min, rounded))
}

/** Next draft after a keystroke. The text is kept exactly as typed; only `emitted` is limited to the range. */
export function typeDraft(prev: NumberDraft | null, value: number, text: string, rules: NumberRules): NumberDraft {
  const base = prev && prev.emitted === value ? prev.base : value
  return { text, base, emitted: parseNumber(text, rules) ?? base }
}

/** What the field shows: the draft while it is current, otherwise the real value. */
export function draftText(draft: NumberDraft | null, value: number): string {
  return draft && draft.emitted === value ? draft.text : String(value)
}
