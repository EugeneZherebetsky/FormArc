import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { formatSlugL, getAnyExercise, useCatalog } from '../data/catalog'
import { MUSCLE_GROUPS } from '../data/exercises'
import type { MuscleGroup } from '../data/exercises'
import { fmtDateL, fmtDay, fmtDurationL, fmtRange, formatLoadL, localizeGroup, repsLabelL, unitLabel, useI18n } from '../lib/i18n'
import { buildReport, showWeight } from '../lib/report'
import type { ReportWeek } from '../lib/report'
import { doneSets, estimateCustomMinutes, startOfWeek } from '../lib/progress'
import { addDaysISO, dateToISO } from '../lib/schedule'
import { useStore } from '../lib/store'
import { BODY_METRICS, MAX_PROGRAM_DAYS, isDateISO } from '../lib/tracking'
import type { CustomPlanItem, ExerciseId, SetLog } from '../lib/types'

const WEEKDAYS = {
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  ru: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
}

/** Cardio and stretching don't count towards muscle sets. */
function groupOf(id: ExerciseId): MuscleGroup | null {
  const ex = getAnyExercise(id)
  return ex.category === 'cardio' || ex.category === 'stretching' ? null : ex.group
}

function Section({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section className="rp-section">
      <h2>{title}</h2>
      {lead && <p className="rp-lead">{lead}</p>}
      {children}
    </section>
  )
}

function Tile({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rp-tile">
      <span>{label}</span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </div>
  )
}

export function ReportView({ programId, onClose }: { programId: string | null; onClose: () => void }) {
  const { user, programs, sessions, customPlans, body, settings } = useStore()
  const { lang, t } = useI18n()
  const { loading } = useCatalog()
  const [today] = useState(() => dateToISO(new Date()))
  const [monday] = useState(() => startOfWeek(new Date()))
  const [source, setSource] = useState(programId ?? 'w4')
  const [custom, setCustom] = useState(() => ({ from: addDaysISO(monday, -21), to: today }))

  const program = programs.find((p) => p.id === source) ?? null
  const range = program
    ? { from: program.startDate, to: program.endDate }
    : source === 'custom'
      ? custom
      : { from: addDaysISO(monday, source === 'w12' ? -77 : -21), to: today }
  const { from, to } = range
  const validRange =
    isDateISO(from) && isDateISO(to) && from <= to && (Date.parse(to) - Date.parse(from)) / 86_400_000 < MAX_PROGRAM_DAYS

  const report = useMemo(
    () => (validRange && !loading ? buildReport({ from, to, program, sessions, plans: customPlans, body, today, groupOf }) : null),
    [validRange, loading, from, to, program, sessions, customPlans, body, today],
  )

  const title = program?.name ?? t('Training report', 'Отчёт о тренировках')
  // The browser suggests the page title as the PDF's file name.
  useEffect(() => {
    const before = document.title
    document.title = `FormArc - ${title.replace(/[\\/:*?"<>|]/g, ' ')} - ${from}`
    return () => {
      document.title = before
    }
  }, [title, from])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  const unit = settings.weightUnit
  const kg = unitLabel(unit, lang)
  const km = t('km', 'км')
  const fmt = (n: number) => n.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 1 })
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`
  const w = (v: number | undefined) => (v === undefined ? undefined : showWeight(v, unit))
  /** Past days without a value show a dash. Days to come stay empty, so a printed report can be filled in. */
  const cell = (v: number | undefined, date: string) => (v !== undefined ? fmt(v) : date <= today ? '—' : '')
  const set = (s: SetLog, timed: boolean) => `${formatLoadL(s, lang)} × ${s.reps}${timed ? t(' s', ' с') : ''}`
  const groupName = (g: MuscleGroup) => {
    const base = MUSCLE_GROUPS.find((x) => x.id === g)!
    return localizeGroup(g, lang, base.title, base.subtitle).title
  }
  const weekName = (x: ReportWeek) => fmtRange(x.from, x.to, lang)
  const planLoad = (x: CustomPlanItem) => {
    if (x.loadType === 'bodyweight') return formatLoadL({ loadType: 'bodyweight', band: 0 }, lang)
    if (x.loadType === 'weight') return x.weight ? formatLoadL({ band: 0, weight: x.weight, weightUnit: x.weightUnit }, lang) : '—'
    return x.band === undefined ? '—' : formatLoadL({ band: x.band }, lang)
  }

  let content: ReactNode
  if (!validRange) {
    content = <p>{t('Choose a period of up to one year.', 'Выберите период не длиннее года.')}</p>
  } else if (!report) {
    content = <p>{t('Loading exercises…', 'Загружаем упражнения…')}</p>
  } else {
    const weightNow = w(report.weightLast)
    const weightStart = w(program?.startWeightKg ?? report.weightFirst)
    const weightGoal = w(program?.targetWeightKg)
    const maxVolume = Math.max(1, ...report.volume.map((v) => Math.max(v.planned, v.done / report.weeks.length)))
    const hasWalk = report.walkKm !== undefined || report.weeks.some((x) => x.walkTargetKm !== undefined)
    const hasWeight = report.weightLast !== undefined || report.weeks.some((x) => x.weightTargetKg !== undefined)
    const byWeek = report.weeks.length <= 8
    const short = { month: 'short', day: 'numeric' } as const
    const macros = program ? [program.kcal, program.proteinG, program.fatG, program.carbsG] : []
    const missingPlans = program
      ? [...new Set(program.days.flatMap((d) => (d && !customPlans.some((p) => p.id === d.planId) ? [d.planName] : [])))]
      : []

    content = (
      <>
        <div className="rp-tiles">
          <Tile
            label={t('Workouts', 'Тренировки')}
            value={program ? `${report.done} / ${report.planned}` : report.done}
            note={
              program
                ? t(`${report.plannedSoFar} planned by today`, `по плану к сегодняшнему дню: ${report.plannedSoFar}`)
                : fmtDurationL(report.minutes * 60, lang)
            }
          />
          <Tile
            label={t('Weight', 'Вес')}
            value={weightNow === undefined ? '—' : `${fmt(weightNow)} ${kg}`}
            note={[
              weightStart !== undefined ? `${t('start', 'старт')} ${fmt(weightStart)}` : '',
              weightGoal !== undefined ? `${t('target', 'цель')} ${fmt(weightGoal)}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <Tile
            label={t('Walking', 'Ходьба')}
            value={report.walkKm === undefined ? '—' : `${fmt(report.walkKm)} ${km}`}
            note={report.walkDays > 0 ? t(`${report.walkDays} days recorded`, `записано дней: ${report.walkDays}`) : undefined}
          />
        </div>

        {program && (
          <Section title={t('Ordinary week', 'Обычная неделя')}>
            <table>
              <thead>
                <tr>
                  <th>{t('Day', 'День')}</th>
                  <th>{t('Workout', 'Тренировка')}</th>
                  <th className="n">{t('Walking', 'Ходьба')}</th>
                </tr>
              </thead>
              <tbody>
                {program.days.map((d, i) => {
                  const walk = d ? program.walkTrainingKm : program.walkRestKm
                  return (
                    <tr key={i}>
                      <td>{WEEKDAYS[lang][i]}</td>
                      <td>{d ? (customPlans.find((p) => p.id === d.planId)?.name ?? d.planName) : t('Rest', 'Отдых')}</td>
                      <td className="n">{walk === undefined ? '—' : `${fmt(walk)} ${km}`}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Section>
        )}

        <Section title={t('Week by week', 'По неделям')}>
          <table>
            <thead>
              <tr>
                <th>{t('Week', 'Неделя')}</th>
                {program && <th>{t('Focus and breaks', 'Задача и перерывы')}</th>}
                <th className="n">{t('Workouts', 'Тренировки')}</th>
                <th className="n">{t('Sets', 'Подходы')}</th>
              </tr>
            </thead>
            <tbody>
              {report.weeks.map((x) => (
                <tr key={x.from}>
                  <td>{weekName(x)}</td>
                  {program && (
                    <td>
                      {[x.focus, ...x.breaks.map((b) => (b ? `${t('Break', 'Перерыв')}: ${b}` : t('Break', 'Перерыв')))].filter(Boolean).join('. ')}
                    </td>
                  )}
                  <td className="n">
                    {program ? `${x.done} / ${x.planned}` : x.done}
                    {x.extra > 0 ? ` (+${x.extra})` : ''}
                  </td>
                  <td className="n">{x.sets}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.extra > 0 && (
            <p className="rp-note">{t('In brackets: workouts outside the program.', 'В скобках: тренировки не из программы.')}</p>
          )}
        </Section>

        {report.plans.map((plan) => {
          const sets = plan.items.reduce((n, x) => n + x.sets, 0)
          return (
            <Section
              key={plan.id}
              title={plan.name}
              lead={[
                plan.notes,
                t(
                  `${plan.items.length} exercises, ${sets} sets, about ${estimateCustomMinutes(plan.items)} min`,
                  `Упражнений: ${plan.items.length}, подходов: ${sets}, около ${estimateCustomMinutes(plan.items)} мин`,
                ),
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <table>
                <thead>
                  <tr>
                    <th>{t('Exercise', 'Упражнение')}</th>
                    <th>{t('Main / supporting muscles', 'Основные / вспомогательные мышцы')}</th>
                    <th className="n">{t('Sets × reps', 'Подх. × повт.')}</th>
                    <th className="n">{t('Load', 'Нагрузка')}</th>
                    <th className="n">{t('Rest', 'Отдых')}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.items.map((x, i) => {
                    const ex = getAnyExercise(x.exerciseId, lang)
                    const list = (m: string[]) => m.map((s) => formatSlugL(s, lang)).join(', ')
                    return (
                      <tr key={i}>
                        <td>
                          <b>{ex.name}</b>
                        </td>
                        <td>
                          {ex.primaryMuscles.length ? list(ex.primaryMuscles) : ex.focus}
                          {ex.secondaryMuscles.length > 0 && <span className="rp-dim"> / {list(ex.secondaryMuscles)}</span>}
                        </td>
                        <td className="n">
                          {x.sets} × {repsLabelL(x, lang)}
                        </td>
                        <td className="n">{planLoad(x)}</td>
                        <td className="n">{x.rest === 0 ? t('superset', 'суперсет') : `${x.rest} ${t('s', 'с')}`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </Section>
          )
        })}
        {missingPlans.length > 0 && (
          <p className="rp-note">
            {t('Deleted day plans, not shown: ', 'Удалённые планы, не показаны: ')}
            {missingPlans.join(', ')}
          </p>
        )}

        {report.volume.length > 0 && (
          <Section
            title={t('Sets per week by muscle group', 'Подходы в неделю по группам мышц')}
            lead={
              program
                ? t('Planned for an ordinary week. On the right: completed in the whole period.', 'План на обычную неделю. Справа: выполнено за весь период.')
                : t('Average of completed sets per week. On the right: total for the period.', 'Среднее число выполненных подходов в неделю. Справа: всего за период.')
            }
          >
            <div className="rp-bars">
              {report.volume.map((v) => {
                const weekly = program ? v.planned : v.done / report.weeks.length
                return (
                  <div key={v.group}>
                    <span>{groupName(v.group)}</span>
                    <i>
                      <em style={{ width: `${(weekly / maxVolume) * 100}%` }} />
                    </i>
                    <b>{fmt(weekly)}</b>
                    <small>
                      {program ? t('done', 'выполнено') : t('total', 'всего')} {v.done}
                    </small>
                  </div>
                )
              })}
            </div>
          </Section>
        )}

        {report.strength.length > 0 && (
          <Section
            title={t('Strength progress', 'Динамика силовых')}
            lead={t(
              'Best set of the first workout, of the whole period and of the latest workout. Only the same exercise and type of load are compared.',
              'Лучший подход первой тренировки, всего периода и последней тренировки. Сравниваются только одинаковые упражнения и вид нагрузки.',
            )}
          >
            <table>
              <thead>
                <tr>
                  <th>{t('Exercise', 'Упражнение')}</th>
                  <th className="n">{t('Workouts', 'Трен.')}</th>
                  <th className="n">{t('First', 'Первая')}</th>
                  <th className="n">{t('Best', 'Лучший')}</th>
                  <th className="n">{t('Latest', 'Последняя')}</th>
                </tr>
              </thead>
              <tbody>
                {report.strength.map((r) => (
                  <tr key={`${r.exerciseId}${r.timed}`}>
                    <td>{getAnyExercise(r.exerciseId, lang).name}</td>
                    <td className="n">{r.workouts}</td>
                    <td className="n">{set(r.first, r.timed)}</td>
                    <td className="n">
                      <b>{set(r.best, r.timed)}</b>
                    </td>
                    <td className="n">{set(r.last, r.timed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {hasWeight && (
          <Section title={`${t('Weight', 'Вес')}, ${kg}`} lead={t('Average of the days recorded in each week.', 'Среднее по дням, записанным за неделю.')}>
            <table>
              <thead>
                <tr>
                  <th>{t('Week', 'Неделя')}</th>
                  <th className="n">{t('Target', 'Ориентир')}</th>
                  <th className="n">{t('Actual', 'Факт')}</th>
                  <th className="n">{t('Since start', 'От старта')}</th>
                </tr>
              </thead>
              <tbody>
                {report.weeks.map((x) => {
                  const actual = w(x.weightKg)
                  return (
                    <tr key={x.from}>
                      <td>{weekName(x)}</td>
                      <td className="n">{x.weightTargetKg === undefined ? '—' : fmt(w(x.weightTargetKg)!)}</td>
                      <td className="n">{cell(actual, x.from)}</td>
                      <td className="n">{actual !== undefined && weightStart !== undefined ? signed(Math.round((actual - weightStart) * 10) / 10) : ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Section>
        )}

        {report.measurements.length > 0 && (
          <Section
            title={t('Measurements, cm', 'Замеры, см')}
            lead={
              byWeek
                ? t('Latest value of each week.', 'Последнее значение за каждую неделю.')
                : t('First and latest value in the period.', 'Первое и последнее значение за период.')
            }
          >
            <table className={byWeek ? 'rp-tight' : undefined}>
              <thead>
                <tr>
                  <th>{t('Measurement', 'Замер')}</th>
                  {byWeek ? (
                    report.weeks.map((x) => (
                      <th className="n" key={x.from}>
                        {fmtDay(x.from, lang, short)}
                      </th>
                    ))
                  ) : (
                    <>
                      <th className="n">{t('First', 'Первый')}</th>
                      <th className="n">{t('Latest', 'Последний')}</th>
                    </>
                  )}
                  <th className="n">{t('Change', 'Изменение')}</th>
                </tr>
              </thead>
              <tbody>
                {report.measurements.map((m) => {
                  const def = BODY_METRICS.find((x) => x.id === m.metric)!
                  return (
                    <tr key={m.metric}>
                      <td>{t(def.en, def.ru)}</td>
                      {byWeek ? (
                        m.byWeek.map((v, i) => (
                          <td className="n" key={i}>
                            {cell(v, report.weeks[i].from)}
                          </td>
                        ))
                      ) : (
                        <>
                          <td className="n">
                            {fmt(m.first)} <span className="rp-dim">{fmtDay(m.firstDate, lang, short)}</span>
                          </td>
                          <td className="n">
                            {fmt(m.last)} <span className="rp-dim">{fmtDay(m.lastDate, lang, short)}</span>
                          </td>
                        </>
                      )}
                      <td className="n">{m.firstDate === m.lastDate ? '—' : signed(Math.round((m.last - m.first) * 10) / 10)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Section>
        )}

        {hasWalk && (
          <Section title={`${t('Walking', 'Ходьба')}, ${km}`}>
            <table className="rp-tight">
              <thead>
                <tr>
                  <th>{t('Week', 'Неделя')}</th>
                  {WEEKDAYS[lang].map((d) => (
                    <th className="n" key={d}>
                      {d}
                    </th>
                  ))}
                  <th className="n">{t('Total', 'Всего')}</th>
                  <th className="n">{t('Target', 'Цель')}</th>
                </tr>
              </thead>
              <tbody>
                {report.weeks.map((x) => {
                  const weekStart = startOfWeek(new Date(`${x.from}T12:00:00`))
                  return (
                    <tr key={x.from}>
                      <td>{weekName(x)}</td>
                      {x.walk.map((v, i) => {
                        const d = addDaysISO(weekStart, i)
                        return (
                          <td className="n" key={i}>
                            {d < x.from || d > x.to ? '' : cell(v, d)}
                          </td>
                        )
                      })}
                      <td className="n">
                        <b>{cell(x.walkKm, x.from)}</b>
                      </td>
                      <td className="n">{x.walkTargetKm === undefined ? '—' : fmt(x.walkTargetKm)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Section>
        )}

        {macros.some((x) => x !== undefined) && (
          <Section title={t('Daily nutrition targets', 'Питание: цели на день')}>
            <div className="rp-tiles rp-tiles-4">
              {[t('Calories, kcal', 'Калории, ккал'), t('Protein, g', 'Белки, г'), t('Fat, g', 'Жиры, г'), t('Carbs, g', 'Углеводы, г')].map((label, i) => (
                <Tile key={label} label={label} value={macros[i] === undefined ? '—' : fmt(macros[i])} />
              ))}
            </div>
          </Section>
        )}

        <Section title={t('Completed workouts', 'Выполненные тренировки')}>
          {report.sessions.length === 0 ? (
            <p>{t('None recorded in this period.', 'За этот период записей нет.')}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>{t('Date', 'Дата')}</th>
                  <th>{t('Workout', 'Тренировка')}</th>
                  <th className="n">{t('Time', 'Время')}</th>
                  <th className="n">{t('Sets', 'Подходы')}</th>
                  <th className="n">{t('Effort', 'Усилие')}</th>
                </tr>
              </thead>
              <tbody>
                {report.sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{fmtDateL(s.startedAt, lang)}</td>
                    <td>
                      {s.planName ?? t(`Workout ${s.workout}`, `Тренировка ${s.workout}`)}
                      {s.notes && <span className="rp-dim"> · {s.notes}</span>}
                    </td>
                    <td className="n">{fmtDurationL(s.durationSec, lang)}</td>
                    <td className="n">{doneSets(s)}</td>
                    <td className="n">{s.effort === undefined ? '—' : `${s.effort}/10`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="rp-note">
            {t('“—” means not recorded.', '«—» означает, что данных нет.')}
            {report.plans.length > 0 && ` ${t('Day plans are shown as they are now.', 'Планы на день показаны в текущем виде.')}`}
          </p>
        </Section>
      </>
    )
  }

  return (
    <div className="report" id="report-view">
      <div className="rp-toolbar">
        <button type="button" className="btn btn-ghost" onClick={onClose} id="report-back">
          <Icon name="left" /> {t('Back', 'Назад')}
        </button>
        <select className="input" id="report-source" aria-label={t('Report period', 'Период отчёта')} value={source} onChange={(e) => setSource(e.target.value)}>
          {programs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="w4">{t('Last 4 weeks', 'Последние 4 недели')}</option>
          <option value="w12">{t('Last 12 weeks', 'Последние 12 недель')}</option>
          <option value="custom">{t('Choose dates', 'Выбрать даты')}</option>
        </select>
        {source === 'custom' && (
          <>
            <input type="date" className="input" aria-label={t('From', 'С')} value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <input type="date" className="input" aria-label={t('To', 'По')} value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </>
        )}
        <button type="button" className="btn btn-primary" id="report-print" disabled={!report} onClick={() => window.print()}>
          <Icon name="download" /> {t('Save as PDF', 'Сохранить PDF')}
        </button>
        <p>
          {t(
            'In the print window, choose “Save as PDF”. On iPhone, tap Share in the print preview.',
            'В окне печати выберите «Сохранить как PDF». На iPhone нажмите «Поделиться» в окне печати.',
          )}
        </p>
      </div>
      <article className="rp-page">
        <header className="rp-head">
          <span>{program ? t('Training program', 'Программа тренировок') : 'FormArc'}</span>
          <span>{user?.displayName}</span>
        </header>
        <h1>{title}</h1>
        <p className="rp-lead">
          {validRange && fmtDates(from, to, lang)}
          {program?.goal && (
            <>
              <br />
              {t('Goal:', 'Цель:')} {program.goal}
            </>
          )}
        </p>
        {content}
        <footer className="rp-note">
          FormArc · {t('created', 'создан')} {fmtDay(today, lang, { day: 'numeric', month: 'long', year: 'numeric' })}
        </footer>
      </article>
    </div>
  )
}

function fmtDates(from: string, to: string, lang: 'en' | 'ru'): string {
  const opts = { day: 'numeric', month: 'long', year: 'numeric' } as const
  return `${fmtDay(from, lang, opts)} – ${fmtDay(to, lang, opts)}`
}
