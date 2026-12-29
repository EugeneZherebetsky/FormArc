import { exerciseThumb, getAnyExercise, useCatalog } from '../data/catalog'
import { WORKOUTS, slotKey, toBlocks } from '../data/program'
import { routineFor } from '../data/routines'
import {
  anchorNoteL,
  localizePhase,
  localizeTarget,
  repsLabelL,
  useI18n,
} from '../lib/i18n'
import { estimateMinutes, resolveExercise, setsFor, weekInfo } from '../lib/progress'
import { useStore } from '../lib/store'
import type { ExerciseId, WorkoutId } from '../lib/types'
import { Icon } from './Icon'
import { Sheet } from './ui'

export function WorkoutPreview({
  workout,
  onClose,
  onStart,
  onOpenExercise,
}: {
  workout: WorkoutId
  onClose: () => void
  onStart: () => void
  onOpenExercise: (id: ExerciseId) => void
}) {
  const { settings, updateSettings, routines } = useStore()
  const { lang, ru, t } = useI18n()
  useCatalog()
  const info = weekInfo(settings.programStart)
  const phase = localizePhase(info.phase, lang)
  const w = WORKOUTS[workout]
  const wName = t(w.name, `Тренировка ${workout}`)
  const warmupItems = routineFor('warmup', routines.warmup, ru)
  const cooldownItems = routineFor('cooldown', routines.cooldown, ru)

  const setSwap = (key: string, id: ExerciseId) => updateSettings({ swaps: { ...settings.swaps, [key]: id } })

  return (
    <Sheet
      title={wName}
      eyebrow={t(
        `Week ${info.week} · ${phase.name} · ~${estimateMinutes(workout, info.phase.id)} min`,
        `Неделя ${info.week} · ${phase.name} · ~${estimateMinutes(workout, info.phase.id)} мин`,
      )}
      onClose={onClose}
      id="workout-preview"
    >
      <div className="callout callout-info">
        <Icon name="info" />
        <span>
          <b>{t(`${phase.name} phase.`, `Фаза «${phase.name}».`)}</b> {phase.what}
        </span>
      </div>

      <section className="stack">
        <div className="section-head">
          <h3>{routines.warmup ? t('Warm-up', 'Разминка') : t('Warm-up · 5 min', 'Разминка · 5 мин')}</h3>
          <span className="small muted">{t(`${warmupItems.length} moves`, `${warmupItems.length} упр.`)}</span>
        </div>
        <p className="small muted">{warmupItems.map((x) => x.name).join(' · ')}</p>
      </section>

      <section className="stack">
        <h3>{t('Main workout', 'Основная часть')}</h3>
        <div className="stack" style={{ gap: 10 }}>
          {toBlocks(w.slots).map((block) => (
            <div className={`card list ${block.length > 1 ? 'superset-rail' : ''}`} key={block[0].label}>
              {block.length > 1 && (
                <div className="list-item" style={{ paddingBottom: 0 }}>
                  <span className="tag tag-accent">{t('Superset', 'Суперсет')}</span>
                  <span className="tiny muted">{t('One set of each back-to-back, then rest', 'По одному подходу подряд без паузы, затем отдых')}</span>
                </div>
              )}
              {block.map((slot) => {
                const key = slotKey(workout, slot)
                const id = resolveExercise(workout, slot, settings)
                const ex = getAnyExercise(id, lang)
                const note = anchorNoteL(id, settings, lang)
                const options = slot.swaps ? [slot.exerciseId, ...slot.swaps] : null
                return (
                  <div className="list-item" key={slot.label} style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <span className="slot-label">{slot.label}</span>
                    <button
                      type="button"
                      className="grow"
                      style={{ border: 0, background: 'none', padding: 0, textAlign: 'left' }}
                      onClick={() => onOpenExercise(id)}
                      id={`preview-ex-${workout}-${slot.label}`}
                    >
                      <div style={{ fontWeight: 700 }}>{ex.name}</div>
                      <div className="small muted">
                        {setsFor(slot, info.phase.id)} × {repsLabelL(slot, lang)} ·{' '}
                        {slot.rest
                          ? t(`rest ${slot.rest + settings.restOffset} s`, `отдых ${slot.rest + settings.restOffset} с`)
                          : t('no rest', 'без отдыха')}{' '}
                        · {localizeTarget(slot.target, lang)}
                      </div>
                      {note && <div className="tiny" style={{ color: 'var(--info)', marginTop: 4 }}>{note}</div>}
                      {!settings.hasDoorAnchor && slot.exerciseId === 9 && (
                        <div className="tiny" style={{ color: 'var(--info)', marginTop: 4 }}>
                          {t('No door anchor: swapped in Band Pull-Apart.', 'Без дверного якоря: заменено на Band Pull-Apart.')}
                        </div>
                      )}
                    </button>
                    <img className="thumb" src={exerciseThumb(id)} alt="" loading="lazy" />
                    {options && !(slot.exerciseId === 9 && !settings.hasDoorAnchor) && (
                      <div style={{ flexBasis: '100%', paddingLeft: 44, marginTop: 4 }}>
                        <div className="seg" role="group" aria-label={t('Choose variation', 'Выбор варианта')}>
                          {options.map((o) => {
                            const oEx = getAnyExercise(o, lang)
                            return (
                              <button
                                key={String(o)}
                                type="button"
                                aria-pressed={id === o}
                                onClick={() => setSwap(key, o)}
                                id={`swap-${workout}-${slot.label}-${o}`}
                              >
                                {typeof o === 'number' ? `#${o} ` : ''}
                                {oEx.name.replace(/^(Standing|Banded|Bent-Over) /, '')}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        <p className="tiny muted">
          {t(
            'Pick a band that leaves 1–3 good reps in reserve at the end of each set. Swap variations every 4 weeks for a fresh stimulus.',
            'Выбирайте ленту или вес с запасом 1–3 чистых повтора в конце подхода. Меняйте варианты каждые 4 недели для нового стимула.',
          )}
        </p>
      </section>

      <section className="stack">
        <div className="section-head">
          <h3>{routines.cooldown ? t('Cool-down', 'Заминка') : t('Cool-down · 5 min', 'Заминка · 5 мин')}</h3>
          <span className="small muted">{t(`${cooldownItems.length} moves`, `${cooldownItems.length} упр.`)}</span>
        </div>
        <p className="small muted">{cooldownItems.map((x) => x.name).join(' · ')}</p>
      </section>

      <button className="btn btn-primary btn-lg btn-block" onClick={onStart} id="preview-start">
        <Icon name="play" /> {t(`Start ${w.name}`, `Начать тренировку ${workout}`)}
      </button>
    </Sheet>
  )
}
