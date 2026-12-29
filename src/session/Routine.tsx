import { useEffect, useRef, useState } from 'react'
import { exerciseThumb } from '../data/catalog'
import type { RoutineItem } from '../data/program'
import { Icon } from '../components/Icon'
import { useI18n } from '../lib/i18n'
import { buzz, fmtClock, sounds } from '../lib/timer'
import { useStore } from '../lib/store'
import type { ExerciseId } from '../lib/types'

function HoldTimer({ item, onDone, idPrefix }: { item: RoutineItem; onDone: () => void; idPrefix: string }) {
  const { settings } = useStore()
  const { t } = useI18n()
  const seconds = item.seconds ?? 0
  const [run, setRun] = useState<{ endsAt: number; side: number; remaining: number } | null>(null)
  const lastSec = useRef<number | null>(null)

  useEffect(() => {
    if (!run) return
    const id = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((run.endsAt - Date.now()) / 1000))
      if (rem !== lastSec.current) {
        lastSec.current = rem
        if (rem > 0 && rem <= 3 && settings.sound) sounds.tick()
      }
      if (rem === 0) {
        if (settings.sound) sounds.done()
        if (settings.vibration) buzz([180, 80, 180])
        if (item.sides && run.side === 0) {
          setRun({ endsAt: Date.now() + (seconds + 3) * 1000, side: 1, remaining: seconds })
        } else {
          setRun(null)
          onDone()
        }
      } else {
        setRun((prev) => (prev ? { ...prev, remaining: rem } : null))
      }
    }, 200)
    return () => window.clearInterval(id)
  }, [run, item.sides, seconds, onDone, settings.sound, settings.vibration])

  const label = run
    ? item.sides
      ? `${run.side === 0 ? t('Side 1', 'Сторона 1') : t('Side 2', 'Сторона 2')} · ${fmtClock(Math.min(run.remaining, seconds))}`
      : fmtClock(run.remaining)
    : `${seconds} ${t('s', 'с')}${item.sides ? ' × 2' : ''}`

  return (
    <button
      type="button"
      className="mini-timer"
      data-running={run !== null}
      id={`${idPrefix}-timer`}
      onClick={() => {
        lastSec.current = null
        setRun(run ? null : { endsAt: Date.now() + seconds * 1000, side: 0, remaining: seconds })
      }}
      aria-label={run ? t('Stop timer', 'Остановить таймер') : t('Start timer', 'Запустить таймер')}
    >
      <Icon name={run ? 'pause' : 'timer'} />
      {label}
    </button>
  )
}

export function Routine({
  items,
  checked,
  onToggle,
  idPrefix,
  onOpenExercise,
}: {
  items: RoutineItem[]
  checked: boolean[]
  onToggle: (i: number, v: boolean) => void
  idPrefix: string
  onOpenExercise: (id: ExerciseId) => void
}) {
  const { t } = useI18n()
  return (
    <div className="card list">
      {items.map((item, i) => (
        <div className="list-item routine-item" key={`${i}-${item.name}`} data-done={checked[i]}>
          <button
            type="button"
            className="check"
            role="checkbox"
            aria-checked={checked[i]}
            aria-label={item.name}
            id={`${idPrefix}-check-${i}`}
            onClick={() => onToggle(i, !checked[i])}
          >
            <Icon name="check" strokeWidth={3} />
          </button>
          <div className="grow">
            <div className="routine-name" style={{ fontWeight: 650 }}>
              {item.name}
            </div>
            <div className="small muted">{item.amount}</div>
          </div>
          {item.exerciseId && (
            <button type="button" className="btn btn-quiet btn-icon" onClick={() => onOpenExercise(item.exerciseId!)} aria-label={t('How to', 'Техника')}>
              <img className="thumb" style={{ width: 44, height: 30 }} src={exerciseThumb(item.exerciseId)} alt="" />
            </button>
          )}
          {item.seconds && <HoldTimer item={item} idPrefix={`${idPrefix}-${i}`} onDone={() => onToggle(i, true)} />}
        </div>
      ))}
    </div>
  )
}
