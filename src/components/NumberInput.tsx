import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { draftText, typeDraft } from '../lib/numberDraft'
import type { NumberDraft, NumberRules } from '../lib/numberDraft'

type Props = NumberRules & {
  value: number
  onChange: (value: number) => void
  onBlur?: () => void
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'min' | 'max' | 'type' | 'inputMode'>

/**
 * Number field that can be emptied and retyped. Limits apply to the reported value, not to the
 * text being typed. It is a text input because type="number" hides half-typed values such as "12,".
 */
export function NumberInput({ value, onChange, onBlur, min, max, decimal, ...rest }: Props) {
  const [draft, setDraft] = useState<NumberDraft | null>(null)
  return (
    <input
      {...rest}
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={draftText(draft, value)}
      onChange={(e) => {
        const next = typeDraft(draft, value, e.target.value, { min, max, decimal })
        setDraft(next)
        if (next.emitted !== value) onChange(next.emitted)
      }}
      onBlur={() => {
        setDraft(null)
        onBlur?.()
      }}
    />
  )
}
