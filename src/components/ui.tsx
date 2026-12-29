import { useEffect, useEffectEvent } from 'react'
import type { ReactNode } from 'react'
import { bandLabelL, bandShortL, useI18n } from '../lib/i18n'
import { BAND_LEVELS } from '../lib/types'
import type { BandLevel } from '../lib/types'
import { Icon } from './Icon'

/** Open sheets, the top one last. Exercise details can open over an editor. */
const openSheets: object[] = []
let overflowBefore = ''

export function Sheet({
  title,
  eyebrow,
  onClose,
  children,
  id,
  over,
}: {
  title: ReactNode
  eyebrow?: ReactNode
  onClose: () => void
  children: ReactNode
  id?: string
  /** Another sheet that opens on top of this one. */
  over?: ReactNode
}) {
  const { t } = useI18n()
  const close = useEffectEvent(onClose)
  useEffect(() => {
    const me = {}
    if (openSheets.length === 0) {
      overflowBefore = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    openSheets.push(me)
    // Escape closes only the top sheet, so that an unsaved plan below it stays open.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openSheets.at(-1) === me && close()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      openSheets.splice(openSheets.indexOf(me), 1)
      if (openSheets.length === 0) document.body.style.overflow = overflowBefore
    }
  }, [])

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose}>
        <div className="sheet" role="dialog" aria-modal="true" id={id} onClick={(e) => e.stopPropagation()}>
          <div className="sheet-head">
            <div className="grow">
              {eyebrow && <div className="eyebrow">{eyebrow}</div>}
              <h2>{title}</h2>
            </div>
            <button className="btn btn-quiet btn-icon" onClick={onClose} aria-label={t('Close', 'Закрыть')} id="sheet-close">
              <Icon name="x" />
            </button>
          </div>
          <div className="sheet-body">{children}</div>
        </div>
      </div>
      {over}
    </>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  id?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  )
}

export function BandPicker({ value, onChange }: { value: BandLevel; onChange: (b: BandLevel) => void }) {
  const { lang, t } = useI18n()
  return (
    <div className="band-picker" role="group" aria-label={t('Band strength', 'Жёсткость ленты')}>
      {BAND_LEVELS.map((b) => (
        <button
          key={b.level}
          type="button"
          id={`band-${b.level}`}
          aria-pressed={value === b.level}
          title={bandLabelL(b.level, lang)}
          onClick={() => onChange(b.level)}
        >
          <i style={{ width: `${10 + b.level * 4}px`, height: `${3 + b.level}px` }} />
          {bandShortL(b.level, lang)}
        </button>
      ))}
    </div>
  )
}

export function Stepper({
  value,
  onChange,
  unit,
  min = 0,
  max = 99,
  step = 1,
}: {
  value: number
  onChange: (v: number) => void
  unit: string
  min?: number
  max?: number
  step?: number
}) {
  const { t } = useI18n()
  return (
    <div className="stepper">
      <button type="button" id="reps-minus" aria-label={t('Decrease', 'Уменьшить')} onClick={() => onChange(Math.max(min, value - step))}>
        <Icon name="minus" />
      </button>
      <div className="stepper-value" aria-live="polite">
        <b className="num">{value}</b>
        <span>{unit}</span>
      </div>
      <button type="button" id="reps-plus" aria-label={t('Increase', 'Увеличить')} onClick={() => onChange(Math.min(max, value + step))}>
        <Icon name="plus" />
      </button>
    </div>
  )
}


/** Tiny line chart (no dependencies). */
export function LineChart({ values, labels }: { values: number[]; labels?: string[] }) {
  if (values.length < 2) return null
  const w = 320
  const h = 120
  const pad = 14
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => {
    const x = pad + (i * (w - pad * 2)) / (values.length - 1)
    // Equal values make a line through the middle, not along the bottom.
    const y = max === min ? h / 2 : h - pad - ((v - min) / span) * (h - pad * 2)
    return [x, y] as const
  })
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `${d} L${pts[pts.length - 1][0]},${h - pad} L${pts[0][0]},${h - pad} Z`
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Progress chart">
      <defs>
        <linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="hsl(15 88% 54%)" stopOpacity="0.25" />
          <stop offset="1" stopColor="hsl(15 88% 54%)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#chart-fill)" />
      <path d={d} fill="none" stroke="hsl(15 88% 54%)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3.5" fill="#fff" stroke="hsl(15 88% 54%)" strokeWidth="2" vectorEffect="non-scaling-stroke">
          {labels && <title>{labels[i]}</title>}
        </circle>
      ))}
    </svg>
  )
}
