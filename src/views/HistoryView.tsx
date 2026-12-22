import { useMemo, useState } from 'react'
import { estimateSessionCalories, getAnyExercise, useCatalog } from '../data/catalog'
import { WEEK_DAYS_RU } from '../data/exercises.ru'
import { ExerciseSheet } from '../components/ExerciseSheet'
import { Icon } from '../components/Icon'
import { ScheduleSheet } from '../components/ScheduleSheet'
import { Sheet } from '../components/ui'
import { dateToISO, scheduledLabel } from '../lib/schedule'
import {
  fmtDateL,
  fmtDurationL,
  formatLoadL,
  pluralReps,
  pluralSets,
  useI18n,
} from '../lib/i18n'
import { doneSets, totalReps } from '../lib/progress'
import { useStore } from '../lib/store'
import type { ExerciseId, ScheduledWorkout, Session } from '../lib/types'

const DOW_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

export function HistoryView({ onReport }: { onReport: () => void }) {
  const { user, sessions, deleteSession, settings, customPlans, updateSettings } = useStore()
  const { lang, t } = useI18n()
  useCatalog()
  const [today] = useState(() => new Date())
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [open, setOpen] = useState<Session | null>(null)
  const [detailEx, setDetailEx] = useState<ExerciseId | null>(null)
  const [schedulingDate, setSchedulingDate] = useState<string | null>(null)

  const byDay = useMemo(() => {
    const map = new Map<string, Session[]>()
    for (const s of sessions) {
      const k = dayKey(new Date(s.startedAt))
      const list = map.get(k) ?? []
      list.push(s)
      map.set(k, list)
    }
    return map
  }, [sessions])

  const cells = useMemo(() => {
    const y = month.getFullYear()
    const m = month.getMonth()
    const first = new Date(y, m, 1)
    const offset = (first.getDay() + 6) % 7 // Mon=0
    const start = new Date(y, m, 1 - offset)
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      return { date: d, out: d.getMonth() !== m }
    })
  }, [month])

  const todayK = dayKey(today)
  const todayStr = dateToISO(today)
  const schedule = settings.schedule ?? {}
  const recent = useMemo(() => [...sessions].reverse(), [sessions])
  const dow = lang === 'ru' ? WEEK_DAYS_RU : DOW_EN

  const shiftMonth = (delta: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1))

  const saveScheduled = (item: ScheduledWorkout, previousDate?: string) => {
    const next = { ...schedule }
    if (previousDate && previousDate !== item.date) delete next[previousDate]
    next[item.date] = item
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    updateSettings({ schedule: next, ...(tz ? { timeZone: tz } : {}) })
    setSchedulingDate(null)
  }

  const removeScheduled = (dateKey: string) => {
    const next = { ...schedule }
    delete next[dateKey]
    updateSettings({ schedule: next })
    setSchedulingDate(null)
  }

  return (
    <div className="page" id="page-history">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('Training log', 'Журнал тренировок')}</span>
          <h1>{t('History', 'История')}</h1>
        </div>
        <button type="button" className="btn btn-ghost" id="history-report" onClick={onReport}>
          <Icon name="download" /> {t('Report', 'Отчёт')}
        </button>
      </header>

      <section className="card card-pad stack">
        <div className="row between">
          <button type="button" className="btn btn-quiet btn-icon" onClick={() => shiftMonth(-1)} aria-label={t('Previous month', 'Предыдущий месяц')} id="cal-prev">
            <Icon name="left" />
          </button>
          <h3 style={{ textTransform: 'capitalize' }}>
            {month.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', { month: 'long', year: 'numeric' })}
          </h3>
          <button type="button" className="btn btn-quiet btn-icon" onClick={() => shiftMonth(1)} aria-label={t('Next month', 'Следующий месяц')} id="cal-next">
            <Icon name="right" />
          </button>
        </div>

        <div className="cal" role="grid" aria-label={t('Workout calendar', 'Календарь тренировок')}>
          {dow.map((d) => (
            <div className="cal-dow" key={d}>
              {d}
            </div>
          ))}
          {cells.map(({ date, out }) => {
            const k = dayKey(date)
            const iso = dateToISO(date)
            const list = byDay.get(k)
            const last = list?.[list.length - 1]
            const planned = user ? schedule[iso] : undefined
            const canPlan = Boolean(user) && !last && (iso >= todayStr || !!planned)
            return (
              <button
                key={k}
                type="button"
                className="cal-day"
                data-out={out}
                data-today={k === todayK}
                data-w={last?.workout}
                data-planned={!last && !!planned}
                disabled={!last && !canPlan}
                onClick={() => {
                  if (last) setOpen(last)
                  else if (canPlan) setSchedulingDate(iso)
                }}
                title={
                  last
                    ? `${last.planName ?? t(`Workout ${last.workout}`, `Тренировка ${last.workout}`)} · ${fmtDurationL(last.durationSec, lang)}`
                    : planned
                      ? `${t('Planned:', 'Запланировано:')} ${scheduledLabel(planned, customPlans, lang)}`
                      : canPlan
                        ? t('Tap to schedule a workout', 'Нажмите, чтобы запланировать тренировку')
                        : undefined
                }
              >
                {date.getDate()}
              </button>
            )
          })}
        </div>

        <div className="legend">
          <span>
            <i style={{ background: 'var(--accent)' }} />
            {t('Workout A', 'Тренировка A')}
          </span>
          <span>
            <i style={{ background: 'var(--info)' }} />
            {t('Workout B', 'Тренировка B')}
          </span>
          <span>
            <i style={{ background: 'var(--band)' }} />
            {t('Custom', 'Свой план')}
          </span>
          {user && (
            <span>
              <i style={{ border: '1.5px dashed var(--accent)', background: 'var(--accent-soft)' }} />
              {t('Planned', 'Запланировано')}
            </span>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>{t('Completed sessions', 'Завершённые тренировки')}</h2>
          <span className="small muted num">
            {sessions.length} {t('total', 'всего')}
          </span>
        </div>

        {recent.length === 0 ? (
          <div className="card empty">
            <Icon name="calendar" />
            <p>{t('No workouts logged yet. Finish a session and it will appear here.', 'Пока нет записанных тренировок. Завершите первую — она появится здесь.')}</p>
          </div>
        ) : (
          <div className="card list">
            {recent.map((s) => (
              <button type="button" className="list-item" key={s.id} onClick={() => setOpen(s)} id={`history-${s.id}`}>
                <span className="w-badge" data-w={s.workout}>
                  {s.workout === 'Custom' ? (s.planName?.slice(0, 1).toUpperCase() ?? 'C') : s.workout}
                </span>
                <div className="grow">
                  <div style={{ fontWeight: 750 }}>
                    {s.planName ?? t(`Workout ${s.workout}`, `Тренировка ${s.workout}`)}{' '}
                    <span className="small muted">· {t(`Week ${s.week}`, `Неделя ${s.week}`)}</span>
                  </div>
                  <div className="small muted">
                    {fmtDateL(s.startedAt, lang)} · {fmtDurationL(s.durationSec, lang)} · {pluralSets(doneSets(s), lang)} ·{' '}
                    {pluralReps(totalReps(s), lang)} · ~{estimateSessionCalories(s.exercises, s.durationSec)} {t('kcal', 'ккал')}
                  </div>
                </div>
                {s.effort !== undefined && <span className="tag">RPE {s.effort}</span>}
                <Icon name="right" style={{ color: 'var(--ink-3)' }} />
              </button>
            ))}
          </div>
        )}
      </section>

      {open && (
        <Sheet
          title={open.planName ?? t(`Workout ${open.workout}`, `Тренировка ${open.workout}`)}
          eyebrow={`${t(`Week ${open.week}`, `Неделя ${open.week}`)} · ${fmtDateL(open.startedAt, lang, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          })}`}
          onClose={() => setOpen(null)}
          id="session-detail"
        >
          <div className="stats" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
            <div className="card stat">
              <b className="num">{fmtDurationL(open.durationSec, lang)}</b>
              <span>{t('Time', 'Время')}</span>
            </div>
            <div className="card stat">
              <b className="num">{doneSets(open)}</b>
              <span>{t('Sets', 'Подходы')}</span>
            </div>
            <div className="card stat">
              <b className="num">{totalReps(open)}</b>
              <span>{t('Reps', 'Повторы')}</span>
            </div>
            <div className="card stat">
              <b className="num">~{estimateSessionCalories(open.exercises, open.durationSec)}</b>
              <span>{t('kcal', 'ккал')}</span>
            </div>
          </div>

          <div className="row wrap">
            {open.warmupDone && <span className="tag tag-band">{t('Warm-up done', 'Разминка выполнена')}</span>}
            {open.cooldownDone && <span className="tag tag-band">{t('Cool-down done', 'Заминка выполнена')}</span>}
            {open.effort !== undefined && (
              <span className="tag">
                {t('Effort', 'Нагрузка')} {open.effort}/10
              </span>
            )}
          </div>

          {open.notes && (
            <div className="callout">
              <Icon name="edit" />
              <span>{open.notes}</span>
            </div>
          )}

          <div className="card list">
            {open.exercises.map((e) => {
              const ex = getAnyExercise(e.exerciseId, lang)
              const done = e.sets.filter((x) => x.done)
              return (
                <button
                  type="button"
                  className="list-item"
                  key={`${e.slotId}-${e.exerciseId}`}
                  onClick={() => setDetailEx(e.exerciseId)}
                  style={{ alignItems: 'flex-start' }}
                >
                  <span className="slot-label">{e.slotId}</span>
                  <div className="grow">
                    <div style={{ fontWeight: 700 }}>{ex.name}</div>
                    {done.length === 0 ? (
                      <div className="tiny muted">{t('Skipped', 'Пропущено')}</div>
                    ) : (
                      <div className="small muted num">
                        {done.map((x) => `${x.reps}${e.timed ? t(' s', ' с') : ''} (${formatLoadL(x, lang)})`).join(' · ')}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            className="btn btn-danger btn-block"
            id="delete-session"
            onClick={() => {
              if (window.confirm(t('Delete this session from your history?', 'Удалить эту тренировку из истории?'))) {
                deleteSession(open.id)
                setOpen(null)
              }
            }}
          >
            <Icon name="trash" /> {t('Delete session', 'Удалить тренировку')}
          </button>
        </Sheet>
      )}
      {schedulingDate && (
        <ScheduleSheet
          initialDate={schedulingDate}
          existing={schedule[schedulingDate] ?? null}
          customPlans={customPlans}
          onSave={saveScheduled}
          onRemove={removeScheduled}
          onClose={() => setSchedulingDate(null)}
        />
      )}
      {detailEx !== null && <ExerciseSheet id={detailEx} onClose={() => setDetailEx(null)} />}
    </div>
  )
}
