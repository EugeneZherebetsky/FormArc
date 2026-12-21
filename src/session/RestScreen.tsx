import { useEffect, useRef, useState } from 'react'
import { exerciseThumb, getAnyExercise, useCatalog } from '../data/catalog'
import { Icon } from '../components/Icon'
import { NumberInput } from '../components/NumberInput'
import { repsLabelL, useI18n } from '../lib/i18n'
import { MAX_REST, MIN_REST } from '../lib/session'
import type { ActiveSession } from '../lib/session'
import { buzz, sounds } from '../lib/timer'
import { useStore } from '../lib/store'

export function RestScreen({
  session,
  now,
  onAdjust,
  onCustom,
  onUsePlan,
  onTogglePause,
  onSkip,
}: {
  session: ActiveSession
  now: number
  onAdjust: (deltaSec: number) => void
  onCustom: (seconds: number) => void
  onUsePlan: () => void
  onTogglePause: () => void
  onSkip: () => void
}) {
  const { settings } = useStore()
  const { lang, t } = useI18n()
  useCatalog()
  const rest = session.rest!
  const remainingMs = rest.pausedRemaining ?? Math.max(0, rest.endsAt - now)
  const remaining = Math.ceil(remainingMs / 1000)
  const lastSec = useRef<number | null>(null)
  /** Time being typed, or null while the custom time form is closed. */
  const [typed, setTyped] = useState<number | null>(null)

  useEffect(() => {
    if (rest.pausedRemaining !== null) return
    if (remaining === lastSec.current) return
    lastSec.current = remaining
    if (remaining > 0 && remaining <= 3) {
      if (settings.sound) sounds.tick()
      if (settings.vibration) buzz(60)
    }
    if (remaining === 0) {
      if (settings.sound) sounds.done()
      if (settings.vibration) buzz([250, 100, 250])
    }
  }, [remaining, rest.pausedRemaining, settings.sound, settings.vibration])

  // Stays open at 0:00 while a custom time is being typed, so the typing isn't lost.
  const finished = remaining === 0 && rest.pausedRemaining === null && typed === null
  useEffect(() => {
    if (finished) onSkip()
  }, [finished, onSkip])

  const r = 140
  const c = 2 * Math.PI * r
  const frac = rest.total > 0 ? remainingMs / (rest.total * 1000) : 0

  const step = session.queue[session.cursor]
  const nextLog = step ? session.exercises[step.ex] : null
  const nextSlot = step ? session.slots[step.ex] : null
  const nextEx = nextLog ? getAnyExercise(nextLog.exerciseId, lang) : null

  return (
    <div className="rest" role="timer" aria-live="off">
      <div className="rest-top">
        <span className="eyebrow" style={{ color: 'hsl(220 18% 70%)' }}>
          {t('Rest', 'Отдых')}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onTogglePause}
          id="rest-pause"
          aria-label={rest.pausedRemaining !== null ? t('Resume rest', 'Продолжить отдых') : t('Pause rest', 'Пауза')}
        >
          <Icon name={rest.pausedRemaining !== null ? 'play' : 'pause'} />
        </button>
      </div>

      <div className="rest-center">
        <div className="ring" data-ending={remaining <= 3}>
          <svg viewBox="0 0 300 300">
            <circle className="track" cx="150" cy="150" r={r} />
            <circle className="bar" cx="150" cy="150" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
          </svg>
          <div className="ring-label">
            <b id="rest-remaining">
              {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
            </b>
            <span>{rest.pausedRemaining !== null ? t('Paused', 'Пауза') : t('Breathe', 'Дышите')}</span>
          </div>
        </div>

        <div className="rest-adjust">
          <button type="button" className="btn btn-ghost" onClick={() => onAdjust(-15)} id="rest-minus">
            −15 {t('s', 'с')}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            aria-expanded={typed !== null}
            onClick={() => setTyped(typed === null ? (session.customRest ?? Math.min(MAX_REST, Math.max(MIN_REST, rest.total))) : null)}
            id="rest-custom"
          >
            {t('Custom', 'Своё')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onAdjust(15)} id="rest-plus">
            +15 {t('s', 'с')}
          </button>
        </div>

        {typed !== null && (
          <form
            className="rest-custom"
            onSubmit={(e) => {
              e.preventDefault()
              onCustom(typed)
              setTyped(null)
            }}
          >
            <div className="row" style={{ gap: 10 }}>
              <NumberInput
                autoFocus
                min={MIN_REST}
                max={MAX_REST}
                className="input num"
                id="rest-custom-seconds"
                aria-label={t('Rest time in seconds', 'Время отдыха в секундах')}
                value={typed}
                onChange={setTyped}
                onFocus={(e) => e.target.select()}
              />
              <span>{t('s', 'с')}</span>
              <button type="submit" className="btn btn-primary" id="rest-custom-set">
                {t('Set', 'Готово')}
              </button>
            </div>
            <span className="tiny">
              {t(
                `${MIN_REST}–${MAX_REST} s. Used for the rest of this workout.`,
                `${MIN_REST}–${MAX_REST} с. Действует до конца тренировки.`,
              )}
            </span>
            {session.customRest !== undefined && (
              <button
                type="button"
                className="btn btn-ghost"
                id="rest-use-plan"
                onClick={() => {
                  onUsePlan()
                  setTyped(null)
                }}
              >
                {t('Use plan times from the next rest', 'Дальше отдых по плану')}
              </button>
            )}
          </form>
        )}

        {typed === null && nextEx && nextLog && nextSlot && step && (
          <div className="rest-next">
            <img src={exerciseThumb(nextEx.id)} alt="" />
            <div className="grow">
              <div className="eyebrow" style={{ color: 'hsl(220 18% 70%)' }}>
                {t(`Up next · set ${step.set + 1} of ${nextLog.sets.length}`, `Далее · подход ${step.set + 1} из ${nextLog.sets.length}`)}
              </div>
              <div style={{ fontWeight: 750, lineHeight: 1.25 }}>{nextEx.name}</div>
              <div className="small" style={{ color: 'hsl(220 18% 72%)' }}>
                {repsLabelL(nextSlot, lang)}
                {nextSlot.timed ? '' : ` ${t('reps', 'повт.')}`}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="rest-foot">
        <button type="button" className="btn btn-primary btn-lg" onClick={onSkip} id="rest-skip">
          {t('Skip rest', 'Пропустить отдых')} <Icon name="right" />
        </button>
      </div>
    </div>
  )
}
