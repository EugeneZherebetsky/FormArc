import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { parseNumber } from '../lib/numberDraft'

type Props = {
  value: number | undefined
  /** Called when the person leaves the field. undefined means it was emptied. */
  onChange: (value: number | undefined) => void
  min: number
  max: number
  decimal?: boolean
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'min' | 'max' | 'type' | 'inputMode'>

/** Number field that may stay empty. Reports the value when the person leaves it or presses Enter. */
export function OptionalNumber({ value, onChange, min, max, decimal, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      {...rest}
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={draft ?? (value === undefined ? '' : String(value))}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={() => {
        if (draft === null) return
        const next = draft.trim() === '' ? undefined : (parseNumber(draft, { min, max, decimal }) ?? value)
        setDraft(null)
        if (next !== value) onChange(next)
      }}
    />
  )
}
