import { useState } from 'react'
import { estimateExerciseKcal, formatSlugL, getAnyExercise, muscleIconUrl, useCatalog } from '../data/catalog'
import { canonicalExerciseId } from '../data/exerciseIds'
import { WORKOUTS } from '../data/program'
import {
  anchorNoteL,
  fmtDateL,
  formatLoadL,
  localizeGroup,
  pluralSessions,
  repsLabelL,
  unitLabel,
  useI18n,
} from '../lib/i18n'
import { lastLogFor } from '../lib/progress'
import { exerciseTrend, trendValue } from '../lib/progression'
import type { Trend } from '../lib/progression'
import { useStore } from '../lib/store'
import type { ExerciseId, SetLog } from '../lib/types'
import { ExerciseFigure } from './ExerciseFigure'
import { Icon } from './Icon'
import { LineChart, Sheet } from './ui'

export function ExerciseSheet({
  id,
  onClose,
  add,
}: {
  id: ExerciseId
  onClose: () => void
  /** Shown as a button when the exercise was opened to decide whether to add it to a list. */
  add?: { label: string; disabled?: boolean; onAdd: () => void }
}) {
  const { sessions, settings } = useStore()
  const { lang, t } = useI18n()
  useCatalog()
  const canonId = canonicalExerciseId(id)
  const ex = getAnyExercise(canonId, lang)
  const groupTitle = localizeGroup(ex.group, lang, ex.group, '').title
  const trend = exerciseTrend(sessions, canonId)
  const last = lastLogFor(sessions, canonId)
  const note = anchorNoteL(canonId, settings, lang)

  const usedIn = (['A', 'B'] as const).flatMap((w) =>
    WORKOUTS[w].slots
      .filter(
        (s) =>
          canonicalExerciseId(s.exerciseId) === canonId ||
          s.swaps?.some((sw) => canonicalExerciseId(sw) === canonId),
      )
      .map((s) => ({ w, s, swap: canonicalExerciseId(s.exerciseId) !== canonId })),
  )

  const eyebrow = ex.isCore ? `#${ex.id} · ${groupTitle}` : `${ex.bandLabel} · ${groupTitle}`
  const kcal10 = estimateExerciseKcal(ex.met, 10)

  return (
    <Sheet title={ex.name} eyebrow={eyebrow} onClose={onClose} id="exercise-sheet">
      <ExerciseFigure key={String(canonId)} name={ex.name} images={ex.images} motionUrl={ex.motionUrl} />

      {ex.primaryMuscles.length > 0 && (
        <section className="stack" style={{ gap: 10 }} id="exercise-muscles">
          <h3>{t('Muscles you train', 'Какие мышцы работают')}</h3>
          <MuscleTiles slugs={ex.primaryMuscles} primary />
          {ex.secondaryMuscles.length > 0 && (
            <>
              <span className="small muted">{t('Also working', 'Помогают')}</span>
              <MuscleTiles slugs={ex.secondaryMuscles} />
            </>
          )}
        </section>
      )}

      <div className="row wrap">
        <span className="tag tag-band">
          {ex.equipmentIcon ? <img src={ex.equipmentIcon} alt="" className="meta-icon" /> : <Icon name="band" />}
          {ex.bandLabel}
        </span>
        {ex.needsAnchor && (
          <span className="tag tag-info">
            <Icon name="anchor" /> {t('Door anchor', 'Дверной якорь')}
          </span>
        )}
        {ex.isNew && <span className="tag tag-accent">{t('New', 'Новое')}</span>}
        {ex.usage && <span className="tag">{ex.usage}</span>}
        {ex.category && <span className="tag">{formatSlugL(ex.category, lang)}</span>}
        {ex.difficulty && <span className="tag">{formatSlugL(ex.difficulty, lang)}</span>}
        {ex.mechanic && <span className="tag">{formatSlugL(ex.mechanic, lang)}</span>}
        {ex.forceType && <span className="tag">{formatSlugL(ex.forceType, lang)}</span>}
        {ex.unilateral && <span className="tag">{t('Unilateral', 'Поочерёдно')}</span>}
        <span className="tag num" id="exercise-met">
          MET {ex.met.toFixed(1)} · ~{kcal10} {t('kcal / 10m', 'ккал / 10м')}
        </span>
      </div>

      {ex.description && <p className="small muted">{ex.description}</p>}

      <dl className="kv">
        <dt>{t('Setup', 'Исходное')}</dt>
        <dd>{ex.setup}</dd>
        {ex.bodyPart && (
          <>
            <dt>{t('Body part', 'Зона')}</dt>
            <dd>{formatSlugL(ex.bodyPart, lang)}</dd>
          </>
        )}
        {ex.focus && (
          <>
            <dt>{t('Focus', 'Мышцы')}</dt>
            <dd>{ex.focus}</dd>
          </>
        )}
      </dl>

      {ex.instructions.length > 0 && (
        <section className="stack">
          <h3>{t('How to do it', 'Техника выполнения')}</h3>
          <ol className="steps-list">
            {ex.instructions.map((s, idx) => (
              <li key={idx}>{s}</li>
            ))}
          </ol>
        </section>
      )}

      {ex.tips && ex.tips.length > 1 ? (
        <div className="callout callout-accent" style={{ alignItems: 'flex-start' }}>
          <Icon name="info" style={{ marginTop: 2 }} />
          <div>
            <b>{t('Form tips', 'Советы по технике')}</b>
            <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
              {ex.tips.map((tip, idx) => (
                <li key={idx} style={{ marginBottom: 4 }}>
                  {tip}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        ex.tip && (
          <div className="callout callout-accent">
            <Icon name="info" />
            <span>
              <b>{t('Tip.', 'Совет.')}</b> {ex.tip}
            </span>
          </div>
        )
      )}

      {note && (
        <div className="callout callout-info">
          <Icon name="anchor" />
          <span>{note}</span>
        </div>
      )}

      {usedIn.length > 0 && (
        <section className="stack">
          <h3>{t('In your program', 'В программе')}</h3>
          <div className="card list">
            {usedIn.map(({ w, s, swap }) => (
              <div className="list-item" key={`${w}${s.label}`}>
                <span className="slot-label">{s.label}</span>
                <div className="grow">
                  <div style={{ fontWeight: 700 }}>
                    {t(`Workout ${w}`, `Тренировка ${w}`)}
                    {swap && (
                      <span className="muted">
                        {' '}
                        · {t(`swap-in for #${s.exerciseId}`, `замена для №${s.exerciseId}`)}
                      </span>
                    )}
                  </div>
                  <div className="small muted">
                    {s.minSets === s.maxSets ? s.maxSets : `${s.minSets}–${s.maxSets}`} × {repsLabelL(s, lang)} ·{' '}
                    {s.rest ? t(`rest ${s.rest} s`, `отдых ${s.rest} с`) : t('no rest (superset)', 'без отдыха (суперсет)')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="stack">
        <div className="section-head">
          <h3>{t('Your progress', 'Ваш прогресс')}</h3>
          {trend && <span className="small muted">{pluralSessions(trend.points.length, lang)}</span>}
        </div>
        {!trend ? (
          <p className="small muted">
            {t('No sets logged yet. Your reps and loads will show up here after your first session.', 'Пока нет записей. Ваши повторы и нагрузки появятся здесь после первой тренировки.')}
          </p>
        ) : (
          <div className="card card-pad stack">
            <TrendChart trend={trend} />
            {last && (
              <>
                <div className="tiny muted">
                  {t('Last time', 'В прошлый раз')} · {fmtDateL(last.session.startedAt, lang)}
                </div>
                <table className="set-table">
                  <tbody>
                    {last.log.sets
                      .filter((s) => s.done)
                      .map((s, i) => (
                        <tr key={i}>
                          <td>
                            {t('Set', 'Подход')} {i + 1}
                          </td>
                          <td className="num">
                            <b>{s.reps}</b> {last.log.timed ? t('s', 'с') : t('reps', 'повт.')} · {formatLoadL(s, lang)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
      </section>

      {add && (
        <button type="button" className="btn btn-primary btn-lg btn-block sheet-action" id="exercise-add" disabled={add.disabled} onClick={add.onAdd}>
          <Icon name="plus" /> {add.label}
        </button>
      )}
    </Sheet>
  )
}

/** Pictures of the muscles with their names. The few muscles without a picture show only the name. */
function MuscleTiles({ slugs, primary = false }: { slugs: string[]; primary?: boolean }) {
  const { lang } = useI18n()
  return (
    <div className="muscle-tiles" data-primary={primary}>
      {slugs.map((m) => {
        const icon = muscleIconUrl(m)
        return (
          <div className="muscle-tile" key={m}>
            {icon && <img src={icon} alt="" width={128} height={128} />}
            <span>{formatSlugL(m, lang)}</span>
          </div>
        )
      })}
    </div>
  )
}

function TrendChart({ trend }: { trend: Trend }) {
  const { settings } = useStore()
  const { lang, t } = useI18n()
  const [showTotal, setShowTotal] = useState(false)
  const loads = trend.points.filter((p): p is typeof p & { top: SetLog } => p.top !== undefined)
  // Without a load there is only the number of repetitions or seconds to compare.
  const hasLoad = trend.kind !== 'bodyweight' && loads.length > 1
  if (!hasLoad && trend.points.length < 2) return null

  const byLoad = hasLoad && !showTotal
  const amount = trend.timed ? t('s', 'с') : t('reps', 'повт.')
  const unit = settings.weightUnit
  const loadText = (s: SetLog) =>
    trend.kind === 'weight' ? `${trendValue(s, unit)} ${unitLabel(unit, lang)}` : formatLoadL(s, lang)
  const first = loads[0]?.top
  const latest = loads.at(-1)?.top

  return (
    <>
      {hasLoad && (
        <div className="seg" role="group" aria-label={t('Chart', 'График')} style={{ alignSelf: 'flex-start' }}>
          <button type="button" id="trend-load" aria-pressed={byLoad} onClick={() => setShowTotal(false)}>
            {trend.kind === 'weight' ? t('Weight', 'Вес') : t('Band', 'Лента')}
          </button>
          <button type="button" id="trend-total" aria-pressed={!byLoad} onClick={() => setShowTotal(true)}>
            {trend.timed ? t('Time', 'Время') : t('Reps', 'Повторы')}
          </button>
        </div>
      )}
      <div className="tiny muted">
        {byLoad
          ? t('Heaviest set per session', 'Самый тяжёлый подход за тренировку')
          : trend.timed
            ? t('Total hold time per session (s)', 'Общее время удержания (с)')
            : t('Total reps per session', 'Всего повторов за тренировку')}
        {byLoad && first && latest && (
          <b className="num" id="trend-range">
            {' '}
            · {loadText(first)} → {loadText(latest)}
          </b>
        )}
      </div>
      {byLoad ? (
        <LineChart
          values={loads.map((p) => trendValue(p.top, unit))}
          labels={loads.map((p) => `${fmtDateL(p.at, lang)}: ${loadText(p.top)} × ${p.top.reps}${trend.timed ? ` ${amount}` : ''}`)}
        />
      ) : (
        <LineChart
          values={trend.points.map((p) => p.total)}
          labels={trend.points.map((p) => `${fmtDateL(p.at, lang)}: ${p.total} ${amount}`)}
        />
      )}
    </>
  )
}
